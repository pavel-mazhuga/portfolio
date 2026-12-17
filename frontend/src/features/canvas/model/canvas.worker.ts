/// <reference lib="webworker" />
import { probeWebGpu, recoveryAction } from './gpu-session';
import type { CanvasData, GridRouteState } from './types';
import { World } from './World';

type InitPayload = Omit<CanvasData, 'videoPlayback' | 'onInitialized' | 'onStatsData' | 'onDeviceLost' | 'onStable'> & {
    canvas: OffscreenCanvas;
    testCanvas: OffscreenCanvas;
};

let world: World | undefined;
let boot: InitPayload | undefined;
let recoveries = 0;
let recovering = false;
let gaveUp = false;
let pageVisible = true;
let pressed = false;
let pointerRadius = 1;
let pointer: { x: number; y: number } | undefined;
let route: Pick<GridRouteState, 'isProjectsPage'> | undefined;

const videoPlayback = {
    playOnly: (index: number) =>
        postMessage({ message: 'hexVideoPlayback', payload: { action: 'playOnly' as const, index } }),
    ensurePlaying: (index: number) =>
        postMessage({ message: 'hexVideoPlayback', payload: { action: 'ensurePlaying' as const, index } }),
    pauseAll: () => postMessage({ message: 'hexVideoPlayback', payload: { action: 'pauseAll' as const } }),
};

function createWorld(p: InitPayload) {
    const { testCanvas, ...rest } = p;

    void testCanvas;

    world = new World({
        ...rest,
        isWorker: true,
        pageVisible,
        videoPlayback,
        onDeviceLost: () => {
            void recover();
        },
        onStable: () => {
            recoveries = 0;
        },
        onInitialized: () => {
            if (pointer) world?.setPointerPosition(pointer.x, pointer.y);

            world?.setPressed(pressed);
            world?.setPointerRadiusMul(pointerRadius);
            world?.setPageVisible(pageVisible);

            if (route) {
                world?.applyRouteState({ isProjectsPage: route.isProjectsPage, videoUrls: [] });
            }

            postMessage({ message: 'ready' });

            if (process.env.NODE_ENV === 'development') {
                postMessage({ message: 'world-boot' });
            }
        },
        onStatsData:
            process.env.NODE_ENV === 'development'
                ? (data) => postMessage({ message: 'stats', payload: data })
                : undefined,
    });
}

async function recover() {
    if (recovering || gaveUp || !boot) return;

    recovering = true;
    const dead = world;

    world = undefined;
    dead?.dispose();

    const adapterOk = await probeWebGpu();

    if (gaveUp || !boot) {
        recovering = false;

        return;
    }

    const action = recoveryAction(recoveries, adapterOk);

    recovering = false;

    if (action === 'fallback') {
        gaveUp = true;
        postMessage({ message: 'webgpu-error' });

        return;
    }

    recoveries += 1;
    createWorld(boot);
}

self.onmessage = async (event: MessageEvent<{ message: string; payload?: unknown }>) => {
    const { message, payload } = event.data;

    switch (message) {
        case 'init': {
            if (!payload || typeof payload !== 'object') {
                return;
            }

            const p = payload as InitPayload;

            if (!(p.canvas instanceof OffscreenCanvas) || !(p.testCanvas instanceof OffscreenCanvas)) {
                postMessage({ message: 'webgpu-error' });

                return;
            }

            if (!(await probeWebGpu())) {
                postMessage({ message: 'webgpu-error' });

                return;
            }

            pageVisible = p.pageVisible !== false;
            boot = p;
            createWorld(p);
            break;
        }

        case 'resize': {
            const size = payload as [number, number, number];

            if (boot) {
                boot.width = size[0];
                boot.height = size[1];
                boot.dpr = size[2];
            }

            world?.onResize(size);
            break;
        }

        case 'setPointerPosition': {
            const pl = payload as { x: number; y: number };

            pointer = pl;
            world?.setPointerPosition(pl.x, pl.y);
            break;
        }

        case 'setPressed': {
            const pl = payload as { isPressed: boolean };

            pressed = pl.isPressed;
            world?.setPressed(pl.isPressed);
            break;
        }

        case 'setPointerRadiusMul': {
            const pl = payload as { value: number };

            pointerRadius = pl.value;
            world?.setPointerRadiusMul(pl.value);
            break;
        }

        case 'prewarmAllRoutes': {
            world?.prewarmAllRoutes();
            break;
        }

        case 'prefetchHomeRoute': {
            world?.prefetchHomeRoute();
            break;
        }

        case 'suspend': {
            world?.suspend();
            break;
        }

        case 'resume': {
            world?.resume();
            break;
        }

        case 'prefetchProjectsRoute': {
            world?.prefetchProjectsRoute();
            break;
        }

        case 'applyRouteState': {
            const pl = payload as Pick<GridRouteState, 'isProjectsPage'>;

            route = { isProjectsPage: pl.isProjectsPage };
            world?.applyRouteState({
                isProjectsPage: pl.isProjectsPage,
                videoUrls: [],
            });
            break;
        }

        case 'setPageVisible': {
            pageVisible = payload === true;
            world?.setPageVisible(pageVisible);
            break;
        }

        case 'prevSlide': {
            world?.prevSlide();
            break;
        }

        case 'nextSlide': {
            world?.nextSlide();
            break;
        }

        case 'videoFrame': {
            const pl = payload as { index: number; frame: VideoFrame };

            if (!world) {
                pl.frame.close();
                break;
            }

            world.pushVideoFrame(pl.index, pl.frame);
            break;
        }

        case 'videoMetadata': {
            const pl = payload as { index: number; width: number; height: number };

            world?.setVideoSlotDimensions(pl.index, pl.width, pl.height);
            break;
        }

        case 'debugLoseDevice': {
            if (process.env.NODE_ENV !== 'development') break;

            world?.debugLoseDevice();
            break;
        }

        case 'dispose': {
            gaveUp = true;
            world?.dispose();
            world = undefined;
            break;
        }

        default:
            break;
    }
};

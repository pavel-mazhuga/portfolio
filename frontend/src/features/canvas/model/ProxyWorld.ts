import Stats, { type StatsData } from 'stats-gl';
// eslint-disable-next-line fsd/layer-import-restrictions
import { projects } from '@/app/data/projects';
import { resolveProjectVideoUrlFromSources } from '../utils/resolve-project-video-url';
import { probeWebGpu, recoveryAction } from './gpu-session';
import { GridVideoBridge } from './grid-video-bridge';
import { canUseVideoFrameTexturePipeline } from './hexagonal-grid/video/video-frame-pipeline';
import type { GridRouteState, IWorld } from './types';
import type { World } from './World';

export type ProxyWorldInitParams = {
    canvas: HTMLCanvasElement;
    dpr: number;
    width: number;
    height: number;
    isDebug: boolean;
    useCoarsePointer: boolean;
    pageVisible: boolean;
};

export class ProxyWorld implements IWorld {
    private worker?: Worker;
    private world?: World;
    private bridge?: GridVideoBridge;
    private canvasEl: HTMLCanvasElement;
    private readonly initParams: ProxyWorldInitParams;
    private workerStats?: Stats;
    private workerStatsRaf = 0;
    private pageVisible: boolean;
    private size: [number, number, number];
    private pointer?: { x: number; y: number };
    private pressed = false;
    private pointerRadius = 1;
    private lastRoute?: GridRouteState;
    private mainAttempts = 0;
    private mainRecovering = false;
    private mainGaveUp = false;
    private spawn = 0;

    constructor(
        params: ProxyWorldInitParams,
        forceMainThread: boolean,
        private readonly onReady?: () => void,
    ) {
        this.initParams = params;
        this.canvasEl = params.canvas;
        this.pageVisible = params.pageVisible;
        this.size = [params.width, params.height, params.dpr];

        const supportsOffscreen = 'OffscreenCanvas' in window && 'createImageBitmap' in window;
        const useWorker = !forceMainThread && supportsOffscreen && canUseVideoFrameTexturePipeline();

        if (useWorker) {
            this.worker = new Worker(new URL('./canvas.worker.ts', import.meta.url), { type: 'module' });
            const offscreen = params.canvas.transferControlToOffscreen();
            const testOffscreen = document.createElement('canvas').transferControlToOffscreen();
            const { canvas: _omit, ...rest } = params;

            this.worker.postMessage(
                {
                    message: 'init',
                    payload: {
                        ...rest,
                        isWorker: true,
                        canvas: offscreen,
                        testCanvas: testOffscreen,
                    },
                },
                [offscreen, testOffscreen],
            );

            this.worker.addEventListener('message', this.#onWorkerMessage);

            if (process.env.NODE_ENV === 'development') {
                this.#startWorkerStatsOverlay();
            }
        } else {
            this.#spawnMain(this.canvasEl);
        }

        if (process.env.NODE_ENV === 'development') {
            (globalThis as { __loseCanvasDevice?: () => void }).__loseCanvasDevice = () => {
                if (this.worker) this.worker.postMessage({ message: 'debugLoseDevice' });
                else this.world?.debugLoseDevice();
            };
        }
    }

    #onWorkerMessage = (ev: MessageEvent<{ message: string; payload?: unknown }>) => {
        const { message, payload } = ev.data ?? {};

        switch (message) {
            case 'ready': {
                if (this.worker && !this.bridge) {
                    this.bridge = new GridVideoBridge(this.worker, projects.length);
                }

                this.onReady?.();
                break;
            }

            case 'webgpu-error': {
                this.#teardownWorkerOnly();
                const prev = this.canvasEl;
                const newCanvas = document.createElement('canvas');

                newCanvas.className = prev.className;
                prev.insertAdjacentElement('afterend', newCanvas);
                prev.remove();
                this.canvasEl = newCanvas;
                this.mainAttempts = 0;
                this.mainGaveUp = false;
                this.#spawnMain(newCanvas);
                break;
            }

            case 'hexVideoPlayback': {
                const pl = payload as { action?: string; index?: number };

                if (pl.action === 'playOnly' && typeof pl.index === 'number') {
                    this.bridge?.playOnly(pl.index);
                }

                if (pl.action === 'ensurePlaying' && typeof pl.index === 'number') {
                    this.bridge?.ensurePlaying(pl.index);
                }

                if (pl.action === 'pauseAll') {
                    this.bridge?.pauseAll();
                }

                break;
            }

            case 'stats': {
                this.workerStats?.setData(ev.data.payload as StatsData);
                break;
            }

            case 'world-boot': {
                if (process.env.NODE_ENV === 'development') {
                    document.dispatchEvent(new Event('canvas-world-boot'));
                }

                break;
            }

            default:
                break;
        }
    };

    #startWorkerStatsOverlay() {
        this.workerStats = new Stats({
            trackGPU: true,
            trackCPT: true,
        });
        this.workerStats.domElement.classList.add('stats-gl');
        document.body.appendChild(this.workerStats.dom);

        const tick = () => {
            this.workerStats?.update();
            this.workerStatsRaf = requestAnimationFrame(tick);
        };

        this.workerStatsRaf = requestAnimationFrame(tick);
    }

    #stopWorkerStatsOverlay() {
        if (this.workerStatsRaf !== 0) {
            cancelAnimationFrame(this.workerStatsRaf);
            this.workerStatsRaf = 0;
        }

        this.workerStats?.dispose();
        this.workerStats = undefined;
    }

    #teardownWorkerOnly() {
        if (process.env.NODE_ENV === 'development') {
            this.#stopWorkerStatsOverlay();
        }

        if (this.worker) {
            this.worker.removeEventListener('message', this.#onWorkerMessage);
            this.worker.postMessage({ message: 'dispose' });
            this.worker.terminate();
            this.worker = undefined;
        }

        this.bridge?.dispose();
        this.bridge = undefined;
    }

    onResize(params: [width: number, height: number, dpr: number]) {
        this.size = params;

        if (this.worker) {
            this.worker.postMessage({ message: 'resize', payload: params });
        } else {
            this.world?.onResize(params);
        }
    }

    setPointerPosition(x: number, y: number) {
        this.pointer = { x, y };

        if (this.worker) {
            this.worker.postMessage({ message: 'setPointerPosition', payload: { x, y } });
        } else {
            this.world?.setPointerPosition(x, y);
        }
    }

    setPressed(isPressed: boolean) {
        this.pressed = isPressed;

        if (this.worker) {
            this.worker.postMessage({ message: 'setPressed', payload: { isPressed } });
        } else {
            this.world?.setPressed(isPressed);
        }
    }

    setPointerRadiusMul(value: number) {
        this.pointerRadius = value;

        if (this.worker) {
            this.worker.postMessage({ message: 'setPointerRadiusMul', payload: { value } });
        } else {
            this.world?.setPointerRadiusMul(value);
        }
    }

    prewarmAllRoutes() {
        if (this.worker) {
            this.worker.postMessage({ message: 'prewarmAllRoutes' });
        } else {
            this.world?.prewarmAllRoutes();
        }
    }

    prefetchProjectsRoute() {
        const urls = this.#resolveProjectVideoUrls({ isProjectsPage: true, videoUrls: [] });

        this.bridge?.syncVideoUrls(urls);

        if (this.worker) {
            this.worker.postMessage({ message: 'prefetchProjectsRoute' });
        } else {
            this.world?.prefetchProjectsRoute();
        }
    }

    prefetchHomeRoute() {
        if (this.worker) {
            this.worker.postMessage({ message: 'prefetchHomeRoute' });
        } else {
            this.world?.prefetchHomeRoute();
        }
    }

    setPageVisible(visible: boolean) {
        this.pageVisible = visible;

        if (this.worker) {
            this.worker.postMessage({ message: 'setPageVisible', payload: visible });
        } else {
            this.world?.setPageVisible(visible);
        }
    }

    suspend() {
        if (this.worker) {
            this.worker.postMessage({ message: 'suspend' });
        } else {
            this.world?.suspend();
        }
    }

    resume() {
        if (this.worker) {
            this.worker.postMessage({ message: 'resume' });
        } else {
            this.world?.resume();
        }
    }

    applyRouteState(state: GridRouteState) {
        this.lastRoute = state;
        const videoUrls = this.#resolveProjectVideoUrls(state);

        if (state.isProjectsPage && videoUrls.length > 0) {
            this.bridge?.syncVideoUrls(videoUrls);
        }

        if (this.worker) {
            this.worker.postMessage({
                message: 'applyRouteState',
                payload: { isProjectsPage: state.isProjectsPage },
            });
        } else {
            this.world?.applyRouteState(state);
        }
    }

    #resolveProjectVideoUrls(state: GridRouteState): string[] {
        if (!state.isProjectsPage) {
            return [];
        }

        if (state.videoUrls.length > 0) {
            return state.videoUrls;
        }

        return projects.map((project) => resolveProjectVideoUrlFromSources(project.video));
    }

    prevSlide() {
        if (this.worker) {
            this.worker.postMessage({ message: 'prevSlide' });
        } else {
            this.world?.prevSlide();
        }
    }

    nextSlide() {
        if (this.worker) {
            this.worker.postMessage({ message: 'nextSlide' });
        } else {
            this.world?.nextSlide();
        }
    }

    dispose() {
        if (process.env.NODE_ENV === 'development') {
            (globalThis as { __loseCanvasDevice?: () => void }).__loseCanvasDevice = undefined;
        }

        this.#teardownWorkerOnly();
        this.world?.dispose();
        this.world = undefined;
    }

    #spawnMain(canvas: HTMLCanvasElement) {
        const spawn = ++this.spawn;

        void import('./World').then(({ World: WorldCtor }) => {
            if (spawn !== this.spawn) return;

            this.world = new WorldCtor({
                ...this.initParams,
                canvas,
                width: this.size[0],
                height: this.size[1],
                dpr: this.size[2],
                isWorker: false,
                pageVisible: this.pageVisible,
                onDeviceLost: () => {
                    this.#recoverMain();
                },
                onStable: () => {
                    this.mainAttempts = 0;
                },
                onInitialized: () => {
                    if (spawn !== this.spawn) return;

                    const world = this.world;

                    if (!world) return;

                    if (this.pointer) world.setPointerPosition(this.pointer.x, this.pointer.y);

                    world.setPressed(this.pressed);
                    world.setPointerRadiusMul(this.pointerRadius);
                    world.setPageVisible(this.pageVisible);

                    if (this.lastRoute) world.applyRouteState(this.lastRoute);

                    this.onReady?.();
                },
            });
        });
    }

    #recoverMain() {
        if (this.worker || this.mainRecovering || this.mainGaveUp) return;

        this.mainRecovering = true;
        const canvas = this.canvasEl;

        this.world?.dispose();
        this.world = undefined;

        void probeWebGpu().then((adapterOk) => {
            const action = recoveryAction(this.mainAttempts, adapterOk);

            this.mainRecovering = false;

            if (action === 'fallback') {
                this.mainGaveUp = true;

                return;
            }

            this.mainAttempts += 1;
            this.#spawnMain(canvas);
        });
    }
}

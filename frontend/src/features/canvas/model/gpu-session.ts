// ponytail: 3 recreates, counter resets only after GPU_STABLE_FRAMES. A loss during init never resets it.
export const MAX_GPU_RECOVERIES = 3;
export const GPU_STABLE_FRAMES = 60;

export function canRenderFrame(state: {
    visible: boolean;
    suspended: boolean;
    lost: boolean;
    width: number;
    height: number;
}): boolean {
    return state.visible && !state.suspended && !state.lost && state.width >= 1 && state.height >= 1;
}

export function shouldRecoverFromDeviceLoss(reason: string | null | undefined, destroyRequested: boolean): boolean {
    if (reason === 'destroyed') return destroyRequested;

    return true;
}

export function recoveryAction(attempts: number, adapterAvailable: boolean): 'recreate' | 'fallback' {
    if (!adapterAvailable || attempts >= MAX_GPU_RECOVERIES) return 'fallback';

    return 'recreate';
}

export function isDeadSurfaceError(message: string): boolean {
    return (
        message.includes('colorAttachments') ||
        message.includes('Instance reference') ||
        (message.includes('Invalid Texture') && message.includes('CreateView'))
    );
}

export async function probeWebGpu(): Promise<boolean> {
    try {
        const adapter = await navigator.gpu?.requestAdapter();

        return adapter != null;
    } catch {
        return false;
    }
}

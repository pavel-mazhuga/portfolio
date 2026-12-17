import { describe, expect, test } from 'vitest';
import {
    canRenderFrame,
    isDeadSurfaceError,
    MAX_GPU_RECOVERIES,
    recoveryAction,
    shouldRecoverFromDeviceLoss,
} from './gpu-session';

const live = { visible: true, suspended: false, lost: false, width: 800, height: 600 };

describe('gpu session', () => {
    test('skips hidden, suspended, lost, and zero-size frames', () => {
        expect(canRenderFrame(live)).toBe(true);
        expect(canRenderFrame({ ...live, visible: false })).toBe(false);
        expect(canRenderFrame({ ...live, suspended: true })).toBe(false);
        expect(canRenderFrame({ ...live, lost: true })).toBe(false);
        expect(canRenderFrame({ ...live, width: 0, height: 600 })).toBe(false);
        expect(canRenderFrame({ ...live, width: 800, height: 0 })).toBe(false);
    });

    test('ignores dispose destroy() unless the dev hook asked for it', () => {
        expect(shouldRecoverFromDeviceLoss('unknown', false)).toBe(true);
        expect(shouldRecoverFromDeviceLoss(null, false)).toBe(true);
        expect(shouldRecoverFromDeviceLoss('destroyed', false)).toBe(false);
        expect(shouldRecoverFromDeviceLoss('destroyed', true)).toBe(true);
    });

    test('stops recreating after the cap or when WebGPU is gone', () => {
        expect(recoveryAction(0, true)).toBe('recreate');
        expect(recoveryAction(MAX_GPU_RECOVERIES - 1, true)).toBe('recreate');
        expect(recoveryAction(MAX_GPU_RECOVERIES, true)).toBe('fallback');
        expect(recoveryAction(0, false)).toBe('fallback');
    });

    test('treats the pre-loss swapchain errors as a dead surface', () => {
        expect(
            isDeadSurfaceError(
                '[Invalid Texture] is invalid due to a previous error. While calling [Invalid Texture].CreateView',
            ),
        ).toBe(true);
        expect(isDeadSurfaceError('While validating colorAttachments[0]')).toBe(true);
        expect(isDeadSurfaceError('A valid external Instance reference no longer exists.')).toBe(true);
        expect(isDeadSurfaceError('shader compilation failed')).toBe(false);
    });
});

import { describe, expect, it } from 'vitest';
import { cornerRadius, lensPull, mapMedia } from './geometry';

describe('lensPull', () => {
    it('bends most at the rim and not at all past the bezel', () => {
        expect(lensPull(0)).toBeCloseTo(1, 2);
        expect(lensPull(1)).toBe(0);
        expect(lensPull(2)).toBe(0);
    });

    it('falls off monotonically across the bezel', () => {
        const samples = Array.from({ length: 33 }, (_, i) => lensPull(i / 32));

        samples.slice(1).forEach((value, i) => expect(value).toBeLessThanOrEqual(samples[i]));
    });
});

describe('mapMedia', () => {
    it('stretches a fill backdrop over its box', () => {
        const map = mapMedia({ width: 400, height: 200 }, { width: 800, height: 400 }, 'fill');

        expect(map.scale).toEqual([1 / 400, 1 / 200]);
        expect(map.offset).toEqual([0, 0]);
        expect(map.texelsPerPx).toBe(2);
    });

    it('crops a cover backdrop around its centre', () => {
        const map = mapMedia({ width: 400, height: 400 }, { width: 800, height: 400 }, 'cover');
        const u = (x: number) => x * map.scale[0] + map.offset[0];

        expect(u(0)).toBeCloseTo(0.25);
        expect(u(400)).toBeCloseTo(0.75);
        expect(map.texelsPerPx).toBe(1);
    });
});

describe('cornerRadius', () => {
    it('clamps pills and resolves percentages', () => {
        expect(cornerRadius('999px', 120, 40)).toBe(20);
        expect(cornerRadius('50%', 100, 100)).toBe(50);
        expect(cornerRadius('12px', 100, 100)).toBe(12);
    });
});

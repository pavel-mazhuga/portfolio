export type Size = { width: number; height: number };

export type UvMap = { scale: [number, number]; offset: [number, number]; texelsPerPx: number };

export function mapMedia(box: Size, media: Size, fit: string): UvMap {
    if (fit !== 'cover' && fit !== 'contain') {
        return {
            scale: [1 / box.width, 1 / box.height],
            offset: [0, 0],
            texelsPerPx: media.width / box.width,
        };
    }

    const fitScale = (fit === 'cover' ? Math.max : Math.min)(box.width / media.width, box.height / media.height);
    const width = media.width * fitScale;
    const height = media.height * fitScale;

    return {
        scale: [1 / width, 1 / height],
        offset: [(width - box.width) / 2 / width, (height - box.height) / 2 / height],
        texelsPerPx: 1 / fitScale,
    };
}

export function cornerRadius(value: string, width: number, height: number) {
    const half = Math.min(width, height) / 2;
    const radius = value.endsWith('%') ? (parseFloat(value) / 100) * Math.min(width, height) : parseFloat(value);

    return Math.min(Number.isFinite(radius) ? radius : 0, half);
}

export function lensPull(depth: number, ior = 1.5) {
    const u = 1 - Math.min(Math.max(depth, 0), 1);

    if (u === 0) {
        return 0;
    }

    const slope = u ** 3 / Math.max(1 - u ** 4, 1e-4) ** 0.75;
    const theta = Math.atan(slope);
    const rim = Math.PI / 2 - Math.asin(1 / ior);

    return Math.tan(theta - Math.asin(Math.sin(theta) / ior)) / Math.tan(rim);
}

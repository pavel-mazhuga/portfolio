import * as T from 'three/webgpu';
import { art } from './art';

const poses = 16;

export const columns = 1024;

function pattern(r: number, t: number, rear: boolean) {
    const cell = Math.sin(Math.PI * 12 * t);
    const band = r + 0.042 * cell ** 2 + 0.046 * Math.sin(17 * t);
    const spots = Math.exp(-(((r - 0.88 + 0.018 * Math.cos(t * 20)) / 0.04) ** 2) - 3 * (1 - cell ** 2));
    const flare = Math.exp(-(((band - 0.735) / 0.072) ** 2));
    const silk = Math.sin(74 * t + r * 7) * 0.1 + Math.cos(r * 28 + 14 * t) * 0.08;

    const interior = (0.54 + silk - 0.24 * cell ** 2) * (rear ? 0.87 : 1);

    return 0.06 + spots * 1.04 + flare * 0.33 + (band < 0.8 ? interior : 0);
}

function onCell(r: number, t: number, x: number, y: number) {
    return Math.abs(r - 0.51) < 0.001 && r === x && t > y && t > 0.25 && t < 0.75;
}
function onVein(r: number, t: number, x: number, y: number, line: number) {
    return t === y && (r < x || t === 1) && Math.abs(t * 12 - line) < 0.001 && (line % 3 === 0 || r >= 0.509);
}
function edgeWeight(vertex: number, s: number, e: number, f: number) {
    return (s === vertex ? 1 - f : 0) + (e === vertex ? f : 0);
}
function bodySample(uv: number, z: number, thin: boolean) {
    if (uv === 0 || (z < -0.03 && uv < 0.83)) return false;

    return thin ? uv >= 0.96 : T.MathUtils.seededRandom() >= 0.39;
}
function inside(u: number, v: number) {
    return u >= 0 && v >= 0 && u + v < 1;
}

export function sample(model: T.Group, compact: boolean) {
    const marks: number[] = [];
    const streams: number[] = [];
    let sources = 0;
    const frames = Array.from({ length: poses }, () => [] as number[]);
    const random = () => T.MathUtils.seededRandom();

    T.MathUtils.seededRandom(317);
    const a = new T.Vector3(),
        b = a.clone(),
        c = a.clone(),
        n = a.clone(),
        p = a.clone();
    const step = art.spacing * (compact ? 1.36 : 1);

    model.traverse((mesh) => {
        if (!(mesh instanceof T.Mesh)) return;

        const geo: T.BufferGeometry = mesh.geometry;
        const { position, uv, color } = geo.attributes;
        const targets = geo.morphAttributes.position!;
        const index = geo.index!;
        const rear = mesh.name.startsWith('Hind');

        function mark(
            i: number,
            j: number,
            k: number,
            u: number,
            v: number,
            size: number,
            light: number,
            span: number,
        ) {
            const x = position.getX(i) * (1 - u - v) + position.getX(j) * u + position.getX(k) * v;
            const y = position.getY(i) * (1 - u - v) + position.getY(j) * u + position.getY(k) * v;
            const column = Math.round(x / step);
            const phase = Math.sin(column * 43.753) * 372.71;
            const rate = art.rain.speed * (1 + 0.34 * Math.sin(column * 91.13 + 1.5));

            if (span < 0) streams.push(y - 0.58, art.rain.bodySpeed);
            else streams.push(y + (phase - Math.floor(phase)) * art.rain.period, rate);

            marks.push(size, light * (0.68 + random() * 0.62), span, random());
            targets.forEach((shape, f) => {
                a.fromBufferAttribute(position, i).add(p.fromBufferAttribute(shape, i));
                b.fromBufferAttribute(position, j).add(p.fromBufferAttribute(shape, j)).sub(a);
                c.fromBufferAttribute(position, k).add(p.fromBufferAttribute(shape, k)).sub(a);
                a.addScaledVector(b, u).addScaledVector(c, v);
                n.crossVectors(b, c).normalize();
                frames[f].push(a.x, a.y, a.z, n.x * Math.sign(n.z));
            });
        }

        if (mesh.name === 'Imago') {
            sources = marks.length / 4;

            body();

            return;
        }

        function body() {
            for (let i = 0; i < position.count; i++) {
                const thin = Math.abs(position.getX(i)) > 0.17;

                if (!bodySample(uv.getY(i), position.getZ(i), thin)) continue;

                mark(
                    i,
                    i,
                    i,
                    0,
                    0,
                    thin ? 0.04 : 0.037,
                    thin ? 1.43 : 0.75 + 0.13 * Math.cos(position.getY(i) * 52),
                    -1,
                );
            }
        }

        for (let l = 0; l < index.count; l += 3) {
            const i = index.getX(l),
                j = index.getX(l + 1),
                k = index.getX(l + 2);

            fill(i, j, k);
            edge(i, j, k, i, j);
            edge(i, j, k, j, k);
            edge(i, j, k, k, i);
        }

        function fill(i: number, j: number, k: number) {
            const x = position.getX(i),
                y = position.getY(i);
            const dx = position.getX(j) - x,
                dy = position.getY(j) - y;
            const ex = position.getX(k) - x,
                ey = position.getY(k) - y;
            const det = dx * ey - dy * ex;

            if (Math.abs(det) < 1e-8) return;

            const minX = Math.ceil((x + Math.min(0, dx, ex)) / step),
                maxX = (x + Math.max(0, dx, ex)) / step;
            const minY = Math.ceil((y + Math.min(0, dy, ey)) / step),
                maxY = (y + Math.max(0, dy, ey)) / step;

            for (let row = minY; row <= maxY; row++) {
                for (let col = minX; col <= maxX; col++) {
                    const h = col * step - x,
                        w = row * step - y;
                    const u = (h * ey - w * ex) / det,
                        v = (w * dx - h * dy) / det;

                    if (!inside(u, v)) continue;

                    const r = uv.getX(i) * (1 - u - v) + uv.getX(j) * u + uv.getX(k) * v;
                    const t = 1 - uv.getY(i) * (1 - u - v) - uv.getY(j) * u - uv.getY(k) * v;
                    const pigment = color.getY(i) * (1 - u - v) + color.getY(j) * u + color.getY(k) * v;
                    const light = pattern(r, t, rear) + pigment * 0.41;

                    if (random() < 0.32 - light * 0.43) continue;

                    mark(i, j, k, u, v, step * (0.75 + random() * 0.36), light, r);
                }
            }
        }
        function edge(i: number, j: number, k: number, s: number, e: number) {
            const r = uv.getX(s),
                t = uv.getY(s);
            const rim = r === 1 && uv.getX(e) === 1;
            const cell = onCell(r, t, uv.getX(e), uv.getY(e));
            const overlap = rear ? t > 0.78 : t < 0.27;
            const line = Math.round(t * 12);
            const vein = onVein(r, t, uv.getX(e), uv.getY(e), line);

            if (!rim && !vein && !cell) return;

            lineMarks(i, j, k, s, e, rim, r, line, overlap);
        }
        function lineMarks(
            i: number,
            j: number,
            k: number,
            s: number,
            e: number,
            rim: boolean,
            r: number,
            line: number,
            overlap: boolean,
        ) {
            const strength = rim ? 1.13 : 0.88 + 0.21 * Math.cos(9 * r + line);
            const count = Math.ceil(
                Math.hypot(position.getX(s) - position.getX(e), position.getY(s) - position.getY(e)) /
                    (art.veinSpacing * (compact ? 1.45 : 1)),
            );

            for (let q = 0; q < count; q++)
                mark(
                    i,
                    j,
                    k,
                    edgeWeight(j, s, e, q / count),
                    edgeWeight(k, s, e, q / count),
                    step * 0.61,
                    strength * (overlap ? 0.68 : 1),
                    r,
                );
        }
    });
    const count = marks.length / 4;
    const rows = Math.ceil(count / columns);
    const data = new Float32Array(columns * rows * poses * 4);

    frames.forEach((frame, i) => data.set(frame, i * columns * rows * 4));
    const map = new T.DataTexture(data, columns, rows * poses, T.RGBAFormat, T.FloatType);

    map.needsUpdate = true;

    return { map, rows, count, sources, streams: new Float32Array(streams), marks: new Float32Array(marks), data };
}

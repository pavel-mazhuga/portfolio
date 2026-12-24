import {
    attribute,
    Fn,
    hash,
    If,
    instancedArray,
    instanceIndex,
    length,
    min,
    mx_noise_vec3,
    uint,
    vec3,
    vec4,
} from 'three/tsl';
import * as T from 'three/webgpu';
import { art } from './art';
import type { flight } from './flight';

type Flight = ReturnType<typeof flight>;

function curl(p: T.Node<'vec3'>) {
    function difference(x: number, y: number, z: number) {
        const d = vec3(x, y, z);

        return mx_noise_vec3(p.add(d)).sub(mx_noise_vec3(p.sub(d)));
    }
    const a = difference(0.06, 0, 0),
        b = difference(0, 0.06, 0),
        c = difference(0, 0, 0.06);

    return vec3(b.z.sub(c.y), c.x.sub(a.z), a.y.sub(b.x)).mul(art.turbulence / 0.12);
}

export function plume(renderer: T.WebGPURenderer, flight: Flight, count: number, sources: number) {
    if (!('isWebGPUBackend' in renderer.backend)) return fallback(flight, Math.floor(count * 0.45), sources);

    const states = instancedArray(count, 'vec4'),
        velocity = instancedArray(count, 'vec4'),
        previous = instancedArray(count, 'vec4');
    const { clock, delta } = flight;
    const kernel = Fn(() => {
        const id = instanceIndex;
        const state = states.element(id),
            speed = velocity.element(id),
            last = previous.element(id);
        const source = uint(min(hash(id.add(73)).mul(sources), sources - 1));
        const origin = flight.point(source).xyz.toVar('origin');
        const movement = origin.sub(last.xyz).div(delta.max(0.001)).toVar('movement');
        const chance = hash(id.add(uint(clock.mul(10000))));

        If(state.w.lessThanEqual(0), () => {
            If(last.w.greaterThan(0).and(chance.lessThan(length(movement).mul(delta).mul(0.46))), () => {
                state.assign(vec4(origin, 1));
                const spread = vec3(hash(id), hash(id.add(42)), hash(id.add(201))).sub(0.5);

                speed.assign(
                    vec4(movement.mul(0.23).add(spread).add(origin.mul(0.31)), hash(id.add(26)).mul(0.95).add(0.62)),
                );
            });
        }).Else(() => {
            const wind = curl(state.xyz.mul(2.4).add(vec3(0, clock.mul(0.37), 0)));

            speed.xyz.addAssign(wind.sub(speed.xyz.mul(art.drag)).mul(delta));
            state.xyz.addAssign(speed.xyz.mul(delta));
            state.w.assign(state.w.sub(delta.div(speed.w)).max(0));
        });
        last.assign(vec4(origin, 1));
    })().compute(count);

    return {
        mesh: flight.trail(count, states.toAttribute()),
        update: () => renderer.compute(kernel),
        dispose: () => kernel.dispose(),
    };
}

function fallback(flight: Flight, count: number, sources: number) {
    const place = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const mesh = flight.trail(count, attribute('trailState', 'vec4'));

    mesh.geometry.setAttribute('trailState', place);
    const pool = Array.from({ length: count }, () => ({
        id: Math.floor(Math.random() * sources),
        last: new T.Vector3(),
        v: new T.Vector3(),
        p: new T.Vector3(),
        life: 0,
        duration: 0.65 + Math.random(),
    }));
    const current = new T.Vector3(),
        velocity = new T.Vector3();

    function update() {
        const dt = flight.delta.value;

        pool.forEach((s, i) => {
            flight.cpuPoint(s.id, current);
            velocity.subVectors(current, s.last).divideScalar(Math.max(0.001, dt));

            if (s.life <= 0) {
                if (s.last.lengthSq() && Math.random() < velocity.length() * dt * 0.43) {
                    s.life = 1;
                    s.p.copy(current);
                    s.v.copy(velocity).multiplyScalar(0.18).addScaledVector(current, 0.27);
                }
            } else {
                s.life = Math.max(0, s.life - dt / s.duration);
                s.v.multiplyScalar(Math.exp(-art.drag * dt));
                s.v.x += Math.sin(s.p.y * 6 + flight.clock.value) * dt * art.turbulence;
                s.v.y += Math.cos(s.p.x * 6) * dt * art.turbulence;
                s.p.addScaledVector(s.v, dt);
            }

            s.last.copy(current);
            place.setXYZW(i, s.p.x, s.p.y, s.p.z, s.life);
        });
        place.needsUpdate = true;
    }

    return { mesh, update, dispose: () => mesh.geometry.deleteAttribute('trailState') };
}

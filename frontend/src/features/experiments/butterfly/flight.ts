import {
    attribute,
    cameraPosition,
    cos,
    dot,
    float,
    fract,
    instanceIndex,
    int,
    ivec2,
    mix,
    normalize,
    positionGeometry,
    sin,
    smoothstep,
    texture,
    textureLoad,
    uniform,
    uv,
    varying,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';
import * as T from 'three/webgpu';
import { art } from './art';
import { columns, type sample } from './surface';

export function flight(surface: ReturnType<typeof sample>, atlas: T.Texture) {
    const clock = uniform(0),
        delta = uniform(0),
        beat = uniform(0);
    const weights = Array.from({ length: 5 }, () => uniform(new T.Vector2()));
    const palette = art.palette.map((hex) => vec3(...new T.Color(hex).toArray()));

    function setPose(action: T.AnimationAction, influences: number[], time: number, dt: number) {
        clock.value = time;
        delta.value = dt;
        const frame = (action.time / action.getClip().duration) * influences.length;

        beat.value = Math.abs(Math.sin((frame * Math.PI) / 8));
        weights.forEach((slot, i) => {
            const pose = (Math.floor(frame) + i + 15) % 16;

            slot.value.set(pose * surface.rows, influences[pose]);
        });
    }
    function point(id: T.Node<'uint'>) {
        const x = id.mod(columns),
            y = id.div(columns);
        const samples = weights.map((w) => textureLoad(surface.map, ivec2(int(x), int(y).add(int(w.x)))).mul(w.y));

        return samples.reduce((a, b) => a.add(b));
    }
    function cpuPoint(id: number, out: T.Vector3) {
        out.setScalar(0);

        for (const slot of weights) {
            const offset = (slot.value.x * columns + id) * 4;

            out.x += surface.data[offset] * slot.value.y;
            out.y += surface.data[offset + 1] * slot.value.y;
            out.z += surface.data[offset + 2] * slot.value.y;
        }
    }
    function glyph(seed: T.Node<'float'>, energy: T.Node<'float'>, sweep: T.Node<'float'> = float(0)) {
        const change = clock.mul(seed.mul(1.37).add(0.21)).add(seed.mul(57)).floor();
        const code = fract(seed.mul(8.13).add(change.mul(0.381966)).add(sweep.floor().mul(0.717)))
            .mul(64)
            .floor();
        const cell = varying(vec2(code.mod(8), code.div(8).floor()));
        const mask = texture(atlas, uv().add(cell).mul(0.125)).a;
        const e = varying(energy.mul(art.exposure));
        const low = mix(palette[0], palette[1], smoothstep(0, 0.35, e));
        const green = mix(low, palette[2], smoothstep(0.35, 0.91, e));
        const high = mix(green, palette[3], smoothstep(0.91, 1.22, e));
        const ink = mix(high, palette[4], smoothstep(1.22, 1.75, e));

        return vec4(ink.mul(mask).mul(e.min(1.7)), 1);
    }
    function batch(count: number) {
        const geo = new T.InstancedBufferGeometry();
        const plane = new T.PlaneGeometry();

        geo.setIndex(plane.index);

        for (const [name, attr] of Object.entries(plane.attributes)) geo.setAttribute(name, attr);

        geo.instanceCount = count;
        const material = new T.MeshBasicNodeMaterial({
            transparent: true,
            blending: T.AdditiveBlending,
            depthWrite: false,
            side: T.DoubleSide,
        });

        material.forceSinglePass = true;
        const mesh = new T.Mesh(geo, material);

        mesh.frustumCulled = false;

        return mesh;
    }
    const butterfly = batch(surface.count);

    butterfly.geometry.setAttribute('mark', new T.InstancedBufferAttribute(surface.marks, 4));
    butterfly.geometry.setAttribute('stream', new T.InstancedBufferAttribute(surface.streams, 2));
    const stream = attribute<'vec2'>('stream', 'vec2');
    const sweep = clock.mul(stream.y).add(stream.x).add(0.08).div(art.rain.period);
    const behind = sweep.fract().mul(art.rain.period).toVar('behind');
    const head = float(1).sub(smoothstep(0, 0.104, behind.sub(0.095).abs()));
    const wake = smoothstep(0, 0.1, behind).mul(float(1).sub(smoothstep(0.12, art.rain.tail, behind)));
    const mark = attribute<'vec4'>('mark', 'vec4'),
        center = point(instanceIndex).toVar('center');
    const seed = mark.w,
        span = mark.z.max(0);
    const tilt = center.w.clamp(-0.97, 0.97);
    const facing = float(1).sub(tilt.mul(tilt)).sqrt();
    const axis = vec3(facing.mul(0.62).add(0.38), 0, tilt.negate().mul(0.68));

    butterfly.material.positionNode = center.xyz
        .add(axis.mul(positionGeometry.x.mul(mark.x)))
        .add(vec3(0, positionGeometry.y.mul(mark.x), 0));
    const wave = sin(clock.mul(2.7).sub(span.mul(8)).add(center.y.mul(2))).mul(0.14);
    const pulse = cos(span.mul(4.5).sub(clock.mul(2.73)))
        .max(0)
        .pow(9)
        .mul(0.39);
    const shimmer = sin(clock.mul(seed.mul(5).add(2)).add(seed.mul(357))).mul(0.095);
    const light = wave.add(shimmer).add(pulse).add(beat.mul(span).mul(0.13)).add(0.97);
    const view = normalize(cameraPosition.sub(center.xyz));
    const incidence = dot(view, vec3(tilt, 0, facing)).abs();
    const depth = center.z.mul(0.048).add(0.98);

    const base = light.mul(mark.y).mul(depth).mul(incidence.mul(0.32).add(0.68));
    const flow = head.mul(0.93).add(wake.mul(0.74)).mul(art.rain.gain);
    const amplitude = mark.z.lessThan(0).select(0.42, mark.y.mul(0.77).add(0.45).min(1));

    butterfly.material.fragmentNode = glyph(seed, base.mul(0.81).add(flow.mul(amplitude)), sweep);

    function trail(count: number, state: T.Node<'vec4'>) {
        const mesh = batch(count);
        const id = float(instanceIndex);
        const random = fract(id.mul(0.61803));
        const angle = state.w.mul(random.sub(0.5)).mul(4);
        const x = positionGeometry.x,
            y = positionGeometry.y;
        const offset = vec2(x.mul(cos(angle)).sub(y.mul(sin(angle))), x.mul(sin(angle)).add(y.mul(cos(angle))));
        const size = random.mul(0.051).add(0.026).mul(state.w.sqrt());

        mesh.material.positionNode = state.xyz.add(vec3(offset.mul(size), 0));
        mesh.material.fragmentNode = glyph(random, state.w.sqrt().mul(random.mul(0.7).add(0.94)));

        return mesh;
    }

    return { butterfly, trail, point, cpuPoint, setPose, clock, delta };
}

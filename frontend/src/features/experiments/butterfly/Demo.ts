import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { pass } from 'three/tsl';
import * as T from 'three/webgpu';
import { art, atlas } from './art';
import { flight } from './flight';
import { plume } from './particles';
import { sample } from './surface';

function compactScreen() {
    return matchMedia('(pointer:coarse)').matches || innerWidth < 700 || navigator.hardwareConcurrency <= 4;
}

export default class Demo {
    private readonly controller = new AbortController();

    constructor(canvas: HTMLCanvasElement) {
        void mount(canvas, this.controller.signal);
    }

    destroy() {
        this.controller.abort();
    }
}

async function mount(canvas: HTMLCanvasElement, signal: AbortSignal) {
    const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/static/gltf/butterfly.glb');

    if (signal.aborted) return;

    const renderer = new T.WebGPURenderer({ canvas });

    await renderer.init();

    if (signal.aborted) {
        renderer.dispose();

        return;
    }

    const scene = new T.Scene(),
        camera = new T.PerspectiveCamera(art.fieldOfView, 1, 0.1, 60);
    const compact = compactScreen();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const mixer = new T.AnimationMixer(model.scene),
        action = mixer.clipAction(model.animations[0]).play();
    const wing = model.scene.getObjectByName('ForeL');

    if (!(wing instanceof T.Mesh)) throw new Error('Missing forewing');

    const influences = wing.morphTargetInfluences!;
    const surface = sample(model.scene, compact);
    const map = atlas(),
        motion = flight(surface, map);
    const swarm = plume(renderer, motion, compact ? art.mobileParticles : art.particles, surface.sources);
    const root = new T.Group();

    root.add(motion.butterfly, swarm.mesh);
    scene.add(root);
    const pipeline = new T.RenderPipeline(renderer);
    const base = pass(scene, camera),
        color = base.getTextureNode();
    const glow = bloom(color, art.bloom, art.radius, art.threshold);

    pipeline.outputNode = color.add(glow);
    const target = new T.Vector2(),
        cursor = new T.Vector2();
    let distance = 0,
        quality = 1;

    function resize() {
        const width = innerWidth,
            height = innerHeight;

        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        distance = Math.max(3 / camera.aspect, 1.88) / (art.fill * Math.tan((camera.fov * Math.PI) / 360));
        renderer.setPixelRatio(
            quality * Math.min(devicePixelRatio, compact ? 2 : 1.75, Math.sqrt(art.pixels / (width * height))),
        );
        renderer.setSize(width, height);
        glow.setResolutionScale((compact ? 0.32 : 0.5) * quality);
    }
    resize();
    window.addEventListener('resize', resize, { signal });
    window.addEventListener(
        'pointermove',
        (event) => {
            if (event.pointerType === 'mouse')
                target.set((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
        },
        { signal },
    );
    document.documentElement.addEventListener('pointerleave', () => target.setScalar(0), { signal });
    let last = 0,
        time = 0,
        frames = 0,
        total = 0,
        request = 0;

    function tick(now: number) {
        if (signal.aborted || document.hidden) return;

        const dt = last ? Math.min(0.06, (now - last) / 1000) : 0;

        last = now;

        advance(dt);
        adjustQuality(dt);

        if (!reduced.matches) request = requestAnimationFrame(tick);
    }
    function advance(dt: number) {
        if (!reduced.matches) {
            time += dt;
            cursor.lerp(target, 1 - Math.exp(-dt * art.damping));
        }

        mixer.setTime(reduced.matches ? 0 : time * art.speed);
        motion.setPose(action, influences, time, dt);

        swarm.mesh.visible = !reduced.matches;

        if (!reduced.matches) swarm.update();

        root.position.set(
            Math.sin(0.73 * time) * art.drift,
            Math.sin(0.94 * time) * art.drift,
            Math.cos(time * 0.7) * 0.15,
        );
        root.rotation.set(
            0.04 * Math.sin(time * 0.6),
            0.06 * Math.sin(time * 0.51),
            -0.09 + 0.07 * Math.cos(time * 0.42),
        );
        const lift = 0.5 - 0.5 * Math.cos(action.time * Math.PI - 0.36);

        camera.position
            .set(
                cursor.x * art.parallax + 0.11 * Math.cos(time * 0.47),
                -0.14 + cursor.y * art.parallax * 0.5 + 0.073 * Math.sin(time * 0.58),
                1,
            )
            .setLength(distance + (0.82 - Math.max(0, distance - 11) * 0.29) * lift);
        camera.position.z += 1.36 * lift;
        camera.lookAt(0, 0, 1.36 * lift);
        pipeline.render();
    }
    function adjustQuality(dt: number) {
        if (quality > 0.7 && ++frames > 30) {
            total += dt;

            if (frames === 120) {
                if (total > 2.1) {
                    quality *= 0.82;
                    resize();
                }

                frames = total = 0;
            }
        }
    }
    function resume() {
        cancelAnimationFrame(request);
        last = 0;
        request = requestAnimationFrame(tick);
    }
    document.addEventListener('visibilitychange', resume, { signal });
    reduced.addEventListener('change', resume, { signal });
    window.addEventListener('resize', resume, { signal });
    signal.addEventListener(
        'abort',
        () => {
            cancelAnimationFrame(request);
            mixer.stopAllAction();
            mixer.uncacheRoot(model.scene);

            for (const mesh of [motion.butterfly, swarm.mesh]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }

            swarm.dispose();
            surface.map.dispose();
            map.dispose();
            glow.dispose();
            base.dispose();
            pipeline.dispose();
            renderer.dispose();
        },
        { once: true },
    );
    resume();
}

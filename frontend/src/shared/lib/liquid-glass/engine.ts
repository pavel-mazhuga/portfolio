import { createBackdrop, htmlInCanvasApi, type Backdrop, type BackdropMode } from './backdrop';
import { cornerRadius, lensPull, mapMedia } from './geometry';
import { FRAGMENT, MAX_SHAPES, PROFILE_SAMPLES, VERTEX } from './shaders';

export type LiquidGlassOptions = {
    root?: ParentNode;
    htmlInCanvas?: boolean;
    webgl?: boolean;
};

type BackdropEntry = { host: HTMLElement; backdrop: Backdrop; texture: WebGLTexture | null; version: number };

type Glass = {
    element: HTMLElement;
    surface: HTMLCanvasElement;
    context: CanvasRenderingContext2D;
    style: CSSStyleDeclaration;
    visible: boolean;
    key: string;
    probedAt: number;
};

const BLEED = 28;
const PROBE_EVERY = 10;
const DEFAULT_LIGHT = { x: -0.55, y: -0.83 };
const PROFILE = Float32Array.from({ length: PROFILE_SAMPLES }, (_, i) => lensPull(i / (PROFILE_SAMPLES - 1)));
const UNIFORMS = [
    'uTexture',
    'uHasTexture',
    'uProbe',
    'uSize',
    'uDpr',
    'uOrigin',
    'uPageScale',
    'uUvScale',
    'uUvOffset',
    'uTexelsPerPx',
    'uMaxLod',
    'uCount',
    'uShapes',
    'uRadii',
    'uProfile',
    'uMerge',
    'uBezel',
    'uBend',
    'uDispersion',
    'uBlur',
    'uSaturation',
    'uSpecular',
    'uZoom',
    'uAdapt',
    'uShadow',
    'uLight',
    'uTint',
    'uUnderlay',
    'uPage',
] as const;

type Uniform = (typeof UNIFORMS)[number];

const colorCache = new Map<string, [number, number, number, number]>();
let colorContext: CanvasRenderingContext2D | null = null;

function parseColor(value: string, fallback: [number, number, number, number]) {
    const key = value.trim();

    if (!key) {
        return fallback;
    }

    let color = colorCache.get(key);

    if (!color) {
        colorContext ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        colorContext.clearRect(0, 0, 1, 1);
        colorContext.fillStyle = key;
        colorContext.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;

        color = [r, g, b, a / 255];
        colorCache.set(key, color);
    }

    return color;
}

function compile(gl: WebGL2RenderingContext) {
    const program = gl.createProgram();

    for (const [type, source] of [
        [gl.VERTEX_SHADER, VERTEX],
        [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
        const shader = gl.createShader(type)!;

        gl.shaderSource(shader, source);
        gl.compileShader(shader);

        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            throw new Error(gl.getShaderInfoLog(shader) ?? 'liquid-glass: shader failed');
        }

        gl.attachShader(program, shader);
    }

    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? 'liquid-glass: link failed');
    }

    return program;
}

export class LiquidGlass {
    readonly htmlInCanvas = htmlInCanvasApi();

    readonly webgl: boolean;

    private readonly allowHtmlInCanvas: boolean;

    private readonly canvas = document.createElement('canvas');

    private readonly gl: WebGL2RenderingContext | null;

    private readonly program: WebGLProgram | null = null;

    private readonly uniforms = {} as Record<Uniform, WebGLUniformLocation | null>;

    private readonly backdrops: BackdropEntry[] = [];

    private readonly glasses = new Map<HTMLElement, Glass>();

    private readonly observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            const glass = this.glasses.get(entry.target as HTMLElement);

            if (glass) {
                glass.visible = entry.isIntersecting;
            }
        });
    });

    private readonly pointer = { x: 0, y: 0, active: false };

    private frame = 0;

    private raf = 0;

    constructor({ root = document, htmlInCanvas = true, webgl = true }: LiquidGlassOptions = {}) {
        this.allowHtmlInCanvas = htmlInCanvas;
        this.gl = webgl
            ? this.canvas.getContext('webgl2', {
                  premultipliedAlpha: true,
                  preserveDrawingBuffer: true,
                  antialias: false,
              })
            : null;

        if (this.gl) {
            try {
                this.program = compile(this.gl);
                UNIFORMS.forEach((name) => (this.uniforms[name] = this.gl!.getUniformLocation(this.program!, name)));
            } catch (error) {
                console.warn(error);
            }
        }

        this.webgl = Boolean(this.program);
        root.querySelectorAll<HTMLElement>('[data-lg-backdrop]').forEach((element) => this.addBackdrop(element));
        root.querySelectorAll<HTMLElement>('[data-lg-glass]').forEach((element) => this.addGlass(element));
        window.addEventListener('pointermove', this.onPointer, { passive: true });
        this.raf = requestAnimationFrame(this.tick);
    }

    get mode(): BackdropMode {
        if (!this.webgl) {
            return 'frost';
        }

        return this.allowHtmlInCanvas && this.htmlInCanvas ? 'html-in-canvas' : 'webgl';
    }

    addBackdrop(element: HTMLElement) {
        const backdrop = createBackdrop(element, this.allowHtmlInCanvas && this.webgl);
        const texture = backdrop.source && this.gl ? this.gl.createTexture() : null;

        if (!texture) {
            backdrop.mode = 'frost';
        }

        element.dataset.lgMode = backdrop.mode;
        this.backdrops.push({ host: element, backdrop, texture, version: 0 });
    }

    addGlass(element: HTMLElement) {
        if (this.glasses.has(element)) {
            return;
        }

        const surface = document.createElement('canvas');

        surface.setAttribute('data-lg-surface', '');
        surface.setAttribute('aria-hidden', 'true');
        surface.style.inset = `-${BLEED}px`;
        surface.style.width = `calc(100% + ${BLEED * 2}px)`;
        surface.style.height = `calc(100% + ${BLEED * 2}px)`;
        element.prepend(surface);
        this.glasses.set(element, {
            element,
            surface,
            context: surface.getContext('2d')!,
            style: getComputedStyle(element),
            visible: false,
            key: '',
            probedAt: -PROBE_EVERY,
        });
        element.dataset.lgMode = 'frost';
        this.observer.observe(element);
    }

    removeGlass(element: HTMLElement) {
        const glass = this.glasses.get(element);

        if (glass) {
            this.observer.unobserve(element);
            glass.surface.remove();
            delete element.dataset.lgMode;
            delete element.dataset.lgTone;
            this.glasses.delete(element);
        }
    }

    destroy() {
        cancelAnimationFrame(this.raf);
        window.removeEventListener('pointermove', this.onPointer);
        [...this.glasses.keys()].forEach((element) => this.removeGlass(element));
        this.backdrops.forEach(({ host, backdrop, texture }) => {
            backdrop.dispose();
            delete host.dataset.lgMode;
            this.gl?.deleteTexture(texture);
        });
        this.backdrops.length = 0;
        this.observer.disconnect();
        this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }

    private onPointer = (event: PointerEvent) => {
        this.pointer.x = event.clientX;
        this.pointer.y = event.clientY;
        this.pointer.active = event.pointerType === 'mouse';
    };

    private tick = () => {
        this.raf = requestAnimationFrame(this.tick);

        if (document.hidden || !this.gl || !this.program) {
            return;
        }

        this.frame++;
        this.backdrops.forEach((entry) => this.upload(entry));
        this.gl.useProgram(this.program);
        this.glasses.forEach((glass) => {
            if (glass.visible) {
                this.render(glass);
            }
        });
    };

    private upload(entry: BackdropEntry) {
        const { backdrop, texture } = entry;
        const gl = this.gl!;
        const { width, height } = backdrop.size();

        if (!texture || !backdrop.source || !width || !height || !(backdrop.dirty || backdrop.live())) {
            return;
        }

        gl.bindTexture(gl.TEXTURE_2D, texture);

        try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, backdrop.source);
        } catch {
            backdrop.source = null;
            backdrop.mode = 'frost';

            return;
        }

        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        backdrop.dirty = false;
        entry.version++;
    }

    private backdropAt(x: number, y: number) {
        for (let i = this.backdrops.length - 1; i >= 0; i--) {
            const entry = this.backdrops[i];
            const rect = entry.backdrop.element.getBoundingClientRect();

            if (entry.version && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
                return { entry, rect };
            }
        }

        return null;
    }

    private number(glass: Glass, name: string, fallback: number) {
        const value = parseFloat(glass.style.getPropertyValue(name));

        return Number.isFinite(value) ? value : fallback;
    }

    private render(glass: Glass) {
        const { element, style } = glass;
        const width = element.offsetWidth;
        const height = element.offsetHeight;

        if (!width || !height) {
            return;
        }

        const rect = element.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const hit = this.backdropAt(cx, cy);
        const mode = hit ? hit.entry.backdrop.mode : 'frost';

        if (element.dataset.lgMode !== mode) {
            element.dataset.lgMode = mode;
            glass.key = '';
        }

        if (!hit) {
            if (glass.key !== 'frost') {
                glass.context.clearRect(0, 0, glass.surface.width, glass.surface.height);
                glass.key = 'frost';
            }

            return;
        }

        const gl = this.gl!;
        const u = this.uniforms;
        const scaleX = rect.width / width;
        const scaleY = rect.height / height;
        const shapeElements = element.querySelectorAll<HTMLElement>('[data-lg-shape]');
        const shapes = new Float32Array(MAX_SHAPES * 4);
        const radii = new Float32Array(MAX_SHAPES);
        const list = shapeElements.length ? [...shapeElements].slice(0, MAX_SHAPES) : [element];

        list.forEach((shape, i) => {
            const box = shape === element ? rect : shape.getBoundingClientRect();
            const w = box.width / scaleX;
            const h = box.height / scaleY;

            shapes.set(
                [
                    (box.left - rect.left) / scaleX + BLEED + w / 2,
                    (box.top - rect.top) / scaleY + BLEED + h / 2,
                    w / 2,
                    h / 2,
                ],
                i * 4,
            );
            radii[i] = cornerRadius(getComputedStyle(shape).borderTopLeftRadius, w, h);
        });

        const dpr = Math.min(devicePixelRatio, 2);
        const surfaceWidth = width + BLEED * 2;
        const surfaceHeight = height + BLEED * 2;
        const pixelWidth = Math.ceil(surfaceWidth * dpr);
        const pixelHeight = Math.ceil(surfaceHeight * dpr);
        const light = this.light(cx, cy);
        const params = {
            bend: this.number(glass, '--lg-bend', 1),
            bezel: this.number(glass, '--lg-bezel', Math.min(Math.min(width, height) * 0.32, 30)),
            dispersion: this.number(glass, '--lg-dispersion', 0.5),
            blur: this.number(glass, '--lg-blur', 12),
            saturation: this.number(glass, '--lg-saturation', 1.5),
            specular: this.number(glass, '--lg-specular', 0.7),
            zoom: this.number(glass, '--lg-zoom', 0),
            adapt: this.number(glass, '--lg-adapt', 1),
            shadow: this.number(glass, '--lg-shadow', 1),
            merge: this.number(glass, '--lg-merge', 24),
            tint: style.getPropertyValue('--lg-tint'),
            underlay: style.getPropertyValue('--lg-underlay'),
            page: style.getPropertyValue('--lg-page'),
        };
        const key = [
            hit.entry.version,
            rect.left,
            rect.top,
            rect.width,
            rect.height,
            hit.rect.left,
            hit.rect.top,
            light.x.toFixed(2),
            light.y.toFixed(2),
            shapes.join(),
            radii.join(),
            Object.values(params).join(),
        ].join('|');

        if (key === glass.key) {
            return;
        }

        glass.key = key;

        if (this.canvas.width < pixelWidth || this.canvas.height < pixelHeight) {
            this.canvas.width = Math.max(this.canvas.width, pixelWidth);
            this.canvas.height = Math.max(this.canvas.height, pixelHeight);
        }

        const { backdrop, texture } = hit.entry;
        const map = mapMedia(hit.rect, backdrop.size(), backdrop.fit);
        const { width: texWidth, height: texHeight } = backdrop.size();
        const tint = parseColor(params.tint, [255, 255, 255, 0]);
        const underlay = parseColor(params.underlay, [0, 0, 0, 0]);
        const page = parseColor(params.page, [11, 11, 15, 1]);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(u.uTexture, 0);
        gl.uniform1i(u.uHasTexture, 1);
        gl.uniform2f(u.uSize, surfaceWidth, surfaceHeight);
        gl.uniform1f(u.uDpr, dpr);
        gl.uniform2f(u.uOrigin, rect.left - BLEED * scaleX - hit.rect.left, rect.top - BLEED * scaleY - hit.rect.top);
        gl.uniform2f(u.uPageScale, scaleX, scaleY);
        gl.uniform2f(u.uUvScale, ...map.scale);
        gl.uniform2f(u.uUvOffset, ...map.offset);
        gl.uniform1f(u.uTexelsPerPx, map.texelsPerPx);
        gl.uniform1f(u.uMaxLod, Math.floor(Math.log2(Math.max(texWidth, texHeight))));
        gl.uniform1i(u.uCount, list.length);
        gl.uniform4fv(u.uShapes, shapes);
        gl.uniform1fv(u.uRadii, radii);
        gl.uniform1fv(u.uProfile, PROFILE);
        gl.uniform1f(u.uMerge, params.merge);
        gl.uniform1f(u.uBezel, params.bezel);
        gl.uniform1f(u.uBend, params.bend);
        gl.uniform1f(u.uDispersion, params.dispersion);
        gl.uniform1f(u.uBlur, params.blur);
        gl.uniform1f(u.uSaturation, params.saturation);
        gl.uniform1f(u.uSpecular, params.specular);
        gl.uniform1f(u.uZoom, params.zoom);
        gl.uniform1f(u.uAdapt, params.adapt);
        gl.uniform1f(u.uShadow, params.shadow);
        gl.uniform2f(u.uLight, light.x, light.y);
        gl.uniform4f(u.uTint, tint[0] / 255, tint[1] / 255, tint[2] / 255, tint[3]);
        gl.uniform4f(u.uUnderlay, underlay[0] / 255, underlay[1] / 255, underlay[2] / 255, underlay[3]);
        gl.uniform3f(u.uPage, page[0] / 255, page[1] / 255, page[2] / 255);
        gl.uniform1i(u.uProbe, 0);
        gl.viewport(0, 0, pixelWidth, pixelHeight);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        if (glass.surface.width !== pixelWidth || glass.surface.height !== pixelHeight) {
            glass.surface.width = pixelWidth;
            glass.surface.height = pixelHeight;
        } else {
            glass.context.clearRect(0, 0, pixelWidth, pixelHeight);
        }

        glass.context.drawImage(
            this.canvas,
            0,
            this.canvas.height - pixelHeight,
            pixelWidth,
            pixelHeight,
            0,
            0,
            pixelWidth,
            pixelHeight,
        );

        if (this.frame - glass.probedAt >= PROBE_EVERY) {
            glass.probedAt = this.frame;
            this.probe(glass);
        }
    }

    private probe(glass: Glass) {
        const gl = this.gl!;
        const pixel = new Uint8Array(4);

        gl.uniform1i(this.uniforms.uProbe, 1);
        gl.viewport(0, 0, 1, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const luminance = pixel[0] / 255;
        const tone = glass.element.dataset.lgTone;

        const threshold = { light: 0.45, dark: 0.6 }[tone ?? ''] ?? 0.52;
        const next = luminance > threshold ? 'light' : 'dark';

        if (next !== tone) {
            glass.element.dataset.lgTone = next;
        }
    }

    private light(x: number, y: number) {
        if (!this.pointer.active) {
            return DEFAULT_LIGHT;
        }

        const dx = this.pointer.x - x;
        const dy = this.pointer.y - y;
        const length = Math.hypot(dx, dy) || 1;

        return { x: dx / length, y: dy / length };
    }
}

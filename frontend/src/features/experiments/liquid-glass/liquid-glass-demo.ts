const STATUS: Record<string, string> = {
    'html-in-canvas': 'HTML-in-canvas: the DOM scene is painted with drawElementImage and refracted in WebGL.',
    webgl: 'WebGL fallback: media backdrops are refracted, DOM backdrops fall back to CSS frost.',
    frost: 'CSS frost fallback: backdrop-filter blur and saturation, no refraction.',
};

function drawMotion(context: CanvasRenderingContext2D, width: number, height: number, time: number) {
    const t = time / 1000;

    context.fillStyle = '#07070c';
    context.fillRect(0, 0, width, height);

    for (let i = 0; i < 7; i++) {
        const hue = (i * 47 + t * 20) % 360;

        context.beginPath();
        context.moveTo(0, height);

        for (let x = 0; x <= width; x += width / 48) {
            const y =
                height * (0.18 + i * 0.11) + Math.sin(x / (width * 0.16) + t * (0.6 + i * 0.13) + i) * height * 0.08;

            context.lineTo(x, y);
        }

        context.lineTo(width, height);
        context.closePath();
        context.fillStyle = `hsl(${hue} 85% ${42 + i * 4}% / 0.55)`;
        context.fill();
    }

    context.strokeStyle = 'rgb(255 255 255 / 0.18)';
    context.lineWidth = Math.max(1, width / 1200);

    for (let x = 0; x < width; x += width / 24) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, height);
        context.stroke();
    }

    context.fillStyle = 'rgb(255 255 255 / 0.92)';
    context.font = `800 ${Math.round(height * 0.32)}px system-ui, sans-serif`;
    context.textBaseline = 'middle';
    context.fillText('MOTION', width * 0.5 - ((t * width * 0.08) % (width * 1.2)), height * 0.5);
    context.fillText('MOTION', width * 1.7 - ((t * width * 0.08) % (width * 1.2)), height * 0.5);
}

export function initLiquidGlassDemo() {
    const root = document.querySelector<HTMLElement>('.js-lgd')!;
    const controller = new AbortController();
    const { signal } = controller;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const status = root.querySelector<HTMLElement>('.js-lgd-status');
    const tabs = root.querySelector<HTMLElement>('.js-lgd-tabs');
    const lens = root.querySelector<HTMLElement>('.js-lgd-lens');
    const motion = root.querySelector<HTMLCanvasElement>('.js-lgd-motion');
    const drops = [...root.querySelectorAll<HTMLElement>('.js-lgd-drops [data-lg-shape]')];
    const dropsBox = root.querySelector<HTMLElement>('.js-lgd-drops');
    const pointer = { x: -1, y: -1 };
    let raf = 0;
    let moving = 0;

    requestAnimationFrame(() => {
        if (status) {
            const renderer = document.documentElement.dataset.lgRenderer ?? 'frost';
            const api = document.documentElement.dataset.lgApi;

            status.textContent = `${STATUS[renderer]}${api && api !== 'none' ? ` API: ${api}.` : ''}`;
        }
    });

    root.querySelectorAll<HTMLInputElement>('.js-lgd-param input').forEach((input) => {
        const apply = () => root.style.setProperty(input.dataset.param!, String(Number(input.value) / 100));

        input.addEventListener('input', apply, { signal });
    });

    root.querySelectorAll<HTMLInputElement>('.js-lgd-flag input').forEach((input) => {
        input.addEventListener(
            'change',
            () => root.style.setProperty(input.dataset.param!, input.checked ? '1' : '0'),
            { signal },
        );
    });

    tabs?.addEventListener(
        'click',
        (event) => {
            const tab = event.target instanceof Element ? event.target.closest<HTMLElement>('.js-lgd-tab') : null;

            if (tab) {
                tabs.style.setProperty('--i', tab.dataset.index ?? '0');
                tabs.classList.add('is-moving');
                clearTimeout(moving);
                moving = window.setTimeout(() => tabs.classList.remove('is-moving'), 420);
            }
        },
        { signal },
    );

    if (lens) {
        let drag: { id: number; x: number; y: number; left: number; top: number } | null = null;

        lens.addEventListener(
            'pointerdown',
            (event) => {
                const [left, top] = (lens.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);

                drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top };
                lens.setPointerCapture(event.pointerId);
                lens.classList.add('is-dragging');
            },
            { signal },
        );
        lens.addEventListener(
            'pointermove',
            (event) => {
                if (drag?.id === event.pointerId) {
                    lens.style.translate = `${drag.left + event.clientX - drag.x}px ${drag.top + event.clientY - drag.y}px`;
                }
            },
            { signal },
        );
        lens.addEventListener(
            'pointerup',
            () => {
                drag = null;
                lens.classList.remove('is-dragging');
            },
            { signal },
        );
    }

    window.addEventListener(
        'pointermove',
        (event) => {
            pointer.x = event.clientX;
            pointer.y = event.clientY;
        },
        { signal, passive: true },
    );

    const context = motion?.getContext('2d');
    const resize = new ResizeObserver(() => {
        if (motion) {
            motion.width = Math.round(motion.clientWidth * Math.min(devicePixelRatio, 2));
            motion.height = Math.round(motion.clientHeight * Math.min(devicePixelRatio, 2));
        }
    });

    if (motion) {
        resize.observe(motion);
    }

    const tick = (time: number) => {
        raf = requestAnimationFrame(tick);
        const t = reduced ? 0 : time;

        if (motion && context && motion.width) {
            drawMotion(context, motion.width, motion.height, t);
        }

        if (dropsBox && drops.length) {
            const box = dropsBox.getBoundingClientRect();
            const s = t / 1000;

            drops.forEach((drop, i) => {
                const phase = (i / drops.length) * Math.PI * 2;
                let x = box.width * (0.5 + 0.3 * Math.cos(s * 0.5 + phase) * Math.sin(s * 0.23 + i));
                let y = box.height * (0.5 + 0.32 * Math.sin(s * 0.7 + phase));

                if (
                    i === 0 &&
                    pointer.x >= box.left &&
                    pointer.x <= box.right &&
                    pointer.y >= box.top &&
                    pointer.y <= box.bottom
                ) {
                    x = pointer.x - box.left;
                    y = pointer.y - box.top;
                }

                drop.style.translate = `${x - drop.offsetWidth / 2}px ${y - drop.offsetHeight / 2}px`;
            });
        }
    };

    raf = requestAnimationFrame(tick);

    return () => {
        cancelAnimationFrame(raf);
        clearTimeout(moving);
        resize.disconnect();
        controller.abort();
    };
}

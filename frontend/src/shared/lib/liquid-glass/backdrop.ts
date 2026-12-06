export type BackdropMode = 'html-in-canvas' | 'webgl' | 'frost';

export type HtmlInCanvasApi = 'current' | 'legacy' | null;

export type Backdrop = {
    element: HTMLElement;
    mode: BackdropMode;
    source: TexImageSource | null;
    fit: string;
    dirty: boolean;
    live: () => boolean;
    size: () => { width: number; height: number };
    dispose: () => void;
};

type DrawElementContext = CanvasRenderingContext2D & {
    drawElementImage(element: Element, dx: number, dy: number, dw: number, dh: number): DOMMatrix | undefined;
};

type PaintCanvas = HTMLCanvasElement & {
    requestPaint?: () => void;
    moveBefore?: (node: Node, child: Node | null) => void;
};

export function htmlInCanvasApi(): HtmlInCanvasApi {
    if (
        typeof CanvasRenderingContext2D === 'undefined' ||
        !('drawElementImage' in CanvasRenderingContext2D.prototype)
    ) {
        return null;
    }

    return 'texElementSubImage2D' in WebGL2RenderingContext.prototype ? 'current' : 'legacy';
}

function mediaBackdrop(element: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement): Backdrop {
    const backdrop: Backdrop = {
        element,
        mode: 'webgl',
        source: element,
        fit: getComputedStyle(element).objectFit,
        dirty: true,
        live: () => false,
        size: () => ({ width: element.width, height: element.height }),
        dispose: () => {},
    };

    if (element instanceof HTMLVideoElement) {
        backdrop.live = () => !element.paused && element.readyState >= 2;
        backdrop.size = () => ({ width: element.videoWidth, height: element.videoHeight });
    } else if (element instanceof HTMLCanvasElement) {
        backdrop.live = () => !element.hasAttribute('data-lg-static');
    } else {
        backdrop.size = () => ({ width: element.naturalWidth, height: element.naturalHeight });
        element.decode().then(
            () => (backdrop.dirty = true),
            () => {},
        );
    }

    return backdrop;
}

function sceneBackdrop(element: HTMLElement, content: HTMLElement): Backdrop {
    const canvas: PaintCanvas = document.createElement('canvas');

    canvas.setAttribute('content', 'drawable');
    canvas.setAttribute('layoutsubtree', '');
    canvas.setAttribute('data-lg-scene', '');
    content.setAttribute('drawable', '');
    element.insertBefore(canvas, content);

    if (canvas.moveBefore) {
        canvas.moveBefore(content, null);
    } else {
        canvas.append(content);
    }

    const context = canvas.getContext('2d') as DrawElementContext;
    const backdrop: Backdrop = {
        element: canvas,
        mode: 'html-in-canvas',
        source: canvas,
        fit: 'fill',
        dirty: false,
        live: () => false,
        size: () => ({ width: canvas.width, height: canvas.height }),
        dispose: () => {},
    };

    const resize = new ResizeObserver(() => {
        const rect = canvas.getBoundingClientRect();

        canvas.width = Math.max(1, Math.round(rect.width * devicePixelRatio));
        canvas.height = Math.max(1, Math.round(rect.height * devicePixelRatio));
        canvas.requestPaint?.();
    });

    const paint = () => {
        if (content.parentElement !== canvas) {
            return;
        }

        context.reset();
        const transform = context.drawElementImage(content, 0, 0, canvas.width, canvas.height);

        if (transform instanceof DOMMatrix && !transform.isIdentity) {
            content.style.transform = transform.toString();
        }

        backdrop.dirty = true;
    };

    canvas.addEventListener('paint', paint);
    resize.observe(canvas);

    backdrop.dispose = () => {
        resize.disconnect();
        canvas.removeEventListener('paint', paint);
        element.insertBefore(content, canvas);
        content.removeAttribute('drawable');
        content.style.removeProperty('transform');
        canvas.remove();
    };

    return backdrop;
}

export function createBackdrop(element: HTMLElement, allowHtmlInCanvas: boolean): Backdrop {
    if (
        element instanceof HTMLVideoElement ||
        element instanceof HTMLCanvasElement ||
        element instanceof HTMLImageElement
    ) {
        return mediaBackdrop(element);
    }

    const content = element.querySelector<HTMLElement>(':scope > [data-lg-content]');

    if (content && allowHtmlInCanvas && htmlInCanvasApi()) {
        return sceneBackdrop(element, content);
    }

    return {
        element,
        mode: 'frost',
        source: null,
        fit: 'fill',
        dirty: false,
        live: () => false,
        size: () => ({ width: 0, height: 0 }),
        dispose: () => {},
    };
}

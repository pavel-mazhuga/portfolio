import { initGlassControls } from './controls';
import { LiquidGlass } from './engine';

let stop: (() => void) | null = null;

function start() {
    stop?.();
    stop = null;

    if (!document.querySelector('[data-lg-glass]')) {
        return;
    }

    const renderer = new URLSearchParams(location.search).get('lg');
    const glass = new LiquidGlass({
        htmlInCanvas: renderer !== 'webgl' && renderer !== 'frost',
        webgl: renderer !== 'frost',
    });
    const controls = initGlassControls();

    document.documentElement.dataset.lgRenderer = glass.mode;
    document.documentElement.dataset.lgApi = glass.htmlInCanvas ?? 'none';
    stop = () => {
        controls();
        glass.destroy();
        delete document.documentElement.dataset.lgRenderer;
        delete document.documentElement.dataset.lgApi;
    };
}

document.addEventListener('astro:page-load', start);
document.addEventListener('astro:before-swap', () => {
    stop?.();
    stop = null;
});

if (!document.querySelector('meta[name="astro-view-transitions-enabled"]')) {
    start();
}

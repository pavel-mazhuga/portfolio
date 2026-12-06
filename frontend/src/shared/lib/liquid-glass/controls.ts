const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

function inertOutside(modal: HTMLElement, inert: boolean) {
    for (let node: HTMLElement | null = modal; node && node !== document.body; node = node.parentElement) {
        [...(node.parentElement?.children ?? [])].forEach((sibling) => {
            if (sibling !== node && sibling instanceof HTMLElement) {
                sibling.inert = inert;
            }
        });
    }
}

function openModal(modal: HTMLElement, opener: Element | null) {
    if (modal instanceof HTMLDialogElement) {
        modal.showModal();

        return;
    }

    const restore = opener instanceof HTMLElement ? opener : null;
    const close = () => {
        modal.hidden = true;
        inertOutside(modal, false);
        modal.removeEventListener('keydown', onKey);
        modal.removeEventListener('click', onClick);
        modal.removeEventListener('lg:close', close);
        restore?.focus();
    };
    const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
            close();
        }
    };
    const onClick = (event: MouseEvent) => {
        if (event.target === modal) {
            close();
        }
    };

    modal.hidden = false;
    inertOutside(modal, true);
    modal.addEventListener('keydown', onKey);
    modal.addEventListener('click', onClick);
    modal.addEventListener('lg:close', close);
    modal.querySelector<HTMLElement>(FOCUSABLE)?.focus();
}

function closeModal(modal: HTMLElement) {
    if (modal instanceof HTMLDialogElement) {
        modal.close();
    } else {
        modal.dispatchEvent(new Event('lg:close'));
    }
}

function syncSlider(input: HTMLInputElement) {
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);

    input.parentElement?.style.setProperty('--lg-value', String((Number(input.value) - min) / (max - min)));
}

export function initGlassControls(root: Document | HTMLElement = document) {
    const controller = new AbortController();
    const { signal } = controller;
    let pressed: { element: HTMLElement; x: number; y: number } | null = null;

    const release = () => {
        if (pressed) {
            delete pressed.element.dataset.lgPressed;
            pressed.element.style.removeProperty('--lg-dx');
            pressed.element.style.removeProperty('--lg-dy');
            pressed = null;
        }
    };

    root.querySelectorAll<HTMLInputElement>('[data-lg-slider] input[type="range"]').forEach(syncSlider);
    root.addEventListener(
        'input',
        (event) => {
            const target = event.target;

            if (target instanceof HTMLInputElement && target.closest('[data-lg-slider]')) {
                syncSlider(target);
            }
        },
        { signal },
    );
    root.addEventListener(
        'click',
        (event) => {
            const target = event.target instanceof Element ? event.target : null;
            const opener = target?.closest<HTMLElement>('[data-lg-open]');
            const closer = target?.closest<HTMLElement>('[data-lg-close]');

            if (opener) {
                const modal = document.getElementById(opener.dataset.lgOpen ?? '');

                if (modal) {
                    openModal(modal, opener);
                }
            } else if (closer) {
                const modal = closer.closest<HTMLElement>('[data-lg-modal], dialog');

                if (modal) {
                    closeModal(modal);
                }
            } else if (target instanceof HTMLDialogElement && target.matches('[data-lg-modal]')) {
                target.close();
            }
        },
        { signal },
    );
    root.addEventListener(
        'pointerdown',
        (event) => {
            const element =
                event.target instanceof Element ? event.target.closest<HTMLElement>('[data-lg-press]') : null;

            if (element && event instanceof PointerEvent && event.isPrimary) {
                pressed = { element, x: event.clientX, y: event.clientY };
                element.dataset.lgPressed = '';
            }
        },
        { signal },
    );
    window.addEventListener(
        'pointermove',
        (event) => {
            if (pressed) {
                const pull = (delta: number) => String(Math.max(-10, Math.min(10, delta * 0.18)));

                pressed.element.style.setProperty('--lg-dx', pull(event.clientX - pressed.x));
                pressed.element.style.setProperty('--lg-dy', pull(event.clientY - pressed.y));
            }
        },
        { signal, passive: true },
    );
    window.addEventListener('pointerup', release, { signal });
    window.addEventListener('pointercancel', release, { signal });

    return () => {
        release();
        controller.abort();
    };
}

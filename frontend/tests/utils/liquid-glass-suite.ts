import { expect, test, type Page } from '@playwright/test';

export const URL = '/lab/liquid-glass/';

const glassMode = (page: Page, selector: string) =>
    page
        .locator(selector)
        .first()
        .evaluate((element: HTMLElement) => element.dataset.lgMode);

const surfaceSample = (page: Page, selector: string) =>
    page
        .locator(selector)
        .first()
        .evaluate((element) => {
            const surface = element.querySelector<HTMLCanvasElement>(':scope > [data-lg-surface]')!;
            const { data } = surface.getContext('2d')!.getImageData(0, 0, surface.width, surface.height);
            let alpha = 0;
            let sum = 0;

            for (let i = 0; i < data.length; i += 4 * 97) {
                alpha += data[i + 3];
                sum += data[i] + data[i + 1] * 3 + data[i + 2] * 7;
            }

            return { alpha, sum };
        });

export const liquidGlassSuite = (run: { name: string; dom: string; query: string }) => {
    test.describe(`liquid glass, ${run.name}`, () => {
        test.beforeEach(async ({ page, baseURL }) => {
            await page.goto(baseURL + URL + run.query);
            await expect(page.locator('html')).toHaveAttribute('data-lg-renderer', /.+/);
        });

        test('inline glass refracts the DOM scene', async ({ page }) => {
            await expect(page.locator('.lgd-hero')).toHaveAttribute('data-lg-mode', run.dom);
            await expect.poll(() => glassMode(page, '.lgd-card')).toBe(run.dom);

            if (run.dom !== 'frost') {
                await expect.poll(async () => (await surfaceSample(page, '.lgd-card')).alpha).toBeGreaterThan(0);
                await expect(page.locator('.lgd-card')).toHaveAttribute('data-lg-tone', /light|dark/);
            }
        });

        test('glass follows a moving canvas background', async ({ page }) => {
            await page.locator('#motion').scrollIntoViewIfNeeded();
            await expect.poll(() => glassMode(page, '.lgd-panel')).toBe('webgl');
            const first = await surfaceSample(page, '.lgd-panel');

            await expect.poll(async () => (await surfaceSample(page, '.lgd-panel')).sum).not.toBe(first.sum);
            await expect.poll(() => glassMode(page, '.lgd-drops')).toBe('webgl');
        });

        test('the tuning sliders drive every glass on the page', async ({ page }) => {
            await page.locator('#motion').scrollIntoViewIfNeeded();
            await expect.poll(() => glassMode(page, '.lgd-panel')).toBe('webgl');
            await page.getByLabel('Bend').fill('200');
            await expect(page.locator('.js-lgd')).toHaveAttribute('style', /--lg-bend: 2/);
            await page.getByRole('switch', { name: 'Shadow' }).uncheck();
            await expect(page.locator('.js-lgd')).toHaveAttribute('style', /--lg-shadow: 0/);
        });

        test('custom modal hosts glass, traps focus and closes on Escape', async ({ page }) => {
            const opener = page.getByRole('button', { name: 'Open modal' });

            await opener.click();
            const modal = page.locator('#lgd-modal');

            await expect(modal).toBeVisible();
            await expect.poll(() => glassMode(page, '#lgd-modal .lg-modal__panel')).toBe(run.dom);
            await expect(page.locator('#lgd-modal :focus')).toHaveCount(1);
            await expect(page.locator('.lgd-hero')).toHaveJSProperty('inert', true);
            await page.keyboard.press('Escape');
            await expect(modal).toBeHidden();
            await expect(opener).toBeFocused();
        });

        test('native dialog hosts glass in the top layer', async ({ page }) => {
            await page.getByRole('button', { name: 'Open dialog' }).first().click();
            const dialog = page.locator('#lgd-dialog');

            await expect(dialog).toBeVisible();
            expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
            await expect.poll(() => glassMode(page, '#lgd-dialog .lg-dialog__panel')).toBe(run.dom);
            await dialog.getByRole('button', { name: 'Done' }).click();
            await expect(dialog).toBeHidden();
        });
    });
};

export const liquidGlassFrostTest = () => {
    test('CSS frost renderer keeps every glass usable without WebGL', async ({ page, baseURL }) => {
        await page.goto(`${baseURL}${URL}?lg=frost`);
        await expect(page.locator('html')).toHaveAttribute('data-lg-renderer', 'frost');
        await expect(page.locator('.lgd-card')).toHaveAttribute('data-lg-mode', 'frost');
        await expect(page.locator('.lgd-card > [data-lg-surface]')).toBeHidden();
        await page.getByRole('button', { name: 'Open dialog' }).first().click();
        await expect(page.locator('#lgd-dialog')).toBeVisible();
    });
};

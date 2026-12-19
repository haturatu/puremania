import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures.js';
import {
    fileItem,
    openApp,
    openFileItem,
    onePixelJpeg,
    onePixelPng,
    resetStorage,
    seedFiles,
    shortWav,
} from './helpers.js';

test.beforeEach(async () => {
    await resetStorage();
});

test('searches the real storage and renders matching results', async ({ page }) => {
    await seedFiles({
        'alpha.txt': 'alpha',
        'beta.txt': 'beta',
        '日本語.txt': 'unicode',
    });

    await openApp(page);
    const search = page.locator('.search-input');
    await search.fill('alpha');
    await search.press('Enter');

    await expect(page.locator('.search-results-header')).toContainText('Search Results for "alpha"');
    await expect(fileItem(page, 'alpha.txt')).toBeVisible();
    await expect(fileItem(page, 'beta.txt')).toBeHidden();
});

test('opens image navigation and media controls in Chromium', async ({ page }) => {
    await seedFiles({
        'image-one.png': onePixelPng(),
        'image-two.png': onePixelPng(),
        'cover.jpg': onePixelJpeg(),
        'tone.wav': shortWav(),
    });

    await openApp(page);
    await openFileItem(page, 'image-one.png');
    const viewer = page.locator('.image-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer.locator('.image-name')).toHaveText('image-one.png');
    await expect(viewer.locator('img')).toHaveJSProperty('naturalWidth', 1);
    await viewer.locator('.next').click();
    await expect(viewer.locator('.image-name')).toHaveText('image-two.png');
    await viewer.locator('.dialog-close').click();
    await expect(viewer).toBeHidden();

    const mediaResponse = page.waitForResponse(response =>
        response.url().includes('/api/files/download') && response.status() >= 200 && response.status() < 400
    );
    await openFileItem(page, 'tone.wav');
    await mediaResponse;
    await expect(page.locator('.media-player')).toBeVisible();
    await expect(page.locator('.media-player audio')).toHaveAttribute('src', /\/api\/files\/download/);
});

test('reads CBZ pages in numeric order and switches reading mode', async ({ page }) => {
    await seedFiles({ 'book.CBZ': await readFile('e2e/fixtures/pages.cbz') });
    await openApp(page);
    await openFileItem(page, 'book.CBZ');
    const viewer = page.locator('.comic-viewer');
    await expect(viewer.locator('img').first()).toHaveAttribute('alt', 'chapter/1.png');
    await expect(viewer.locator('img').first()).toHaveJSProperty('naturalWidth', 1);
    await viewer.getByLabel('Next page').click();
    await expect(viewer.locator('output')).toHaveText('2 / 3');
    await page.keyboard.press('ArrowRight');
    await expect(viewer.locator('img').last()).toBeInViewport();
    await expect(viewer.getByLabel('Next page')).toBeDisabled();
    await viewer.getByLabel('Vertical scrolling').click();
    await expect(viewer.locator('.comic-pages.vertical img').last()).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
});

test('short horizontal swipes turn one CBZ page at a time', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Requires a touch screen');
    await seedFiles({ 'book.cbz': await readFile('e2e/fixtures/pages.cbz') });
    await openApp(page);
    await openFileItem(page, 'book.cbz');
    const viewer = page.locator('.comic-viewer');
    const count = viewer.locator('output');
    await expect(count).toHaveText('1 / 3');
    const bounds = await viewer.locator('.comic-pages').boundingBox();
    const x = Math.round(bounds.x + bounds.width / 2);
    const y = Math.round(bounds.y + bounds.height / 2);
    const session = await page.context().newCDPSession(page);
    async function swipe(dx, dy = 0) {
        const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
        await touch('touchStart', [{ x, y }]);
        for (let step = 1; step <= 6; step++) {
            await touch('touchMove', [{ x: x + dx * step / 6, y: y + dy * step / 6 }]);
        }
        // Pause before lifting so browser fling velocity cannot advance the page.
        await page.waitForTimeout(180);
        await touch('touchEnd', []);
    }

    await swipe(-60);
    await expect(count).toHaveText('2 / 3');
    await expect(viewer.locator('img').nth(1)).toBeInViewport({ ratio: 0.95 });
    await swipe(-12);
    await expect(count).toHaveText('2 / 3');
    await swipe(-60, 120);
    await expect(count).toHaveText('2 / 3');
    await swipe(120);
    await expect(count).toHaveText('1 / 3');
    await swipe(90);
    await expect(count).toHaveText('1 / 3');

    await viewer.getByLabel('Vertical scrolling').click();
    await swipe(-90);
    await expect(count).toHaveText('1 / 3');
    await swipe(0, -150);
    await expect.poll(() => viewer.locator('.comic-pages').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});

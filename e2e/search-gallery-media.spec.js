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

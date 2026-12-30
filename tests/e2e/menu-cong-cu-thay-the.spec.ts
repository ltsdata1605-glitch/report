import { expect, test, type Page } from '@playwright/test';
import { vaoApp } from './helpers/phienGia';

/**
 * 2026-10-30 (chủ dự án): tắt ô menu chính (Check thưởng, Thưởng — trước đây còn Phân tích, Report BI) thì công cụ đang bật được đưa lên thay —
 * không để trống thanh điều hướng. Công cụ đã lên thì không hiện lại trong sheet "Thêm" / nhóm "Công cụ".
 */
const TAT_CHINH = { 'check-thuong': false, thuong: false };

async function moApp(page: Page) {
    await vaoApp(page, '/');
    await page.evaluate(f => localStorage.setItem('ycx_system_menu_config_v1', JSON.stringify({ features: f, updatedAt: new Date().toISOString() })), TAT_CHINH);
    await page.reload();
}

test.describe('điện thoại 390', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    test('thanh dưới: 3 ô công cụ thay các ô chính đã tắt; sheet Thêm không lặp lại', async ({ page }) => {
        await moApp(page);
        const thanh = page.getByRole('navigation', { name: 'Điều hướng chính' });
        await expect(thanh.getByText('Báo cáo', { exact: true })).toBeVisible({ timeout: 30_000 });
        await expect(thanh.getByText('In Sticker', { exact: true })).toBeVisible();
        await expect(thanh.getByText('Phân ca', { exact: true })).toBeVisible();
        await expect(thanh.getByText('Check thưởng', { exact: true })).toHaveCount(0);
        await expect(thanh.getByText('Thưởng', { exact: true })).toHaveCount(0);

        await page.getByRole('button', { name: 'Khác', exact: true }).click();
        const sheet = page.getByRole('dialog');
        await expect(sheet.getByText('Rút gọn Coupon', { exact: true })).toBeVisible();
        await expect(sheet.getByText('Báo cáo', { exact: true })).toHaveCount(0);
        await expect(sheet.getByText('In Sticker', { exact: true })).toHaveCount(0);
    });
});

test.describe('laptop 1366', () => {
    test.use({ viewport: { width: 1366, height: 900 } });
    // 8fc0db1 (2026-11-09) đưa mọi công cụ ra thẳng dock, không còn nhóm "Công cụ" → khoá: mục đã tắt biến mất, công cụ có đúng một nút.
    test('sidebar: mục đã tắt biến mất, công cụ nằm ở cấp ngoài và không lặp', async ({ page }) => {
        await moApp(page);
        const dock = page.locator('aside').first();
        await expect(dock.getByRole('button', { name: 'Phân ca làm việc', exact: true })).toBeVisible({ timeout: 30_000 });
        await expect(dock.getByRole('button', { name: 'Báo cáo khai thác', exact: true })).toHaveCount(1);
        await expect(dock.getByRole('button', { name: 'Check thưởng', exact: true })).toHaveCount(0);
        await expect(dock.getByRole('button', { name: 'Thưởng', exact: true })).toHaveCount(0);
    });
});

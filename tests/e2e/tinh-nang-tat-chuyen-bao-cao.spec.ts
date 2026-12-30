import { expect, test, type Page } from '@playwright/test';
import { vaoApp } from './helpers/phienGia';

/**
 * 2026-10-30 (chủ dự án): tính năng đã tắt → đường dẫn tới nó coi như chưa từng tồn tại: tự chuyển sang tính năng đang bật, KHÔNG hiện
 * trang 404. Thứ tự chọn hiện hành: components/layout/navThayThe.ts › THU_TU_TAB_UU_TIEN; tắt hết thì sang Giới thiệu. Trước 2026-12-30 bài
 * này tắt màn Phân tích — màn đó đã xoá (eb1fa51) nên nay tắt chính các tính năng còn trong app.
 */
const KHONG_404 = /Tính năng đã đi nằm chỗ|Tính năng tạm đóng/;

async function tatTinhNang(page: Page, features: Record<string, boolean>) {
    await vaoApp(page, '/');
    await page.evaluate(f => localStorage.setItem('ycx_system_menu_config_v1', JSON.stringify({ features: f, updatedAt: new Date().toISOString() })), features);
}

test('tính năng đã tắt: đường dẫn trực tiếp chuyển sang tính năng đầu tiên đang bật, không hiện 404', async ({ page }) => {
    await tatTinhNang(page, { 'check-thuong': false, thuong: false, 'tools-line-bot': false, 'tools-coupon': false, 'tools-tax': false });
    await page.goto('/?tab=check-thuong');
    await expect(page).toHaveURL(/tab=reports/, { timeout: 30_000 }); // mọi tab đứng trước đều tắt → tới Báo cáo khai thác
    await expect(page.getByText(KHONG_404)).toHaveCount(0);
});

test('tắt hết mọi tính năng: chuyển sang Giới thiệu', async ({ page }) => {
    await tatTinhNang(page, Object.fromEntries(['check-thuong', 'thuong', 'reports', 'tools-line-bot', 'tools-coupon', 'tools-tax', 'tools-print-sticker', 'tools-phanca'].map(k => [k, false])));
    await page.goto('/?tab=check-thuong');
    await expect(page).toHaveURL(/tab=help/, { timeout: 30_000 });
    await expect(page.getByText(KHONG_404)).toHaveCount(0);
});

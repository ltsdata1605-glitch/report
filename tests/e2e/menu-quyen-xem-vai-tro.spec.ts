import { expect, test } from '@playwright/test';
import { vaoApp } from './helpers/phienGia';

/**
 * 2026-10-30: quyền XEM chức năng theo vai trò. Người dùng giả là vai trò quản lý; "Thưởng" chỉ cho quản trị hệ thống → quản lý mở
 * ?tab=thuong phải chuyển sang tính năng đầu tiên được xem (Check thưởng); quản trị vẫn mở được. (Trước 2026-12-30 kiểm bằng màn Phân tích, đã xoá.)
 */
test.use({ viewport: { width: 1366, height: 900 } });
for (const [vaiTro, dich] of [['manager', /tab=check-thuong/], ['admin', /tab=thuong/]] as const) {
    test(`chức năng chỉ cho quản trị: ${vaiTro === 'admin' ? 'quản trị vẫn mở được' : 'quản lý bị chuyển sang tính năng được xem'}`, async ({ page }) => {
        await vaoApp(page, '/', { vaiTro });
        await page.evaluate(() => localStorage.setItem('ycx_system_menu_config_v1', JSON.stringify({
            features: {}, featureRoles: { thuong: [] }, updatedAt: new Date().toISOString(),
        })));
        await page.goto('/?tab=thuong');
        await page.waitForTimeout(3000); // chờ qua lượt chuyển tab của Tab Guard rồi mới xem đứng ở đâu
        await expect(page).toHaveURL(dich, { timeout: 30_000 });
    });
}

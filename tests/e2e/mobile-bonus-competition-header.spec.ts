import { test, expect } from '@playwright/test';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * Đầu bảng Thưởng trên điện thoại. 4 bài Thi đua (bảng, So sánh, Cá nhân, thanh công cụ) đã xoá ngày 2026-12-30 cùng màn Report BI
 * (eb1fa51). Bài Thưởng trước mở `?tab=employees` khi CHƯA đăng nhập nên không thấy bảng nào và luôn xanh; nay vào đúng tab Thưởng.
 */
test('BonusTab: Thu cong & Tu dong bi an tren mobile, nut con lai nam ben phai', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await vaoApp(page, '/?tab=thuong');
    await gieoNhanVienGia(page);
    await expect(page.locator('table').getByText(/Văn A/).first()).toBeVisible({ timeout: 20_000 });

    await expect(page.getByRole('button', { name: /^Thủ công$/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Tự động(?! xuất ảnh)/i }).locator('visible=true')).toHaveCount(0);

    const xuatAnh = (await page.getByRole('button', { name: 'Xuất ảnh báo cáo' }).first().boundingBox())!;
    expect(xuatAnh.x, 'nút còn lại nằm bên phải').toBeGreaterThan(390 / 2);
});

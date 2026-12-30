import { test, expect } from '@playwright/test';
import { vaoApp } from './helpers/phienGia';

test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
});

// Từ khi Phân tích / Report BI xoá khỏi thanh dưới (eb1fa51), Báo cáo được đưa lên ô trống thứ 3 của thanh (navThayThe.ts) nên không còn trong sheet.
test('Báo cáo ở thanh dưới, không lặp trong nhóm Công cụ của sheet Thêm mobile', async ({ page }) => {
    await vaoApp(page, '/?tab=check-thuong');

    // Nút "Khác" trên thanh tab dưới
    const moreBtn = page.getByRole('button', { name: 'Khác' });
    await expect(moreBtn).toBeVisible({ timeout: 10000 });
    await moreBtn.click();

    // Chờ sheet "Thêm" mở ra
    const dialog = page.getByRole('dialog', { name: 'Thêm' });
    await expect(dialog).toBeVisible({ timeout: 10000 });

    // Xác nhận nhóm Công cụ có heading và nút Báo cáo
    await expect(dialog.getByRole('heading', { name: 'Công cụ' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Điều hướng chính' }).getByText('Báo cáo', { exact: true })).toBeAttached();
    await expect(dialog.getByRole('button', { name: 'Báo cáo' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'In Sticker' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Phân ca' })).toBeVisible();

    // Xác nhận nhóm Hệ thống có heading và các nút
    await expect(dialog.getByRole('heading', { name: 'Hệ thống' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Phân quyền' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Giới thiệu' })).toBeVisible();

    // Chụp ảnh bằng chứng — vào thư mục kết quả của bài (đường dẫn máy Mac cũ không có trên CI → ENOENT, 2026-10-27)
    await page.screenshot({ path: test.info().outputPath('bao-cao-chuyen-len-nhom-cong-cu.png') });
});

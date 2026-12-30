import { expect, test } from '@playwright/test';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * Khung Auto Sync trên laptop (components/layout/GlobalAutoSyncDock.tsx). 4 bài "Phân tích: … YCX …" của file này đã xoá ngày 2026-12-30
 * cùng màn Phân tích (eb1fa51, nút YCX cũng bỏ khỏi khung); phía tab report.mwgroup.vn của userscript vẫn có test riêng:
 * ycx-tu-dong-report-mwg.spec.ts. Hai bài còn lại chạy với nút Đổ Thưởng, nút MWG còn lại của khung.
 */
test('Auto Sync: chưa cài userscript → bấm nút hiện hướng dẫn cài, KHÔNG mở tab MWG', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await vaoApp(page, '/?tab=check-thuong');
    await gieoNhanVienGia(page);
    const dock = page.getByTestId('ycx-auto-dock');
    await expect(dock).toBeVisible();
    let moPopup = false;
    page.on('popup', () => { moPopup = true; });
    await dock.getByRole('button', { name: /Đổ Thưởng/ }).first().click();
    const chonNgay = page.getByRole('dialog', { name: 'Chọn thời gian đổ thưởng' });
    await chonNgay.getByRole('button', { name: /^(Chạy|Bắt đầu)/ }).last().click();
    await expect(page.getByRole('dialog', { name: /Cài đặt Tampermonkey/ })).toBeVisible();
    await page.waitForTimeout(500);
    expect(moPopup).toBe(false);
});

test('Auto Sync: màn 1366px → khung thu gọn thành cột icon, mở tạm được', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await vaoApp(page, '/?tab=check-thuong');
    const dock = page.getByTestId('ycx-auto-dock');
    await expect(dock).toBeVisible();
    const box = await dock.boundingBox();
    expect(box!.width).toBeLessThan(80);
    await dock.getByRole('button', { name: 'Mở rộng khung Auto Sync' }).click();
    await expect(dock).toContainText('AUTO SYNC');
    await expect(dock).toContainText('Đổ Thưởng');
    await dock.getByRole('button', { name: 'Thu gọn dock' }).click();
    await expect(dock).not.toContainText('Đổ Thưởng');
    expect((await dock.boundingBox())!.width).toBeLessThan(80);
});

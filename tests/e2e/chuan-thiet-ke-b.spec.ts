import { expect, test } from '@playwright/test';
import { napFileThuong, taoFileThuong } from './helpers/checkThuongNative';
import { vaoApp } from './helpers/phienGia';

/**
 * Chuẩn thiết kế (B) — chủ dự án chốt 2026-10-07 (DESIGN_SYSTEM.md mục 3): đo KIỂU TÍNH TOÁN THẬT trên
 * màn hình có dữ liệu mẫu, không chỉ đọc class. Từ 2026-12-30 đo ở Check thưởng (màn Phân tích đã xoá, eb1fa51).
 *   nút dùng chung 8px · thẻ KPI 16px · modal 16px (desktop)
 */
test('bo góc theo thang chuẩn: nút 8px, thẻ KPI 16px, modal 16px', async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    await vaoApp(page, '/?tab=check-thuong');
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐMX Trần Hưng Đạo']));

    const radius = (sel: string) => page.locator(sel).first().evaluate(el => getComputedStyle(el).borderTopLeftRadius);
    await page.getByRole('button', { name: 'Top thưởng', exact: true }).click();
    await expect(page.locator('.kpi-overview-card').first()).toBeVisible({ timeout: 20_000 });
    const kpi = await radius('.kpi-overview-card');
    console.log('BO GÓC — thẻ KPI:', kpi);
    expect(kpi).toBe('16px');
    await page.screenshot({ path: 'test-results/chuan-b/check-thuong.png' });

    // Khung KHỐI DỮ LIỆU lớn trên laptop cố ý VUÔNG (giữ quy ước hiện tại — DESIGN_SYSTEM.md mục 3).
    // Mở modal dùng chung "Hẹn giờ tự chạy" (nút đồng hồ trên khung Auto Sync).
    await page.getByRole('button', { name: 'Mở rộng khung Auto Sync' }).click();
    await page.getByTestId('sched-bonus').click();
    const dialog = page.locator('[role="dialog"][aria-modal="true"]').first();
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    const modal = await dialog.evaluate(el => getComputedStyle(el).borderTopLeftRadius);
    console.log('BO GÓC — modal:', modal);
    expect(modal).toBe('16px');
    // Nút dùng chung (kiểu chuẩn, không phải 'unstyled'): đo nút trong modal.
    const btn = await dialog.locator('[data-ui="shared"]:not(.rounded-full):not([class*="rounded-none"])').first()
        .evaluate(el => getComputedStyle(el).borderTopLeftRadius);
    console.log('BO GÓC — nút:', btn);
    expect(btn).toBe('8px');
    await page.screenshot({ path: 'test-results/chuan-b/modal.png' });
});

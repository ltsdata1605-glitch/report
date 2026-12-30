import { test, expect } from '@playwright/test';
import { moCheckThuong, napFileThuong, taoFileThuong } from './helpers/checkThuongNative';

/**
 * Thẻ KPI tổng quan bo tròn 16px (rounded-2xl) — `npm run test:verify-silent` chạy file này. Các bước đo trên Phân tích và Report BI đã
 * xoá ngày 2026-12-30 cùng hai màn đó (eb1fa51); phần Check thưởng giữ lại và nạp file thưởng giả nên không cần hồ sơ Chrome thật nữa.
 */
test('Kiểm thử thực tế: Thẻ KPI trong Check thưởng phải bo tròn 16px (rounded-2xl)', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await moCheckThuong(page);
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '920 - ĐMM Thử']));
    await page.getByRole('button', { name: /Top thưởng/i }).first().click();
    const the = page.locator('.kpi-overview-card');
    await expect(the.first()).toBeVisible({ timeout: 15_000 });
    const soThe = await the.count();
    expect(soThe, 'Check thưởng phải có thẻ KPI').toBeGreaterThanOrEqual(1);
    for (let i = 0; i < soThe; i++) await expect(the.nth(i), `Thẻ Check thưởng #${i + 1}`).toHaveCSS('border-radius', '16px');
    await page.screenshot({ path: test.info().outputPath('kpi-check-thuong.png') });
});

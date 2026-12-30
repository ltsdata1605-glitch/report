import { expect, test } from '@playwright/test';
import { appPath } from './helpers/appBase';
import { vaoApp } from './helpers/phienGia';

/**
 * Test hồi quy cho các tab chạy bằng <iframe> — sinh ra sau một sự cố THẬT:
 *
 * CSP bật ở Đợt 2 (index.html) khai `frame-src` mà QUÊN `'self'` và `https://*.run.app`,
 * khiến 2 tính năng hỏng HOÀN TOÀN mà không ai phát hiện: Check Thưởng (iframe nội bộ
 * /check-thuong.html) và Hoàn thuế (iframe ra Cloud Run). Lý do không ai phát hiện: lúc đó
 * KHÔNG có test nào phủ 2 tab này, và trình duyệt không báo lỗi ồn ào — iframe chỉ lặng lẽ
 * thành `chrome-error://chromewebdata/`.
 *
 * Dấu hiệu nhận biết dùng ở đây: iframe bị chặn có URL `chrome-error://...` thay vì URL thật.
 */

test.describe('Tab dùng iframe không bị CSP chặn', () => {
    test('Check Thưởng chạy NGAY TRONG app (không còn iframe), không khung nào bị CSP chặn', async ({ page }) => {
        // Chủ dự án chuyển Check Thưởng sang component React gốc (features/check-thuong, 2026-10-11) — tab không còn nhúng
        // iframe /check-thuong.html. Test cũ chờ thẻ iframe đó nên đỏ từ khi đổi; kiểm đúng hiện trạng (như tab Tính thuế).
        await vaoApp(page, '/?tab=check-thuong');

        // Chưa có dữ liệu → ô nạp file của màn trống (chỉ chọn file, không cần đăng nhập).
        await expect(page.locator('input[type="file"][accept*=".xlsx"]').first()).toBeAttached({ timeout: 30_000 });
        await expect(page.locator('iframe[src*="check-thuong"]')).toHaveCount(0);
        const urls = page.frames().map(f => f.url());
        expect(urls.some(u => u.startsWith('chrome-error')), `có khung bị chặn. URLs: ${JSON.stringify(urls)}`).toBe(false);
    });

    test('Tính thuế chạy NGAY TRONG app (không còn iframe Cloud Run), không khung nào bị CSP chặn', async ({ page }) => {
        // Tab 'tools-tax' từng nhúng iframe ra Cloud Run (*.run.app); nay App.tsx render thẳng
        // <TaxCalculatorView /> và trong code không còn chỗ nào nạp *.run.app — test cũ chờ thẻ iframe
        // đó nên đỏ từ khi đổi (cập nhật 2026-09-28). Kiểm đúng hiện trạng thay vì thứ đã bị gỡ.
        await vaoApp(page, '/?tab=tools-tax');

        await expect(page.getByTestId('tax-result-panel')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('iframe[src*="run.app"]')).toHaveCount(0);
        const urls = page.frames().map(f => f.url());
        expect(urls.some(u => u.startsWith('chrome-error')), `có khung bị chặn. URLs: ${JSON.stringify(urls)}`).toBe(false);
    });


    /**
     * Check Thưởng parse file Excel người dùng tải lên, mà xlsx 0.18.5 dính CVE-2023-30533 (Prototype Pollution)
     * + CVE-2024-22363 (ReDoS). Test này khoá phiên bản đã vá để không ai vô tình hạ ngược.
     * 2026-11-06: bản cũ đọc thư viện CDN ở /check-thuong.html nên đỏ từ khi trang đó chuyển về app (2026-10-30).
     * Bản React nạp bằng `import('xlsx')` (checkThuongParser.ts) nên đo đúng gói đó, lấy từ dev server.
     */
    test('Check Thưởng dùng xlsx đã vá lỗ hổng (>= 0.20.3), không phải bản 0.18.5', async ({ page }) => {
        await page.goto('/?tab=check-thuong');
        const version = await page.evaluate(async (duongDan) => (await import(duongDan) as { version?: string }).version, appPath('/@id/xlsx'));
        expect(version, 'không nạp được thư viện xlsx mà Check Thưởng dùng').toBeTruthy();
        expect(version, `xlsx ${version} vẫn dính CVE — phải dùng >= 0.20.3 từ cdn.sheetjs.com`).not.toBe('0.18.5');
        const [maj, min] = String(version).split('.').map(Number);
        expect(maj > 0 || min >= 20, `phiên bản xlsx quá cũ: ${version}`).toBe(true);
    });
});

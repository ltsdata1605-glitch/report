import { expect, test } from '@playwright/test';
import { APP_BASE } from './helpers/appBase';

/**
 * Lớp phủ "đang xuất ảnh" (services/uiService.ts) khi xuất nhiều ảnh liên tiếp trên ĐIỆN THOẠI (2026-09-30). Bài "xuất hàng loạt nhân
 * viên: một nút, một lượt chia sẻ đủ ảnh" đi qua màn Phân tích nên đã xoá ngày 2026-12-30 cùng màn đó (eb1fa51).
 * Chromium giả lập iPhone — không phải Safari thật; check.yml chạy thêm bài này trên WebKit.
 */
test.use({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
});

test('lớp phủ xuất ảnh: hiện lại ngay sau khi ẩn thì KHÔNG bị gỡ theo hẹn cũ', async ({ page }) => {
    await page.goto('/');
    const conLopPhu = await page.evaluate(async (B) => {
        const ui = await import(B + 'services/uiService.ts' as string);
        ui.showExportOverlay('Lô 1');
        await new Promise(r => setTimeout(r, 50));
        ui.hideExportOverlay();
        await new Promise(r => setTimeout(r, 50));
        ui.showExportOverlay('Lô 2');
        await new Promise(r => setTimeout(r, 400));
        const el = document.getElementById('export-overlay');
        const ketQua = { coLopPhu: !!el, chu: el?.textContent || '' };
        ui.hideExportOverlay();
        return ketQua;
    }, APP_BASE);
    expect(conLopPhu.coLopPhu).toBe(true);
    expect(conLopPhu.chu).toContain('Lô 2');
});

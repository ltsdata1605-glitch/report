import { test, expect, type Page } from '@playwright/test';
import { napFileThuong, taoFileThuong } from './helpers/checkThuongNative';
import { vaoApp } from './helpers/phienGia';

/**
 * CHUẨN HOÁ ICON — Giai đoạn 1: điều hướng (2026-10-02, chủ dự án duyệt thang size 16/18 và mốc lg).
 *
 * Trước khi sửa: thanh trái 22px, thanh dưới 22px nét 1.8/2.5, header 16px, In Sticker là `Sticker`
 * ở thanh trái nhưng `Printer` ở thanh dưới, Report BI dùng icon người. Test chặn quay lại:
 *   - cùng một tab = cùng một icon ở thanh trái, thanh dưới và ô icon trang trên thanh tiêu đề mobile;
 *   - size đúng token (`lg`: 20 laptop / 22 mobile; ô icon trang `md`: 18 mobile), nét luôn 2;
 *   - không còn icon dấu-hỏi dự phòng (tên icon gõ sai từng âm thầm ra HelpCircle).
 */
async function vaoDungThu(page: Page) {
    await vaoApp(page, '/?tab=check-thuong');
    await page.waitForTimeout(2500);
}

async function doIcon(page: Page, selector: string) {
    return page.$$eval(selector, (els) => els
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
        .map((el) => {
            const r = el.getBoundingClientRect();
            return { name: el.getAttribute('data-icon'), w: r.width, h: r.height, stroke: el.getAttribute('stroke-width') };
        }));
}

for (const width of [360, 390, 430]) {
    test(`điện thoại ${width}px: thanh dưới + ô icon trang đúng icon và size`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await vaoDungThu(page);

        // Thanh tab dưới: icon cỡ `lg` 22px (to rõ nét, thanh thoát theo yêu cầu tăng kích thước).
        const nav = await doIcon(page, 'nav.mobile-chrome svg.ycx-icon');
        expect(nav.map((i) => i.name)).toEqual(['navRewardCheck', 'trophy', 'navReports', 'navTools']);
        for (const i of nav) {
            expect([i.w, i.h], i.name!).toEqual([22, 22]);
            expect(i.stroke, i.name!).toBe('2');
        }

        // Ô icon trang trên thanh tiêu đề mobile (App.tsx) dùng chung map với thanh dưới.
        const top = await doIcon(page, 'div.mobile-chrome.sticky svg.ycx-icon[data-icon^="nav"]');
        expect(top[0]).toMatchObject({ name: 'navRewardCheck', w: 18, h: 18 });

        // Nút bấm thanh dưới nhỏ gọn (h >= 32px), có .ycx-hit nới vùng chạm cảm ứng 44px
        const tapH = await page.$$eval('nav.mobile-chrome button', (b) => b.map((x) => x.getBoundingClientRect().height));
        for (const h of tapH) expect(h).toBeGreaterThanOrEqual(32);

        // Bảng "Khác" (GĐ4: sheet danh sách nhóm kiểu Cài đặt iOS): mọi icon công cụ cùng hình với Sidebar, cùng cỡ `sm` (16px)
        // trong ô màu 28px của ListRow.
        await page.locator('nav.mobile-chrome button').last().click();
        // Chờ sheet mở XONG rồi mới đo (2026-10-27): 600 ms cứng không đủ khi máy bận — đo dưới tải 4 luồng ra 0 icon.
        await expect.poll(async () => (await doIcon(page, '[role="dialog"] svg.ycx-icon[data-icon^="nav"]')).length, { timeout: 15_000 })
            .toBeGreaterThanOrEqual(7);
        await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 })
            .toBe(0);
        const sheet = await doIcon(page, '[role="dialog"] svg.ycx-icon[data-icon^="nav"]');
        // Còn 7 mục (trước là 9): So sánh giá đã xoá (cef189e), Báo cáo lên thanh dưới. Kiểm đủ TÊN thay vì chỉ đếm.
        expect(sheet.map((i) => i.name).sort()).toEqual(['navCoupon', 'navHelp', 'navLineBot', 'navPermissions', 'navShiftSchedule', 'navStickerPrint', 'navTax']);
        for (const i of sheet) expect([i.w, i.h], i.name!).toEqual([16, 16]);
        if (width === 390) await page.screenshot({ path: `test-results/icon-nav-${width}.png` });
    });
}

test('laptop 1366px: dock trái đúng icon, cỡ xl 24px; header 16px; không có icon dự phòng', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await vaoDungThu(page);

    const side = await doIcon(page, 'aside svg.ycx-icon[data-icon^="nav"]');
    // 8fc0db1 (2026-11-09): mọi công cụ ra thẳng dock, không còn nhóm "Công cụ"; Phân tích / Report BI đã xoá (eb1fa51).
    expect(side.map((i) => i.name)).toEqual(expect.arrayContaining(['navRewardCheck', 'navReports', 'navStickerPrint', 'navShiftSchedule']));
    expect(side.map((i) => i.name)).not.toContain('navTools');
    // Dock nổi của chủ dự án (1e97ab0, 2026-10-12): icon `xl` 24px cho dễ nhìn/dễ bấm; mục đang chọn phóng 105% (25,2px).
    for (const i of side) {
        expect([24, 25.2], i.name!).toContain(Math.round(i.w * 10) / 10);
        expect(i.h, i.name!).toBeCloseTo(i.w, 1);
        expect(i.stroke).toBe('2');
    }

    // Thanh công cụ header (portal vào #global-header-actions): mọi icon cỡ md = 16px trên laptop. Đo ở Check thưởng có dữ liệu (chưa nạp thì header trống).
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐMX Trần Hưng Đạo']));
    await expect.poll(async () => (await doIcon(page, '#global-header-actions svg.ycx-icon')).length, { timeout: 15_000 }).toBeGreaterThan(0);
    const header = await doIcon(page, '#global-header-actions svg.ycx-icon');
    expect(header.length).toBeGreaterThan(0);
    for (const i of header) expect([i.w, i.h], i.name!).toEqual([16, 16]);

    // Icon dấu hỏi dự phòng của components/common/Icon.tsx không được xuất hiện ở khung điều hướng.
    const fallback = await page.$$eval('aside svg.lucide-circle-help, #global-header-actions svg.lucide-circle-help', (e) => e.length);
    expect(fallback).toBe(0);
    await page.screenshot({ path: 'test-results/icon-nav-1366.png', clip: { x: 0, y: 0, width: 1366, height: 420 } });

    const dock = page.locator('aside').first();
    await expect(dock.getByRole('button', { name: 'Báo cáo khai thác', exact: true }).locator('svg[data-icon="navReports"]')).toBeVisible();
});

import { test, expect, type Page } from '@playwright/test';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * REPORT BI TRÊN IPHONE — chủ dự án yêu cầu 2026-09-26: "tối ưu giao diện mobile dùng trên iPhone",
 * "tiêu đề, icon, nút chức năng — fix size lại cho phù hợp chế độ mobile".
 *
 * Đo thật TRƯỚC khi sửa (iPhone 15 393x852 và iPhone SE 375x667 cho kết quả GIỐNG HỆT nhau):
 *   - 71 chỗ chữ dưới 11px, nhỏ nhất 8px — do BiWrapper.tsx chèn CSS `!important` ép nhỏ CHỈ trên
 *     mobile (text-[11px] -> 9px, text-[10px] -> 8px), phá đúng quy tắc "nhỏ nhất 11px" của
 *     CLAUDE.md mục 2 ở nơi chữ khó đọc nhất.
 *   - 20 nút nhỏ hơn 44x44px, gồm CẢ 3 nút điều hướng chính (Siêu thị/Nhân viên/Cập nhật) chỉ 28x24.
 *
 * Test này chặn việc quay lại tình trạng đó.
 */

// Màn cảm ứng như iPhone thật (vùng chạm ::after chỉ bật với `pointer: coarse`).
test.use({ isMobile: true, hasTouch: true });

/** Chữ nhỏ hơn 11px và nút nhỏ hơn 44px ĐANG hiển thị trên màn */
async function doViPham(page: Page) {
    return page.evaluate(() => {
        const nhin = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const chuQuaNho = Array.from(document.querySelectorAll('*'))
            .filter(el => nhin(el) && el.children.length === 0 && !!el.textContent?.trim()
                && parseFloat(getComputedStyle(el).fontSize) < 11)
            .map(el => `${Math.round(parseFloat(getComputedStyle(el).fontSize))}px:${(el.textContent || '').trim().slice(0, 20)}`);
        // Vùng chạm THẬT = khung nút + lớp ::after vô hình nới ra (ycx-hit / thanh trên — chỉ có trên màn cảm ứng): nút nhìn
        // 32px nhưng chạm được 44px là đạt chuẩn Apple, giữ cỡ nhìn thấy của chủ dự án (GĐ5–GĐ6).
        const cao = (el: Element) => {
            const r = el.getBoundingClientRect(); const a = getComputedStyle(el, '::after');
            if (a.content === 'none' || a.position !== 'absolute') return r.height;
            const px = (v: string) => parseFloat(v) || 0;
            return r.height + Math.max(0, -px(a.top)) + Math.max(0, -px(a.bottom));
        };
        const nutQuaNho = Array.from(document.querySelectorAll('button')).filter(el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && cao(el) < 43.5;
        }).map(el => `${(el.textContent || '').trim().slice(0, 14) || el.getAttribute('title') || '[icon]'}:${Math.round(cao(el))}px`);
        return {
            chuQuaNho, nutQuaNho,
            tranNgang: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
    });
}

// Report BI đã xoá khỏi app (eb1fa51, 2026-11-14), phần Nhân viên › Thưởng của nó thành tab Thưởng → bài này đo tab đó từ 2026-12-30.
test('Thưởng (phần còn lại của Report BI) trên iPhone: không còn chữ dưới 11px, không tràn ngang', async ({ page }) => {
    test.setTimeout(150000);
    await page.setViewportSize({ width: 393, height: 852 }); // iPhone 15
    await vaoApp(page, '/?tab=thuong');
    await gieoNhanVienGia(page);
    await expect(page.getByText(/Văn A|A\.\s*/).first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    const nhanVien = await doViPham(page);
    console.log(`TAB THƯỞNG — chữ <11px: ${nhanVien.chuQuaNho.length} | nút <44px: ${nhanVien.nutQuaNho.length} ${JSON.stringify(nhanVien.nutQuaNho)}`);
    expect(nhanVien.chuQuaNho).toEqual([]);
    expect(nhanVien.tranNgang).toBe(false);

    // Trước khi sửa: 20 nút. Ngưỡng 8 để chặn tái diện; số còn lại là icon nhỏ nằm trong dòng dữ
    // liệu của bảng (ép 44px ở đó sẽ phá mật độ bảng — xem ghi chú ở components/shared/ui/Button.tsx).
    expect(nhanVien.nutQuaNho.length).toBeLessThanOrEqual(8);
});

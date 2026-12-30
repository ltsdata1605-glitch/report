import { test, expect } from '@playwright/test';
import { auditIcons, type IconAuditResult } from './helpers/iconAudit';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * CHUẨN HOÁ ICON — Giai đoạn 4: audit icon Report BI ở điện thoại và laptop. Cùng tiêu chí với icon-audit-man-goc (xem
 * helpers/iconAudit.ts). Report BI đã xoá khỏi app (eb1fa51, 2026-11-14), chỉ còn phần Thưởng thành tab riêng → từ 2026-12-30 đo tab
 * Thưởng ở cả 2 trạng thái: chưa có danh sách nhân viên và đã có bảng thưởng.
 */
for (const [label, width] of [['điện thoại 390', 390], ['laptop 1366', 1366]] as const) {
    test(`audit icon Thưởng — ${label}`, async ({ page }) => {
        test.setTimeout(180_000);
        await page.setViewportSize({ width, height: 900 });
        await vaoApp(page, '/?tab=thuong');
        const mobile = width < 1024;
        const ketQua: Record<string, IconAuditResult> = {};
        const chup = async (key: string) => {
            ketQua[key] = await auditIcons(page, mobile);
            await page.screenshot({ path: `test-results/icon-audit-bi-${key}-${width}.png` });
        };
        await expect(page.getByRole('heading', { name: 'Chưa có danh sách nhân viên' })).toBeVisible({ timeout: 30_000 });
        await chup('thuong-trong');
        await gieoNhanVienGia(page);
        await expect(page.getByText(/A\.\s*|Văn A/).first()).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(1000);
        await chup('thuong');
        console.log(`AUDIT THƯỞNG ${label}\n` + JSON.stringify(ketQua, null, 1));
        for (const [man, r] of Object.entries(ketQua)) {
            expect(r.legacy, `${man}: icon chưa qua AppIcon`).toEqual([]);
            expect(r.lech, `${man}: icon lệch dọc trong nút`).toEqual([]);
            expect(r.nutChuNhoHon, `${man}: icon trong nút có chữ nhỏ hơn md`).toEqual([]);
            expect(r.vungCham, `${man}: nút chỉ có icon dưới 44px trên điện thoại`).toEqual([]);
        }
    });
}

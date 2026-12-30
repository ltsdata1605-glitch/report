import { expect, test } from '@playwright/test';

/**
 * GĐ6 (KE_HOACH_GIAO_DIEN_APPLE.md mục 1) — vùng chạm `ycx-hit` dùng chung trên iPhone. 4 bài kiểm chính màn Report BI đã xoá ngày
 * 2026-12-30 cùng màn đó (eb1fa51); bài còn lại dựng thẳng nút `ycx-hit` trên trang nên không cần đăng nhập.
 */
test.describe('iPhone SE 375×667 (cảm ứng)', () => {
    test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

    test('vùng chạm ycx-hit: nút lồng bên trong (vd "×" trong viên "Cùng kỳ") vẫn bấm trúng chính nó', async ({ page }) => {
        await page.goto('/');
        const kq = await page.evaluate(() => {
            const cha = document.createElement('button');
            cha.className = 'ycx-hit';
            cha.style.cssText = 'position:fixed;z-index:2147483000;top:200px;left:20px;height:32px;padding:0 12px;display:inline-flex;align-items:center;gap:6px;background:#fff';
            cha.textContent = 'Cùng kỳ';
            const con = document.createElement('span');
            con.setAttribute('role', 'button');
            con.textContent = '×';
            con.style.cssText = 'display:inline-flex;padding:2px 4px';
            cha.appendChild(con);
            document.body.appendChild(cha);
            const r = con.getBoundingClientRect();
            const trung = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            const rc = cha.getBoundingClientRect();
            const a = getComputedStyle(cha, '::after');
            return { trungCon: trung === con, vungCao: rc.height - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0) };
        });
        expect(kq.trungCon, 'chạm "×" lại trúng lớp vô hình của nút cha').toBe(true);
        expect(kq.vungCao).toBeGreaterThanOrEqual(43.5);
    });
});

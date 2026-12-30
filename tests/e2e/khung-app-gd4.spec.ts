import { expect, test, type Page } from '@playwright/test';
import { vaoLoiKiemThu } from './helpers/loiKiemThu';
import { napFileThuong, taoFileThuong } from './helpers/checkThuongNative';
import { choVaoApp, vaoApp } from './helpers/phienGia';

/**
 * GĐ4 — Khung ứng dụng (KE_HOACH_GIAO_DIEN_APPLE.md mục 3.2–3.5, 2026-10-12). Kiểm HÀNH VI + số đo thật của khung app mới:
 *  - Thanh trên iPhone (`MobileNavBar`): tiêu đề 17px viết như câu, vật liệu mờ, chuông 44×44; nút của màn khai báo qua
 *    `usePageActions` → [nút chính] [⋯] — không đè chuông, không tràn ngang ở iPhone SE.
 *  - Thanh tab dưới: vật liệu mờ, mục đang chọn `aria-current="page"`; bảng "Khác" là sheet dùng chung + danh sách nhóm.
 *  - Chuông trên iPhone mở sheet "Thông báo" (Esc / nền để đóng).
 *  - Laptop: logo bật/tắt dock điều hướng và NHỚ trạng thái; màn có cụm nút laptop riêng của chủ dự án thì khung không vẽ trùng.
 *  - Thư viện motion KHÔNG còn nằm trên đường mở app.
 * Viết ban đầu trên màn Phân tích; màn đó đã xoá (eb1fa51, 2026-11-14) nên từ 2026-12-30 đo trên Phân ca (màn đang dùng đủ nút chính +
 * menu ⋯ của `usePageActions`) và Check thưởng (màn mặc định) — vẫn cùng các component khung.
 * Chạy trên dev server: URL module là đường dẫn nguồn → đếm được thư viện nào đã tải.
 */

async function moCheckThuongCoDuLieu(page: Page) {
    await vaoApp(page, '/?tab=check-thuong');
    await napFileThuong(page, taoFileThuong());
}

test.describe('iPhone SE 375×667 (cảm ứng)', () => {
    test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

    test('thanh trên Phân ca: tiêu đề 17px, cụm con nhộng [Nhập nhân viên] [⋯] [chuông] 32px chuẩn Apple HIG (vùng chạm ::after ≥ 43.5px), không tràn ngang', async ({ page }) => {
        await vaoApp(page, '/?tab=tools-phanca');
        const bar = page.locator('[data-app-chrome="topbar"]');
        const h1 = bar.getByRole('heading', { level: 1 });
        await expect(h1).toHaveText('Phân ca');
        await expect(h1).toHaveCSS('font-size', '17px');
        expect(await bar.evaluate(el => getComputedStyle(el).backdropFilter || getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter'))).toContain('blur');

        // Cụm hành động được gom vào thanh con nhộng bo tròn rounded-full chuẩn iOS Navigation Capsule
        await expect(bar.getByRole('button', { name: 'Thêm thao tác', exact: true })).toBeVisible({ timeout: 30_000 }); // Phân ca nạp lười
        const capsule = bar.locator('[data-navbar-actions]');
        expect(await capsule.evaluate(el => getComputedStyle(el).borderRadius)).toBe('9999px');

        const nut = ['Nhập nhân viên', 'Thêm thao tác', 'Thông báo'];
        for (const ten of nut) {
            const b = bar.getByRole('button', { name: ten, exact: true });
            await expect(b, ten).toBeVisible();
            const hop = (await b.boundingBox())!;
            expect(Math.min(hop.width, hop.height), `${ten} kích thước thị giác < 30`).toBeGreaterThanOrEqual(30);
            expect(Math.max(hop.width, hop.height), `${ten} kích thước thị giác > 36`).toBeLessThanOrEqual(36);
            expect(hop.x + hop.width, `${ten} lọt khỏi màn`).toBeLessThanOrEqual(375);
            // Vùng chạm vô hình ::after trên màn cảm ứng đạt chuẩn Apple HIG >= 43.5px
            const vung = await b.evaluate(el => {
                const r = el.getBoundingClientRect(); const a = getComputedStyle(el, '::after');
                const px = (v: string) => parseFloat(v) || 0;
                return { w: r.width - px(a.left) - px(a.right), h: r.height - px(a.top) - px(a.bottom), content: a.content };
            });
            expect(vung.content, `${ten} thiếu ::after`).not.toBe('none');
            expect(vung.h, `${ten} vùng chạm ::after < 43.5`).toBeGreaterThanOrEqual(43.5);
        }
        // Khe portal cũ trống — màn đã khai báo qua usePageActions thì không nhét nút vào thanh trên.
        expect(await page.locator('#mobile-topbar-actions').evaluate(e => e.children.length)).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

        // ⋯ → action sheet chia nhóm, nhóm cuối là việc xoá (đỏ)
        await bar.getByRole('button', { name: 'Thêm thao tác' }).click();
        const sheet = page.locator('[data-action-sheet]');
        await expect(sheet).toBeVisible();
        await expect(sheet.getByRole('menuitem', { name: /Ảnh lịch theo tuần/ })).toBeVisible();
        await expect(sheet.getByRole('menuitem', { name: /Ca xoay/ })).toBeVisible();
        await expect(sheet.getByRole('menu').last().getByRole('menuitem')).toHaveText(/Xoá|Xóa/);
        await sheet.getByRole('button', { name: 'Huỷ' }).click();
        await expect(sheet).toHaveCount(0);

        // Nút trong cụm bấm được thật (không bị chuông/lớp khác đè): nút chính mở hộp chọn file nhân viên của Phân ca
        const chonFile = page.waitForEvent('filechooser', { timeout: 10_000 });
        await bar.getByRole('button', { name: 'Nhập nhân viên', exact: true }).click();
        await chonFile;
    });

    test('tab khác không hiện nút của Check thưởng (khai báo gỡ khi tab ẩn)', async ({ page }) => {
        await moCheckThuongCoDuLieu(page);
        const bar = page.locator('[data-app-chrome="topbar"]');
        await expect(bar.getByRole('button', { name: 'Tải file khác' })).toBeVisible();
        await expect(page.locator('[data-page-actions="mobile"]')).toHaveCount(1);
        await page.locator('nav[data-app-chrome="tabbar"]').getByRole('button', { name: 'Thưởng', exact: true }).click();
        await expect(bar.getByRole('heading', { level: 1 })).toHaveText('Hiệu suất thưởng');
        await expect(bar.getByRole('button', { name: 'Tải file khác' })).toHaveCount(0);
        await expect(page.locator('[data-page-actions="mobile"]')).toHaveCount(0);
    });
});

test.describe('iPhone 16 Pro Max 440×956 (cảm ứng)', () => {
    test.use({ viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true });

    test('thanh tab: vật liệu mờ, mục đang chọn aria-current; "Khác" là sheet danh sách nhóm, chọn mục thì chuyển tab + đóng', async ({ page }) => {
        await vaoApp(page, '/?tab=check-thuong');
        const nav = page.locator('nav[data-app-chrome="tabbar"]');
        await expect(nav.getByRole('button', { name: 'Check thưởng', exact: true })).toHaveAttribute('aria-current', 'page');
        // Liquid Glass (2026-10-28): kính nằm ở 2 bề mặt trong <nav> — viên tab chính + nút tròn "Khác" — đều phải có làm mờ nền.
        const kinh = nav.locator('[data-glass]');
        await expect(kinh).toHaveCount(2);
        for (const k of await kinh.all()) {
            expect(await k.evaluate(el => getComputedStyle(el).backdropFilter || getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter'))).toContain('blur');
        }
        // Chủ dự án c9bfa6d (2026-10-17): mục tab NHÌN THẤY 38px + `ycx-hit` (vùng chạm vô hình 44) — đo VÙNG CHẠM, không đo hộp.
        for (const b of await nav.getByRole('button').all()) {
            const vung = await b.evaluate((el) => {
                const r = el.getBoundingClientRect(); const a = getComputedStyle(el, '::after');
                const px = (v: string) => parseFloat(v) || 0;
                const mo = a.content !== 'none' && a.position === 'absolute';
                return mo ? r.height - px(a.top) - px(a.bottom) : r.height;
            });
            expect(vung, `vùng chạm "${await b.getAttribute('aria-label')}"`).toBeGreaterThanOrEqual(43.5);
        }

        await nav.getByRole('button', { name: 'Khác', exact: true }).click();
        const sheet = page.getByRole('dialog', { name: 'Thêm' });
        await expect(sheet).toBeVisible();
        await expect(sheet.getByRole('heading', { name: 'Công cụ' })).toBeVisible();
        await expect(sheet.getByRole('heading', { name: 'Hệ thống' })).toBeVisible();
        await expect(sheet.locator('button[title*="Phân Quyền"]')).toBeVisible();
        await expect(sheet.getByRole('button', { name: 'Đăng xuất' })).toBeVisible();
        const hang = sheet.getByRole('button', { name: /Phân ca/ });
        expect((await hang.boundingBox())!.height).toBeGreaterThanOrEqual(47.5);
        await page.screenshot({ path: test.info().outputPath('iphone-khac.png') });

        await hang.click();
        await expect(sheet).toBeHidden();
        await expect(page.locator('[data-app-chrome="topbar"]').getByRole('heading', { level: 1 })).toHaveText('Phân ca');
        // Phân ca là mini-app toàn màn: có nút ‹ về Dashboard, ẩn thanh tab dưới
        await expect(page.getByRole('button', { name: 'Về Dashboard' })).toBeVisible();
        await expect(nav).toHaveCount(0);
        await page.getByRole('button', { name: 'Về Dashboard' }).click();
        await expect(page.locator('[data-app-chrome="topbar"]').getByRole('heading', { level: 1 })).toHaveText('Check thưởng');
    });

    test('chuông trên iPhone mở sheet "Thông báo", Esc đóng', async ({ page }) => {
        await vaoApp(page, '/?tab=check-thuong');
        await page.locator('[data-app-chrome="topbar"]').getByRole('button', { name: 'Thông báo' }).click();
        const sheet = page.getByRole('dialog', { name: 'Thông báo' });
        await expect(sheet).toBeVisible();
        await expect(sheet).toHaveAttribute('data-sheet', '');
        await expect(sheet.getByText(/Không có thông báo mới|thông báo/i).first()).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toBeHidden();
    });

    test('Report BI: 3 phân hệ ở cụm nút thanh trên, mỗi nút ≥ 44; nút "Cập nhật…" ở dòng phụ có vùng chạm ≥ 44 (::after)', async ({ page }) => {
        await page.goto('/?tab=employees');
        await vaoLoiKiemThu(page);
        const bar = page.locator('[data-app-chrome="topbar"]');
        // Chủ dự án d7720ef (2026-10-14, "đưa 3 chức năng lên thanh trên như hình 2"): 3 phân hệ chuyển từ segmented trong nội dung
        // (GĐ6) lên CapsuleBar ở khe #mobile-topbar-actions — mỗi nút icon con nhộng có aria-label và ycx-hit.
        const cum = bar.getByRole('group', { name: 'Phân hệ Report BI' });
        await expect(cum).toBeVisible({ timeout: 30_000 });
        for (const ten of ['Siêu thị', 'Nhân viên', 'Cập nhật']) {
            const btn = cum.getByRole('button', { name: ten, exact: true });
            await expect(btn).toBeVisible();
            const hop = await btn.boundingBox();
            expect(hop, `thiếu nút "${ten}" trên thanh trên`).not.toBeNull();
            expect(Math.min(hop!.width, hop!.height), `nút "${ten}" kích thước < 30`).toBeGreaterThanOrEqual(30);
        }
        await cum.getByRole('button', { name: 'Nhân viên', exact: true }).click();
        await expect(cum.getByRole('button', { name: 'Nhân viên', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await cum.getByRole('button', { name: 'Siêu thị', exact: true }).click();
        await expect(bar.getByRole('button', { name: 'Thêm thao tác' })).toBeVisible();
        // Dòng phụ "↻ Cập nhật dữ liệu" — chỉ tìm trong khe dòng phụ (cụm nút cũng có nút tên "Cập nhật").
        const capNhat = page.locator('#mobile-topbar-subtitle').getByRole('button', { name: /^Cập nhật/ });
        await expect(capNhat).toBeVisible({ timeout: 30_000 });
        const vung = await capNhat.evaluate(el => {
            const r = el.getBoundingClientRect(); const a = getComputedStyle(el, '::after');
            const px = (v: string) => parseFloat(v) || 0;
            return { w: r.width - px(a.left) - px(a.right), h: r.height - px(a.top) - px(a.bottom), hien: r.height, content: a.content };
        });
        expect(vung.content).not.toBe('none');
        expect(vung.h).toBeGreaterThanOrEqual(43.5);
        expect(vung.hien).toBeLessThan(44); // cỡ nhìn thấy: một dòng chữ phụ 12px
    });

    test('khi tắt Phân tích/Report BI/Check thưởng: Báo cáo khai thác có nút Menu tính năng và nút ‹ Về Dashboard quay về Thưởng (hiện lại thanh dưới)', async ({ page }) => {
        await page.addInitScript(() => {
            localStorage.setItem('ycx_system_menu_config_v1', JSON.stringify({
                features: {
                    analysis: false,
                    employees: false,
                    'check-thuong': false,
                    thuong: true,
                    reports: true,
                    'tools-print-sticker': true,
                    'tools-phanca': true,
                    'tools-line-bot': true,
                },
            }));
        });
        await vaoApp(page, '/?tab=reports');
        const bar = page.locator('[data-app-chrome="topbar"]');
        await expect(bar.getByRole('heading', { level: 1 })).toHaveText('Báo cáo khai thác');

        // 1. Nút Menu tính năng trên thanh trên mở đầy đủ danh sách Chức năng chính + Công cụ + Hệ thống
        const nutMenu = bar.getByRole('button', { name: 'Menu tính năng' });
        await expect(nutMenu).toBeVisible();
        const hopMenu = await nutMenu.boundingBox();
        expect(hopMenu!.width).toBeGreaterThanOrEqual(43.5);
        expect(hopMenu!.height).toBeGreaterThanOrEqual(43.5);

        await nutMenu.click();
        const sheet = page.getByRole('dialog', { name: 'Thêm' });
        await expect(sheet).toBeVisible();
        await expect(sheet.getByRole('heading', { name: 'Chức năng chính' })).toBeVisible();
        await expect(sheet.getByRole('button', { name: /Thưởng/ })).toBeVisible();
        await expect(sheet.getByRole('button', { name: /In Sticker/ })).toBeVisible();
        await expect(sheet.getByRole('button', { name: /Phân ca/ })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(sheet).toBeHidden();

        // 2. Bấm nút ‹ "Về Dashboard" không bị kẹt ở Báo cáo khai thác nữa mà chuyển về Thưởng + hiện lại thanh tab dưới
        await bar.getByRole('button', { name: 'Về Dashboard' }).click();
        await expect(bar.getByRole('heading', { level: 1 })).toHaveText('Hiệu suất thưởng');
        await expect(page.locator('nav[data-app-chrome="tabbar"]')).toBeVisible();
    });
});

test.describe('laptop 1366×800', () => {
    test.use({ viewport: { width: 1366, height: 800 } });

    test('logo bật/tắt dock điều hướng và nhớ trạng thái qua lần mở lại', async ({ page }) => {
        await vaoApp(page, '/?tab=check-thuong');
        const dock = page.locator('[data-testid="desktop-nav-menu"]');
        await expect(dock).toBeVisible();
        const logo = page.getByRole('button', { name: /Trang chủ/ });
        await logo.click();
        await expect(dock).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('ycx_desktop_menu_open'))).toBe('false');
        await page.reload();
        await choVaoApp(page);
        await expect(page.getByRole('button', { name: /Trang chủ/ })).toBeVisible();
        await expect(dock).toHaveCount(0);
        await page.getByRole('button', { name: /Trang chủ/ }).click();
        await expect(dock).toBeVisible();
        await page.screenshot({ path: test.info().outputPath('laptop-dock.png'), clip: { x: 0, y: 0, width: 1366, height: 420 } });
    });

    test('Phân ca trên laptop: không vẽ thêm thanh nút của khung (giữ cụm nút nhóm của Header)', async ({ page }) => {
        await vaoApp(page, '/?tab=tools-phanca');
        await expect(page.locator('#global-header-actions button[title*="Nhập danh sách nhân viên"]')).toBeVisible();
        await expect(page.locator('[data-page-actions="desktop"]')).toHaveCount(0);
    });

    test('mở app không tải thư viện motion', async ({ page }) => {
        const tai: string[] = [];
        page.on('request', r => { if (/node_modules\/\.vite\/deps\/motion|framer-motion/.test(r.url())) tai.push(r.url()); });
        await moCheckThuongCoDuLieu(page);
        await page.waitForTimeout(3000); // qua lượt tải trước khi rảnh
        expect(tai, 'motion vẫn bị tải lúc mở app').toEqual([]);
    });
});

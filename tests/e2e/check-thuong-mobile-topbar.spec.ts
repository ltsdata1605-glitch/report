import { test, expect } from '@playwright/test';
import { moCheckThuong, napFileThuong, taoFileThuong } from './helpers/checkThuongNative';

/**
 * Check thưởng trên iPhone: thanh công cụ (Tra cứu / Top thưởng, Kho 1 / Kho 2, đổi file, đồng bộ cloud) nằm GỌN trên thanh trên,
 * không thêm hàng riêng — chủ dự án chốt "1 thanh bar duy nhất" (a4168bd, 2026-10-11).
 * GĐ7 (2026-10-13): chuyển sang bản React (bản cũ chờ iframe `check-thuong.html` đã bỏ nên đỏ sẵn) và thêm: dưới 540px chữ tiêu đề
 * nhường chỗ cho thanh công cụ (trước bị cắt còn chữ "C").
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('Check thưởng mobile topbar: các nút nhỏ gọn nằm trên thanh Bar, không còn hàng riêng', async ({ page }) => {
    await moCheckThuong(page);
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐML Tân Hiệp']));

    const topbarActions = page.locator('#mobile-topbar-actions');
    const kho1Input = topbarActions.locator('input[placeholder="Kho 1"]');
    const kho2Input = topbarActions.locator('input[placeholder="Kho 2"]');
    await expect(kho1Input).toBeVisible();
    await expect(kho2Input).toBeVisible();
    // 1. Không có hàng công cụ riêng: ô mã kho chỉ có MỘT bộ, nằm trên thanh trên
    await expect(page.locator('input[placeholder="Kho 1"]:visible')).toHaveCount(1);

    // 2. Đủ nút trên thanh
    const topbar = page.locator('[data-app-chrome="topbar"]');
    await expect(topbarActions.getByRole('button', { name: /tra cứu/i })).toBeVisible();
    await expect(topbarActions.getByRole('button', { name: 'Top thưởng', exact: true })).toBeVisible();
    await expect(topbar.getByTitle(/tải file khác/i)).toBeVisible();
    await expect(topbar.getByTitle(/Đồng bộ dữ liệu từ Đám Mây/i)).toHaveCount(0); // Đã bỏ icon đám mây trên topbar mobile theo yêu cầu
    await page.evaluate(() => document.querySelectorAll('[data-toast], [data-sonner-toast], [role="status"], [class*="toast"]').forEach(e => e.remove()));
    await topbar.screenshot({ path: test.info().outputPath('check-thuong-single-store.png') });
    await kho2Input.fill('911');
    await expect(topbarActions.getByTitle(/xoá mã kho/i)).toBeVisible();

    // 3. Đồng bộ kích thước: ô nhập cao 32px (capsule 34px đồng bộ cụm thao tác), chữ đọc được (≥ 13px) và rộng đủ (≥ 40px trên 390px)
    const boxKho1 = (await kho1Input.boundingBox())!;
    const boxKho2 = (await kho2Input.boundingBox())!;
    expect(boxKho1.height).toBeGreaterThanOrEqual(28);
    expect(boxKho1.height).toBeLessThanOrEqual(34);
    expect(parseFloat(await kho1Input.evaluate(e => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(13);
    expect(boxKho1.width).toBeGreaterThanOrEqual(40);
    expect(boxKho2.width).toBeGreaterThanOrEqual(40);

    // 4. Tiêu đề "Check thưởng" và thời gian cập nhật hiển thị như tab "Phân tích"
    const boxBell = (await topbar.getByRole('button', { name: /Thông báo/ }).boundingBox())!;
    const navTitle = topbar.locator('[data-navbar-title]');
    const boxTitle = (await navTitle.boundingBox())!;
    const boxActions = (await topbar.locator('[data-navbar-actions]').boundingBox())!;
    console.log('MEASURE: boxTitle =', boxTitle, 'boxActions =', boxActions, 'boxBell =', boxBell);
    expect(boxBell.x + boxBell.width).toBeLessThanOrEqual(390);
    await expect(navTitle).toBeVisible();
    await expect(navTitle.getByRole('heading', { level: 1 })).toHaveText(/Check thưởng/i);
    const subtitleBtn = navTitle.locator('#mobile-topbar-subtitle button');
    await expect(subtitleBtn).toBeVisible();
    await expect(subtitleBtn).toHaveText(/(?:Cập nhật:\s*)?\d{2}:\d{2}:\d{2}/);

    // 5. Cụm con nhộng [Tải file khác] [Đồng bộ Cloud] [Chuông] chuẩn iOS/Zalo Capsule Bar
    const capsule = topbar.locator('[data-action-capsule]');
    await expect(capsule).toBeVisible();
    expect(await capsule.evaluate(el => getComputedStyle(el).borderRadius)).toBe('9999px');
    // Ô nhập Kho 2 không bị capsule đè lên: mép phải Kho 2 nằm trước mép trái capsule
    expect(boxKho2.x + boxKho2.width).toBeLessThanOrEqual((await capsule.boundingBox())!.x);

    for (const title of [/tải file khác/i, /Thông báo/i]) {
        const btn = topbar.getByRole('button', { name: title }).first();
        await expect(btn).toBeVisible();
        const hop = (await btn.boundingBox())!;
        expect(Math.min(hop.width, hop.height)).toBeGreaterThanOrEqual(30);
        expect(Math.max(hop.width, hop.height)).toBeLessThanOrEqual(36);
        // Vùng chạm vô hình ::after trên màn cảm ứng chuẩn Apple HIG >= 43.5px
        const vung = await btn.evaluate(el => {
            const r = el.getBoundingClientRect(); const a = getComputedStyle(el, '::after');
            const px = (v: string) => parseFloat(v) || 0;
            return { w: r.width - px(a.left) - px(a.right), h: r.height - px(a.top) - px(a.bottom), content: a.content };
        });
        expect(vung.content).not.toBe('none');
        expect(vung.h).toBeGreaterThanOrEqual(43.5);
    }

    await page.evaluate(() => document.querySelectorAll('[data-toast], [data-sonner-toast], [role="status"]').forEach(e => e.remove()));
    await topbar.screenshot({ path: test.info().outputPath('check-thuong-mobile-topbar.png') });
});

test('Check thưởng màn hình Pro Max 430px: hiện trọn vẹn tiêu đề "Check thưởng" và "Cập nhật: HH:mm:ss"', async ({ page }) => {
    await page.setViewportSize({ width: 430, height: 932 });
    await moCheckThuong(page);
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐML Tân Hiệp']));

    const topbar = page.locator('[data-app-chrome="topbar"]');
    const navTitle = topbar.locator('[data-navbar-title]');
    console.log('430px: boxTitle =', await navTitle.boundingBox(), 'boxActions =', await topbar.locator('[data-navbar-actions]').boundingBox());
    await expect(navTitle).toBeVisible();
    await expect(navTitle.getByRole('heading', { level: 1 })).toHaveText('Check thưởng');

    const subtitleBtn = navTitle.locator('#mobile-topbar-subtitle button');
    await expect(subtitleBtn).toBeVisible();
    await expect(subtitleBtn).toHaveText(/(?:Cập nhật:\s*)?\d{2}:\d{2}:\d{2}/);

    const kho1Input = topbar.locator('input[placeholder="Kho 1"]');
    const kho2Input = topbar.locator('input[placeholder="Kho 2"]');
    const capsule = topbar.locator('[data-action-capsule]');
    const boxKho1 = (await kho1Input.boundingBox())!;
    const boxKho2 = (await kho2Input.boundingBox())!;
    const boxCapsule = (await capsule.boundingBox())!;
    expect(boxKho1.width).toBeGreaterThanOrEqual(48);
    expect(boxKho2.width).toBeGreaterThanOrEqual(48);
    expect(boxKho2.x + boxKho2.width).toBeLessThanOrEqual(boxCapsule.x);

    await page.evaluate(() => document.querySelectorAll('[data-toast], [data-sonner-toast], [role="status"], [class*="toast"]').forEach(e => e.remove()));
    await topbar.screenshot({ path: test.info().outputPath('check-thuong-430px.png') });
});

test('Check thưởng màn hình 600px (tablet/máy gập): hiện đầy đủ tiêu đề, nhãn tab và "Cập nhật: HH:mm:ss"', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 960 });
    await moCheckThuong(page);
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐML Tân Hiệp']));

    const topbar = page.locator('[data-app-chrome="topbar"]');
    const navTitle = topbar.locator('[data-navbar-title]');
    await expect(navTitle).toBeVisible();
    await expect(navTitle.getByRole('heading', { level: 1 })).toHaveText('Check thưởng');

    const subtitleBtn = navTitle.locator('#mobile-topbar-subtitle button');
    await expect(subtitleBtn).toBeVisible();
    await expect(subtitleBtn).toHaveText(/(?:Cập nhật:\s*)?\d{2}:\d{2}:\d{2}/);

    await page.evaluate(() => document.querySelectorAll('[data-toast], [data-sonner-toast], [role="status"], [class*="toast"]').forEach(e => e.remove()));
    await topbar.screenshot({ path: test.info().outputPath('check-thuong-600px.png') });
});

/**
 * 2026-12-30: nút "Nhóm" (0b38df4) làm thanh rộng hơn màn — 20px ở iPhone SE, chuông và "Khác" lọt ra ngoài, tiêu đề còn "C…"; nhập mã kho
 * thứ hai thì lọt cả ở 440px. Quét từng cỡ máy × từng tab con, gồm iPad (chữ "Tra cứu" từng tràn khỏi nút 32px, đè lên nút bên cạnh).
 */
test('Check thưởng: thanh trên vừa màn ở mọi cỡ iPhone + iPad, một kho và hai kho', async ({ page }) => {
    await moCheckThuong(page);
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐML Tân Hiệp']));
    const topbar = page.locator('[data-app-chrome="topbar"]');
    const khe = topbar.locator('#mobile-topbar-actions');
    const buoc: [string, () => Promise<unknown>][] = [
        ['một kho', () => khe.getByRole('button', { name: 'Tra cứu', exact: true }).click()],
        ['hai kho', () => khe.locator('input[placeholder="Kho 2"]').fill('911')],
        ['Top thưởng', () => khe.getByRole('button', { name: 'Top thưởng', exact: true }).click()],
        ['Top nhóm', () => khe.getByRole('button', { name: 'Top nhóm', exact: true }).click()],
    ];
    const loi: string[] = [];
    for (const [ten, mo] of buoc) {
        await mo();
        for (const w of [375, 390, 393, 402, 430, 440, 744, 820]) {
            await page.setViewportSize({ width: w, height: 850 });
            await page.waitForTimeout(300);
            const r = await topbar.evaluate((bar, rong) => {
                const o = Array.from(bar.querySelectorAll('button, input')).filter(e => e.getBoundingClientRect().width > 0);
                return {
                    tranTrang: document.documentElement.scrollWidth - rong,
                    lotMan: o.filter(e => { const b = e.getBoundingClientRect(); return b.left < -0.5 || b.right > rong + 0.5; }).map(e => e.getAttribute('aria-label') || e.getAttribute('title')),
                    // Chữ/icon của nút tab không được rộng hơn chính nút đó
                    tranNut: Array.from(bar.querySelectorAll('#mobile-topbar-actions button')).filter(e => {
                        const n = e.getBoundingClientRect();
                        return Array.from(e.children).some(c => { const b = c.getBoundingClientRect(); return b.width > 0 && (b.left < n.left - 1 || b.right > n.right + 1); });
                    }).map(e => e.getAttribute('aria-label')),
                    tieuDe: bar.querySelector('h1')!.getBoundingClientRect().width,
                };
            }, w);
            if (r.tranTrang > 0 || r.lotMan.length || r.tranNut.length) loi.push(`${ten} @${w}: ${JSON.stringify(r)}`);
            // 375 + hai kho: chật nhất, tiêu đề được phép ngắn hơn (đủ nút là ưu tiên); còn lại phải đọc được.
            if (r.tieuDe < (w === 375 && ten === 'hai kho' ? 20 : 36)) loi.push(`${ten} @${w}: tiêu đề còn ${Math.round(r.tieuDe)}px`);
        }
    }
    expect(loi, loi.join('\n')).toEqual([]);
});

test('Check thưởng: chạm sát trên/dưới ô mã kho vẫn vào ô; chạm vào mã kho 2 không làm mất mã', async ({ page }) => {
    await moCheckThuong(page);
    await napFileThuong(page, taoFileThuong(['910 - ĐML Hùng Vương', '911 - ĐML Tân Hiệp']));
    await expect(page.getByText(/Đã nạp.*file/)).toHaveCount(0, { timeout: 15_000 }); // thông báo nổi đè lên thanh trên vài giây đầu
    const khe = page.locator('#mobile-topbar-actions');
    for (const o of ['Kho 1', 'Kho 2']) {
        const oNhap = khe.locator(`input[placeholder="${o}"]`);
        for (const lech of [-5, 5]) {
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
            const h = (await oNhap.boundingBox())!;
            await page.touchscreen.tap(h.x + h.width / 2, lech < 0 ? h.y + lech : h.y + h.height + lech);
            await expect(oNhap, `${o}, chạm lệch ${lech}px`).toBeFocused();
        }
    }
    const kho2 = khe.locator('input[placeholder="Kho 2"]');
    await kho2.fill('911');
    const h = (await kho2.boundingBox())!;
    await page.touchscreen.tap(h.x + h.width / 2, h.y + h.height / 2);
    await expect(kho2).toHaveValue('911');
    await khe.getByRole('button', { name: 'Xoá mã kho đang so sánh' }).click();
    await expect(kho2).toHaveValue('');
});

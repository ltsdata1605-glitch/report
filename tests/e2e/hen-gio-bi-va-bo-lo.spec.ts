import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * Hẹn giờ (2026-10-02, chủ dự án báo "tính năng hẹn giờ chưa hoạt động"): (1) đến giờ → mở tab MWG nhờ userscript, nhật ký ghi
 * "Đã bắt đầu"; (2) tab bị trình duyệt cho ngủ qua giờ hẹn → KHÔNG im lặng nữa: báo "Bỏ lỡ".
 * Viết ban đầu cho nút BI Realtime; nút đó đã gỡ cùng Report BI (eb1fa51, 2026-11-14) nên từ 2026-12-30 kiểm trên Tự động Đổ Thưởng —
 * nút hẹn giờ duy nhất còn lại, cùng bộ hẹn giờ (services/autoSyncSchedule.ts + GlobalAutoSyncDock).
 */
const USERSCRIPT = readFileSync(resolve(fileURLToPath(new URL('.', import.meta.url)), '../../public/scripts/mwg-auto-thu-thap-diem-thuong.user.js'), 'utf-8');
test.use({ bypassCSP: true });
type W = { __tabs: string[]; __gm: Map<string, unknown> };

async function chuanBi(page: Page) {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.clock.install({ time: new Date('2026-10-15T14:58:00') });
    await page.addInitScript(() => {
        const w = window as unknown as Record<string, unknown>;
        const store = new Map<string, unknown>();
        w.__tabs = [];
        w.__gm = store;
        // Lượt hẹn giờ không có cú bấm → trình duyệt thật chặn window.open của trang; app phải nhờ userscript mở tab.
        w.open = () => null;
        w.GM_getValue = (k: string, d: unknown) => (store.has(k) ? store.get(k) : d);
        w.GM_setValue = (k: string, v: unknown) => { store.set(k, v); };
        w.GM_addValueChangeListener = () => 0;
        w.GM_setClipboard = () => {};
        w.GM_openInTab = (url: string) => { (w.__tabs as string[]).push(url); };
        w.GM_xmlhttpRequest = () => {};
    });
    await vaoApp(page, '/?tab=check-thuong');
    await gieoNhanVienGia(page); // không có nhân viên thì không có gì để đổ thưởng
    await page.addScriptTag({ content: USERSCRIPT });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByTestId('sched-bonus').click();
    const modal = page.getByTestId('sched-modal-bonus');
    await modal.getByTestId('sched-input-bonus').fill('15:00');
    await modal.getByRole('button', { name: /Thêm giờ/ }).click();
    await page.getByRole('dialog', { name: 'Hẹn giờ tự chạy' }).getByRole('button', { name: 'Đóng' }).click();
    await expect(page.getByTestId('ycx-auto-dock')).toContainText('Hẹn 15:00');
}
const tabs = (page: Page) => page.evaluate(() => (window as unknown as W).__tabs);

test('Đổ Thưởng hẹn 15:00 → đến giờ mở tab MWG (userscript), nhật ký "Đã bắt đầu"', async ({ page }) => {
    test.setTimeout(120_000);
    await chuanBi(page);
    await page.clock.runFor(150_000);
    await expect.poll(() => tabs(page), { timeout: 15_000 }).toHaveLength(1);
    expect((await tabs(page))[0]).toMatch(/^https:\/\/newinsite\.thegioididong\.com\/office\/thuong-nhan-vien/);
    // Userscript nhận đúng việc: đủ 3 nhân viên, từ ngày 01 tới ngày hẹn; nút trên khung hiện tiến trình.
    const viec = await page.evaluate(() => (window as unknown as W).__gm.get('mwg_ycx_bridge_meta')) as { status: string; request: { employees: { employeeId: string }[]; fromDate: string; toDate: string } };
    expect(viec.status).toBe('requested');
    expect(viec.request.employees.map(e => e.employeeId).sort()).toEqual(['101', '102', '103']);
    expect(viec.request.fromDate).toBe('01/10/2026');
    await expect(page.getByTestId('ycx-auto-dock')).toContainText('0/3');
    const log = await page.evaluate(() => JSON.parse(localStorage.getItem('ycx-sched-log') || '[]'));
    expect(log).toEqual([expect.objectContaining({ key: 'bonus', time: '15:00', status: 'started' })]);
});

test('tab bị ngủ 14:59 → 15:30 (qua giờ hẹn): báo "Bỏ lỡ khung 15:00" + nhật ký, không chạy bù', async ({ page }) => {
    test.setTimeout(120_000);
    await chuanBi(page);
    await page.clock.runFor(40_000); // trang còn kiểm vài nhịp trước khi "ngủ"
    await page.clock.pauseAt(new Date('2026-10-15T14:59:30'));
    await page.clock.setSystemTime(new Date('2026-10-15T15:30:00')); // ngủ: thời gian trôi, không timer nào chạy
    await page.clock.resume();
    // Nhịp kiểm kế tiếp mới phát hiện "bỏ lỡ" — chờ nhật ký ghi nhận (bản trước chờ toast tới 60 s; toast đã bỏ theo yêu cầu
    // 2026-10-11 nên câu `toHaveCount(0)` qua ngay khi nhịp kiểm CHƯA chạy, rồi bước mở nhật ký bên dưới đỏ vì chưa có gì).
    await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('ycx-sched-log') || '[]') as { key: string; time: string; status: string }[])
        .some(x => x.key === 'bonus' && x.time === '15:00' && x.status === 'missed')), { timeout: 60_000 }).toBe(true);
    // Bỏ toast lỗi tràn màn hình: không xuất hiện toast "Bỏ lỡ khung 15:00"
    await expect(page.getByText(/Bỏ lỡ khung 15:00/)).toHaveCount(0);
    expect(await tabs(page)).toEqual([]);
    await page.getByTestId('sched-bonus').click();
    await expect(page.getByTestId('sched-log-bonus')).toContainText('Bỏ lỡ');
    await page.screenshot({ path: test.info().outputPath('bo-lo.png') });
});

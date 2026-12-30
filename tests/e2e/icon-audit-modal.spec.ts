import { test, expect, type Page } from '@playwright/test';
import { doLopMoBang, khamPhaModal, type KetQuaModal } from './helpers/modalExplorer';
import { moCheckThuong, napFileThuong, taoFileThuong } from './helpers/checkThuongNative';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * CHUẨN HOÁ ICON — audit icon BÊN TRONG MODAL (2026-10-07).
 *
 * Các bài audit màn chính (icon-audit-man-goc / icon-audit-bi) chỉ đo thứ đang hiện trên màn; spec này tự KHÁM PHÁ
 * modal (xem `helpers/modalExplorer.ts`): bấm từng nút an toàn, lớp nổi nào hiện ra thì đo icon trong đó bằng cùng 4
 * tiêu chí (legacy / lệch / nút có chữ nhỏ hơn md / vùng chạm < 44px trên điện thoại), rồi khám phá tiếp modal con.
 *
 * 2 nhóm, mỗi nhóm × 2 cỡ màn:
 *   - `dùng thử`: các tab chưa có dữ liệu;
 *   - `Check thưởng có dữ liệu`: tab Thưởng có danh sách nhân viên + Check thưởng đã nạp file (nhiều modal chỉ hiện khi có dữ liệu).
 * Hai nhóm Phân tích / Report BI có dữ liệu đã xoá ngày 2026-12-30 cùng hai màn đó (eb1fa51).
 */
const TABS = ['thuong', 'check-thuong', 'reports', 'settings', 'tools-tax', 'tools-coupon',
    'help', 'tools-phanca', 'tools-print-sticker', 'tools-line-bot', 'tools-khai-thac'];

const MAN = [['điện thoại 390', 390], ['laptop 1366', 1366]] as const;

function chanTacDungPhu(page: Page) {
    page.context().on('page', (p) => { void p.close(); });
    page.on('download', (d) => { void d.cancel(); });
    page.on('dialog', (d) => { void d.dismiss(); });
}

/**
 * Chờ màn vẽ xong: số nút nhìn thấy thôi đổi qua 2 lượt đo liền (mỗi lượt 300 ms, tối đa ~6 s). Chờ CỐ ĐỊNH 1,8 s thì trên CI chậm
 * tab nạp lười (vd Tính thuế) có lúc chưa kịp vẽ nút → bộ khám phá thấy thiếu lớp nổi: CI đêm 16–19/10 đỏ "quá ít" (5/6, thiếu cả
 * nhóm Tính thuế) trong khi máy dev và CI 15/10 mở được 8.
 */
async function choManOnDinh(page: Page) {
    let truoc = -1;
    let onDinh = 0;
    for (let i = 0; i < 20 && onDinh < 2; i++) {
        await page.waitForTimeout(300);
        const n = await page.evaluate(() => Array.from(document.querySelectorAll('button'))
            .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length);
        onDinh = n === truoc && n > 0 ? onDinh + 1 : 0;
        truoc = n;
    }
}

function kiemKetQua(ten: string, ketQua: KetQuaModal, toiThieu: number) {
    console.log(`AUDIT MODAL ${ten} — ${Object.keys(ketQua).length} lớp nổi\n` + JSON.stringify(ketQua, null, 1));
    expect(Object.keys(ketQua).length, 'số lớp nổi mở được quá ít — spec hỏng hoặc giao diện đổi').toBeGreaterThanOrEqual(toiThieu);
    for (const [k, r] of Object.entries(ketQua)) {
        expect.soft(r.legacy, `${k}: icon chưa qua AppIcon`).toEqual([]);
        expect.soft(r.lech, `${k}: icon lệch dọc trong nút`).toEqual([]);
        expect.soft(r.nutChuNhoHon, `${k}: icon trong nút có chữ nhỏ hơn md`).toEqual([]);
        expect.soft(r.vungCham, `${k}: nút chỉ có icon dưới 44px trên điện thoại`).toEqual([]);
    }
}

for (const [label, width] of MAN) {
    const mobile = width < 1024;

    test(`audit icon modal — dùng thử, ${label}`, async ({ page }) => {
        test.setTimeout(2_400_000);
        chanTacDungPhu(page);
        await page.setViewportSize({ width, height: 900 });
        await vaoApp(page, '/?tab=check-thuong');
        await page.waitForTimeout(2500);
        const ketQua: KetQuaModal = {};
        for (const tab of TABS) {
            await khamPhaModal(page, {
                ten: tab, mobile, ketQua,
                veMan: async () => { await page.goto(`/?tab=${tab}`); await page.waitForTimeout(1800); await choManOnDinh(page); },
            });
        }
        kiemKetQua(`dùng thử ${label}`, ketQua, 6);
    });

    test(`audit icon modal — Check thưởng có dữ liệu, ${label}`, async ({ page }) => {
        test.setTimeout(2_400_000);
        chanTacDungPhu(page);
        await page.setViewportSize({ width, height: 900 });
        await moCheckThuong(page);
        await napFileThuong(page, taoFileThuong());
        await gieoNhanVienGia(page);
        const ketQua: KetQuaModal = {};
        const veMan = (tab: string) => async () => { await page.goto(`/?tab=${tab}`); await page.waitForTimeout(2500); await choManOnDinh(page); };
        for (const tab of ['thuong', 'check-thuong']) {
            await khamPhaModal(page, { ten: `${tab} (có dữ liệu)`, mobile, ketQua, veMan: veMan(tab) });
        }
        // Các modal chỉ mở khi bấm DÒNG bảng / ảnh đại diện (không phải nút) → mở đích danh; không mở được là bài đỏ ngay.
        const moDichDanh: [string, string, (p: Page) => Promise<void>][] = [
            ['check-thuong › dòng ngành hàng', 'check-thuong', (p) => p.locator('tr', { hasText: 'ICT' }).first().click()],
            ['thuong › dòng nhân viên', 'thuong', (p) => p.locator('tr', { hasText: 'Nguyễn Văn A' }).first().click()],
            ['thuong › ảnh đại diện', 'thuong', (p) => p.locator('tr', { hasText: 'Nguyễn Văn A' }).locator('[data-avatar]').first().click()],
        ];
        // Nút "Tự động" nằm trong danh sách không bấm bừa của bộ khám phá; bấm nó chỉ mở hộp chọn kỳ và chỉ có tác dụng trên laptop.
        if (!mobile) moDichDanh.push(['thuong › Tự động', 'thuong', (p) => p.getByRole('button', { name: 'Tự động', exact: true }).click()]);
        for (const [ten, tab, mo] of moDichDanh) await doLopMoBang(page, { ten, mobile, ketQua, veMan: veMan(tab), mo: () => mo(page) });
        kiemKetQua(`Check thưởng ${label}`, ketQua, moDichDanh.length);
    });

}

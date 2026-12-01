import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { appPath } from './helpers/appBase';
import type { PhanCaSeed } from './helpers/phanCaHarness';

/**
 * Phân Ca — ảnh chủ dự án 2026-12-01 (tháng 12/2026, 31 NV "BP All In One - ĐMX"): Thu Ngân "Chỉ Nữ" mà Nam vẫn có ca "456 TN";
 * "Ưu tiên SBH: Nữ cao hơn +5h" mà Nam vẫn cao hơn Nữ. Hành trình: lịch tự sinh → không Nam nào có TN, ô Ưu tiên SBH báo "Đạt";
 * quy tắc GH vẫn đúng "234" (trước đây hàm chuẩn hoá trả lại "2345" đã xoá) → thêm GH "2345" (2 ca/ngày chỉ Nam) → dải cảnh báo
 * nói rõ KHÔNG THỂ đạt và vì sao, nút mở đúng quy tắc Giao hàng. Ảnh: PHANCA_SHOTS=<thư mục>.
 */
const AIO = 'BP All In One - ĐMX';
const SEED: PhanCaSeed = {
    supermarket: '9999 - ST Thử',
    monthYear: '2026-12',
    nams: Array.from({ length: 16 }, (_, i) => ({ name: `${1000 + i} - Nam Thu ${i + 1}`, department: AIO })),
    nus: Array.from({ length: 15 }, (_, i) => ({ name: `${2000 + i} - Nu Thu ${i + 1}`, department: AIO })),
    patterns: { [AIO]: [...Array(10).fill('123'), ...Array(10).fill('456'), '2345', '234', '235', '235', '245', '245', '45', '45', '23', '23', '23'] },
    dailyRequirements: { '1': 8, '2': 15, '3': 12, '4': 15, '5': 20, '6': 8 },
    rules: { gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 }, ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '2Nam' },
    settings: { includeTnInSbh: false, autoAddWeekendShifts: true, sbhGenderBoost: { gender: 'Nu', hours: 5 } },
};
const SHOTS = process.env.PHANCA_SHOTS;
const chup = async (page: Page, ten: string) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${ten}.png`, fullPage: false });
};
/** Mỗi dòng bảng lịch: mã NV (1xxx = Nam, 2xxx = Nữ như dữ liệu gieo) + số ô mang nhãn TN / GH. */
const docVaiTro = (page: Page) => page.evaluate(() => {
    const table = document.getElementById('scheduleTable');
    if (!table) return [];
    return [...table.querySelectorAll('tbody tr')].map(tr => {
        const ten = tr.querySelectorAll('td')[1]?.textContent?.trim() ?? '';
        return { ma: ten.split(' - ')[0], tn: tr.querySelectorAll('.role-pill.pill-tn').length, gh: tr.querySelectorAll('.role-pill.pill-gh').length };
    }).filter(r => /^\d{4}$/.test(r.ma));
});

/** Dev server lần đầu tối ưu phụ thuộc sẽ tự tải lại trang 1 lần → dựng lại harness (như phan-ca-doi-chieu-yeu-cau). */
const moHarness = async (page: Page) => {
    await page.goto('/');
    const dung = () => page.evaluate(async ([duongDan, seed]) => (await import(duongDan as string)).mountHarness(seed),
        [appPath('/tests/e2e/helpers/phanCaHarness.tsx'), SEED] as const).catch(() => undefined);
    const taiLai = page.waitForEvent('load', { timeout: 8_000 }).then(() => true, () => false);
    await dung();
    if (await taiLai) {
        await page.waitForLoadState('load');
        await dung();
    }
};

test.use({ viewport: { width: 1440, height: 900 } });

test('Phân Ca: TN "Chỉ Nữ" giữ đúng; Ưu tiên SBH Nữ +5h đạt; GH 2 ca/ngày → báo rõ không thể đạt', async ({ page }) => {
    test.setTimeout(120_000);
    const loi: string[] = [];
    page.on('pageerror', e => loi.push(e.message));
    await moHarness(page);

    // 1) Lịch tự sinh (~1 giây sau khi nạp): đủ 31 người, mỗi ngày 1 ca TN, KHÔNG ô TN nào thuộc Nam.
    await expect.poll(async () => (await docVaiTro(page)).length, { timeout: 40_000 }).toBe(31);
    await expect.poll(async () => (await docVaiTro(page)).reduce((n, r) => n + r.tn, 0), { timeout: 20_000 }).toBe(31);
    const vaiTro = await docVaiTro(page);
    expect(vaiTro.filter(r => r.ma.startsWith('1') && r.tn > 0)).toEqual([]);
    expect(vaiTro.filter(r => r.ma.startsWith('2') && r.gh > 0)).toEqual([]);

    // 2) Ô "Ưu tiên SBH" báo kết quả thật: đạt mục tiêu Nữ cao hơn ~5h; không có dải cảnh báo.
    const thucTe = page.getByTestId('phanca-sbh-gioi-thuc-te');
    await expect(thucTe).toContainText(/Đạt: Nữ hơn [4-6](,\d)?h/);
    await expect(page.getByTestId('phanca-uu-tien-sbh')).toHaveCount(0);
    await chup(page, '1-tn-chi-nu-uu-tien-dat');

    // 3) Quy tắc GH vẫn đúng "234" — trước đây mỗi lần mở app hàm chuẩn hoá trả lại mã mặc định "2345" đã xoá.
    await page.getByRole('button', { name: /GH/ }).first().click();
    const quyTacGh = page.getByRole('dialog', { name: /Quy Tắc "Giao Hàng"/i });
    await expect(quyTacGh.getByLabel('Ca 234:')).toHaveValue('1');
    await expect(quyTacGh.getByLabel('Ca 2345:')).toHaveCount(0);

    // 4) Thêm GH "2345" (2 ca Giao hàng/ngày, chỉ Nam) → Nam bắt buộc nhiều SBH → không thể đạt "Nữ cao hơn".
    await quyTacGh.getByLabel('Mã ca mới').fill('2345');
    await quyTacGh.getByLabel('Mã ca mới').press('Enter');
    await quyTacGh.getByRole('button', { name: 'Lưu' }).click();
    await expect(quyTacGh).toBeHidden();
    const canhBao = page.getByTestId('phanca-uu-tien-sbh');
    await expect(canhBao).toBeVisible({ timeout: 20_000 });
    await expect(canhBao).toContainText('Ưu tiên SBH “Nữ cao hơn 5h” chưa đạt: hiện Nam cao hơn Nữ');
    await expect(canhBao).toContainText('KHÔNG THỂ đạt');
    await expect(canhBao).toContainText('Giao hàng 234 + 2345 (2 ca/ngày) chỉ Nam');
    await expect(canhBao).toContainText('bật “Tính TN vào SBH”');
    await expect(thucTe).toContainText(/Chưa đạt: Nam hơn/);
    // Vẫn không Nam nào có TN sau khi tạo lại lịch.
    expect((await docVaiTro(page)).filter(r => r.ma.startsWith('1') && r.tn > 0)).toEqual([]);
    await canhBao.scrollIntoViewIfNeeded();
    await chup(page, '2-gh-2-ca-khong-the-dat');

    // 5) Nút trên dải cảnh báo mở đúng quy tắc Giao hàng để sửa.
    await canhBao.getByRole('button', { name: 'Mở quy tắc Giao hàng' }).click();
    await expect(page.getByRole('dialog', { name: /Quy Tắc "Giao Hàng"/i })).toBeVisible();
    await expect(page.getByRole('dialog', { name: /Quy Tắc "Giao Hàng"/i }).getByLabel('Ca 2345:')).toHaveValue('1');
    await page.getByRole('dialog', { name: /Quy Tắc "Giao Hàng"/i }).getByRole('button', { name: 'Hủy' }).click();

    expect(loi).toEqual([]);
});

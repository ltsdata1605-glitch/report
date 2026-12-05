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
/** Cột "Số ngày SBH" của bảng lịch (GH, KH, TN — ô "-" = 0) theo mã NV: 1xxx = Nam, 2xxx = Nữ như dữ liệu gieo. */
const docSoNgay = (page: Page) => page.evaluate(() => {
    const table = document.getElementById('scheduleTable');
    if (!table) return [];
    const so = (td: Element | undefined) => Number((td?.textContent ?? '').trim().replace('-', '0')) || 0;
    return [...table.querySelectorAll('tbody tr')].map(tr => {
        const tds = tr.querySelectorAll('td');
        const ma = (tds[1]?.textContent ?? '').trim().split(' - ')[0];
        return { ma, sbh: so(tds[2]), gh: so(tds[5]), kh: so(tds[6]), tn: so(tds[7]) };
    }).filter(r => /^\d{4}$/.test(r.ma));
});
const chenh = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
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
const moHarness = async (page: Page, seed: PhanCaSeed = SEED) => {
    await page.goto('/');
    const dung = () => page.evaluate(async ([duongDan, s]) => (await import(duongDan as string)).mountHarness(s),
        [appPath('/tests/e2e/helpers/phanCaHarness.tsx'), seed] as const).catch(() => undefined);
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

/** Mẫu ca 15 mục + Yêu cầu 8/15/12/15/20/8 đúng như ảnh chủ dự án (02/12), mặc định KHÔNG chọn ưu tiên giới = "Nam = Nữ". */
const SEED_ANH: PhanCaSeed = {
    ...SEED,
    patterns: { [AIO]: ['123', '456', '45', '123', '456', '23', '45', '123', '456', '245', '123', '456', '235', '123', '56'] },
    settings: { includeTnInSbh: false, autoAddWeekendShifts: true, sbhGenderBoost: { gender: null, hours: 5 } },
};

test('Phân Ca: mặc định "Nam = Nữ" + số ngày GH/Kho/TN đều trong từng giới; đổi sang "Đều từng người" → trong giới chênh ≤ 3h', async ({ page }) => {
    test.setTimeout(120_000);
    const loi: string[] = [];
    page.on('pageerror', e => loi.push(e.message));
    await moHarness(page, SEED_ANH);
    await expect.poll(async () => (await docSoNgay(page)).length, { timeout: 40_000 }).toBe(31);

    // 1) Ô chọn hiện "Nam = Nữ" (trước là "Không"), trung bình hai giới bằng nhau.
    const uuTien = page.getByLabel('Ưu tiên SBH theo giới tính');
    await expect(uuTien).toHaveValue('');
    await expect(uuTien.locator('option')).toHaveText(['Nam = Nữ', 'Đều từng người', 'Nữ cao hơn', 'Nam cao hơn']);
    const thucTe = page.getByTestId('phanca-sbh-gioi-thuc-te');
    await expect(thucTe).toContainText(/Đạt: (Nam = Nữ|N(ữ|am) hơn [01](,\d)?h)/);

    // 2) Số ngày từng vai trò: Nam với Nam, Nữ với Nữ chênh ≤ 1 ngày; GH chỉ Nam, TN chỉ Nữ (đúng Quy tắc).
    const rows = await docSoNgay(page);
    const nam = rows.filter(r => r.ma.startsWith('1')), nu = rows.filter(r => r.ma.startsWith('2'));
    expect(chenh(nam.map(r => r.gh))).toBeLessThanOrEqual(1);
    expect(chenh(nam.map(r => r.kh))).toBeLessThanOrEqual(1);
    expect(chenh(nu.map(r => r.kh))).toBeLessThanOrEqual(1);
    expect(chenh(nu.map(r => r.tn))).toBeLessThanOrEqual(1);
    expect(nu.every(r => r.gh === 0) && nam.every(r => r.tn === 0)).toBe(true);
    await chup(page, '3-nam-bang-nu');

    // 3) Đạt Nam = Nữ nhưng trong giới còn chênh > 3h (giờ SBH là nguyên ca) → dải giải thích + nút "Đều từng người".
    expect(Number(await page.getByTestId('phanca-chenh-sbh').getAttribute('data-value'))).toBeGreaterThan(3);
    const chenhGioi = page.getByTestId('phanca-sbh-chenh-trong-gioi');
    await expect(chenhGioi).toContainText('Đã đạt “Nam = Nữ”');
    await expect(chenhGioi).toContainText('nguyên ca');
    await chenhGioi.scrollIntoViewIfNeeded();
    await chup(page, '4-dai-chenh-trong-gioi');
    await chenhGioi.getByRole('button', { name: /Đều từng người/ }).click();

    // 4) "Đều từng người": lịch xếp lại → "Chênh SBH" (số CHÍNH XÁC, không làm tròn) trong cùng giới ≤ 3h — trước đó ~8h, nên giá trị
    //    này chỉ đạt khi lịch thật sự được xếp lại; số ngày vẫn đều; ô trung bình chỉ báo (không Đạt/Chưa đạt).
    await expect(uuTien).toHaveValue('Deu');
    await expect.poll(async () => Number(await page.getByTestId('phanca-chenh-sbh').getAttribute('data-value')), { timeout: 20_000 })
        .toBeLessThanOrEqual(3);
    await expect(chenhGioi).toHaveCount(0);
    await expect(thucTe).toContainText(/TB: (Nam = Nữ|N(ữ|am) hơn [\d,]+h)/);
    const sau = await docSoNgay(page);
    expect(chenh(sau.filter(r => r.ma.startsWith('1')).map(r => r.kh))).toBeLessThanOrEqual(1);
    expect(chenh(sau.filter(r => r.ma.startsWith('2')).map(r => r.kh))).toBeLessThanOrEqual(1);
    await page.getByTestId('phanca-sbh-gioi-thuc-te').scrollIntoViewIfNeeded();
    await chup(page, '5-deu-tung-nguoi');
    expect(loi).toEqual([]);
});

/**
 * 2026-12-04 — đúng cấu hình T12/2026 của chủ dự án (15 Nam / 16 Nữ, mẫu ca + Yêu cầu thật, GH chỉ "234", Kho T2/T5 "1 Nam + 1 Nữ",
 * TN chỉ Nữ, Nữ +5h). Chủ dự án: "KHI PHÂN CA LUÔN DỰA VÀO MỤC TIÊU" → thanh Mục tiêu theo GIỚI (trước "KHO ~4 / TN ~1 / GH ~3" chia
 * đều mọi người) và ô Chênh SBH nói rõ ≤ 3h KHÔNG THỂ cùng "Nữ +5h" (chứng minh theo số ca: chỉ khi Nam hơn Nữ 3,8–5,5h).
 */
const SEED_T12: PhanCaSeed = {
    supermarket: '9999 - ST Thử',
    monthYear: '2026-12',
    nams: Array.from({ length: 15 }, (_, i) => ({ name: `${1000 + i} - Nam Thu ${i + 1}`, department: AIO })),
    nus: Array.from({ length: 16 }, (_, i) => ({ name: `${2000 + i} - Nu Thu ${i + 1}`, department: AIO })),
    patterns: { [AIO]: ['123', '456', '45', '123', '456', '23', '45', '123', '456', '245', '123', '456', '235', '123', '56'] },
    dailyRequirements: { '1': 8, '2': 15, '3': 12, '4': 15, '5': 18, '6': 8 },
    rules: { gh: { '234': 1 }, kho: { '123': 2, '456': 2 }, tn: { '456': 1 }, ghGender: 'Nam', khoGender: 'All', tnGender: 'Nu', khoMonThuComposition: '1Nam1Nu' },
    settings: { includeTnInSbh: false, autoAddWeekendShifts: true, sbhGenderBoost: { gender: 'Nu', hours: 5 } },
};

const khongTranNgang = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('Phân Ca T12 thật: Mục tiêu theo giới; "Nữ +5h" → ô Chênh SBH báo ≤ 3h KHÔNG THỂ + khi nào thì được; điện thoại không tràn', async ({ page }) => {
    test.setTimeout(150_000);
    const loi: string[] = [];
    page.on('pageerror', e => loi.push(e.message));
    await moHarness(page, SEED_T12);
    await expect.poll(async () => (await docSoNgay(page)).length, { timeout: 40_000 }).toBe(31);

    // 1) Mục tiêu theo giới — khớp lịch xếp ra (Nữ làm Kho nhiều hơn vì Nam đã có ~18,6h Giao hàng; TN 31 ca / 16 Nữ ≈ 2).
    await expect(page.getByTestId('phanca-muc-tieu-kho')).toHaveText(/KHO\s*Nam\s*~2–3\s*·?\s*Nữ\s*~5–6\s*ngày/);
    await expect(page.getByTestId('phanca-muc-tieu-tn')).toHaveText(/TN\s*Nữ\s*~1–2\s*ngày/);
    await expect(page.getByTestId('phanca-muc-tieu-gh')).toHaveText(/GH\s*Nam\s*~2–3\s*ngày/);
    const rows = await docSoNgay(page);
    const nam = rows.filter(r => r.ma.startsWith('1')), nu = rows.filter(r => r.ma.startsWith('2'));
    expect(nam.every(r => r.kh >= 2 && r.kh <= 3 && r.gh >= 2 && r.gh <= 3 && r.tn === 0)).toBe(true);
    expect(nu.every(r => r.kh >= 5 && r.kh <= 6 && r.tn >= 1 && r.tn <= 2 && r.gh === 0)).toBe(true);

    // 2) Đạt "Nữ +5h"; Chênh SBH > 3h → ô amber nói rõ KHÔNG THỂ với ưu tiên này + (tính sau khi vẽ) ≤ 3h chỉ khi Nam hơn 3,8–5,5h.
    await expect(page.getByTestId('phanca-sbh-gioi-thuc-te')).toContainText(/Đạt: Nữ hơn [4-6](,\d)?h/);
    const chenhO = page.getByTestId('phanca-chenh-sbh');
    expect(Number(await chenhO.getAttribute('data-value'))).toBeGreaterThan(3);
    await expect(chenhO).toHaveAttribute('data-khong-the', 'true');
    await expect(chenhO).toContainText('≤ 3h: không thể với “Nữ +5h”');
    await expect(chenhO).toHaveAttribute('title', /Nam cao hơn Nữ 3,8–5,5h/, { timeout: 10_000 });
    const dai = page.getByTestId('phanca-sbh-chenh-trong-gioi');
    await expect(dai).toContainText('KHÔNG THỂ ≤ 3h cùng ưu tiên này');
    await expect(dai).toContainText('≤ 3h chỉ có thể khi Nam cao hơn Nữ 3,8–5,5h');
    await chenhO.scrollIntoViewIfNeeded();
    await chup(page, '6-t12-muc-tieu-theo-gioi-1440');

    // 3) Điện thoại 390: thanh Mục tiêu xuống dòng, trang không tràn ngang.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(chenhO).toBeVisible();
    expect(await khongTranNgang(page)).toBe(true);
    for (const id of ['phanca-muc-tieu-kho', 'phanca-muc-tieu-tn', 'phanca-muc-tieu-gh', 'phanca-chenh-sbh']) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box && box.x >= 0 && box.x + box.width <= 390 + 1, `${id} nằm trong màn 390`).toBe(true);
    }
    await page.getByTestId('phanca-muc-tieu-kho').scrollIntoViewIfNeeded();
    await chup(page, '7-t12-muc-tieu-theo-gioi-390');
    await page.setViewportSize({ width: 1440, height: 900 });

    // 4) Đổi sang "Đều từng người" → lịch xếp lại, chênh ≤ 3h → ô trở lại bình thường (không còn "không thể").
    await page.getByLabel('Ưu tiên SBH theo giới tính').selectOption('Deu');
    await expect.poll(async () => Number(await chenhO.getAttribute('data-value')), { timeout: 20_000 }).toBeLessThanOrEqual(3);
    await expect(chenhO).not.toHaveAttribute('data-khong-the', 'true');
    await expect(dai).toHaveCount(0);
    expect(loi).toEqual([]);
});

/**
 * 40 Nam / 40 Nữ, cùng quy tắc: 31 ca GH 9h chia cho 40 Nam → 9 người không có ca GH; chứng minh theo số ca: ≤ 3h KHÔNG THỂ ở BẤT KỲ
 * mức ưu tiên nào → ô Chênh ghi "không thể với quy tắc này" (không nói "với “Nam = Nữ”" như thể đổi ưu tiên sẽ được) và không mời
 * chọn "Đều từng người".
 */
test('Phân Ca 40 Nam/40 Nữ: ≤ 3h không thể ở mọi mức ưu tiên → nói đúng, không mời đổi ưu tiên', async ({ page }) => {
    test.setTimeout(150_000);
    const loi: string[] = [];
    page.on('pageerror', e => loi.push(e.message));
    await moHarness(page, {
        ...SEED_T12,
        nams: Array.from({ length: 40 }, (_, i) => ({ name: `${1000 + i} - Nam Thu ${i + 1}`, department: AIO })),
        nus: Array.from({ length: 40 }, (_, i) => ({ name: `${2000 + i} - Nu Thu ${i + 1}`, department: AIO })),
        settings: { includeTnInSbh: false, autoAddWeekendShifts: true, sbhGenderBoost: { gender: null, hours: 5 } },
    });
    await expect.poll(async () => (await docSoNgay(page)).length, { timeout: 60_000 }).toBe(80);
    const chenhO = page.getByTestId('phanca-chenh-sbh');
    expect(Number(await chenhO.getAttribute('data-value'))).toBeGreaterThan(3);
    await expect(chenhO).toHaveAttribute('data-khong-the', 'true');
    await expect(chenhO).toContainText('≤ 3h: không thể với quy tắc này', { timeout: 10_000 });
    await expect(chenhO).toHaveAttribute('title', /ở mọi mức Ưu tiên SBH/);
    const dai = page.getByTestId('phanca-sbh-chenh-trong-gioi');
    if (await dai.count()) {
        await expect(dai).toContainText('với số người và quy tắc ca hiện tại');
        await expect(dai.getByRole('button', { name: /Đều từng người/ })).toHaveCount(0);
    }
    expect(loi).toEqual([]);
});

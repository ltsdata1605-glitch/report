import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { appPath } from './helpers/appBase';
import type { PhanCaSeed } from './helpers/phanCaHarness';

/**
 * Phân Ca — kịch bản thật của chủ dự án (2026-12-01): 31 NV "BP All In One - ĐMX", Yêu cầu 8/13/12/12/17/8, mẫu ca 15 mục
 * (Đã sắp TB 10/19/14/14/19/10). Hành trình: lịch DƯ người → dải cảnh báo nói đúng nguyên nhân (mẫu ca cấp dư) → mở Ca Xoay →
 * Gợi ý tự tính mẫu khớp Yêu cầu (bảng Dự kiến) → Áp dụng + Lưu → bảng thống kê khớp Yêu cầu. Thêm: Kho thứ 2/5 chọn cơ cấu.
 * Ảnh: đặt PHANCA_SHOTS=<thư mục> để lưu ảnh từng bước.
 */
const AIO = 'BP All In One - ĐMX';
const REQ = { '1': 8, '2': 13, '3': 12, '4': 12, '5': 17, '6': 8 };
const SEED: PhanCaSeed = {
    supermarket: '9999 - ST Thử',
    monthYear: '2026-10',
    nams: Array.from({ length: 16 }, (_, i) => ({ name: `${1000 + i} - Nam ${i + 1}`, department: AIO })),
    nus: Array.from({ length: 15 }, (_, i) => ({ name: `${2000 + i} - Nữ ${i + 1}`, department: AIO })),
    patterns: { [AIO]: ['123', '456', '2345', '12', '56', '23', '45', '12', '56', '2345', '123', '456', '2345', '123', '456'] },
    dailyRequirements: REQ,
};
const SHOTS = process.env.PHANCA_SHOTS;
const chup = async (page: Page, ten: string) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${ten}.png`, fullPage: false });
};
/** Số người đã xếp mỗi khung × mỗi ngày, đọc từ bảng "Thống Kê Nhân Sự Theo Ca" (bỏ cột tên ca + cột Yêu cầu). */
const docBangThongKe = (page: Page) => page.evaluate(() => {
    const table = [...document.querySelectorAll('table')].find(t => t.textContent?.includes('Ca Làm Việc'));
    if (!table) return null;
    return [...table.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].slice(2).map(td => Number(td.textContent)));
});

/**
 * Dựng harness. Dev server lần đầu gặp các phụ thuộc của Phân Ca chưa được Vite tối ưu sẽ TỰ TẢI LẠI trang 1 lần (đo: 2 lượt
 * "load", lượt 2 sau khi dựng ~1–3 giây) → harness mất. Chờ xem có lượt tải lại đó không; có thì dựng lại.
 */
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

test('Phân Ca: chẩn đoán dư người do mẫu ca → gợi ý mẫu khớp Yêu cầu → lịch khớp; Kho thứ 2/5 chọn cơ cấu', async ({ page }) => {
    test.setTimeout(120_000);
    const loi: string[] = [];
    page.on('pageerror', e => loi.push(e.message));
    await moHarness(page);

    // 1) Lịch tự sinh từ mẫu cũ: DƯ ở mọi khung, dải cảnh báo nói đúng nguyên nhân bằng số của mẫu ca.
    // Lịch tự sinh ~1 giây sau khi nạp (chưa có lịch tháng này) — chờ bảng có số.
    await expect.poll(async () => (await docBangThongKe(page))?.[1]?.every(v => v > 0) ?? false, { timeout: 40_000 }).toBe(true);
    const doiChieu = page.getByTestId('phanca-doi-chieu-yeu-cau');
    await expect(doiChieu).toContainText('Lịch dư trung bình');
    await expect(doiChieu).toContainText('mẫu ca xoay của bộ phận cấp sẵn 10/19/14/14/19/10');
    await expect(doiChieu).toContainText('Yêu cầu là 8/13/12/12/17/8');
    const truoc = (await docBangThongKe(page))!;
    expect(truoc).toHaveLength(6);
    expect(truoc[1].length).toBe(31);
    // Lịch bám mẫu: không ngày nào lệch quá 1 người so với mẫu cấp (trước khi sửa: CA1 7–12, CA2 15–21).
    expect(Math.min(...truoc[1])).toBeGreaterThanOrEqual(18);
    expect(Math.max(...truoc[1])).toBeLessThanOrEqual(19);
    await chup(page, '1-truoc-du-nguoi');

    // 2) Mở Ca Xoay từ dải cảnh báo → Gợi ý: tự tính mẫu khớp Yêu cầu ngay khi mở.
    await doiChieu.getByRole('button', { name: /Mở Ca Xoay/ }).click();
    const mau = page.getByRole('dialog', { name: /Quản Lý Mẫu Ca Xoay/i });
    await expect(mau).toBeVisible();
    await mau.getByRole('button', { name: 'Gợi ý ca xoay' }).click();
    const goiY = page.getByRole('dialog', { name: /Gợi Ý Ca Xoay cho/i });
    const duKien = goiY.getByTestId('du-kien-ca-xoay');
    await expect(duKien).toBeVisible({ timeout: 15_000 });
    await expect(duKien).toBeInViewport(); // kết quả nằm TRÊN phần cấu hình — thấy ngay, không phải cuộn
    const hangDuKien = duKien.locator('tbody tr').nth(1).locator('td');
    await expect(hangDuKien).toHaveText(['Dự kiến/ngày', '8', '15', '12', '12', '17', '8']);
    // Tháng 10/2026 có 31 ngày: mỗi người đi đủ 31 mục của mẫu → ~180h (trần 208h).
    await expect(goiY).toContainText(/Giờ công mỗi người\/tháng: 1[6-8]\d(\.\d)?h \(tháng 31 ngày/);
    await chup(page, '2-goi-y-khop-yeu-cau');

    // "Dùng đủ giờ công": dư rải theo tỉ lệ, vẫn không khung nào dưới Yêu cầu.
    await goiY.getByRole('tab', { name: 'Dùng đủ giờ công' }).or(goiY.getByRole('button', { name: 'Dùng đủ giờ công' })).first().click();
    await expect(hangDuKien.nth(1)).not.toHaveText('8');
    await chup(page, '3-goi-y-du-gio-cong');
    await goiY.getByRole('tab', { name: /Khớp yêu cầu/ }).or(goiY.getByRole('button', { name: /Khớp yêu cầu/ })).first().click();
    await expect(hangDuKien).toHaveText(['Dự kiến/ngày', '8', '15', '12', '12', '17', '8']);

    // 3) Áp dụng + Lưu → lịch sinh lại theo mẫu mới → bảng thống kê khớp Yêu cầu (không ô thiếu).
    await goiY.getByRole('button', { name: 'Áp Dụng' }).click();
    await expect(goiY).toBeHidden();
    await mau.getByRole('button', { name: 'Lưu Thay Đổi' }).click();
    await expect(mau).toBeHidden();
    await expect.poll(async () => (await docBangThongKe(page))?.[0].every(v => v === 8), { timeout: 30_000 }).toBe(true);
    const sau = (await docBangThongKe(page))!;
    sau.forEach((row, i) => {
        const required = Object.values(REQ)[i];
        expect(Math.min(...row)).toBeGreaterThanOrEqual(required);
        expect(Math.max(...row)).toBeLessThanOrEqual(required + 2);
    });
    // Mẫu đã ở mức dư thấp nhất có thể → không khuyên "dùng Gợi ý" thêm lần nữa.
    await expect(page.getByTestId('phanca-doi-chieu-yeu-cau')).toContainText('mức dư thấp nhất có thể');
    await page.getByTestId('phanca-doi-chieu-yeu-cau').scrollIntoViewIfNeeded();
    await chup(page, '4-sau-khop-yeu-cau');

    // 4) Quy tắc Kho: chọn cơ cấu thứ 2/thứ 5, mặc định 2 Nam.
    await page.getByRole('button', { name: /KHO/ }).first().click();
    const quyTac = page.getByRole('dialog', { name: /Quy Tắc "Kho"/i });
    const coCau = quyTac.getByLabel('Cơ cấu ca Kho vào Thứ 2 và Thứ 5');
    await expect(coCau).toHaveValue('2Nam');
    await expect(coCau.locator('option')).toHaveText(['2 Nam (mặc định)', '1 Nam + 1 Nữ']);
    await chup(page, '5-quy-tac-kho');
    await quyTac.getByRole('button', { name: 'Hủy' }).click();

    expect(page.getByTestId('phanca-co-cau-kho')).toHaveCount(0);
    expect(loi).toEqual([]);
});

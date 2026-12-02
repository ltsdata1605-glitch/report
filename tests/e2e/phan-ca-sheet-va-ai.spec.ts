import { expect, test, type Page, type Route } from '@playwright/test';
import { fileNhanVien } from './helpers/phanCaFixture';
import { appPath } from './helpers/appBase';

/**
 * Phân Ca — 2 hành trình trước chỉ có unit test (user-journey-matrix, 2026-10-30): xuất Google Sheet và gợi ý ca xoay bằng AI.
 * Không đăng nhập (lối vào kiểm thử đã bị chủ dự án xoá 2026-11-18 → dựng PhanCaView qua tests/e2e/helpers/phanCaHarness.tsx),
 * KHÔNG gọi dịch vụ thật:
 *  - Đăng nhập Google (popup lấy quyền Sheets) được thay bằng module giả qua route của dev server — chỉ trong bài test.
 *  - sheets.googleapis.com / googleapis.com/drive và hàm generateWithGemini trả lời giả; bài test soi NỘI DUNG app gửi đi.
 */
async function vaoPhanCaCoNhanVien(page: Page, loi: string[]) {
    page.on('pageerror', e => loi.push(e.message));
    await page.goto('/');
    // Dev server lần đầu gặp phụ thuộc chưa tối ưu sẽ tự tải lại trang 1 lần → dựng lại harness nếu có lượt tải lại đó.
    const dung = () => page.evaluate(async (duongDan) => (await import(duongDan)).mountHarness(), appPath('/tests/e2e/helpers/phanCaHarness.tsx')).catch(() => undefined);
    const taiLai = page.waitForEvent('load', { timeout: 8_000 }).then(() => true, () => false);
    await dung();
    if (await taiLai) { await page.waitForLoadState('load'); await dung(); }
    await expect(page.getByRole('button', { name: 'Tạo lịch' })).toBeVisible({ timeout: 30_000 });
    await page.locator('input[type="file"]').first().setInputFiles(fileNhanVien());
    const modal = page.getByRole('dialog', { name: /Cấu Hình Nhập Nhân Viên/i });
    await modal.getByPlaceholder(/VD: 1234/).fill('9999 - ST Thử');
    await modal.getByRole('button', { name: 'Lưu & Tiếp Tục' }).click();
    await expect(modal).toBeHidden();
    await page.getByRole('button', { name: 'Tạo lịch' }).click();
    await expect(page.getByText(/LỊCH PHÂN CA - 9999 - ST Thử/i).first()).toBeVisible({ timeout: 20_000 });
}

test.use({ viewport: { width: 1366, height: 900 } });

test('xuất Google Sheet: tạo trang tính, ghi đủ nhân viên + đầu tuần, chia sẻ, báo "Đã tạo Google Sheet"', async ({ page }) => {
    const loi: string[] = [];
    // Module đăng nhập Google của Phân Ca → bản giả (đặt token như sau khi người dùng đồng ý quyền).
    await page.route(/\/features\/phan-ca\/services\/firebase\.ts(\?.*)?$/, r => r.fulfill({
        contentType: 'text/javascript',
        body: `export const auth = {};
export const loginWithGoogleForceConsent = async () => { sessionStorage.setItem('googleOAuthToken', 'tok-e2e'); return {}; };`,
    }));
    const goi: { url: string; method: string; auth: string | null; body: string }[] = [];
    const traLoi = async (route: Route) => {
        const req = route.request();
        goi.push({ url: req.url(), method: req.method(), auth: req.headers()['authorization'] ?? null, body: req.postData() || '' });
        const url = req.url();
        if (req.method() === 'POST' && /\/v4\/spreadsheets$/.test(url)) {
            return route.fulfill({ json: { spreadsheetId: 'SHEET123', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/SHEET123/edit', sheets: [{ properties: { sheetId: 0 } }] } });
        }
        return route.fulfill({ json: {} });
    };
    await page.route(/sheets\.googleapis\.com/, traLoi);
    await page.route(/googleapis\.com\/drive/, traLoi);

    await vaoPhanCaCoNhanVien(page, loi);
    await page.getByRole('button', { name: 'Sheet', exact: true }).click();
    await expect(page.getByText('Đã tạo Google Sheet')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Mở Sheet' })).toBeVisible();

    expect(goi.every(g => g.auth === 'Bearer tok-e2e')).toBe(true);
    const tao = goi.find(g => /\/v4\/spreadsheets$/.test(g.url))!;
    expect(JSON.parse(tao.body).properties.title).toMatch(/^Lịch Phân Ca - Tháng \d{1,2}\/\d{4}$/);
    const ghi = goi.find(g => /\/values\//.test(g.url))!;
    const values: string[][] = JSON.parse(ghi.body).values;
    expect(values[0].slice(0, 3)).toEqual(['STT', 'HỌ VÀ TÊN', 'GIỜ CÔNG']);
    expect(values[0]).toContain('TUẦN 1');
    const ten = values.slice(2).map(r => String(r[1]));
    // Lịch xếp THEO BỘ PHẬN đang chọn (mặc định BP All In One) — Sheet xuất đúng 8 người của bộ phận đó, theo thứ tự nhập.
    expect(ten).toEqual(Array.from({ length: 8 }, (_, i) => `${100 + i} - Nhân Viên ${i + 1}`));
    expect(goi.some(g => /:batchUpdate/.test(g.url))).toBe(true);
    expect(goi.some(g => /drive\/v3\/files\/SHEET123\/permissions/.test(g.url))).toBe(true);
    expect(loi).toEqual([]);
});

test('gợi ý ca xoay bằng AI: gửi yêu cầu cho đúng bộ phận, hiện gợi ý, Áp dụng vào danh sách ca', async ({ page }) => {
    const loi: string[] = [];
    let prompt = '';
    // Mẫu dài ĐÚNG số NV của bộ phận (BP All In One = 8 người trong file mẫu), chỉ mã đang dùng — bản AI cũ ⌈N/2⌉ mục đã bỏ.
    const AI = ['123', '456', '2345', '23', '45', '123', '456', '45'];
    await page.route(/generateWithGemini/, async r => {
        prompt = JSON.parse(r.request().postData() || '{}')?.data?.prompt || '';
        await r.fulfill({ json: { result: { ca_xoay: AI } } });
    });
    await vaoPhanCaCoNhanVien(page, loi);
    await page.getByRole('button', { name: 'Ca Xoay' }).click();
    const mau = page.getByRole('dialog', { name: /Quản Lý Mẫu Ca Xoay/i });
    await expect(mau).toBeVisible();
    await mau.getByRole('button', { name: 'Gợi ý ca xoay' }).click();
    const ai = page.getByRole('dialog', { name: /Gợi Ý Ca Xoay cho/i });
    await expect(ai).toBeVisible();
    // Mở là đã có mẫu tính toán + bảng Dự kiến (đường chính, không cần AI); "Hỏi thêm AI" thay bằng mẫu AI (đã kiểm hợp lệ), đánh giá cùng cách.
    await expect(ai.getByTestId('du-kien-ca-xoay')).toBeVisible();
    await ai.getByRole('button', { name: 'Hỏi thêm AI' }).click();
    await expect(ai.getByRole('heading', { name: 'Kết quả từ AI' })).toBeVisible({ timeout: 15_000 });
    expect(prompt).toContain('ca_xoay');
    expect(prompt.toUpperCase()).toContain('ALL IN ONE'); // đúng bộ phận đang chọn
    expect(prompt).toContain('ĐÚNG 8 mục');
    await ai.getByRole('button', { name: 'Áp Dụng' }).click();
    await expect(ai).toBeHidden();
    // Danh sách ca của bộ phận nhận đúng các ca AI gợi ý.
    for (const ca of new Set(AI)) await expect(mau.locator(`input[value="${ca}"]`).first()).toBeAttached();
    await expect(mau.locator('input[value="2345"]')).toHaveCount(1);
    expect(loi).toEqual([]);
});

test('gợi ý AI: Gemini hết tiền trả trước (402) → báo rõ cách xử lý, VẪN giữ phương án tính toán để Áp Dụng', async ({ page }) => {
    const loi: string[] = [];
    // Đúng lỗi thật đọc được trong log hàm generateWithGemini ngày 01/12/2026 (Google AI Studio: hết tiền trả trước).
    await page.route(/generateWithGemini/, r => r.fulfill({
        status: 500,
        json: { error: { status: 'INTERNAL', message: 'Lỗi xử lý AI: {"error":{"code":402,"message":"Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.","status":"RESOURCE_EXHAUSTED"}}' } },
    }));
    await vaoPhanCaCoNhanVien(page, loi);
    await page.getByRole('button', { name: 'Ca Xoay' }).click();
    const mau = page.getByRole('dialog', { name: /Quản Lý Mẫu Ca Xoay/i });
    await mau.getByRole('button', { name: 'Gợi ý ca xoay' }).click();
    const ai = page.getByRole('dialog', { name: /Gợi Ý Ca Xoay cho/i });
    await expect(ai.getByTestId('du-kien-ca-xoay')).toBeVisible();
    await ai.getByRole('button', { name: 'Hỏi thêm AI' }).click();
    await expect(ai).toContainText('HẾT TIỀN', { timeout: 15_000 });
    await expect(ai).toContainText('ai.studio');
    await expect(ai).not.toContainText('prepayment'); // không còn chuỗi JSON tiếng Anh
    // Bản cũ xoá phương án tính toán ngay khi bấm "Hỏi AI" → AI lỗi là trắng tay. Nay vẫn còn bảng Dự kiến + Áp Dụng dùng được.
    // Hết tiền → nút "Hỏi thêm AI" tự ẩn (24 giờ), thay bằng dòng báo — kể cả khi đóng rồi mở lại hộp gợi ý.
    await expect(ai.getByRole('button', { name: 'Hỏi thêm AI' })).toHaveCount(0);
    await expect(ai.getByTestId('ai-tam-dung')).toContainText('AI tạm dừng');
    await expect(ai.getByTestId('du-kien-ca-xoay')).toBeVisible();
    await expect(ai.getByRole('heading', { name: 'Kết quả gợi ý' })).toBeVisible();
    await expect(ai.getByRole('button', { name: 'Áp Dụng' })).toBeEnabled();
    await ai.getByRole('button', { name: 'Áp Dụng' }).click();
    await expect(ai).toBeHidden();
    await mau.getByRole('button', { name: 'Gợi ý ca xoay' }).click();
    await expect(ai.getByTestId('du-kien-ca-xoay')).toBeVisible();
    await expect(ai.getByRole('button', { name: 'Hỏi thêm AI' })).toHaveCount(0);
    await expect(ai.getByTestId('ai-tam-dung')).toBeVisible();
    expect(loi).toEqual([]);
});

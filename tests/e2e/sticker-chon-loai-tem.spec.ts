import { test, expect, type Page } from '@playwright/test';
import { APP_BASE, appPath } from './helpers/appBase';
import { chanGhiCloud, dangNhapBangToken, hasCustomToken } from './helpers/customTokenLogin';

/**
 * 2026-12-30: phần "Event" của In Sticker gỡ dở (aaa1d73 gỡ sạch, 7bae140 vô tình chép đè lại code cũ) — `StickerModeToolbar` gọi
 * `onSelectEvent` không tồn tại nên trên iPhone/iPad cả màn In Sticker sập ngay lúc VẼ (chưa cần bấm); còn tab con cũ 'event' làm
 * hỏng bước khôi phục trạng thái đã lưu. Bài này chọn đủ 3 loại tem ở khung điện thoại và máy tính, và mở lại app khi tab con là 'event'.
 *
 * Hai lối vào: harness (không đăng nhập, chạy được trên CI) và app thật bằng tài khoản test (tự bỏ qua nếu máy không có khoá; mọi lượt
 * ghi cloud bị chặn).
 */
const KHUNG = [
    { ten: 'điện thoại', dt: true, use: { viewport: { width: 440, height: 956 }, isMobile: true, hasTouch: true } },
    { ten: 'máy tính', dt: false, use: { viewport: { width: 1366, height: 900 } } },
];
const LOAI = [
    { ten: 'Giá sốc', sub: 'gia-soc', nen: 'X24_NEW.png' },
    { ten: 'Giờ vàng', sub: 'gio-vang', nen: 'GVO2-scaled.png' },
    { ten: 'Phiếu', sub: 'draw', nen: 'bg_phieu.png' },
];
const ANH = process.env.ANH_STICKER; // đặt thư mục để lưu ảnh từng bước (kiểm bằng mắt)

// Container cloud: mạng ra ngoài (đăng nhập Firebase) chỉ đi qua HTTPS_PROXY, Chromium không tự đọc biến này. Playwright bắt đặt ở đầu file.
test.use({
    launchOptions: {
        ...(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {}),
        ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}),
    },
});

const theoDoiLoi = (page: Page) => {
    const loi: string[] = [];
    page.on('pageerror', (e) => loi.push(e.message));
    page.on('console', (m) => { if (/is not defined|IndexedDB load failed/i.test(m.text())) loi.push(m.text().slice(0, 200)); });
    return loi;
};
const phieu = (page: Page) => page.locator('#print-section .sticker-container').first();
/** Nền đang vẽ trên phiếu xem trước — bằng chứng loại tem đổi thật, không chỉ nút đổi màu. */
const nenXemTruoc = (page: Page) => phieu(page).evaluate((el) => /\/frame\/([\w.-]+)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? '');
const nutLoai = (page: Page, dt: boolean, ten: string) => dt
    ? page.getByTestId('sticker-mode-bar').locator('[data-segmented]').getByRole('button', { name: ten, exact: true })
    : page.locator('#global-header-actions').getByRole('button', { name: new RegExp(`^${ten}$`, 'i') });

/** Số phiếu (`drawTotalTickets`) trong `stickerPrinterState` đã lưu ở IndexedDB; null = chưa lưu lần nào. Truyền `dat` để đổi giá trị. */
const soPhieuDaLuu = (page: Page, dat?: number) => page.evaluate(async (giaTri) => {
    const xong = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const { name } of await indexedDB.databases()) {
        if (!name?.startsWith('BI_HUB_DATABASE_V2')) continue;
        const db = await xong(indexedDB.open(name));
        try {
            for (const kho of Array.from(db.objectStoreNames)) {
                const st = db.transaction(kho, giaTri === undefined ? 'readonly' : 'readwrite').objectStore(kho);
                const v = await xong(st.get('stickerPrinterState'));
                if (!v) continue;
                const o = v.drawTotalTickets !== undefined ? v : v.value; // saveSetting có thể bọc trong { value }
                if (giaTri !== undefined) { o.drawTotalTickets = giaTri; await xong(st.keyPath === null ? st.put(v, 'stickerPrinterState') : st.put(v)); }
                return o.drawTotalTickets as number;
            }
        } finally { db.close(); }
    }
    return null;
}, dat);

/** Mở In Sticker với tab con cho trước (null = URL không ghi tab con, app tự lấy tab con lần trước). */
type Mo = (page: Page, sub: string | null) => Promise<void>;
const duongDan = (sub: string | null) => `${APP_BASE}?tab=tools-print-sticker${sub ? `&sub=${sub}` : ''}`;
const moHarness: Mo = async (page, sub) => {
    await page.goto(duongDan(sub));
    const dung = () => page.evaluate(async (p) => (await import(/* @vite-ignore */ p)).mountHarness(), appPath('/tests/e2e/helpers/stickerHarness.tsx'));
    // Dev server gặp phụ thuộc chưa tối ưu sẽ tự tải lại trang 1 lần → harness mất, dựng lại (như spec Phân Ca).
    await dung().catch(() => undefined);
    await page.waitForTimeout(1500);
    if (await page.locator('#sticker-harness').count() === 0) await dung();
};
const moAppThat: Mo = async (page, sub) => { await page.goto(duongDan(sub)); };

function cacBai(mo: Mo, nhan: string) {
    for (const { ten: tenKhung, dt, use } of KHUNG) {
        test.describe(tenKhung, () => {
            test.use(use);
            const chup = (page: Page, ten: string) => ANH ? page.screenshot({ path: `${ANH}/${nhan}-${dt ? 'dt' : 'mt'}-${ten}.png` }) : undefined;

            test('chọn được cả 3 loại tem', async ({ page }) => {
                const loi = theoDoiLoi(page);
                await mo(page, 'draw');
                await page.waitForTimeout(ANH ? 2500 : 0);
                await chup(page, '0-mo');
                await expect(phieu(page)).toBeVisible({ timeout: 30_000 });
                for (const { ten, sub, nen } of LOAI) {
                    await nutLoai(page, dt, ten).click();
                    await expect.poll(() => nenXemTruoc(page), { message: `nền sau khi chọn ${ten}` }).toBe(nen);
                    expect(new URL(page.url()).searchParams.get('sub')).toBe(sub);
                    if (dt) await expect(nutLoai(page, dt, ten)).toHaveAttribute('aria-pressed', 'true');
                    await chup(page, sub);
                }
                expect(loi).toEqual([]);
            });

            for (const [nguon, sub] of [['link cũ ?sub=event', 'event'], ['tab con đã lưu trên máy', null]] as const) {
                test(`trạng thái cũ 'event' (${nguon}) → về Phiếu, giữ dữ liệu đã lưu, vẫn chọn được loại khác`, async ({ page }) => {
                    await mo(page, 'draw');
                    // Bước khôi phục chỉ chạy khi máy ĐÃ có trạng thái lưu từ lần trước
                    await expect.poll(() => soPhieuDaLuu(page).catch(() => null), { timeout: 30_000, message: 'In Sticker đã tự lưu trạng thái' }).not.toBeNull();
                    // Rời app rồi mới sửa (In Sticker ghi lại trạng thái lúc đóng trang) — file tĩnh cùng nguồn, không chạy code app
                    await page.goto(appPath('/favicon.svg'));
                    await soPhieuDaLuu(page, 12);
                    await page.evaluate(() => localStorage.setItem('sticker_last_sub', 'event'));

                    const loi = theoDoiLoi(page);
                    await mo(page, sub);
                    await expect(phieu(page)).toBeVisible({ timeout: 30_000 });
                    await page.waitForTimeout(2000); // khôi phục từ IndexedDB rồi tự lưu lại (chờ 500 ms) đều chạy sau lượt vẽ đầu
                    expect(await nenXemTruoc(page)).toBe('bg_phieu.png');
                    expect(await soPhieuDaLuu(page), 'dữ liệu tem đã lưu không bị ghi đè bằng mặc định').toBe(12);
                    await nutLoai(page, dt, 'Giờ vàng').click();
                    await expect.poll(() => nenXemTruoc(page)).toBe('GVO2-scaled.png');
                    expect(loi).toEqual([]);
                });
            }
        });
    }
}

test.describe('In Sticker (harness)', () => { cacBai(moHarness, 'harness'); });

test.describe('In Sticker (app thật, tài khoản test)', () => {
    test.skip(!hasCustomToken(), 'Máy không có khoá tài khoản test (FIREBASE_TEST_UID + FIREBASE_TEST_SA_B64)');
    test.beforeEach(async ({ page }) => {
        test.setTimeout(120_000);
        await chanGhiCloud(page);
        await dangNhapBangToken(page);
        await expect(page.getByRole('button', { name: /Tiếp tục với Google/i })).toHaveCount(0, { timeout: 60_000 });
    });
    cacBai(moAppThat, 'that');
});

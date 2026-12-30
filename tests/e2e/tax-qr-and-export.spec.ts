import { expect, test } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaoApp } from './helpers/phienGia';

/**
 * Yêu cầu chủ dự án 2026-09-23 cho màn Tính Thuế:
 *  1. Phiếu lương có tên ngân hàng -> TỰ chọn "Ngân hàng nhận tiền" (trước đây mặc định 'MB'
 *     không có trong danh mục nên vừa chặn tự điền vừa làm QR không dựng được).
 *  2. Thẻ "Mã QR Chuyển Khoản Nhanh" chỉ còn MỘT chế độ "Đồng nghiệp trả thuế".
 *  3. "Số tiền cần chuyển" nói rõ người dùng được nhận lại bao nhiêu tiền hoàn thuế do nhận thay.
 *  4. Ảnh xuất ra: ẩn thông tin thu nhập, có tên người kê khai.
 * OCR bị thay bằng bản giả (không gọi AI thật, không tốn hạn mức) nhưng vẫn đi qua danh mục
 * ngân hàng THẬT để kiểm chứng bước tự khớp ngân hàng.
 */
const OCR_STUB = `
export const SAMPLE_MWG_DAY20_BONUS_ITEMS = [];
export const extractSalarySlip = async (file, kind) => {
  if (kind === 'day5') {
    return {
      fullName: 'TRƯƠNG HOÀNG PHÚC',
      monthYear: '08/2026',
      incomeDay5: 5278580,
      insuranceSalary: 4730000,
      insurance: 496650,
      dependents: 0,
      personalDeduction: 15500000,
      totalDeductionsDay1: 15996650,
      remainingDeductionsDay1: 10718070,
      bankAccount: '0123456789',
      bankName: 'NH TMCP Quân Đội (MB)'
    };
  }
  return {
    fullName: 'TRƯƠNG HOÀNG PHÚC',
    monthYear: '08/2026',
    incomeDay20: 25462224,
    bonusMain: 2648224,
    bonusHot: 22814000,
    actualTaxDay20: 974415,
    bonusItems: [
      { id: 'hot_1', name: 'Khoán công việc', amount: 9305000, category: 'hot' },
      { id: 'hot_2', name: 'Thưởng thi đua ngành hàng', amount: 2337000, category: 'hot' },
      { id: 'main_1', name: 'Thưởng doanh thu', amount: 2648224, category: 'main' }
    ],
    bankAccount: '0123456789',
    bankName: 'NH TMCP Quân Đội (MB)'
  };
};
export const extractSalarySlipInfo = extractSalarySlip;
`;

const makePng = (): string => {
    const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const dir = mkdtempSync(join(tmpdir(), 'ycx-tax-qr-'));
    const file = join(dir, 'phieu-luong.png');
    writeFileSync(file, Buffer.from(base64, 'base64'));
    return file;
};

/** Mở màn Tính Thuế rồi nạp cả 2 phiếu (đợt 1 + đợt 2) qua OCR giả */
const openTaxWithBothSlips = async (page: import('@playwright/test').Page) => {
    await page.route('**/features/tax-calculator/services/salarySlipOcrService.ts*', route =>
        route.fulfill({ status: 200, contentType: 'application/javascript', body: OCR_STUB }));
    // Ảnh QR lấy từ dịch vụ ngoài (qr.sepay.vn) — máy chạy test có thể không ra được mạng (container
    // cloud bị proxy chặn → test này từng đỏ SẴN). Trả 1 ảnh PNG 1×1 thay thế: thứ cần kiểm là app
    // TẢI được QR rồi nhúng vào ảnh xuất, không phải nội dung QR của SePay.
    await page.route('https://qr.sepay.vn/**', route => route.fulfill({
        status: 200, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' },
        body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
    }));

    await vaoApp(page, '/?tab=tools-tax');
    await expect(page.getByRole('button', { name: /Tải ảnh/i }).first()).toBeVisible({ timeout: 30_000 });

    const png = makePng();
    // Chọn ô theo id, KHÔNG theo thứ tự: trên điện thoại mỗi đợt có thêm ô "Chụp" (capture-slot-*)
    // đứng trước ô tải ảnh — chọn theo thứ tự từng làm test nạp nhầm 2 lần vào đợt 1 (2026-10-02).
    await page.locator('#upload-slot-day5').setInputFiles(png);
    await expect(page.getByText(/Đã nhận diện Bảng lương Đợt 1|TRƯƠNG HOÀNG PHÚC/).first())
        .toBeVisible({ timeout: 15_000 });
    await page.locator('#upload-slot-day20').setInputFiles(png);
    await page.waitForTimeout(1500);
};

test('phiếu lương có tên ngân hàng: tự chọn "Ngân hàng nhận tiền" + dựng được QR', async ({ page }) => {
    await openTaxWithBothSlips(page);

    const bankSelect = page.locator('select').filter({ hasText: 'Chọn ngân hàng' }).first();
    await expect(bankSelect).toBeVisible({ timeout: 15_000 });
    await expect(bankSelect).toHaveValue('MBBank');

    // Số tài khoản cũng lấy từ phiếu -> QR thật sự được dựng
    await expect(page.locator('input[value="0123456789"]').first()).toBeVisible();
    await expect(page.locator('img[alt*="VietQR"]')).toBeVisible({ timeout: 10_000 });
    console.log('NGÂN HÀNG TỰ CHỌN:', await bankSelect.inputValue());
});

test('thẻ QR chỉ còn chế độ "Đồng nghiệp trả thuế" và nói rõ tiền hoàn thuế nhận lại', async ({ page }) => {
    await openTaxWithBothSlips(page);

    await expect(page.getByText('Mã QR Chuyển Khoản Nhanh')).toBeVisible();
    await expect(page.getByText('Đồng nghiệp trả thuế')).toBeVisible();
    await expect(page.getByText('Thực chuyển đồng nghiệp')).toHaveCount(0);

    // "Số tiền cần chuyển" = đúng phần thuế phát sinh do nhận thay (khối "Thuế nhận thay giữ lại")
    // Số chính của thẻ kết quả — tìm theo data-testid, KHÔNG theo lớp cỡ chữ (GĐ10 b3 đổi text-2xl → text-[25px] làm test này đỏ)
    const taxHero = await page.getByTestId('tax-result-panel').getByTestId('tax-hero-amount').first().innerText();
    const transferAmount = await page.getByTestId('qr-transfer-amount').innerText();
    console.log('THUẾ NHẬN THAY:', taxHero.trim(), '| SỐ TIỀN CẦN CHUYỂN:', transferAmount.trim());
    expect(transferAmount.trim()).toBe(taxHero.trim());

    await expect(page.getByText(/Bạn sẽ/).first()).toBeVisible();
    await expect(page.getByText(/nhận lại .* tiền hoàn thuế do nhận thay/).first()).toBeVisible();
    await page.screenshot({ path: 'test-results/tax-qr-single-mode.png', fullPage: true });
});

test('xuất ảnh: ẩn thông tin thu nhập, ảnh có tên người kê khai', async ({ page }) => {
    await openTaxWithBothSlips(page);

    // Ghi lại nội dung khối kết quả trong lúc chụp ảnh (trạng thái che chỉ tồn tại vài khung hình)
    await page.evaluate(() => {
        const w = window as unknown as { __snaps: string[]; __qr: string[]; __stop?: boolean };
        w.__snaps = [];
        w.__qr = [];
        const tick = () => {
            const panel = document.querySelector('[data-testid="tax-result-panel"]') as HTMLElement | null;
            if (panel) {
                w.__snaps.push(panel.innerText);
                panel.querySelectorAll('img').forEach(img => {
                    const el = img as HTMLImageElement;
                    if (el.complete && el.naturalWidth > 0) w.__qr.push(el.src.slice(0, 30));
                });
            }
            if (!w.__stop) requestAnimationFrame(tick);
        };
        tick();
    });

    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: /Xuất ảnh/i }).click();
    const download = await downloadPromise;
    await page.evaluate(() => { (window as unknown as { __stop: boolean }).__stop = true; });

    const snaps = await page.evaluate(() => (window as unknown as { __snaps: string[] }).__snaps);
    const masked = snaps.filter(s => s.includes('••••••••'));
    console.log('SỐ KHUNG HÌNH ĐANG CHE THU NHẬP:', masked.length, '/', snaps.length);
    expect(masked.length).toBeGreaterThan(0);

    const sample = masked[masked.length - 1];
    // Thu nhập bị che, nhưng tên người kê khai và tiền thuế vẫn còn để đồng nghiệp đối chiếu
    expect(sample).toContain('Thông tin thu nhập đã được ẩn khi xuất ảnh.');
    expect(sample).toContain('TRƯƠNG HOÀNG PHÚC');
    expect(sample).not.toContain('30.740.804');
    expect(sample).not.toContain('5.278.580');

    await download.saveAs('test-results/tax-export-anh-that.png');
    // Mã QR phải nằm TRONG ảnh để gửi cho thủ quỹ quét trả lại tiền thuế
    expect(sample).toContain('Quét mã để hoàn lại tiền thuế nhận thay');
    const qrSrcs = await page.evaluate(() => (window as unknown as { __qr: string[] }).__qr);
    console.log('ẢNH QR ĐÃ TẢI XONG TRONG VÙNG CHỤP:', qrSrcs.length, '|', qrSrcs[0] || '(không có)');
    expect(qrSrcs.some(src => src.startsWith('data:image'))).toBe(true);

    console.log('TÊN FILE ẢNH:', download.suggestedFilename());
    expect(download.suggestedFilename()).toContain('TRƯƠNG_HOÀNG_PHÚC');

    // Sau khi chụp xong, màn hình trở lại hiển thị đầy đủ
    await expect(page.getByTestId('tax-result-panel')).not.toContainText('••••••••');
});

test('nhãn "Cần chuyển lại cho thủ quỹ" màu đỏ thay cho "Thực chuyển lại đồng nghiệp"', async ({ page }) => {
    await openTaxWithBothSlips(page);

    await expect(page.getByText('Cần chuyển lại cho thủ quỹ:')).toBeVisible();
    await expect(page.getByText('Thực chuyển lại đồng nghiệp')).toHaveCount(0);

    const color = await page.getByText('Cần chuyển lại cho thủ quỹ:').evaluate(
        el => getComputedStyle(el as HTMLElement).color
    );
    console.log('MÀU NHÃN THỦ QUỸ:', color);
    expect(color).toBe('oklch(0.586 0.253 17.585)'); // rose-600 (Tailwind v4 dùng oklch)
});

test('nút "Nút Chụp ảnh" kéo thả được lên thanh dấu trang + có tooltip hướng dẫn', async ({ page }) => {
    await openTaxWithBothSlips(page);

    const link = page.getByRole('link', { name: /Nút Chụp ảnh/i });
    await expect(link).toBeVisible();

    const info = await link.evaluate((el: HTMLAnchorElement) => ({
        href: el.getAttribute('href') || '',
        draggable: el.draggable,
    }));
    console.log('ĐỘ DÀI MÃ BOOKMARKLET:', info.href.length, '| KÉO THẢ ĐƯỢC:', info.draggable);
    expect(info.draggable).toBe(true);
    expect(info.href.startsWith('javascript:')).toBe(true);

    // Mã giải nén ra phải là JS chạy được và đúng là bản chụp ảnh html2canvas
    const decoded = decodeURIComponent(info.href.replace(/^javascript:/, ''));
    expect(decoded).toContain('html2canvas');
    expect(decoded).toContain('fullpage_sieunet_');
    const parses = await page.evaluate(src => {
        try { new Function(src); return true; } catch { return false; }
    }, decoded);
    expect(parses).toBe(true);

    // Tooltip hướng dẫn hiện khi rê chuột
    await link.hover();
    const tip = page.getByText(/Kéo thả nút này lên thanh Dấu trang/i).first();
    await expect(tip).toBeVisible();
    await page.waitForTimeout(400); // chờ hiệu ứng hiện xong rồi mới chụp
    const tipOpacity = await tip.evaluate(el => getComputedStyle(el.parentElement as HTMLElement).opacity);
    console.log('ĐỘ MỜ TOOLTIP KHI RÊ CHUỘT:', tipOpacity);
    expect(Number(tipOpacity)).toBe(1);
    await page.screenshot({ path: 'test-results/tax-bookmarklet-tooltip.png' });
});

test('xuất ảnh xong: tự lưu vào lịch sử và lịch sử gom nhóm theo tháng', async ({ page }) => {
    await openTaxWithBothSlips(page);

    // Lịch sử là THANH BÊN PHẢI mở sẵn trên desktop (thay cho hộp thoại cũ phải bấm "Lịch sử" rồi
    // "Đóng" — test cũ viết theo hộp thoại nên đỏ từ khi đổi thiết kế; cập nhật 2026-09-28).
    const lichSu = page.locator('aside').filter({ hasText: 'Lịch Sử Tính Thuế' });
    await expect(lichSu).toBeVisible();
    await expect(lichSu.getByText('Chưa có bản ghi nào')).toBeVisible();

    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: /Xuất ảnh/i }).click();
    await downloadPromise;
    await expect(page.getByText(/Đã tự động lưu kết quả vào lịch sử/)).toBeVisible({ timeout: 15_000 });

    // Xuất ảnh lần 2 khi chưa sửa gì: không được tạo bản ghi trùng
    const download2 = page.waitForEvent('download', { timeout: 30_000 });
    await page.getByRole('button', { name: /Xuất ảnh/i }).click();
    await download2;
    await page.waitForTimeout(1000);

    // Đúng 1 bản ghi (số đếm cạnh tiêu đề), nằm dưới dải tháng lương của phiếu (08/2026)
    await expect(lichSu.getByText('Lịch Sử Tính Thuế').locator('xpath=..')).toContainText('1');
    await expect(lichSu.getByText(/Tháng 8\/2026 \(1\)/).first()).toBeVisible();
    await expect(lichSu.getByText('TRƯƠNG HOÀNG PHÚC').first()).toBeVisible();
    const groupLine = await lichSu.getByText(/Tháng 8\/2026 \(1\)/).first().innerText();
    console.log('DẢI THÁNG TRONG LỊCH SỬ:', groupLine.replace(/\n/g, ' | '));
    await page.screenshot({ path: 'test-results/tax-history-grouped.png' });
});

test('menu không còn mục "Kiểm quỹ"', async ({ page }) => {
    await vaoApp(page, '/?tab=tools-tax');
    await expect(page.getByRole('button', { name: /Xuất ảnh/i })).toBeVisible({ timeout: 30_000 });

    // Dock điều hướng: từ 8fc0db1 (chủ dự án 2026-11-09) mọi công cụ nằm thẳng trên dock, không còn nhóm "Công cụ" phải rê chuột.
    const dock = page.locator('aside').first();
    await expect(dock.getByRole('button', { name: 'In Sticker', exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(dock.getByRole('button', { name: /^Tính thuế/ })).toBeVisible();
    await expect(page.getByText('Kiểm quỹ')).toHaveCount(0);
    const tenMuc = await dock.getByRole('button').evaluateAll(els => els.map(e => e.getAttribute('aria-label') || e.textContent || ''));
    console.log('MỤC TRÊN DOCK:', tenMuc.join(' | '));
    expect(tenMuc.filter(t => /kiểm quỹ/i.test(t))).toEqual([]);
    await page.screenshot({ path: 'test-results/menu-khong-con-kiem-quy.png' });
});

test('chế độ Đang ẩn: hiển thị số tiền thật của "Thuế nhận thay giữ lại" và "Cần chuyển lại cho thủ quỹ"', async ({ page }) => {
    await openTaxWithBothSlips(page);

    const toggleBtn = page.getByRole('button', { name: 'Ẩn số tiền' });
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();
    await expect(page.getByRole('button', { name: 'Hiện số liệu' })).toBeVisible();

    const heroAmount = page.getByTestId('tax-hero-amount');
    await expect(heroAmount).toBeVisible();
    // Số tiền Thuế nhận thay giữ lại không bị che thành ••••••••
    await expect(heroAmount).not.toContainText('••••••••');
    await expect(heroAmount).toContainText('đ');

    // Số tiền Cần chuyển lại cho thủ quỹ không bị che thành ••••••••
    const transferBlock = page.locator('text=Cần chuyển lại cho thủ quỹ:').locator('..');
    await expect(transferBlock).not.toContainText('••••••••');
    await expect(transferBlock).toContainText('đ');

    // Các thông tin thu nhập khác (Tổng thu nhập, Tổng giảm trừ) vẫn bị che bảo mật
    await expect(page.getByTestId('tax-result-panel')).toContainText('•••••••• đ');
});


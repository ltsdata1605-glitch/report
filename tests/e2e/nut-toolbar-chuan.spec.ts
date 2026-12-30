import { expect, test } from '@playwright/test';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * Biến thể Button `toolbar` (2026-10-28) — "Card Header Action Buttons Standard": 32 nút icon bật/tắt ở đầu thẻ/bảng trước tự chép 2
 * chuỗi class, nay một biến thể. BẬT (`aria-pressed`) = nền sky-50, chữ sky-700, viền sky-300; TẮT = chữ slate-400, nền trong suốt;
 * laptop 36px. Bấm nút đổi chế độ thì aria-pressed + màu đổi theo.
 * Trước đo trên màn Phân tích; màn đó đã xoá (eb1fa51) nên từ 2026-12-30 đo trên bảng Thưởng, nơi còn 2 nút bật/tắt loại này.
 */
const BAT = { nen: 'oklch(0.977 0.013 236.62)', chu: 'oklch(0.5 0.134 242.749)', vien: 'oklch(0.828 0.111 230.318)' };
const TAT = { nen: 'rgba(0, 0, 0, 0)', chu: 'oklch(0.704 0.04 256.788)' };

test('nút toolbar: màu bật/tắt đúng chuẩn, cỡ 36 laptop, bấm đổi trạng thái', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await vaoApp(page, '/?tab=thuong');
    await gieoNhanVienGia(page);
    await expect(page.locator('table').getByText('Nguyễn Văn A')).toBeVisible({ timeout: 20_000 });

    const nut = page.locator('button[aria-pressed][data-ui][class*="text-slate-400"]').locator('visible=true');
    await expect(nut, 'bảng Thưởng có 2 nút bật/tắt: Theo Bộ phận + Bot LINE').toHaveCount(2);
    const kiemMau = async (n: typeof nut, bat: boolean) => {
        await expect(n).toHaveAttribute('aria-pressed', String(bat));
        await expect(n).toHaveCSS('background-color', bat ? BAT.nen : TAT.nen);
        await expect(n).toHaveCSS('color', bat ? BAT.chu : TAT.chu);
        if (bat) await expect(n).toHaveCSS('border-top-color', BAT.vien);
    };
    const cheDo = page.getByRole('button', { name: /^(Theo Bộ phận|Theo Nhóm thưởng|Danh sách) \(bấm để xem/ });
    await kiemMau(cheDo, true);
    await kiemMau(page.getByRole('button', { name: 'Cấu hình tự động xuất ảnh cho Bot LINE' }), false);
    for (let i = 0; i < 2; i++) expect(Math.round((await nut.nth(i).boundingBox())!.height), 'cao 36 trên laptop').toBe(36);

    // Nút xoay vòng Theo Bộ phận (BẬT) → Theo Nhóm thưởng (BẬT) → Danh sách (TẮT) → Theo Bộ phận: màu đổi theo, không chỉ aria-pressed.
    for (const [ten, bat] of [[/^Theo Nhóm thưởng/, true], [/^Danh sách/, false], [/^Theo Bộ phận/, true]] as const) {
        await cheDo.click();
        await page.mouse.move(5, 5);
        await expect(cheDo).toHaveAccessibleName(ten);
        await kiemMau(cheDo, bat);
    }
});

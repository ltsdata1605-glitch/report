import { expect, test, type Page } from '@playwright/test';
import { docKhoGia, vaoApp } from './helpers/phienGia';

/**
 * Chủ dự án chốt 2026-09-23: danh sách nhân viên nạp vào CHỈ lấy bộ phận "BP All In One", các bộ phận khác bỏ qua. (Phân Ca vẫn nạp đủ —
 * nó có đường nhập Excel riêng.) Từ 2026-12-30 kiểm ở tab Thưởng: màn Phân tích đã xoá (eb1fa51, 2026-11-14), nút "Nhập danh sách nhân viên"
 * của tab Thưởng là đường nạp còn lại của cùng danh sách đó (features/bi-dashboard/services/analysisEmployeeSyncService.ts › nhapFileNhanVien).
 * File mẫu: tests/fixtures/danh-sach-nhan-vien-nhieu-bo-phan.xlsx — 2 All In One + 3 bộ phận khác.
 */
const SHIFT_FILE = 'tests/fixtures/danh-sach-nhan-vien-nhieu-bo-phan.xlsx';

async function napDanhSach(page: Page) {
    await vaoApp(page, '/?tab=thuong');
    await expect(page.getByRole('heading', { name: 'Chưa có danh sách nhân viên' })).toBeVisible({ timeout: 30_000 });
    await page.locator('main input[type="file"][accept*=".xlsx"]').first().setInputFiles(SHIFT_FILE);
}

test('nạp danh sách nhân viên: chỉ giữ BP All In One', async ({ page }) => {
    await napDanhSach(page);
    await expect(page.getByText(/Đã nạp 2 nhân viên/).first()).toBeVisible({ timeout: 20_000 });

    const deptMap = await docKhoGia<Record<string, string>>(page, 'departmentMap');
    console.log('DANH SÁCH SAU KHI NẠP:', JSON.stringify(deptMap));
    expect(Object.keys(deptMap || {}).sort()).toEqual(['101', '102']);

    // Bảng thưởng cũng chỉ nhận 2 người đó; tên không bị lặp mã ("101 - 101 - Nguyễn Văn A") khi file tách riêng cột Mã NV và Tên
    const ds = await docKhoGia<{ employees: { id: string; originalName: string }[] }>(page, 'analysis-employees-list');
    expect(ds?.employees.map(e => e.id).sort()).toEqual(['101', '102']);
    expect(ds?.employees.map(e => e.originalName).sort()).toEqual(['101 - Nguyễn Văn A', '102 - Trần Thị B']);
});

test('nạp danh sách nhân viên: báo rõ giữ bao nhiêu, bỏ qua bao nhiêu và của bộ phận nào', async ({ page }) => {
    await napDanhSach(page);
    await expect(page.getByText(/Đã nạp \d+ nhân viên/).first()).toBeVisible({ timeout: 20_000 });
    const thongBao = await page.locator('body').innerText();
    expect(thongBao).toContain('2 nhân viên');
    expect(thongBao).toContain('bỏ qua 3');
    expect(thongBao).toMatch(/BP Bảo Vệ|BP Kho/);
});

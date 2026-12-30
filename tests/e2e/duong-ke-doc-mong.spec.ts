import { expect, test } from '@playwright/test';
import { DB_NGUOI_GIA, vaoApp } from './helpers/phienGia';

const EMPLOYEES_TSV = [
    'BP ALL IN ONE - DMX\t\t',
    '95970 - T.Út\t1,444,000,000\t49',
    '17952 - M.Hương\t1,174,000,000\t46',
    '28679 - H.Đăng\t945,000,000\t48'
].join('\n');

const BONUS_OBJ = {
    '95970 - T.Út': { erp: 8491000, tNong: 6743000, pNong: 44, tong: 15234000, dKien: 18000000, updatedAt: new Date().toISOString() },
    '17952 - M.Hương': { erp: 7469000, tNong: 6836000, pNong: 47, tong: 14305000, dKien: 17000000, updatedAt: new Date().toISOString() },
    '28679 - H.Đăng': { erp: 7708000, tNong: 6510000, pNong: 46, tong: 14218000, dKien: 16500000, updatedAt: new Date().toISOString() }
};

test.describe('Verify Thin Vertical Borders on Bonus Table', () => {
    test.use({ viewport: { width: 500, height: 900 }, isMobile: true, hasTouch: true });

    test('Đường kẻ dọc giữa Nhân viên - Thưởng mỏng 1px', async ({ page }) => {
        await vaoApp(page, '/?tab=thuong'); // Report BI đã xoá (eb1fa51), bảng Thưởng của nó thành tab riêng
        await page.evaluate(async ({ bonus, tsv, kho }) => {
            const db = await new Promise<IDBDatabase>((res, rej) => {
                const r = indexedDB.open(kho);
                r.onsuccess = () => res(r.result);
                r.onerror = () => rej(r.error);
            });
            await new Promise<void>((res, rej) => {
                const tx = db.transaction(['settings'], 'readwrite');
                const s = tx.objectStore('settings');
                const supermarket = 'Hùng Vương';
                s.put([supermarket], 'bi_updater-custom-supermarkets');
                s.put([supermarket], 'analysis-selected-supermarkets');
                s.put(tsv, `bi_config-${supermarket}-danhsach`);
                s.put(tsv, `config-${supermarket}-danhsach`);
                s.put(tsv, `bi_config-${supermarket}-danhsach-qd`);
                s.put(tsv, `config-${supermarket}-danhsach-qd`);
                s.put(bonus, `bi_bonus-data-${supermarket}`);
                s.put(bonus, `bonus-data-${supermarket}`);
                s.put('bonus', 'bi_nhanvien-active-tab');
                // Report BI chỉ hiện nhân viên khi đã có danh sách từ Phân tích (57656d79) — thiếu thì ra màn "Chưa có danh sách nhân viên".
                const ds = { updatedAt: Date.now(), totalCount: 3, employees: ['95970 - T.Út', '17952 - M.Hương', '28679 - H.Đăng'].map(t => {
                    const [id, ten] = t.split(' - ');
                    return { id, name: ten, originalName: t, department: 'BP ALL IN ONE - DMX' };
                }) };
                s.put(ds, 'analysis-employees-list');
                s.put(ds, 'bi_analysis-employees-list');
                tx.oncomplete = () => res();
                tx.onerror = () => rej(tx.error);
            });
            db.close();
        }, { bonus: BONUS_OBJ, tsv: EMPLOYEES_TSV, kho: DB_NGUOI_GIA });

        await page.reload();

        // Bảng compact-export-table
        const table = page.locator('table.compact-export-table').first();
        await expect(table).toBeVisible({ timeout: 30_000 });

        // 1. Tab Thưởng không có cột doanh thu (51e7c79) nên không còn header DTQĐ: đường kẻ đầu tiên sau tên giờ là nhóm "Thưởng"
        await expect(table.locator('th:has-text("DTQĐ")')).toHaveCount(0);
        const thNhom = table.locator('thead tr').first().locator('th').nth(1);
        await expect(thNhom).toHaveText(/Thưởng/i);
        const thNhomBorder = await thNhom.evaluate((el) => window.getComputedStyle(el).borderLeftWidth);
        console.log('thNhom borderLeftWidth:', thNhomBorder);
        expect(thNhomBorder, 'Đường kẻ dọc nhóm Thưởng phải là 1px mỏng').toBe('1px');

        // 2. Kiểm tra header ERP có border-left-width là 1px
        const thErp = table.locator('th:has-text("ERP")').first();
        await expect(thErp).toBeVisible();
        const thErpBorder = await thErp.evaluate((el) => window.getComputedStyle(el).borderLeftWidth);
        console.log('thErp borderLeftWidth:', thErpBorder);
        expect(thErpBorder, 'Đường kẻ dọc ERP phải là 1px mỏng').toBe('1px');

        // 3. Kiểm tra cell td của dòng dữ liệu nhân viên
        const tdDau = table.locator('tbody tr td:nth-child(2)').first();
        const tdBorder = await tdDau.evaluate((el) => window.getComputedStyle(el).borderLeftWidth);
        console.log('tdDau borderLeftWidth:', tdBorder);
        expect(tdBorder, 'Ô số đầu tiên của dòng nhân viên phải có border-left 1px').toBe('1px');

        // 4. Chụp ảnh lại màn hình bảng để xác thực trực quan
        const screenshotPath = test.info().outputPath('duong-ke-doc-mong-lai.png'); // thư mục máy Mac cũ không có trên CI
        await table.screenshot({ path: screenshotPath });
        console.log('✅ Screenshot saved to:', screenshotPath);
    });
});

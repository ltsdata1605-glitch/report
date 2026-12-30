import { expect, test, type Page } from '@playwright/test';
import { gieoKhoGia, vaoApp } from './helpers/phienGia';
import { formatEmployeeName } from '../../features/bi-dashboard/utils/nhanVienHelpers';

const TEST_SUPERMARKET = 'ĐML_STR_STR - 99 Hùng Vương';
/** safeName của TEST_SUPERMARKET theo shortenSupermarketName(): "99 Hùng Vương" -> "Hùng Vương". */
const SAFE_NAME = 'Hùng Vương';

/** Danh sách nhân viên tối giản (parser parseRevenueData): header chứa "Nhân viên\tDTLK\tDTQĐ",
 *  dòng "BP ..." đổi bộ phận, nhân viên dạng "<mã> - <Tên>" ≥4 cột. */
const DANH_SACH = [
    'Nhân viên\tDTLK\tDTQĐ\tHQQĐ',
    'Tổng\t3000\t4200\t40',
    'BP ĐIỆN MÁY\t3000\t4200\t40',
    '111395 - Chí Tâm\t1000\t1400\t40',
    '17952 - Mỹ Hương\t1000\t1400\t40',
    '107617 - Anh Nhân\t1000\t1400\t40',
].join('\n');

const metrics = (erp: number, tNong: number) => ({
    erp, tNong, tong: erp + tNong, dKien: (erp + tNong) * 30 / 21, pNong: tNong / (erp + tNong) * 100,
    updatedAt: '09:00:00 22/9/2026', dailyData: {},
});

/** Kho so sánh giả — đúng cấu trúc BonusCompareStore mà handleSaveBonusCompare ghi.
 *  Tâm tăng, Hương giảm, Nhân thiếu kỳ trước (chỉ có kỳ này). */
const COMPARE_STORE = {
    runId: 'test-run',
    current: {
        fromDate: '01/09/2026', toDate: '21/09/2026',
        data: {
            '111395 - Chí Tâm': metrics(9_745_000, 10_199_000),
            '17952 - Mỹ Hương': metrics(8_000_000, 7_000_000),
            '107617 - Anh Nhân': metrics(9_548_000, 9_485_000),
        },
    },
    previous: {
        fromDate: '01/08/2026', toDate: '21/08/2026',
        data: {
            '111395 - Chí Tâm': metrics(8_000_000, 9_000_000),
            '17952 - Mỹ Hương': metrics(9_636_000, 10_156_000),
        },
    },
    updatedAt: '09:00:00 22/9/2026',
};

// Report BI đã xoá (eb1fa51, 2026-11-14), phần Thưởng của nó thành tab riêng → từ 2026-12-30 mở thẳng tab Thưởng.
test.describe('Thưởng — menu chế độ xem + So sánh cùng kỳ', () => {
    test.beforeEach(async ({ page }) => {
        await vaoApp(page, '/?tab=thuong');
        // Tab Thưởng chặn khi chưa có danh sách nhân viên (3384f2b) — nạp đúng 3 NV của DANH_SACH.
        const employees = [['111395', 'Chí Tâm'], ['17952', 'Mỹ Hương'], ['107617', 'Anh Nhân']].map(([id, ten]) => ({
            id, name: formatEmployeeName(`${id} - ${ten}`), originalName: `${id} - ${ten}`, department: 'BP ĐIỆN MÁY',
        }));
        const ds = { updatedAt: Date.now(), totalCount: employees.length, employees };
        await gieoKhoGia(page, {
            'bi_updater-custom-supermarkets': [TEST_SUPERMARKET],
            [`bi_config-${SAFE_NAME}-danhsach`]: DANH_SACH,
            [`bi_bonus-compare-${SAFE_NAME}`]: COMPARE_STORE,
            'bi_nhanvien-active-supermarkets': [TEST_SUPERMARKET],
            'analysis-employees-list': ds,
            'bi_analysis-employees-list': ds,
        });
        await expect(page.getByText(/Hiệu suất làm việc/i).first()).toBeVisible({ timeout: 15_000 });
    });

    test('bấm nút chế độ xem mở MENU liệt kê đủ 4 chế độ, mục đang chọn được tô', async ({ page }) => {
        await page.getByTestId('bonus-period-mode-trigger').click();
        const menuLabels = ['Tổng hợp kỳ', 'Xem theo ngày', 'Luỹ kế tháng', 'So sánh cùng kỳ'];
        for (const label of menuLabels) {
            await expect(page.getByRole('button', { name: new RegExp(label) })).toBeVisible();
        }
        // Chỉ xét mục trong MENU chế độ (tab Thưởng / Dữ liệu cũng mang aria-current từ khi dải tab dùng chung)
        const mucDangChon = page.locator('[aria-current="true"]').filter({ hasText: /Tổng hợp kỳ|Xem theo ngày|Luỹ kế tháng|So sánh cùng kỳ/ });
        await expect(mucDangChon).toContainText('Tổng hợp kỳ');
        await page.waitForTimeout(400); // đợi hết animate-fade-in 0.2s để ảnh chụp không bị mờ
        const clipping = await page.locator('[data-dropdown-panel]').evaluate(panel => {
            const rect = panel.getBoundingClientRect();
            const points = [[rect.left+12,rect.top+12],[rect.right-12,rect.top+12],[rect.left+12,rect.bottom-12],[rect.right-12,rect.bottom-12]];
            const hits = points.map(([x,y]) => panel.contains(document.elementFromPoint(x,y)));
            const ancestors = [];
            for (let node = panel.parentElement; node; node = node.parentElement) {
                const css = getComputedStyle(node);
                if (css.overflowX !== 'visible' || css.overflowY !== 'visible' || css.transform !== 'none') {
                    const box = node.getBoundingClientRect();
                    ancestors.push({tag:node.tagName,classes:node.className,overflowX:css.overflowX,overflowY:css.overflowY,transform:css.transform,top:box.top,bottom:box.bottom});
                }
            }
            return {hits,top:rect.top,bottom:rect.bottom,ancestors};
        });
        console.log('DROPDOWN_CLIPPING',JSON.stringify(clipping));
        await test.info().attach('dropdown-clipping.json',{body:JSON.stringify(clipping,null,2),contentType:'application/json'});
        expect(clipping.hits).toEqual([true,true,true,true]);
        await page.screenshot({ path: 'test-results/bonus-period-menu.png' });

        // Chọn thẳng "Luỹ kế tháng" — không phải xoay vòng qua "Xem theo ngày" như nút cũ.
        await page.getByRole('button', { name: /Luỹ kế tháng/ }).click();
        await page.waitForTimeout(800);
        await expect(page.getByText(/Chưa có dữ liệu tháng nào|T\.Bình/).first()).toBeVisible();
        await page.getByTestId('bonus-period-mode-trigger').click();
        await expect(mucDangChon).toContainText('Luỹ kế tháng');
        await page.keyboard.press('Escape');
    });

    test('chế độ So sánh cùng kỳ: tiêu đề, 3 nhóm cột, Δ đúng dấu, thiếu kỳ hiện "—"', async ({ page }) => {
        await page.getByTestId('bonus-period-mode-trigger').click();
        await page.getByRole('button', { name: /So sánh cùng kỳ/ }).click();

        const table = page.getByTestId('bonus-compare-table');
        await expect(table).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText(/SO SÁNH 01→21\/8 VS 01→21\/9/i).first()).toBeVisible();

        // Mỗi nhóm cột = 1 tiêu chí (ERP / T.Nóng / Tổng), cột phụ H.Tại | CK | +/- (Tổng thêm %).
        const headers = (await table.locator('thead tr').first().locator('th').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
        console.log('HEADER NHÓM:', JSON.stringify(headers));
        expect(headers[1]).toMatch(/^ERP$/i);
        expect(headers[2]).toMatch(/^T\.Nóng$/i);
        expect(headers[3]).toMatch(/^Tổng$/i);
        // innerText trả chữ HOA do CSS uppercase — so sánh không phân biệt hoa/thường.
        const subHeaders = (await table.locator('thead tr').nth(1).locator('th').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').replace(/ [▲▼]$/, '').trim().toUpperCase());
        console.log('CỘT PHỤ:', JSON.stringify(subHeaders));
        expect(subHeaders).toEqual(['H.TẠI', 'CK', '+/-', 'H.TẠI', 'CK', '+/-', 'H.TẠI', 'CK', '+/-', '%']);
        // Kỳ của H.Tại/CK ghi ở chú thích dưới bảng.
        await expect(page.getByText(/H\.Tại = 01→21\/9 · CK \(cùng kỳ tháng trước\) = 01→21\/8/)).toBeVisible();

        // Chế độ mặc định là XEM THEO BỘ PHẬN (commit c9240cd): tbody có thêm dòng tiêu đề nhóm
        // ("BP ĐIỆN MÁY (3 NHÂN VIÊN)" — 1 ô gộp 11 cột) và dòng "Tổng <bộ phận>" khi có >1 bộ phận.
        // Chỉ lấy dòng NHÂN VIÊN (cập nhật 2026-09-28; test cũ viết trước khi có nhóm nên đỏ từ đó).
        const rowTexts = (await table.locator('tbody tr').allInnerTexts())
            .filter(t => !/\(\d+ nhân viên\)\s*$/i.test(t.replace(/\s+/g, ' ').trim()) && !/^tổng /i.test(t.trim()));
        console.log('DÒNG:', JSON.stringify(rowTexts.map(t => t.replace(/\s+/g, ' ').trim())));
        // Sort mặc định Δ Tổng giảm dần: Tâm (+2.944) trước Hương (−4.792); Nhân thiếu kỳ trước -> cuối.
        // Tên hiển thị đã rút gọn (formatEmployeeName): "Chí Tâm" -> "C.Tâm".
        expect(rowTexts[0]).toContain('C.Tâm');
        // Thứ tự ô trong nhóm ERP: H.Tại 9.745 | CK 8.000 | +/- +1.745
        expect(rowTexts[0].replace(/\s+/g, ' ')).toMatch(/9\.745 8\.000 \+1\.745/);
        expect(rowTexts[0]).toMatch(/\+2\.944/);
        expect(rowTexts[1]).toContain('M.Hương');
        expect(rowTexts[1]).toMatch(/−4\.792/);
        expect(rowTexts[2]).toContain('A.Nhân');
        expect(rowTexts[2]).toContain('—');

        // Chân bảng: Δ Tổng chỉ tính trên 2 người đủ 2 kỳ = (19.944+15.000) − (17.000+19.792) = −1.848
        const foot = (await table.locator('tfoot').innerText()).replace(/\s+/g, ' ');
        console.log('CHÂN BẢNG:', foot);
        expect(foot).toMatch(/−1\.848/);
        await expect(page.getByText(/2 nhân viên có đủ 2 kỳ/)).toBeVisible();

        await page.screenshot({ path: 'test-results/bonus-compare-table.png', fullPage: true });
    });

    test('popup Tự động có tab "So sánh cùng kỳ" hiện đúng 2 kỳ', async ({ page }) => {
        await page.getByRole('button', { name: /Tự động/ }).first().click();
        await expect(page.getByText('Chọn thời gian đổ thưởng')).toBeVisible();
        await page.getByRole('button', { name: /^So sánh cùng kỳ$/ }).click();
        await expect(page.getByText(/Kỳ này:/)).toBeVisible();
        await expect(page.getByText(/Kỳ trước:/)).toBeVisible();
        await expect(page.getByRole('button', { name: /Chạy 2 kỳ/ })).toBeVisible();
        const body = (await page.locator('[role="dialog"], .fixed').last().innerText()).replace(/\s+/g, ' ');
        console.log('POPUP:', body);
        await page.screenshot({ path: 'test-results/bonus-compare-picker.png' });
    });
});

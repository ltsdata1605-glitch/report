import { test, expect, type Page } from '@playwright/test';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { appPath } from './helpers/appBase';
import { gieoNhanVienGia, vaoApp } from './helpers/phienGia';

/**
 * Ảnh xuất của bảng Thưởng: không chồng cột, bảng ôm sát ảnh. Tách ngày 2026-12-30 từ `audit-xuat-anh-phan-tich-mobile-laptop.spec.ts`
 * (10 bài × 2 cỡ màn trên Phân tích và Report BI — hai màn đã xoá ở eb1fa51); bảng Thưởng là bảng duy nhất trong đó còn trong app.
 */

type ExportMod = typeof import('../../components/shared/export');
const EXPORT_MODULE_PATH = appPath('/components/shared/export/index.ts');

interface TableAuditResult {
    areaName: string;
    mode: 'laptop' | 'mobile';
    imageWidth: number;
    imageHeight: number;
    containerWidth: number;
    tableWidth: number;
    excessWhitespace: number; // containerWidth - tableWidth
    isTooWide: boolean;
    hasOverlappingColumns: boolean;
    overlappingDetails: string[];
    totalRowsChecked: number;
    totalColumnsChecked: number;
    cellOverflowCount: number;
}

// Hàm trợ giúp kiểm tra chồng cột & khoảng thừa của bảng trong bản sao xuất ảnh
async function auditElementExport(
    page: Page,
    elementSelector: string,
    areaName: string,
    mode: 'laptop' | 'mobile',
    exportOptions: Record<string, any> = {}
): Promise<TableAuditResult> {
    const result = await page.evaluate(async ({ selector, name, devMode, opts, modPath }) => {
        const m = (await import(/* @vite-ignore */ modPath)) as ExportMod;
        const target = document.querySelector(selector) as HTMLElement;
        if (!target) {
            throw new Error(`Không tìm thấy phần tử xuất ảnh với selector: ${selector}`);
        }

        let captureInfo = {
            containerWidth: 0,
            containerHeight: 0,
            tableWidth: 0,
            excessWhitespace: 0,
            isTooWide: false,
            hasOverlappingColumns: false,
            overlappingDetails: [] as string[],
            totalRowsChecked: 0,
            totalColumnsChecked: 0,
            cellOverflowCount: 0,
        };

        const mergedOpts = {
            mode: 'blob-only' as const,
            scale: 1,
            isCompactTable: true,
            fitAllColumns: true,
            ...opts,
            onBeforeCapture: (clone: HTMLElement, size: { width: number; height: number }) => {
                captureInfo.containerWidth = size.width;
                captureInfo.containerHeight = size.height;

                const tables = Array.from(clone.querySelectorAll('table')) as HTMLTableElement[];
                // Bản sao đặt ngoài màn hình nên cột ghim (sticky) bị trình duyệt đẩy lệch khỏi chỗ của nó; ảnh dựng ra thì không (cột nằm
                // đúng chỗ). Đo theo chỗ thật của cột: bỏ ghim lúc đo, đo xong trả lại nguyên trạng trước khi chụp.
                const oGhim = Array.from(clone.querySelectorAll<HTMLElement>('th, td')).filter(o => getComputedStyle(o).position === 'sticky');
                const viTriCu = oGhim.map(o => o.style.getPropertyValue('position'));
                oGhim.forEach(o => o.style.setProperty('position', 'static', 'important'));
                if (tables.length > 0) {
                    // Lấy bảng chính / rộng nhất
                    let maxTableWidth = 0;
                    for (const tbl of tables) {
                        const w = tbl.getBoundingClientRect().width;
                        if (w > maxTableWidth) {
                            maxTableWidth = w;
                        }
                    }
                    captureInfo.tableWidth = maxTableWidth;
                    captureInfo.excessWhitespace = Math.max(0, size.width - maxTableWidth);
                    // Bảng ôm sát nội dung: khoảng đệm thông thường của card bọc ngoài là px-4 đến px-6 (32px-48px).
                    // Nếu thừa trắng quá 60px (bị kéo giãn 100% màn hình thừa mênh mông) thì mới coi là quá rộng.
                    captureInfo.isTooWide = captureInfo.excessWhitespace > 60;

                    // Kiểm tra chồng cột trên tất cả các bảng trong bản sao
                    for (const tbl of tables) {
                        const rows = Array.from(tbl.querySelectorAll('tr')) as HTMLTableRowElement[];
                        captureInfo.totalRowsChecked += rows.length;

                        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
                            const row = rows[rIdx];
                            const cells = Array.from(row.querySelectorAll<HTMLElement>('th, td'));
                            if (cells.length < 2) continue;

                            captureInfo.totalColumnsChecked = Math.max(captureInfo.totalColumnsChecked, cells.length);

                            for (let cIdx = 0; cIdx < cells.length - 1; cIdx++) {
                                const currentCell = cells[cIdx];
                                const nextCell = cells[cIdx + 1];

                                const rectCurrent = currentCell.getBoundingClientRect();
                                const rectNext = nextCell.getBoundingClientRect();

                                // Nếu cả 2 ô đều hiển thị (width > 0)
                                if (rectCurrent.width > 0 && rectNext.width > 0) {
                                    // Kiểm tra chồng lấn: cột hiện tại lấn sang tọa độ bên trái của cột tiếp theo quá 0.5px
                                    if (rectCurrent.right > rectNext.left + 0.5) {
                                        captureInfo.hasOverlappingColumns = true;
                                        captureInfo.overlappingDetails.push(
                                            `Hàng ${rIdx + 1}, Cột ${cIdx + 1} ("${currentCell.textContent?.trim().slice(0, 15)}") lấn Cột ${cIdx + 2} ("${nextCell.textContent?.trim().slice(0, 15)}"): right=${rectCurrent.right.toFixed(1)}px > nextLeft=${rectNext.left.toFixed(1)}px (đè ${(rectCurrent.right - rectNext.left).toFixed(1)}px)`
                                        );
                                    }
                                }

                                // Kiểm tra cắt chữ / tràn nội dung ô
                                if (currentCell.scrollWidth > currentCell.clientWidth + 1) {
                                    captureInfo.cellOverflowCount++;
                                }
                            }
                        }
                    }
                } else {
                    // Không có bảng (ví dụ cụm thẻ KPI), container width chính là nội dung
                    captureInfo.tableWidth = size.width;
                    captureInfo.excessWhitespace = 0;
                    captureInfo.isTooWide = false;
                }
                oGhim.forEach((o, i) => (viTriCu[i] ? o.style.setProperty('position', viTriCu[i]) : o.style.removeProperty('position')));
            }
        };

        const blob = await m.exportElementAsImage(target, `${name}-${devMode}.png`, mergedOpts);
        if (!blob) throw new Error(`Không tạo được blob ảnh cho ${name}`);

        const bmp = await createImageBitmap(blob);
        const arrayBuf = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        let binaryStr = '';
        for (let i = 0; i < bytes.length; i++) binaryStr += String.fromCharCode(bytes[i]);
        const base64 = btoa(binaryStr);

        return {
            areaName: name,
            mode: devMode,
            imageWidth: bmp.width,
            imageHeight: bmp.height,
            containerWidth: captureInfo.containerWidth,
            tableWidth: captureInfo.tableWidth,
            excessWhitespace: captureInfo.excessWhitespace,
            isTooWide: captureInfo.isTooWide,
            hasOverlappingColumns: captureInfo.hasOverlappingColumns,
            overlappingDetails: captureInfo.overlappingDetails.slice(0, 5), // Giới hạn 5 lỗi đầu nếu có
            totalRowsChecked: captureInfo.totalRowsChecked,
            totalColumnsChecked: captureInfo.totalColumnsChecked,
            cellOverflowCount: captureInfo.cellOverflowCount,
            pngBase64: base64,
        };
    }, {
        selector: elementSelector,
        name: areaName,
        devMode: mode,
        opts: exportOptions,
        modPath: EXPORT_MODULE_PATH
    });

    // Lưu ảnh kiểm tra vào thư mục test-results để lưu vết
    const outDir = join(process.cwd(), 'test-results', 'xuat-anh-bang-thuong');
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, `${areaName}-${mode}.png`), Buffer.from(result.pngBase64, 'base64'));

    return {
        areaName: result.areaName,
        mode: result.mode,
        imageWidth: result.imageWidth,
        imageHeight: result.imageHeight,
        containerWidth: result.containerWidth,
        tableWidth: result.tableWidth,
        excessWhitespace: result.excessWhitespace,
        isTooWide: result.isTooWide,
        hasOverlappingColumns: result.hasOverlappingColumns,
        overlappingDetails: result.overlappingDetails,
        totalRowsChecked: result.totalRowsChecked,
        totalColumnsChecked: result.totalColumnsChecked,
        cellOverflowCount: result.cellOverflowCount,
    };
}

for (const vp of [
    { mode: 'laptop' as const, viewport: { width: 1440, height: 900 } },
    { mode: 'mobile' as const, viewport: { width: 390, height: 844 } },
]) {
    test(`Bảng Thưởng - ${vp.mode}: ảnh xuất không chồng cột, không thừa khoảng trắng`, async ({ page }) => {
        await page.setViewportSize(vp.viewport);
        await vaoApp(page, '/?tab=thuong');
        await gieoNhanVienGia(page);
        await expect(page.locator('table').getByText(/Văn A/).first()).toBeVisible({ timeout: 20_000 });

        // App xuất cả THẺ (tiêu đề + bảng), không xuất riêng <table> → đánh dấu đúng thẻ đó.
        await page.locator('table').first().evaluate((bang) => {
            let the: HTMLElement | null = bang.parentElement;
            while (the && !the.querySelector('.js-report-title')) the = the.parentElement;
            the!.setAttribute('data-the-thuong', '');
        });
        const audit = await auditElementExport(page, '[data-the-thuong]', 'bang-thuong', vp.mode, { isCompactTable: true, fitAllColumns: true });
        console.log(`[Bảng Thưởng - ${vp.mode}]`, audit);
        expect(audit.totalRowsChecked, 'ảnh phải có bảng').toBeGreaterThan(3);
        expect(audit.hasOverlappingColumns, `không được có cột chồng lên nhau: ${audit.overlappingDetails.join('; ')}`).toBe(false);
        expect(audit.isTooWide, `ảnh không được quá rộng (thừa: ${audit.excessWhitespace}px)`).toBe(false);
    });
}

import { test, expect } from '@playwright/test';
import { appPath } from './helpers/appBase';

/**
 * Audit D11/DATA08 (2026-10-08): ghi "mục lục" tệp bán hàng (salesFilesRegistry) vào IndexedDB thất bại
 * (bộ nhớ đầy / bị từ chối) trước đây bị NUỐT — hàm vẫn resolve. Với đồng bộ bản cloud (ghi bản mới → đổi
 * registry → dọn bản cũ), bước dọn vẫn chạy trong khi registry còn trỏ BẢN CŨ → bản cũ bị xoá = mất dữ liệu.
 * Test trên IndexedDB thật của Chromium: giả lập QuotaExceededError chỉ đúng lúc ghi registry.
 */
const MOD = appPath('/services/dbService.ts');

test('ghi registry hỏng khi đồng bộ bản cloud: báo lỗi, dữ liệu cũ còn nguyên, không để rác bản mới', async ({ page }) => {
    await page.goto('/');
    const kq = await page.evaluate(async (path) => {
        const db = await import(/* @vite-ignore */ path);
        const row = (ma: string) => ({ 'Mã Đơn Hàng': ma, 'Ngày tạo': '01/10/2026 09:00', 'Giá bán_1': 1_000_000 });
        // Dữ liệu cũ: 1 tệp lịch sử 2 dòng
        await db.saveSalesFileData('file_cu', [row('A'), row('B')]);
        await db.saveSalesFilesRegistry([{ id: 'file_cu', filename: 'cu.xlsx', rowCount: 2, savedAt: 1, fileLastModified: 1, isActive: true }]);
        const truoc = (await db.getMergedSalesData())?.data.length ?? 0;

        // Bộ nhớ "đầy" đúng lúc ghi registry (mọi lần thử)
        const goc = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
            if (key === 'salesFilesRegistry') throw new DOMException('Quota exceeded (giả lập)', 'QuotaExceededError');
            return goc.call(this, value, key);
        };
        let loi: string | null = null;
        try {
            await db.saveSyncCloudData([row('X'), row('Y'), row('Z')], 'cloud.xlsx', 2000, 2000);
        } catch (e) { loi = (e as Error).message; }
        IDBObjectStore.prototype.put = goc;

        const reg = await db.getSalesFilesRegistry();
        const sau = (await db.getMergedSalesData())?.data.length ?? 0;
        return {
            truoc, sau, loi,
            registry: reg.map((f: { id: string }) => f.id),
            fileCuCon: await db.checkSalesFileDataExists('file_cu'),
            racBanMoi: await db.checkSalesFileDataExists('cloud_sync_2000'),
        };
    }, MOD);
    console.log('Kết quả:', JSON.stringify(kq));
    expect(kq.truoc).toBe(2);
    expect(kq.loi, 'phải báo lỗi, không được im lặng').toContain('Không lưu được danh sách tệp');
    expect(kq.registry).toEqual(['file_cu']);
    expect(kq.fileCuCon, 'dữ liệu cũ KHÔNG được bị xoá').toBe(true);
    expect(kq.sau, 'mở lại vẫn thấy 2 dòng cũ').toBe(2);
    expect(kq.racBanMoi, 'bản mới không lên mục lục thì phải dọn').toBe(false);
});

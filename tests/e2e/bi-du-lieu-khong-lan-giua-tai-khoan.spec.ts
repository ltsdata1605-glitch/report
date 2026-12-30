import { expect, test, type Page } from '@playwright/test';
import { choVaoApp, NHAN_VIEN_GIA } from './helpers/phienGia';

/**
 * Kiểm chứng Ở MỨC GIAO DIỆN cho yêu cầu "tách BI_HUB_DATABASE_V2 theo uid" (2026-09-23):
 * mở app bằng tài khoản khác trên cùng máy thì KHÔNG còn thấy dữ liệu của người trước
 * (đúng lỗi chủ dự án báo: "tài khoản người dùng mới lại dính dữ liệu cũ").
 * Report BI đã xoá (eb1fa51, 2026-11-14) nên từ 2026-12-30 kiểm trên tab Thưởng — màn còn lại của module này, đọc cùng database:
 * danh sách nhân viên của tài khoản 1 phải hiện với tài khoản 1 và không hiện với tài khoản 2.
 *
 * Không đăng nhập Google thật được trong Playwright nên stub `firebase/auth` + `sessionService`
 * y như tests/e2e/auth-fresh-login-no-flash.spec.ts.
 */
const authStubFor = (uid: string) => `
const noop = () => {};
export class GoogleAuthProvider {
  addScope() {} setCustomParameters() {}
  static credentialFromResult() { return null; }
}
export function getAuth() { return { currentUser: null }; }
export function initializeAuth() { return { currentUser: null }; } // services/firebase.ts dùng initializeAuth (2026-10-21)
export const indexedDBLocalPersistence = {}; export const browserPopupRedirectResolver = {};
const fakeUser = {
  uid: '${uid}', email: '${uid}@test.local', displayName: 'Người ${uid}', photoURL: null,
  getIdTokenResult: async () => ({ claims: { role: 'admin', departmentId: null } }),
  getIdToken: async () => 'token',
};
export function onAuthStateChanged(auth, cb) {
  window.__authCb = cb;
  setTimeout(() => cb(fakeUser), 30); // máy đã nhớ sẵn phiên đăng nhập
  return noop;
}
export async function signInWithPopup() { window.__authCb(fakeUser); return { user: fakeUser }; }
export async function signInWithRedirect() {}
export async function getRedirectResult() { return null; }
export async function signInWithCredential() { return { user: null }; } // đăng nhập app Màn hình chính iPhone (services/firebase.ts, 2026-10-12)
export async function signOut() { window.__authCb(null); }
export const browserLocalPersistence = {}; export const browserSessionPersistence = {};
export async function setPersistence() {}
export function getIdToken() { return Promise.resolve('token'); }
`;

const SESSION_STUB = `
export const resolveSession = async () => ({
  role: 'admin', status: 'approved', departmentId: null, employeeName: 'Admin Test', expiresAt: null,
});
export const requestAccess = async () => {};
`;

async function dangNhapBang(page: Page, uid: string) {
    await page.unroute('**/node_modules/.vite/deps/firebase_auth.js*').catch(() => {});
    await page.route('**/node_modules/.vite/deps/firebase_auth.js*', route =>
        route.fulfill({ status: 200, contentType: 'application/javascript', body: authStubFor(uid) }));
    await page.route('**/services/sessionService.ts*', route =>
        route.fulfill({ status: 200, contentType: 'application/javascript', body: SESSION_STUB }));
}

test('Thưởng: tài khoản thứ hai trên cùng máy không thấy nhân viên của người trước', async ({ page }) => {
    await dangNhapBang(page, 'nv-so-1');
    await page.goto('/?tab=thuong');
    await page.waitForTimeout(3000);

    // Gieo dữ liệu của module BI vào ĐÚNG database riêng của tài khoản 1
    await page.evaluate(async (nhanVien) => {
        const db = await new Promise<IDBDatabase>((res, rej) => {
            const r = indexedDB.open('BI_HUB_DATABASE_V2__nv-so-1', 3);
            r.onupgradeneeded = () => {
                if (!r.result.objectStoreNames.contains('settings')) r.result.createObjectStore('settings');
                if (!r.result.objectStoreNames.contains('appStorage')) r.result.createObjectStore('appStorage');
            };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
        await new Promise<void>((res, rej) => {
            const tx = db.transaction(['settings'], 'readwrite');
            const ds = { updatedAt: Date.now(), totalCount: nhanVien.length, employees: nhanVien };
            tx.objectStore('settings').put(['Tân Hiệp', 'Thạnh An'], 'bi_updater-custom-supermarkets');
            tx.objectStore('settings').put(ds, 'analysis-employees-list');
            tx.objectStore('settings').put(ds, 'bi_analysis-employees-list');
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
        });
        db.close();
    }, NHAN_VIEN_GIA);

    /** Mở lại tab Thưởng rồi đếm tên nhân viên mẫu đang hiện */
    const demNhanVienTrenManHinh = async (anh: string) => {
        await page.reload();
        await choVaoApp(page);
        await expect(page).toHaveURL(/tab=thuong/);
        await page.waitForTimeout(4000); // tab Thưởng nạp lười rồi đọc IndexedDB
        const soLan = await page.getByText('Nguyễn Văn A', { exact: false }).count();
        await page.screenshot({ path: test.info().outputPath(anh), fullPage: false });
        return soLan;
    };

    const thayCuaMinh = await demNhanVienTrenManHinh('bi-tai-khoan-1.png');

    // ── Tài khoản THỨ HAI đăng nhập trên cùng máy này
    await dangNhapBang(page, 'nv-so-2');
    const thayCuaNguoiKhac = await demNhanVienTrenManHinh('bi-tai-khoan-2.png');

    const dbs = await page.evaluate(async () =>
        (await indexedDB.databases()).map(d => d.name).filter(n => n && n.startsWith('BI_HUB')));

    console.log(`SỐ LẦN HIỆN "Nguyễn Văn A" — tài khoản 1: ${thayCuaMinh} | tài khoản 2: ${thayCuaNguoiKhac}`);
    console.log('DATABASE TRÊN MÁY:', JSON.stringify(dbs));

    expect(thayCuaMinh).toBeGreaterThan(0);   // chính chủ vẫn thấy dữ liệu của mình
    expect(thayCuaNguoiKhac).toBe(0);         // người khác KHÔNG thấy gì của người trước
    expect(dbs).toContain('BI_HUB_DATABASE_V2__nv-so-1');
    expect(dbs).toContain('BI_HUB_DATABASE_V2__nv-so-2');
});

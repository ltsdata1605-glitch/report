import { expect, type Page } from '@playwright/test';
import { APP_BASE } from './appBase';

/**
 * PHIÊN ĐĂNG NHẬP GIẢ Ở PHÍA TEST (2026-12-30) — cho spec cần CẢ KHUNG APP (thanh trên, thanh tab, đổi tab, nạp file…).
 *
 * App KHÔNG có lối vào nào không đăng nhập (f47b3d4 xoá `window.__ycxVaoLoiKiemThu`, khoá bởi
 * tests/unit/khong-che-do-dung-thu.test.ts) và file này không mở lại lối đó: code app chạy NGUYÊN VẸN, chỉ trình duyệt của
 * bài test nhận hai module thay thế qua `route` — thư viện `firebase/auth` và `services/sessionService.ts`. AuthContext, App.tsx,
 * cổng đăng nhập… đều là bản thật và tự đi hết đường "có user → resolveSession → vào app". Cùng cách mobile-settings-compact,
 * phan-quyen-3-tab, auth-fresh-login-no-flash… đã dùng, gom về một chỗ.
 *
 * Người giả không có token thật nên không đọc/ghi được gì trên cloud; để chắc chắn, mọi lượt gọi Firebase/Cloud Functions bị chặn
 * ngay ở trình duyệt. Cần dữ liệu cloud thật → customTokenLogin.ts. Chỉ cần MỘT màn hình → gắn component (phanCaHarness.tsx…).
 *
 * Chỉ chạy trên dev server (module Vite có URL riêng) — bản build (`vite preview`) gom gói nên không thay được.
 */
export interface PhienGia {
    vaiTro?: 'admin' | 'manager' | 'employee';
    /** Mã kho của người dùng giả. Mặc định là mã KHÔNG có thật. */
    kho?: string;
    ten?: string;
}

export const UID_GIA = 'e2e-nguoi-dung-gia';
/** Tên database IndexedDB chính của người dùng giả (utils/localDbScope.ts: mỗi tài khoản một database). */
export const DB_NGUOI_GIA = `BI_HUB_DATABASE_V2__${UID_GIA}`;

const CLOUD = /^https:\/\/([a-z0-9-]+\.)*(firestore|identitytoolkit|securetoken|firebaseinstallations|firebaselogging-pa|firebasestorage|firebaseremoteconfig|fcmregistrations)\.googleapis\.com\/|^https:\/\/[^/]+\.(cloudfunctions\.net|run\.app|firebasestorage\.app|firebaseio\.com|firebasedatabase\.app)\//;

const moduleAuth = (p: Required<PhienGia>) => `
const nguoi = {
    uid: ${JSON.stringify(UID_GIA)}, email: 'e2e@test.local', emailVerified: true, isAnonymous: false, displayName: ${JSON.stringify(p.ten)},
    photoURL: null, phoneNumber: null, providerId: 'firebase', providerData: [], metadata: {},
    getIdToken: async () => 'token-gia',
    getIdTokenResult: async () => ({ token: 'token-gia', claims: { role: ${JSON.stringify(p.vaiTro)}, departmentId: ${JSON.stringify(p.kho)} } }),
};
// 300 ms: Firebase thật cũng mất vài trăm ms khôi phục phiên. Báo quá sớm thì App vẽ tab trước khi LayoutContext đọc xong ?tab= trên địa chỉ.
const nghe = new Set();
const bao = (u) => { auth.currentUser = u; for (const cb of [...nghe]) cb(u); };
const dangKy = (cb) => { const f = typeof cb === 'function' ? cb : (u) => cb.next && cb.next(u); nghe.add(f); setTimeout(() => { if (nghe.has(f)) f(auth.currentUser); }, 300); return () => nghe.delete(f); };
const auth = { currentUser: nguoi, name: '[DEFAULT]', config: {}, onAuthStateChanged: dangKy, onIdTokenChanged: dangKy, authStateReady: async () => {}, signOut: async () => bao(null) };
export const getAuth = () => auth;
export const initializeAuth = () => auth;
export const onAuthStateChanged = (_auth, cb) => dangKy(cb);
export const onIdTokenChanged = (_auth, cb) => dangKy(cb);
export const signOut = async () => bao(null);
export const getIdToken = async () => 'token-gia';
const vao = async () => { bao(nguoi); return { user: nguoi }; };
export const signInWithPopup = vao;
export const signInWithRedirect = async () => {};
export const getRedirectResult = async () => null;
export const signInWithCredential = vao;
export const signInWithCustomToken = vao;
const tuChoi = async () => { const e = new Error('phiên giả: không có tài khoản mật khẩu'); e.code = 'auth/operation-not-allowed'; throw e; };
export const signInWithEmailAndPassword = tuChoi;
export const createUserWithEmailAndPassword = tuChoi;
export const updatePassword = tuChoi;
export const setPersistence = async () => {};
export const indexedDBLocalPersistence = {};
export const browserLocalPersistence = {};
export const browserSessionPersistence = {};
export const browserPopupRedirectResolver = {};
export class GoogleAuthProvider {
    addScope() { return this; }
    setCustomParameters() { return this; }
    static credential() { return null; }
    static credentialFromResult() { return null; }
}
`;

const modulePhien = (p: Required<PhienGia>) => `
export const resolveSession = async () => (${JSON.stringify({ role: p.vaiTro, status: 'approved', departmentId: p.kho, employeeName: p.ten, expiresAt: null })});
export const requestAccess = async () => ({ success: true, autoApproved: false });
`;

/**
 * `firebase/firestore` THẬT, riêng các lệnh ghi thì từ chối ngay. Chặn mạng thôi chưa đủ: thư viện coi là mất mạng và giữ lượt ghi chờ vô
 * hạn, nên màn nào `await setDoc(...)` sẽ đứng ở "Đang xử lý…". Từ chối = đúng điều máy chủ trả cho tài khoản không có quyền.
 */
const moduleFirestore = (urlGoc: string) => `
export * from ${JSON.stringify(urlGoc)};
import { writeBatch as goc } from ${JSON.stringify(urlGoc)};
const tuChoi = async () => { const e = new Error('phiên giả của e2e: không ghi cloud'); e.name = 'FirebaseError'; e.code = 'permission-denied'; throw e; };
export const setDoc = tuChoi;
export const updateDoc = tuChoi;
export const deleteDoc = tuChoi;
export const addDoc = tuChoi;
export const writeBatch = (db) => { const b = goc(db); b.commit = tuChoi; return b; };
`;

const js = (body: string) => ({ status: 200, contentType: 'application/javascript', body });

/**
 * Cài phiên giả cho cả context (mọi trang, mọi lần tải lại). Gọi TRƯỚC `page.goto`.
 * Mặc định là quản lý một kho — cùng quyền với lối vào cũ mà các spec này từng chạy. Trả về danh sách lượt gọi cloud đã bị chặn.
 */
export async function dungPhienGia(page: Page, tuyChon: PhienGia = {}): Promise<string[]> {
    const p: Required<PhienGia> = { vaiTro: 'manager', kho: '99001', ten: 'Quản Lý Kiểm Thử', ...tuyChon };
    const biChan: string[] = [];
    const ctx = page.context();
    await ctx.route(CLOUD, (r) => {
        const url = r.request().url();
        biChan.push(`${r.request().method()} ${url.slice(0, 120)}`);
        // Lượt gọi REST của Firestore (transaction, đọc/ghi một lần): trả 403 như máy chủ trả cho token không có quyền. Huỷ hẳn kết nối
        // thì thư viện coi là mất mạng và thử lại hơn 10 giây — màn hình đứng ở "Đang lưu…" suốt lúc đó.
        if (/\/documents(:|\/)/.test(url)) {
            return r.fulfill({
                status: 403, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': r.request().headers().origin || '*', 'Access-Control-Allow-Credentials': 'true' },
                body: JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'phiên giả của e2e' } }),
            });
        }
        return r.abort();
    });
    await ctx.route(/\/node_modules\/\.vite\/deps\/firebase_auth\.js(\?|$)/, (r) => r.fulfill(js(moduleAuth(p))));
    await ctx.route(/\/node_modules\/\.vite\/deps\/firebase_firestore\.js(\?|$)/, (r) => {
        const u = new URL(r.request().url());
        if (u.searchParams.has('phien-gia-goc')) return r.continue();
        u.searchParams.set('phien-gia-goc', '1');
        return r.fulfill(js(moduleFirestore(u.pathname + u.search)));
    });
    // Đúng file của app — features/sticker-event/services/ có một sessionService.ts khác.
    await ctx.route((u) => u.pathname === `${APP_BASE}services/sessionService.ts`, (r) => r.fulfill(js(modulePhien(p))));
    return biChan;
}

/** Chờ qua cổng đăng nhập: khung app (thanh trên) đã hiện, không còn màn đăng nhập. Dùng sau `page.goto` hoặc `page.reload`. */
export async function choVaoApp(page: Page, timeout = 30_000): Promise<void> {
    await expect(page.locator('[data-app-chrome]').first(), 'chưa vào được khung app').toBeAttached({ timeout });
    await expect(page.getByTestId('login-view')).toHaveCount(0);
}

/** Cài phiên giả (một lần mỗi context) → mở `url` → chờ vào app. */
const daCai = new WeakSet<object>();
export async function vaoApp(page: Page, url: string, tuyChon?: PhienGia): Promise<void> {
    if (!daCai.has(page.context())) {
        daCai.add(page.context());
        await dungPhienGia(page, tuyChon);
    }
    await page.goto(url);
    await choVaoApp(page);
}

/**
 * Gieo thẳng vào IndexedDB của người dùng giả (store `settings`) rồi phát sự kiện như app tự ghi, để màn đang mở tự nạp lại. Gọi SAU
 * `vaoApp` (database của tài khoản chỉ có khi đã vào app). Module BI đọc khoá có tiền tố `bi_`.
 */
export async function gieoKhoGia(page: Page, muc: Record<string, unknown>): Promise<void> {
    await page.evaluate(async ({ ten, muc }) => {
        const db = await new Promise<IDBDatabase>((res, rej) => {
            const r = indexedDB.open(ten);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
        await new Promise<void>((res, rej) => {
            const tx = db.transaction(['settings'], 'readwrite');
            for (const [k, v] of Object.entries(muc)) tx.objectStore('settings').put(v, k);
            tx.oncomplete = () => res();
            tx.onerror = () => rej(tx.error);
        });
        db.close();
        for (const key of Object.keys(muc)) window.dispatchEvent(new CustomEvent('indexeddb-change', { detail: { key } }));
        window.dispatchEvent(new CustomEvent('analysis-employees-updated'));
    }, { ten: DB_NGUOI_GIA, muc });
}

/** Đọc một khoá trong store `settings` của người dùng giả. */
export async function docKhoGia<T = unknown>(page: Page, khoa: string): Promise<T | undefined> {
    return page.evaluate(async ({ ten, khoa }) => {
        const db = await new Promise<IDBDatabase>((res, rej) => {
            const r = indexedDB.open(ten);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
        const v = await new Promise<unknown>((res, rej) => {
            const q = db.transaction(['settings'], 'readonly').objectStore('settings').get(khoa);
            q.onsuccess = () => res(q.result);
            q.onerror = () => rej(q.error);
        });
        db.close();
        return v;
    }, { ten: DB_NGUOI_GIA, khoa }) as Promise<T | undefined>;
}

/** Danh sách nhân viên mẫu đúng dạng app lưu (analysisEmployeeSyncService) — tab Thưởng và Tự động Đổ Thưởng chỉ chạy khi có danh sách này. */
export const NHAN_VIEN_GIA = [
    { id: '101', name: 'Nguyễn Văn A', originalName: '101 - Nguyễn Văn A', department: 'BP ALL IN ONE - DMX' },
    { id: '102', name: 'Trần Thị B', originalName: '102 - Trần Thị B', department: 'BP ALL IN ONE - DMX' },
    { id: '103', name: 'Lê Văn C', originalName: '103 - Lê Văn C', department: 'BP ALL IN ONE - DMX' },
];
export async function gieoNhanVienGia(page: Page): Promise<void> {
    const ds = { updatedAt: Date.now(), totalCount: NHAN_VIEN_GIA.length, employees: NHAN_VIEN_GIA };
    await gieoKhoGia(page, { 'analysis-employees-list': ds, 'bi_analysis-employees-list': ds, 'bi_updater-custom-supermarkets': ['Tân Hiệp'] });
}

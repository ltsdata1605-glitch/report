import type { Page } from '@playwright/test';

/**
 * LỐI VÀO CŨ — KHÔNG CÒN. f47b3d4 (chủ dự án, 2026-11-18) xoá `window.__ycxVaoLoiKiemThu` khỏi app có chủ ý ("bảo mật tuyệt đối", khoá bởi
 * tests/unit/khong-che-do-dung-thu.test.ts); KHÔNG đưa lại. Hai hàm dưới chỉ còn để các bài CHƯA chuyển đỏ NGAY kèm lý do, thay vì đứng chờ
 * 30 giây mỗi bài (đủ làm job e2e quá hạn 40 phút, các bước sau không được chạy).
 *
 * Viết spec mới / chuyển spec cũ: `vaoApp()` trong phienGia.ts, harness gắn component, hoặc customTokenLogin.ts — xem CLAUDE.md mục 0.
 */
const LY_DO = 'Lối vào kiểm thử cũ (window.__ycxVaoLoiKiemThu) đã bị xoá khỏi app từ f47b3d4. Bài này chưa chuyển: hoặc màn nó kiểm đã gỡ khỏi app, '
    + 'hoặc cần viết lại bằng tests/e2e/helpers/phienGia.ts.';

export async function vaoLoiKiemThu(_page: Page, _timeout?: number): Promise<void> { throw new Error(LY_DO); }
export async function choLoiKiemThu(_page: Page, _timeout?: number): Promise<void> { throw new Error(LY_DO); }

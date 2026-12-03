import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiDangTamDung, danhDauAiTamDung, moTaLoiGoiAi, phanLoaiLoiGoiAi } from '../../features/phan-ca/utils/aiErrors';

/**
 * Gợi ý ca xoay (2026-12-02): thuật toán là đường chính, AI chỉ là tuỳ chọn "Hỏi thêm AI". Lỗi thật ngày 01/12 (log hàm
 * generateWithGemini): Google trả 402 "Your prepayment credits are depleted" → HttpsError('internal', 'Lỗi xử lý AI: <JSON>').
 */
const loiFirebase = (code: string, message: string) => Object.assign(new Error(message), { code });
const HET_TIEN = loiFirebase('functions/internal', 'Lỗi xử lý AI: {"error":{"code":402,"message":"Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.","status":"RESOURCE_EXHAUSTED"}}');

/** Bộ nhớ trình duyệt giả (test chạy trong Node). */
const boNho = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
};

describe('Phân Ca — lỗi gọi AI', () => {
  beforeEach(() => vi.stubGlobal('localStorage', boNho()));
  afterEach(() => vi.unstubAllGlobals());

  it('402 hết tiền trả trước → nói rõ nạp ở đâu, không hiện chuỗi JSON tiếng Anh', () => {
    expect(phanLoaiLoiGoiAi(HET_TIEN)).toBe('het-tien');
    const msg = moTaLoiGoiAi(HET_TIEN);
    expect(msg).toContain('HẾT TIỀN');
    expect(msg).toContain('ai.studio');
    expect(msg).toContain('vẫn Áp Dụng được');
    expect(msg).not.toContain('prepayment');
  });

  it('số 402 bất kỳ trong chuỗi KHÔNG bị hiểu nhầm là hết tiền', () => {
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/internal', 'Lỗi xử lý AI: mã kho 4021 không hợp lệ'))).toBe('khac');
    expect(phanLoaiLoiGoiAi(new Error('Request 402ms slow'))).toBe('khac');
  });

  it('các loại lỗi khác', () => {
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/internal', 'Lỗi xử lý AI: {"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'))).toBe('qua-han-muc');
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/resource-exhausted', 'quota'))).toBe('qua-han-muc');
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/unauthenticated', 'Cần đăng nhập.'))).toBe('chua-dang-nhap');
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/permission-denied', 'Tài khoản chưa được duyệt'))).toBe('chua-duyet');
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/deadline-exceeded', 'deadline-exceeded'))).toBe('qua-lau');
    expect(moTaLoiGoiAi('lạ')).toContain('Không hỏi được AI: lạ');
  });

  it('hết tiền / chưa duyệt → ẩn "Hỏi thêm AI" 24 giờ; quá lâu → không ẩn', () => {
    expect(aiDangTamDung()).toBe(false);
    expect(danhDauAiTamDung('qua-lau')).toBe(false);
    expect(aiDangTamDung()).toBe(false);
    expect(danhDauAiTamDung('het-tien')).toBe(true);
    expect(aiDangTamDung()).toBe(true);
    const until = Number(localStorage.getItem('phanca:ai-tam-dung-den'));
    expect(until - Date.now()).toBeGreaterThan(23 * 3600_000);
  });

  it('429 hạn mức (chữ chuẩn của Google có cả "billing") KHÔNG bị báo nhầm là hết tiền; 503 quá tải; mất mạng', () => {
    const e429 = loiFirebase('functions/internal', 'Lỗi xử lý AI: {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}');
    expect(phanLoaiLoiGoiAi(e429)).toBe('qua-han-muc');
    const e503 = loiFirebase('functions/internal', 'Lỗi xử lý AI: {"error":{"code":503,"message":"The model is overloaded. Please try again later.","status":"UNAVAILABLE"}}');
    expect(phanLoaiLoiGoiAi(e503)).toBe('qua-tai');
    expect(moTaLoiGoiAi(e503)).toContain('quá tải');
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/internal', 'internal'))).toBe('mat-mang');
    expect(phanLoaiLoiGoiAi(loiFirebase('functions/internal', 'Lỗi xử lý AI: {"error":{"code":400,"message":"Bad prompt"}}'))).toBe('khac');
    // Lỗi lạ: chỉ hiện câu "message" bên trong, không hiện cả khối JSON tiếng Anh.
    expect(moTaLoiGoiAi(loiFirebase('functions/internal', 'Lỗi xử lý AI: {"error":{"code":400,"message":"Bad prompt"}}'))).toContain('Không hỏi được AI: Bad prompt.');
    expect(phanLoaiLoiGoiAi(new Error('Please retry in 2.402190371s.'))).not.toBe('het-tien');
  });
});


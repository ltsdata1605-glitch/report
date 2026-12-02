import { getErrorMessage } from '../../../utils/dataUtils';

/**
 * Lỗi gọi AI → loại lỗi + câu tiếng Việt nói rõ phải làm gì. Đo 2026-12-01 (log hàm generateWithGemini): MỌI lượt gọi bị Google trả
 * 402 "Your prepayment credits are depleted" — tài khoản trả trước Gemini của dự án hết tiền; app hiện nguyên chuỗi JSON tiếng Anh
 * và XOÁ luôn phương án đã tính → người dùng thấy "Gợi ý AI không hoạt động".
 * Từ 2026-12-02 (chủ dự án chốt): THUẬT TOÁN là đường chính; AI chỉ là tuỳ chọn "Hỏi thêm AI" để so sánh.
 */
export type LoaiLoiAi = 'het-tien' | 'qua-han-muc' | 'qua-tai' | 'mat-mang' | 'chua-dang-nhap' | 'chua-duyet' | 'qua-lau' | 'khac';
export const phanLoaiLoiGoiAi = (e: unknown): LoaiLoiAi => {
    const raw = getErrorMessage(e) || '';
    const code = (e as { code?: string } | null)?.code ?? '';
    // 402 chỉ nhận ở dạng mã lỗi của Google ("code":402) hoặc kèm chữ về trả trước — không bắt nhầm số 402 bất kỳ trong chuỗi.
    if (/prepayment|credits? (are )?depleted|"code"\s*:\s*402\b/i.test(raw)) return 'het-tien';
    if (/"code"\s*:\s*429\b|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(raw) || code.endsWith('resource-exhausted')) return 'qua-han-muc';
    // Gemini quá tải (503 "model is overloaded" ở cả 3 model dự phòng) — tạm thời, thử lại sau.
    if (/"code"\s*:\s*50[03]\b|UNAVAILABLE|overloaded/i.test(raw)) return 'qua-tai';
    // Mất mạng / không tới được máy chủ: SDK Firebase báo 'functions/unavailable' hoặc 'functions/internal' với đúng chữ "internal".
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline || code.endsWith('unavailable') || (code.endsWith('internal') && /^\s*internal\s*$/i.test(raw))) return 'mat-mang';
    if (code.endsWith('unauthenticated')) return 'chua-dang-nhap';
    if (code.endsWith('permission-denied')) return 'chua-duyet';
    if (/deadline|timeout|quá \d+s/i.test(raw) || code.endsWith('deadline-exceeded')) return 'qua-lau';
    return 'khac';
};
export const moTaLoiGoiAi = (e: unknown): string => {
    const tail = 'Phương án tính toán bên dưới không cần AI — vẫn Áp Dụng được.';
    switch (phanLoaiLoiGoiAi(e)) {
        case 'het-tien':
            return `AI (Gemini) đang tạm dừng: tài khoản trả trước Gemini của dự án đã HẾT TIỀN (Google báo lỗi 402). Chủ tài khoản nạp thêm tại Google AI Studio (ai.studio → Billing) để dùng lại. ${tail}`;
        case 'qua-han-muc': return `AI (Gemini) đang quá hạn mức gọi — thử lại sau ít phút. ${tail}`;
        case 'qua-tai': return `AI (Gemini) đang quá tải — thử lại sau ít phút. ${tail}`;
        case 'mat-mang': return `Không kết nối được máy chủ AI — kiểm tra mạng rồi thử lại. ${tail}`;
        case 'chua-dang-nhap': return `Cần đăng nhập để dùng AI. ${tail}`;
        case 'chua-duyet': return `Tài khoản chưa được duyệt nên chưa dùng được AI. ${tail}`;
        case 'qua-lau': return `AI phản hồi quá lâu — thử lại sau. ${tail}`;
        default: {
            // Chỉ lấy câu "message" bên trong chuỗi JSON của Google (nếu có) thay vì cả khối JSON tiếng Anh.
            const raw = getErrorMessage(e) || '';
            const inner = raw.match(/"message"\s*:\s*"([^"]+)"/)?.[1];
            return `Không hỏi được AI: ${inner || raw || 'lỗi không rõ'}. ${tail}`;
        }
    }
};

/**
 * AI báo hết tiền / chưa duyệt (24 giờ) hoặc quá hạn mức (15 phút) → ẩn nút "Hỏi thêm AI" trên máy này, để không ai bấm vào rồi gặp
 * lại cùng một lỗi. Chỉ là gợi ý giao diện (không phải dữ liệu người dùng); trình duyệt chặn bộ nhớ thì chỉ ẩn trong lần mở hộp này.
 */
const AI_TAM_DUNG_KEY = 'phanca:ai-tam-dung-den';
const AI_TAM_DUNG_MS: Partial<Record<LoaiLoiAi, number>> = { 'het-tien': 24 * 3600_000, 'chua-duyet': 24 * 3600_000, 'qua-han-muc': 15 * 60_000 };
export const aiDangTamDung = (): boolean => {
    try { return Number(localStorage.getItem(AI_TAM_DUNG_KEY) || 0) > Date.now(); } catch { return false; }
};
export const danhDauAiTamDung = (loai: LoaiLoiAi): boolean => {
    const ms = AI_TAM_DUNG_MS[loai];
    if (!ms) return false;
    try { localStorage.setItem(AI_TAM_DUNG_KEY, String(Date.now() + ms)); } catch { /* chỉ ẩn trong lần mở này */ }
    return true;
};

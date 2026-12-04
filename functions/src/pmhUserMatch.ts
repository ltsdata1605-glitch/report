/**
 * So khớp người nhận trong một khối PMH với danh sách tên cấu hình (`filterUserNames`).
 *
 * Hỗ trợ:
 * 1. Khớp nguyên cụm (giữ nguyên tương thích cho tên thường, mã kho "910", tên ngắn "Sơn"...).
 * 2. Ưu tiên khớp theo mã nhân viên 4–6 chữ số (vd: `Str_Tuấn_22094-TC` ↔ `TC_910_TUẤN_22094`),
 *    đồng thời chặn khớp nhầm khi 2 người có 2 mã nhân viên khác nhau (vd: `Tuấn_22094` ≠ `Tuấn_99999`)
 *    và tránh nhầm mã kho 4 chữ số đứng trước tên (vd: `TC_1331_Trân`) thành mã nhân viên.
 * 3. Tách token theo cả khoảng trắng, `_`, `-`, `/`, `.`, `|`, `:`, bỏ qua tiền tố/chức vụ chung
 *    (`STR`, `TC`, `BOSS`, `AGI`, `CTH`...) để không khớp nhầm 2 người khác nhau cùng chức vụ/vùng.
 */

const ROLE_AND_REGION_STOPWORDS = new Set([
    'tc', 'boss', 'boss1', 'boss2', 'ql', 'qst', 'am', 'sm', 'nv', 'tvbh', 'kho', 'tn', 'gh', 'ctv',
    'str', 'agi', 'cth', 'bli', 'cma', 'hgi', 'kgi', 'lan', 'tgi', 'vlo', 'btr', 'dth', 'tvi', 'tvinh',
    'dmx', 'tgdd', 'dml', 'dmm', 'dms', 'mwg', 'pmh',
]);

function cleanNorm(s: string): string {
    return (s || '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/[\u2010-\u2015\u2212]/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}

function stripDiacritics(s: string): string {
    return s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd');
}

function extractNameTokens(s: string): string[] {
    return cleanNorm(s)
        .replace(/\d+/g, ' ')
        .split(/[\s_\-/.,|:()\[\]@]+/)
        .map(t => t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
        .filter(t => t.length >= 2 && !ROLE_AND_REGION_STOPWORDS.has(t));
}

/**
 * Lấy phần dòng tên người nhận trong 1 khối PMH (bỏ dòng mã coupon, dòng MĐH, dòng thu hồi)
 * để tránh chữ số ngẫu nhiên trong mã phiếu/MĐH khớp nhầm với mã nhân viên.
 */
function extractRecipientText(block: string): string {
    const lines = block.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const recipientLines = lines.filter(line => {
        const lower = line.toLowerCase();
        if (/^(?:➜|->|=>|►|•)/.test(line)) return false;
        if (/(?:➜|->|=>|►|•)\s*(?:pmh|phiếu|[❌⚠️🚫❗⛔])/i.test(line)) return false;
        if (
            lower.includes('thu hồi') ||
            lower.includes('cấp lại') ||
            lower.includes('trùng mđh') ||
            lower.includes('mđh:') ||
            lower.includes('mđh áp dụng')
        ) {
            return false;
        }
        // Dòng thuần mã coupon hoặc MĐH rơi xuống dòng riêng (có ít nhất 1 chữ số)
        if (/^(?=.*\d)[A-Za-z0-9]{8,25}\)?$/.test(line)) return false;
        return true;
    });
    return recipientLines.length > 0 ? recipientLines.join(' ') : block;
}

/**
 * Trích mã nhân viên (4–6 chữ số) từ chuỗi tên hiển thị.
 * - Nếu có >= 2 cụm 4–6 chữ số (vd `AGI_1055_Tuyền12297`, `CTH_1000_TRIỀU_7729✌`), lấy cụm cuối cùng.
 * - Nếu chỉ có 1 cụm 4 chữ số đứng trước phần tên (vd `TC_1331_Trân`), coi đó là mã kho → trả về null.
 */
export function extractEmployeeId(text: string): string | null {
    const norm = cleanNorm(text);
    const matches = Array.from(norm.matchAll(/(?<!\d)(\d{4,6})(?!\d)/g));
    if (matches.length === 0) return null;

    if (matches.length >= 2) {
        return matches[matches.length - 1][1];
    }

    const single = matches[0];
    const num = single[1];
    if (num.length >= 5) return num;

    // Đúng 4 chữ số: phân biệt mã kho đứng trước tên (vd "TC_1331_Trân") với mã NV (vd "AGI-Tèo-7176 Boss")
    const idx = single.index ?? 0;
    const beforeNameTokens = extractNameTokens(norm.slice(0, idx));
    const afterNameTokens = extractNameTokens(norm.slice(idx + num.length));
    if (afterNameTokens.length > 0 && beforeNameTokens.length === 0) {
        return null;
    }

    return num;
}

/**
 * Kiểm tra khối PMH có thuộc về một trong các tên cấu hình hay không.
 */
export function isBlockBelongToUser(block: string, candidateNames: string[]): boolean {
    if (!block || !candidateNames || candidateNames.length === 0) return false;

    const normalizedBlock = cleanNorm(block);
    const recipientText = extractRecipientText(block);
    const recipientEmpId = extractEmployeeId(recipientText);
    const recipientTokens = extractNameTokens(recipientText);
    const recipientTokenSet = new Set(recipientTokens);
    const recipientNoAccentSet = new Set(recipientTokens.map(stripDiacritics));

    for (const name of candidateNames) {
        if (!name || name.trim().length < 2) continue;
        const normName = cleanNorm(name);

        // 1. Khớp nguyên cụm (giữ nguyên tương thích: "Lê Trường Sơn", "Sơn", "910", "Str_Tuấn_22094-TC"...)
        if (normalizedBlock.includes(normName)) {
            return true;
        }

        // 2. Ưu tiên khớp theo mã nhân viên 4–6 chữ số (tự nhận diện kể cả khi nhân viên đổi định dạng tên LINE)
        const candidateEmpId = extractEmployeeId(normName);
        if (candidateEmpId) {
            if (recipientEmpId) {
                if (candidateEmpId === recipientEmpId) {
                    return true;
                }
                // Cả 2 đều có mã NV hợp lệ nhưng KHÁC nhau → chắc chắn 2 người khác nhau, không khớp theo tên
                continue;
            }
        }

        // 3. Khớp theo các token tên thật sau khi tách dấu cách, _, -, /, ., | và bỏ tiền tố/chức vụ chung
        const nameTokens = extractNameTokens(normName);
        if (nameTokens.length >= 2) {
            const lastName = nameTokens[nameTokens.length - 1];
            if (recipientTokenSet.has(lastName) && nameTokens.some(p => p !== lastName && recipientTokenSet.has(p))) {
                return true;
            }
            // Fallback không dấu khi khớp >= 2 token tên thật (vd "Lê Trường Sơn" ↔ "TC_910_LE_SON")
            const lastNoAccent = stripDiacritics(lastName);
            if (
                recipientNoAccentSet.has(lastNoAccent) &&
                nameTokens.some(p => p !== lastName && recipientNoAccentSet.has(stripDiacritics(p)))
            ) {
                return true;
            }
        }
    }

    return false;
}

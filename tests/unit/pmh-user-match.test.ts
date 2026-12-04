import { describe, expect, it } from 'vitest';
import {
    isBlockBelongToUser as backendIsBlockBelongToUser,
    extractEmployeeId as backendExtractEmployeeId,
} from '../../functions/src/pmhUserMatch';
import {
    isBlockBelongToUser as frontendIsBlockBelongToUser,
    extractEmployeeId as frontendExtractEmployeeId,
    filterPmhByUsers,
} from '../../features/line-bot/services/couponParser';

const BOTH_MATCHERS = [
    { label: 'backend (functions/src/pmhUserMatch)', fn: backendIsBlockBelongToUser, extractId: backendExtractEmployeeId },
    { label: 'frontend (features/line-bot/services/couponParser)', fn: frontendIsBlockBelongToUser, extractId: frontendExtractEmployeeId },
];

describe.each(BOTH_MATCHERS)('isBlockBelongToUser & extractEmployeeId — $label', ({ fn, extractId }) => {
    it('trích đúng mã nhân viên 4–6 chữ số kể cả khi có mã kho 3–4 số đứng trước hoặc dính liền tên/emoji', () => {
        expect(extractId('Str_Tuấn_22094-TC')).toBe('22094');
        expect(extractId('TC_910_TUẤN_22094')).toBe('22094');
        expect(extractId('STR_BOSS SƠN_21707')).toBe('21707');
        expect(extractId('AGI_1055_Tuyền12297')).toBe('12297');
        expect(extractId('TC_1331_Trân_168500')).toBe('168500');
        expect(extractId('CTH_1000_TRIỀU_7729✌')).toBe('7729');
        expect(extractId('BLI_LINH110002-BOSS2')).toBe('110002');
        expect(extractId('AGI-Tèo-7176 Boss')).toBe('7176');
        // Chỉ có mã kho 4 số đứng trước tên, không có mã NV → phải trả null
        expect(extractId('TC_1331_Trân')).toBeNull();
        expect(extractId('Lê Trường Sơn')).toBeNull();
    });

    it('khớp chính xác khi nhân viên đổi định dạng tên LINE (Str_Tuấn_22094-TC ↔ TC_910_TUẤN_22094)', () => {
        const block = `TC_910_TUẤN_22094\n➜ PMH ICT50 : AKY950Q6DX`;
        expect(fn(block, ['Str_Tuấn_22094-TC'])).toBe(true);
        expect(fn(block, ['22094'])).toBe(true);
        expect(fn(block, ['910'])).toBe(true);
    });

    it('khớp tên đổi format có emoji, mã NV 4 số hoặc dính liền tên', () => {
        expect(fn(`CTH_1000_TRIỀU_7729✌\n➜ PMH ML300 : KLRY8V5XIN`, ['CTH_Triều_7729-TC'])).toBe(true);
        expect(fn(`AGI_1055_Tuyền12297\n➜ PMH ICT200 : 334BREMGGK`, ['AGI_Tuyền_12297'])).toBe(true);
        expect(fn(`BLI_LINH110002-BOSS2\n➜ PMH MM300 : 2CH65FLI3R`, ['BLI_Linh_110002'])).toBe(true);
    });

    it('KHÔNG khớp nhầm 2 người khác nhau cùng tên nhưng khác mã NV', () => {
        const otherTuan = `CTH_Tuấn_99999-TC\n➜ PMH ICT50 : AKY950Q6DX`;
        expect(fn(otherTuan, ['Str_Tuấn_22094-TC'])).toBe(false);
    });

    it('KHÔNG khớp nhầm 2 người khác nhau cùng mã vùng/chức vụ (STR + TC)', () => {
        expect(fn(`STR_Minh_TC\n➜ PMH ICT50 : AKY950Q6DX`, ['Str_Tuấn_22094-TC'])).toBe(false);
        expect(fn(`STR_Trường_21453-TC\n➜ PMH ICT50 : AKY950Q6DX`, ['Str_Tuấn_22094-TC'])).toBe(false);
    });

    it('KHÔNG khớp nhầm mã kho 4 chữ số của người khác với mã NV 4 chữ số', () => {
        expect(fn(`TC_1331_Trân_168500\n➜ PMH ICT200 : WQE5TPWMD0`, ['Str_Hùng_1331-TC'])).toBe(false);
        expect(fn(`TC_1331_Trân\n➜ PMH ICT200 : WQE5TPWMD0`, ['Str_Hùng_1331-TC'])).toBe(false);
    });

    it('KHÔNG khớp nhầm khi mã NV xuất hiện tình cờ trong dòng mã PMH/MĐH của người khác', () => {
        const block = `🔄 THU HỒI & CẤP LẠI (TRÙNG MĐH: 01602SO2622094)\nCTH_5477-Tú-18361\n➜ PMH ICT50 : AB22094XYZ`;
        expect(fn(block, ['Str_Tuấn_22094-TC'])).toBe(false);
    });

    it('tách dấu _, - để khớp tên không có mã NV (có dấu và không dấu)', () => {
        expect(fn(`TC_910_Lê-Sơn\n➜ PMH ICT50 : AKY950Q6DX`, ['STR_Lê_Trường_Sơn-TC'])).toBe(true);
        expect(fn(`TC_910_LE_SON\n➜ PMH ICT50 : AKY950Q6DX`, ['STR_Lê_Trường_Sơn-TC'])).toBe(true);
        expect(fn(`TC_910_Anh_Tuấn\n➜ PMH ICT50 : AKY950Q6DX`, ['STR_Lê_Trường_Sơn-TC'])).toBe(false);
    });
});

describe('filterPmhByUsers — kịch bản tin nhắn thật từ nhóm 910 - XỬ LÍ NHANH (03/12)', () => {
    it('lọc đúng mã của TC_910_TUẤN_22094 dù Dashboard vẫn đang lưu tên cũ Str_Tuấn_22094-TC', () => {
        const forwardedMsg = `TC 7962 MINH 47936
➜ ❌ Loại PMH Thiếu Hoặc Sai Cú Pháp.
__________
AGI_1055_Tuyền12297
➜ PMH ICT200 : 334BREMGGK
__________
CTH_1000_TRIỀU_7729✌
➜ PMH ML300 : KLRY8V5XIN
__________
TC_1331_Trân_168500
➜ PMH ICT200 : WQE5TPWMD0
__________
CTH_5477-Tú-18361
➜ PMH ICT50 : 4UZUYLQ9ZU
__________
TC_910_TUẤN_22094
➜ PMH ICT50 : AKY950Q6DX
__________
TC_910_TUẤN_22094
➜ PMH ICT200 : ALDHBTRU5B`;

        const res = filterPmhByUsers(forwardedMsg, ['Str_Tuấn_22094-TC']);
        expect(res.matchedBlocks).toHaveLength(2);
        expect(res.matchedCodes.map(c => c.code)).toEqual(['AKY950Q6DX', 'ALDHBTRU5B']);
    });
});

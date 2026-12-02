import { describe, expect, it, vi } from 'vitest';

const sheetsSpy = vi.fn();
vi.mock('googleapis', () => ({
    google: {
        auth: { GoogleAuth: vi.fn() },
        sheets: sheetsSpy,
    },
}));

import {
    PMH_SHEET_COUPON_ENABLED,
    PMH_SHEET_GROUP_ID,
    isPmhSheetGroup,
    handlePmhSheetCoupon,
} from '../../functions/src/pmhSheetCoupon';

describe('pmhSheetCoupon — tắt phát mã từ Google Sheet', () => {
    it('PMH_SHEET_COUPON_ENABLED đang tắt (false)', () => {
        expect(PMH_SHEET_COUPON_ENABLED).toBe(false);
    });

    it('isPmhSheetGroup luôn trả về false kể cả với PMH_SHEET_GROUP_ID', () => {
        expect(isPmhSheetGroup(PMH_SHEET_GROUP_ID)).toBe(false);
        expect(isPmhSheetGroup('C00000000000000000000000000000000')).toBe(false);
        expect(isPmhSheetGroup(undefined)).toBe(false);
    });

    it('handlePmhSheetCoupon trả về null và không gọi Google Sheets API', async () => {
        const res = await handlePmhSheetCoupon({
            text: 'FORM MẪU LẤY PMH\nLoại PMH: ICT200\nMã Kho Áp Dụng: 910\nMĐH: 00910SO26120200001',
            senderUserId: 'U1234567890abcdef1234567890abcdef',
            displayName: 'Test User',
            groupId: PMH_SHEET_GROUP_ID,
            messageId: 'msg_001',
        });
        expect(res).toBeNull();
        expect(sheetsSpy).not.toHaveBeenCalled();
    });
});

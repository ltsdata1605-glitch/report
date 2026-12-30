import { describe, expect, it } from 'vitest';
import { liffTicket, verifyLiffTicket, signLiffUris } from '../../functions/src/liffTicket';
import { createFilteredPmhFlexMessages, createCouponFlexMessage } from '../../functions/src/pmhFlexCard';

/** Audit 2026-10-07 (S06): vé thẻ coupon cho mark-used — chỉ đúng bot + đúng mã mới hợp lệ. */
const collectUris = (node: unknown, out: string[] = []): string[] => {
    if (Array.isArray(node)) node.forEach((n) => collectUris(n, out));
    else if (node && typeof node === 'object') {
        const o = node as Record<string, unknown>;
        if (typeof o.uri === 'string') out.push(o.uri);
        Object.values(o).forEach((v) => collectUris(v, out));
    }
    return out;
};

describe('vé LIFF', () => {
    it('vé đúng mã + đúng secret hợp lệ; sai mã/sai secret/rỗng bị từ chối', () => {
        const t = liffTicket('secret-A', 'ABC123');
        expect(verifyLiffTicket('secret-A', 'abc123 ', t)).toBe(true); // chuẩn hoá hoa/thường, khoảng trắng
        expect(verifyLiffTicket('secret-A', 'ABC124', t)).toBe(false);
        expect(verifyLiffTicket('secret-B', 'ABC123', t)).toBe(false);
        expect(verifyLiffTicket('', 'ABC123', t)).toBe(false);
        expect(verifyLiffTicket('secret-A', 'ABC123', '')).toBe(false);
    });

    // Thẻ kiểu cũ (gửi trước fa87b63) còn nằm trong nhóm chat; signLiffUris vẫn còn trong code nên phần ký vẫn được khoá ở đây.
    const theCu = (code: string) => ({ type: 'bubble', body: { action: { type: 'uri', uri: `https://liff.line.me/liff-x?code=${code}&type=PMH&index=1&reqBy=Nh%C3%A2n` } } });

    it('ký mọi link LIFF trong carousel, giữ nguyên các tham số cũ; thiếu secret thì giữ nguyên link', () => {
        const liff = collectUris(signLiffUris({ contents: [theCu('CODE1'), theCu('CODE2')] }, 'botA', 'secret-A'));
        expect(liff).toHaveLength(2);
        for (const u of liff) {
            const p = new URL(u).searchParams;
            expect(p.get('b')).toBe('botA');
            expect(verifyLiffTicket('secret-A', p.get('code')!, p.get('t')!)).toBe(true);
            expect(p.get('reqBy')).toBeTruthy();
        }
        expect(collectUris(signLiffUris(theCu('Z9'), 'botA', undefined))).toEqual(collectUris(theCu('Z9')));
    });
});

/** Nút chép của thẻ: { type: 'clipboard', clipboardText } — gom đệ quy cả carousel. */
const collectClipboard = (node: unknown, out: string[] = []): string[] => {
    if (Array.isArray(node)) node.forEach((n) => collectClipboard(n, out));
    else if (node && typeof node === 'object') {
        const o = node as Record<string, unknown>;
        if (o.type === 'clipboard') out.push(String(o.clipboardText));
        Object.values(o).forEach((v) => collectClipboard(v, out));
    }
    return out;
};

/** fa87b63 (2026-11-21): thẻ coupon bỏ LIFF, nút "Chạm để copy" chép thẳng mã. Thẻ không mang link nào → không có gì để ký vé. */
describe('thẻ coupon sau khi bỏ LIFF', () => {
    it('carousel lọc PMH: mỗi thẻ chép đúng mã của mình, không còn link', () => {
        const msgs = createFilteredPmhFlexMessages([
            { recipient: 'Nhân', productName: 'PMH 100K', categoryLabel: '100K', code: 'CODE1', cardIndex: 1 },
            { recipient: 'Hà', productName: 'PMH 50K', categoryLabel: '50K', code: 'CODE2', cardIndex: 2 },
        ]);
        expect(collectClipboard(msgs)).toEqual(['CODE1', 'CODE2']);
        expect(collectUris(msgs)).toEqual([]);
    });

    it('thẻ cấp mã từ kho: chép đúng mã, không còn link', () => {
        const msg = createCouponFlexMessage({ displayName: 'A', productName: 'PMH', categoryLabel: 'PMH', code: 'Z9' });
        expect(collectClipboard(msg)).toEqual(['Z9']);
        expect(collectUris(msg)).toEqual([]);
    });
});

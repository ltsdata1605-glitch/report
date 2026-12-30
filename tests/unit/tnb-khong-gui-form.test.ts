import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Repo này KHÔNG được gửi form vào admintnb.com nữa (2026-12-30, chủ dự án bỏ phòng chat /room-pmh).
 *
 * Mã PMH lấy qua app Nhắc việc (form admintnb.com/pmh) với hàng đợi giãn cách 60 giây. Hai script chạy trên cùng
 * một máy không thấy nhau, nên bất kỳ đường gửi nào ở đây cũng làm tổng nhịp vượt 60 giây. Test khoá cả hai đầu:
 * userscript không vào được trang gửi form, máy chủ không còn hàng đợi để giao form.
 */
const THU_MUC = 'public/scripts';
const userscripts = readdirSync(THU_MUC).filter((f) => f.endsWith('.user.js'));

const docCode = (f: string) => {
    const src = readFileSync(join(THU_MUC, f), 'utf8');
    const cuoiDau = src.indexOf('// ==/UserScript==');
    // Bỏ khối CHANGELOG (nhắc lại tên cũ là đúng) — chỉ xét code chạy thật.
    return { dau: src.slice(0, cuoiDau), code: src.slice(cuoiDau).replace(/\/\*[\s\S]*?\*\//g, '') };
};

describe('userscript chỉ chạy ở admintnb.com/data', () => {
    it('có userscript để kiểm (bài dưới không trống rỗng)', () => {
        expect(userscripts).toContain('tnb-pmh-auto-lay-ma.user.js');
        expect(userscripts).toContain('mwg-auto-thu-thap-diem-thuong.user.js');
    });

    for (const f of userscripts) {
        it(`${f}: mọi @match/@include phủ admintnb.com đều nằm trong /data`, () => {
            const mau = [...docCode(f).dau.matchAll(/^\/\/ @(?:match|include)\s+(\S+)/gm)].map((m) => m[1]);
            expect(mau.length).toBeGreaterThan(0);
            const phuTnb = mau.filter((m) => /admintnb/i.test(m) || /:\/\/\*(\.com)?\//.test(m) || m === '*');
            expect(phuTnb.filter((m) => !m.startsWith('https://admintnb.com/data'))).toEqual([]);
        });

        it(`${f}: không còn code gửi form vào phòng chat hay gọi relay`, () => {
            expect(docCode(f).code).not.toMatch(/room-pmh|tnb-pmh-input|pmhRelay|botPoll|botSubmitForm/);
        });
    }

    it('script TNB không còn quyền gọi mạng ngoài trang', () => {
        expect(docCode('tnb-pmh-auto-lay-ma.user.js').dau).not.toMatch(/GM_xmlhttpRequest|@connect/);
    });

    it('giữ @name + @namespace: đổi là Tampermonkey cài thành script khác, bản cũ vẫn nằm lại và vẫn gửi', () => {
        const { dau } = docCode('tnb-pmh-auto-lay-ma.user.js');
        expect(dau).toMatch(/^\/\/ @name\s+TNB PMH - Tự động lấy mã hàng loạt$/m);
        expect(dau).toMatch(/^\/\/ @namespace\s+dashboard-ycx$/m);
        // Phải cao hơn 1.9 (bản cuối còn gửi form) thì máy đã cài mới tự cập nhật.
        expect(Number(dau.match(/@version\s+(\d+)/)?.[1])).toBeGreaterThanOrEqual(2);
    });
});

describe('máy chủ không còn hàng đợi relay', () => {
    it('không file nào trong functions/src nhắc tới hàm hay hàng đợi relay', () => {
        expect(existsSync('functions/src/pmhRelay.ts')).toBe(false);
        const files = readdirSync('functions/src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
        expect(files.length).toBeGreaterThan(5);
        const dinh = files.filter((f) =>
            /pmhRelayPoll|pmhRelayComplete|enqueuePmhRelay|pmh_relay_queue|allow\('pmhRelay'\)/.test(readFileSync(join('functions/src', f), 'utf8')));
        expect(dinh).toEqual([]);
    });

    it('token relay cũ vẫn bị coi là bí mật (giá trị có thể còn trong DB)', () => {
        expect(readFileSync('functions/src/lineBotSecrets.ts', 'utf8')).toMatch(/SECRET_KEYS = \[[^\]]*'pmhRelayToken'/);
        expect(readFileSync('firestore.rules', 'utf8')).toMatch(/botSecretKeys\(\) \{ return \[[^\]]*'pmhRelayToken'/);
    });
});

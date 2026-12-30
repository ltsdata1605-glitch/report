import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Userscript public/scripts/tnb-pmh-auto-lay-ma.user.js KHÔNG còn gửi form vào phòng chat /room-pmh (v2.0, 2026-12-30).
 *
 * Trước đó script có 2 đường gửi: chế độ Bot LINE (poll máy chủ mỗi 2 giây rồi tự gửi) và bảng dán form bằng tay.
 * Mã PMH nay lấy qua app Nhắc việc, giãn cách 60 giây — script này mà còn gửi là vượt nhịp.
 *
 * Trang phòng chat dưới đây là MÔ PHỎNG đúng cấu trúc DOM thật (textarea kiểu React "controlled", nút GỬI). Script được
 * nạp THẲNG vào đó dù @match không còn cho phép: kiểm cả trường hợp ai đó tự thêm lại @match trong Tampermonkey.
 * Phần /data (tự điền mã bảo mật) kiểm ở tnb-data-userscript.spec.ts.
 */

const USERSCRIPT_PATH = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../public/scripts/tnb-pmh-auto-lay-ma.user.js');
const ROOM_URL = 'https://admintnb.com/room-pmh/';
const FORM = 'FORM MẪU LẤY PMH\nLoại PMH: WC200\nMã Kho Áp Dụng: 322\nMĐH áp dụng: 00322SO26070523460';

const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"><title>TNB_ĐMX - PHIẾU MUA HÀNG</title></head><body>
<div class="tnb-pmh-app">
  <div class="tnb-pmh-messages" aria-live="polite"></div>
  <textarea class="tnb-pmh-input" rows="1" maxlength="3000" placeholder="Nhập Nội Dung ..."></textarea>
  <button type="button" class="tnb-pmh-send">📨 GỬI</button>
</div>
<script>
  // React "controlled input": chỉ tin vào giá trị đến từ sự kiện 'input'.
  var currentValue = '';
  var ta = document.querySelector('.tnb-pmh-input');
  ta.addEventListener('input', function (e) { currentValue = e.target.value; });
  document.querySelector('.tnb-pmh-send').addEventListener('click', function () {
    if (!currentValue.trim()) return;
    var row = document.createElement('div');
    row.className = 'tnb-pmh-row is-user';
    row.textContent = currentValue;
    document.querySelector('.tnb-pmh-messages').appendChild(row);
    currentValue = ''; ta.value = '';
  });
</script>
</body></html>`;

/** Máy đã từng bật chế độ Bot LINE (cờ + token còn lưu), máy chủ đang có 1 form chờ. */
async function moPhongChatTrenMayCu(page: Page) {
  await page.route('https://admintnb.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE }),
  );
  await page.addInitScript((form) => {
    const w = window as unknown as Record<string, unknown>;
    const store = new Map<string, unknown>([['tnb_bot_active', true], ['tnb_relay_token', 'relay-token-123']]);
    const goi: string[] = [];
    w.__goiMang = goi;
    w.GM_getValue = (k: string, d: unknown) => (store.has(k) ? store.get(k) : d);
    w.GM_setValue = (k: string, v: unknown) => { store.set(k, v); };
    w.GM_setClipboard = () => {};
    w.GM_xmlhttpRequest = (o: { url: string; onload: (r: unknown) => void }) => {
      goi.push(o.url);
      o.onload({ status: 200, response: { items: [{ id: 'job' + goi.length, form }] } });
    };
  }, FORM);
  await page.goto(ROOM_URL);
  await page.addScriptTag({ content: readFileSync(USERSCRIPT_PATH, 'utf-8') });
}

test('máy từng bật Bot LINE mở /room-pmh: không gửi form, không poll máy chủ, không hiện bảng', async ({ page }) => {
  await moPhongChatTrenMayCu(page);

  // Bản cũ tự bật bot sau 2 giây và gửi ngay form đầu tiên; chờ dư ra để bắt được nếu nó quay lại.
  await page.waitForTimeout(6_000);
  const tinDaGui = page.locator('.tnb-pmh-messages .tnb-pmh-row.is-user');
  await expect(tinDaGui).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __goiMang: string[] }).__goiMang)).toEqual([]);
  await expect(page.locator('#tnb-pmh-helper, #tnb-pmh-fab')).toHaveCount(0);

  // Đối chứng: phòng chat mô phỏng có ghi nhận tin gửi — số 0 ở trên không phải do fixture hỏng.
  await page.locator('.tnb-pmh-input').fill(FORM);
  await page.locator('.tnb-pmh-send').click();
  await expect(tinDaGui).toHaveCount(1);
});

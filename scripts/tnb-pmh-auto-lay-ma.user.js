// ==UserScript==
// @name         TNB PMH - Tự động lấy mã hàng loạt
// @namespace    dashboard-ycx
// @version      2.0
// @description  Tự động điền mã bảo mật & tra cứu TNB Data trên admintnb.com/data. Chạy trong phiên đăng nhập của CHÍNH BẠN, không gửi dữ liệu ra máy chủ nào khác. (Phần lấy mã PMH ở phòng chat /room-pmh đã gỡ từ v2.0.)
// @author       Dashboard
// @match        https://admintnb.com/data*
// @match        https://admintnb.com/data/*
// @grant        GM_setValue
// @grant        GM_getValue
// @updateURL    https://ltsdata1605-glitch.github.io/report/scripts/tnb-pmh-auto-lay-ma.user.js
// @downloadURL  https://ltsdata1605-glitch.github.io/report/scripts/tnb-pmh-auto-lay-ma.user.js
// ==/UserScript==

/*
 * CHANGELOG:
 * - v2.0 (2026-12-30):
 *   + GỠ toàn bộ phần phòng chat /room-pmh: bảng dán form hàng loạt và chế độ Bot LINE (poll + tự gửi form).
 *     Mã PMH nay lấy qua app Nhắc việc (form admintnb.com/pmh, giãn cách 60 giây) — để cả hai cùng chạy là vượt nhịp.
 *     Script chỉ còn tự điền mã bảo mật ở /data. KHÔNG thêm lại code gửi form vào đây (tests/unit/tnb-khong-gui-form.test.ts).
 *   + Giữ nguyên @name/@namespace dù tên không còn sát: đổi là Tampermonkey coi như script khác, bản cũ vẫn nằm lại và vẫn gửi.
 * - v1.9 (2026-11-15):
 *   + @updateURL/@downloadURL theo ltsdata1605-glitch.github.io/report (repo đổi tên dashboard-ycx → report).
 * - v1.8 (2026-11-14):
 *   + @updateURL/@downloadURL trỏ về ltsdata1605-glitch.github.io/dashboard-ycx (dashboard.pro.vn không còn phục vụ).
 * - v1.7 (2026-10-16):
 *   + Hỗ trợ tự động tra cứu TNB Data tại https://admintnb.com/data/: Tự động điền mã bảo mật vào ô #mbm-code và click #mbm-btn (XÁC NHẬN).
 * - v1.6 (2026-09-29):
 *   + Thêm bộ lọc "Hôm nay / Tất cả" — mặc định chỉ hiển thị mã nhận trong ngày hôm nay, bấm toggle để xem toàn bộ lịch sử phiên.
 * - v1.5 (2026-09-27):
 *   + Sắp xếp danh sách mã theo thứ tự mới nhất nằm trên cùng (đảo ngược thứ tự hiển thị để các mã vừa được cấp xuất hiện ngay đầu danh sách).
 * - v1.4 (2026-09-27):
 *   + Bổ sung bộ lọc "Loại PMH" (ví dụ: WC200, TL300, ML200...) hỗ trợ gõ tên loại hoặc bấm chọn nhanh qua các thẻ (quick pills) đếm số lượng mã thực tế.
 *   + Hỗ trợ lọc kết hợp giữa "Kho của tôi" và "Loại PMH", tự động cập nhật số lượng mã hiển thị và chức năng Copy mã / Copy bảng.
 * - v1.3 (2026-09-27):
 *   + Thêm bộ lọc "Kho của tôi" (ví dụ: 910) trực tiếp trên giao diện để chỉ lọc và hiển thị riêng mã của siêu thị mình, ẩn hoàn toàn mã của các siêu thị khác trong phòng chung.
 * - v1.2 (2026-09-27):
 *   + Trích xuất tiêu đề đầy đủ của kho (ví dụ: 910 - ĐML_STR_STR - 99 Hùng Vương) để phản hồi định dạng chuẩn về LINE.
 * - v1.1 (2026-09-27):
 *   + Giảm BOT_POLL_INTERVAL từ 5s xuống 2s để gom và gửi form tức thì, trả mã về LINE trong thời hạn hiệu lực của replyToken (miễn phí, không bị tính vào hạn mức push 429).
 *   + Cải thiện hiển thị chi tiết nguyên nhân khi LINE push/reply bị lỗi thay vì thông báo "không rõ".
 * - v1.0: Phiên bản khởi tạo tự động lấy mã hàng loạt và relay bot LINE.
 */

(function () {
  'use strict';

  function initTnbDataAutoFill() {
    if (window.__tnbDataAutoFillReady) return;
    window.__tnbDataAutoFillReady = true;

    function getCodeFromUrl() {
      try {
        const hash = (window.location.hash || '').replace(/^#/, '');
        const hashParams = new URLSearchParams(hash);
        if (hashParams.get('code')) return hashParams.get('code');
        const queryParams = new URLSearchParams(window.location.search || '');
        if (queryParams.get('code')) return queryParams.get('code');
      } catch (e) {
        console.warn('[TNB Data] Lỗi đọc mã từ URL:', e);
      }
      return null;
    }

    function setInputValue(input, val) {
      try {
        const proto = window.HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (descriptor && descriptor.set) {
          descriptor.set.call(input, val);
        } else {
          input.value = val;
        }
      } catch (e) {
        input.value = val;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    let code = getCodeFromUrl();
    if (code) {
      try { GM_setValue('tnb_mbm_code', code); } catch (e) {}
      try { localStorage.setItem('tnb_mbm_code', code); } catch (e) {}
    } else {
      try { code = GM_getValue('tnb_mbm_code', ''); } catch (e) {}
      if (!code) {
        try { code = localStorage.getItem('tnb_mbm_code') || ''; } catch (e) {}
      }
    }

    if (!code) {
      console.log('[TNB Data] Chưa có mã bảo mật được lưu.');
      return;
    }

    let tries = 0;
    const maxTries = 60; // 60 x 200ms = 12s
    const timer = setInterval(() => {
      tries++;
      const input = document.getElementById('mbm-code') || document.querySelector('input#mbm-code');
      const btn = document.getElementById('mbm-btn') || document.querySelector('button#mbm-btn');

      if (input && btn) {
        clearInterval(timer);
        if (!input.value || input.value !== code) {
          setInputValue(input, code);
          console.log('[TNB Data] Đã tự điền mã bảo mật:', code);
        }
        setTimeout(() => {
          btn.click();
          console.log('[TNB Data] Đã bấm XÁC NHẬN!');
        }, 300);
      } else if (tries >= maxTries) {
        clearInterval(timer);
        console.warn('[TNB Data] Hết thời gian chờ ô nhập #mbm-code');
      }
    }, 200);

    document.addEventListener('click', (e) => {
      const target = e.target;
      if (target && (target.id === 'mbm-btn' || target.closest('#mbm-btn'))) {
        const curInput = document.getElementById('mbm-code') || document.querySelector('input#mbm-code');
        if (curInput && curInput.value && curInput.value.trim() !== '') {
          const newCode = curInput.value.trim();
          try { GM_setValue('tnb_mbm_code', newCode); } catch (err) {}
          try { localStorage.setItem('tnb_mbm_code', newCode); } catch (err) {}
        }
      }
    }, true);
  }

  function boot() {
    if (location.pathname.startsWith('/data')) initTnbDataAutoFill();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

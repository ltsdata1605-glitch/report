# Bot LINE — Tạo kênh LINE Messaging API (từng bước)

> Dành cho app Nhắc việc (repo `appnhacviec`). Đặc tả: `docs/BOT-LINE-DAC-TA.md`. Bản gốc của hướng dẫn này nằm trong `docs/BOT-LINE.md` của repo `appnhacviec`.

Từ năm 2024, LINE không cho tạo kênh Messaging API trực tiếp trên trang Developers nữa. Phải tạo **Tài khoản chính thức LINE (LINE Official Account)** trước, rồi bật Messaging API cho tài khoản đó. Làm trên máy tính sẽ dễ hơn.

> Giao diện và tên các mục trên trang LINE thay đổi theo thời gian, nên có thể khác đôi chút so với mô tả dưới đây.

### Bước 1 — Tạo tài khoản chính thức (tên bot)
1. Vào **developers.line.biz/console** và đăng nhập bằng tài khoản LINE.
2. Chọn **Create a new provider**, đặt tên, ví dụ "Kho 1234". Provider là nơi gom các bot.
3. Trong provider vừa tạo, chọn **Create a Messaging API channel**. LINE sẽ chuyển sang **Create a LINE Official Account**.
4. Điền form:
   - **Tên tài khoản**: tên sẽ hiện trong nhóm, ví dụ "Bot Kho 1234".
   - **Email**, **quốc gia/khu vực**, **ngành nghề**: chọn theo các lựa chọn LINE đưa ra.
5. Bấm xác nhận. Gói mặc định là **gói miễn phí**, không cần đăng ký thêm gì và không nhập thẻ thanh toán.

### Bước 2 — Bật Messaging API
1. Vào **manager.line.biz** và chọn tài khoản vừa tạo.
2. Mở **Cài đặt (Settings) › Messaging API**, bấm **Bật Messaging API (Enable Messaging API)**.
3. Chọn đúng **provider** đã tạo ở Bước 1 rồi bấm xác nhận.
4. Ở mục **Webhook URL**: **bỏ trống**. App sẽ tự điền ở Bước 5.

### Bước 3 — Cài đặt tài khoản (rất quan trọng)
Vẫn trong **manager.line.biz › Cài đặt**:

1. **Cài đặt tài khoản (Account settings)**: ở mục **Trò chuyện nhóm (Group and multi-person chats)**, chọn **Cho phép tham gia (Accept invitations)**. Thiếu bước này sẽ không thêm được bot vào nhóm.
2. **Cài đặt phản hồi (Response settings)**:
   - **Webhook**: **Bật**.
   - **Tin nhắn trả lời tự động (Auto-response)**: **Tắt**. Nếu để bật, LINE sẽ chen tin mẫu vào nhóm.
   - **Tin nhắn chào mừng (Greeting)**: tắt nếu không cần.

### Bước 4 — Lấy 2 mã khoá
1. Quay lại **developers.line.biz/console**, chọn provider rồi chọn kênh (có tên bot).
2. Tab **Basic settings**: kéo xuống **Channel secret** và sao chép. Đây là chuỗi **32 ký tự**.
3. Tab **Messaging API**: kéo xuống cuối, ở **Channel access token (long-lived)** bấm **Issue** rồi sao chép. Đây là chuỗi rất dài.
4. Cũng trong tab **Messaging API**:
   - Kiểm tra **Use webhook** đang **bật**.
   - Kiểm tra **Allow bot to join group chats** là **Enabled**. Nếu thấy Disabled, bấm **Edit** để mở lại cài đặt ở Bước 3.

⚠️ Hai mã này giống như mật khẩu của bot. Chỉ dán vào app, **không** gửi qua chat hay nhóm. Lỡ lộ thì bấm **Reissue** để lấy mã mới, rồi kết nối lại trong app.

### Bước 5 — Kết nối trong app Nhắc việc
1. Mở app bằng tài khoản quản lý kho, vào **Công việc › Bot LINE › Kết nối**.
2. Dán **Channel access token** và **Channel secret**, rồi bấm **Kết nối**.
3. App sẽ tự kiểm tra mã, tự đặt **Webhook URL** (`…/lineWebhook?s=<mã kho>`) và gửi thử. Thấy nhãn **Webhook ✓** là xong.

Nếu báo lỗi webhook: vào tab **Messaging API** trên developers.line.biz, bật **Use webhook**, rồi trong app bấm vào thẻ trạng thái để làm mới.

### Bước 6 — Đưa bot vào nhóm
1. Kết bạn với bot bằng một trong hai cách:
   - Quét **QR code** trong tab **Messaging API**.
   - Tìm theo **Basic ID**, dạng `@xxxx`.
2. Vào nhóm LINE, chọn **Mời (Invite)**, rồi chọn bot.
3. Nhắn vào nhóm: **mọi người gõ `/thamgia` một lần** để bot biết tên. Gõ `/hd` để xem danh sách lệnh.
4. Thử: `/yeucau Kiểm tra trưng bày 30`. Bot sẽ trả lời bằng thẻ có nút **Xác nhận đã đọc**.

### Bước 7 — Nhân viên liên kết tài khoản (không bắt buộc, nên làm)
Liên kết để nhân viên nhận nhắc qua app và trả lời yêu cầu ngay trong app.

1. Nhân viên vào app, chọn **Cá nhân › Liên kết LINE › Lấy mã**.
2. Nhắn `/lienket 123456` cho bot. Nhắn trong chat riêng hay trong nhóm đều được.

### Lỗi thường gặp
| Hiện tượng | Cách xử lý |
|---|---|
| Không mời được bot vào nhóm | Bật **Cho phép tham gia nhóm** (Bước 3.1) |
| Bot im lặng khi gõ lệnh | Webhook chưa bật (Bước 3.2 / 4.4), hoặc lệnh thiếu dấu `/` |
| Bot gửi tin mẫu lạ | Tắt **Tin nhắn trả lời tự động** |
| Báo sai token/secret | Token là chuỗi dài ở tab Messaging API. Secret là chuỗi 32 ký tự ở tab Basic settings, đừng dán nhầm chỗ |

# Đặc tả Bot LINE Kho (dùng trong app Nhắc việc)

Tài liệu mô tả bot LINE mới được xây trong app **Nhắc việc** (repo `ltsdata1605-glitch/appnhacviec`), kế thừa ý tưởng từ Bot LINE của Dashboard YCX (repo này, `features/line-bot/`, `functions/src/lineWorkflows.ts`) và nâng cấp cho việc làm việc nhóm.

*Ngày lập: 11/12/2026.*

---

## 0. Ràng buộc đã chốt

| Ràng buộc | Cách thiết kế xử lý |
|---|---|
| **Chỉ dùng gói miễn phí** của LINE OA (500 tin/tháng, tính theo **số người nhận**: 1 tin push vào nhóm 30 người = 30 tin) | Mọi phản hồi dùng **reply** (trả lời ngay sau lệnh hoặc nút bấm), không tính hạn mức. |
| Vượt 500 tin thì LINE từ chối gửi, không tính tiền | Push chỉ là **tính năng đặc biệt, mặc định TẮT**. Phải bật ở cả 3 nơi: bot, nhóm, từng yêu cầu. Trước mỗi lần push, bot đọc hạn mức còn lại; không đủ dự trữ thì không gửi. |
| **Không tag tên** | Bot luôn **liệt kê tên** bằng chữ. Người tạo yêu cầu có thể tự tag trong lệnh của mình; bot chỉ dùng thông tin đó để biết ai cần phản hồi. |
| LINE không cho biết ai đã đọc tin trong nhóm | Dùng nút **"Xác nhận đã đọc"** và đếm **tin trả lời** của người nhận. Không gọi là "đã đọc" khi chưa bấm. |
| API lấy toàn bộ thành viên nhóm chỉ có ở tài khoản đã xác minh | Danh sách người nhận lấy từ **người được tag trong lệnh**, hoặc những người bot **đã thấy nhắn trong nhóm**, hoặc người đã **liên kết tài khoản app**. |

**Đã loại khỏi thiết kế:** broadcast, multicast, push tự động không hỏi, báo cáo định kỳ bằng push, nhắc lặp theo giờ, tag bằng mention trong tin của bot.

**Kênh nhắc miễn phí thay thế:** thông báo đẩy của app Nhắc việc (Firebase Cloud Messaging), dùng cho người đã liên kết LINE với tài khoản app.

---

## 1. Phạm vi và kế thừa

- Bot gắn với **mã kho** (`lineBots/{mã kho}`), không gắn với tài khoản cá nhân.
- **Quản lý của kho** (và nhân viên có quyền Phó quản lý) tự động dùng được bot của kho đó. Khi kho đổi quản lý, người mới **kế thừa toàn bộ**: kết nối LINE, nhóm, danh sách thành viên, yêu cầu đang mở, lịch sử. Không cần nhập lại token.
- Token và Channel Secret lưu ở máy chủ (`lineBotSecrets/{mã kho}`), giao diện không đọc được.
- Admin xem được bot của mọi kho.

| Vai trò | Quyền |
|---|---|
| Admin | Toàn quyền, mọi kho |
| Quản lý / Phó quản lý của kho | Kết nối bot, tạo/đóng yêu cầu, chọn người nhận, duyệt `/xinphep`, bật tắt tính năng theo nhóm, bật push đặc biệt |
| Nhân viên, PG (đã liên kết LINE) | Bấm xác nhận, trả lời, phản hồi trong app, `/ghi`, `/viec` giao việc cá nhân |
| Người trong nhóm chưa liên kết | Bấm xác nhận, trả lời trong LINE |

---

## 2. Tính năng

### A. Yêu cầu có hạn (tính năng chính)

**Tạo trong nhóm LINE** (giống ảnh mẫu):

```
#yeucau muctieuoppo1012 60 @A @B @C
```

- Tiền tố `/ . ! #` đều được. `yeucau` hoặc `yêu cầu`.
- Số sau tiêu đề là **hạn**: `60` hoặc `60p` (phút), `2h` (giờ), `17:00` (giờ trong ngày), `hetngay`. Không ghi thì mặc định 60 phút.
- Người được tag là **người cần phản hồi**. Không tag ai thì lấy mọi thành viên bot đã biết trong nhóm (trừ người tạo).
- Bot trả lời (miễn phí) bằng thẻ: tiêu đề, hạn (giờ kết thúc), số người cần phản hồi, nút **👁 Xác nhận đã đọc** và **📊 Tiến độ**.

**Tạo trong app** (màn Bot LINE › +): nhập nội dung, chọn nhóm, chọn người nhận bằng danh sách tên có ô tìm kiếm, chọn hạn bằng nút nhanh (30 phút, 1 giờ, 2 giờ, hết ngày) hoặc giờ cụ thể. App tạo **mã yêu cầu** và mở LINE để gửi lệnh `/gui MÃ` vào nhóm; bot trả thẻ (miễn phí).

**Ba trạng thái của mỗi người:**

| Trạng thái | Khi nào |
|---|---|
| ⏳ Chưa phản hồi | Chưa bấm nút, chưa trả lời |
| 👁 Đã đọc | Bấm "Xác nhận đã đọc" |
| ✅ Đã trả lời | Gửi tin trả lời trong nhóm (trích dẫn thẻ, hoặc tin đầu tiên sau khi yêu cầu mở), hoặc trả lời trong app |

- Nội dung trả lời được lưu (ví dụ "Mục tiêu hôm nay 10tr"), xem thành **bảng kết quả** trong app và sao chép được.
- Bấm nút không làm bot nhắn thêm vào nhóm (tránh làm loãng nhóm). LINE tự hiện dòng "Đã đọc ✅" của người bấm.
- Trả lời sau hạn vẫn được ghi, đánh dấu **trễ**.
- Loại **Chỉ xác nhận** (`/xacnhan`): chỉ cần bấm nút, không cần trả lời.

**Lệnh liên quan:**

| Lệnh | Tác dụng |
|---|---|
| `/ds` | Các yêu cầu đang mở trong nhóm, kèm tiến độ |
| `/tiendo [mã]` | Danh sách tên theo 3 trạng thái |
| `/nhac [mã]` | Nhắc: liệt kê tên người chưa phản hồi (như ảnh mẫu) |
| `/dong [mã]` | Đóng yêu cầu sớm (người tạo hoặc quản lý) |

### B. Nhắc việc

| Cách nhắc | Chi phí | Mặc định |
|---|---|---|
| **Nhắc ghép:** khi gần hạn (còn 15 phút hoặc 25% thời gian) hoặc vừa quá hạn, lần đầu có người nhắn trong nhóm, bot trả lời kèm danh sách chưa phản hồi. Mỗi giai đoạn nhắc **một lần**. | Miễn phí (reply) | Bật |
| **Nhắc bằng lệnh** `/nhac` | Miễn phí (reply) | Luôn có |
| **Thông báo app:** gửi thông báo đẩy tới người **đã liên kết** mà chưa phản hồi; khi hết hạn gửi bản tóm tắt cho người tạo | Miễn phí (app) | Bật |
| **Push LINE đặc biệt:** gửi danh sách chưa phản hồi vào nhóm **đúng 1 lần** khi gần hạn | Tốn hạn mức = số thành viên nhóm | **Tắt**. Chỉ chạy khi bật ở bot, ở nhóm, và chọn khi tạo yêu cầu; còn đủ hạn mức + dự trữ; ngoài giờ yên lặng |

### C. Làm việc nhóm khác

| Lệnh | Tác dụng |
|---|---|
| `/xacnhan <nội dung> [hạn]` | Thông báo cần bấm "Đã nhận" (dùng chung bộ máy của A) |
| `/viec <nội dung> [hạn] [@một người]` | **Tạo việc trong app Nhắc việc**: tag một người đã liên kết → giao cá nhân; không tag → giao cả kho (cần quyền giao việc). Người nhận được thông báo app. |
| `/xinphep <nội dung>` | Thẻ có nút **Duyệt / Từ chối**. Chỉ quản lý đã liên kết của kho được duyệt; không tự duyệt cho mình; mỗi yêu cầu quyết một lần. Duyệt được cả trong app. |
| `/ghi <nội dung>` · `/ghi ds` | Ghi nhanh, xem 10 ghi chú gần nhất. Xem đầy đủ trong app. |
| `/lienket <mã>` | Liên kết tài khoản LINE với tài khoản app (mã lấy trong app, hiệu lực 10 phút) |
| `/id` · `/hd` | Mã nhóm / mã người dùng; hướng dẫn ngắn |

Mỗi nhóm có công tắc riêng cho: Yêu cầu, Xác nhận, Giao việc, Xin duyệt, Ghi nhanh, Nhắc ghép.

---

## 3. Workflow chính

```
Quản lý gõ lệnh trong nhóm         Quản lý tạo trong app
(#yeucau … 60 @A @B)                 (chọn nhóm, tên, hạn)
        │                                   │
        │                           App tạo mã, mở LINE: "/gui MÃ"
        ▼                                   ▼
Bot trả thẻ yêu cầu vào nhóm (reply, miễn phí)
        │
        ├── Thành viên bấm "Xác nhận đã đọc" → ghi 👁 (không nhắn thêm)
        ├── Thành viên trả lời bằng tin nhắn  → ghi ✅ + lưu nội dung
        ├── Ai đó gõ /tiendo hoặc bấm 📊      → bot trả danh sách tên (miễn phí)
        │
        ├── Gần hạn (máy chủ kiểm tra mỗi 5 phút)
        │       · thông báo app cho người đã liên kết chưa phản hồi (miễn phí)
        │       · lần nhắn kế tiếp trong nhóm → bot nhắc ghép (miễn phí)
        │       · push LINE 1 lần CHỈ KHI đã bật đặc biệt và đủ hạn mức
        │
        └── Hết hạn
                · đóng yêu cầu, chốt kết quả
                · thông báo app tóm tắt cho người tạo
                · lần nhắn kế tiếp trong nhóm → bot nhắc ghép danh sách chưa phản hồi
```

---

## 4. Nguyên lý hoạt động

1. **Reply trước.** Bot chỉ nói khi có người nhắn hoặc bấm nút. Push là ngoại lệ có 3 lớp công tắc.
2. **Kiểm hạn mức trước mỗi push** bằng API miễn phí `message/quota` và `message/quota/consumption`. Cần còn ≥ số thành viên nhóm + mức dự trữ (mặc định 50).
3. **Chống trùng.** Mỗi sự kiện LINE có mã riêng (`webhookEventId`); bot ghi lại và bỏ qua nếu LINE gửi lại. Mỗi người một phản hồi cho mỗi yêu cầu; mỗi giai đoạn nhắc một lần.
4. **Giờ do máy chủ quyết định** (giờ Việt Nam). Tôn trọng giờ yên lặng của kho.
5. **Tên thay cho tag.** Tên lấy theo thứ tự: tên trong app (nếu đã liên kết) → tên LINE.
6. **Dữ liệu tối thiểu.** Chỉ lưu tin là lệnh hoặc tin trả lời cho yêu cầu đang mở. Tin trò chuyện khác không lưu.
7. **Một nguồn sự thật.** Trạng thái nằm trong Firestore; thẻ trong LINE chỉ là bản hiển thị tại thời điểm gửi.
8. **Xác thực chữ ký.** Mọi webhook được kiểm chữ ký bằng Channel Secret của đúng kho.

**Dữ liệu (Firestore):**

| Collection | Nội dung | Ai đọc |
|---|---|---|
| `lineBots/{kho}` | Tên bot, trạng thái, push đặc biệt, mức dự trữ, hạn mức gần nhất | Quản lý kho |
| `lineBotSecrets/{kho}` | Token, Channel Secret | Chỉ máy chủ |
| `lineGroups/{kho_nhóm}` | Tên nhóm, công tắc tính năng, push đặc biệt của nhóm | Quản lý kho |
| `lineMembers/{kho_người}` | Tên LINE, tài khoản app đã liên kết, các nhóm đã thấy | Quản lý kho |
| `lineRequests/{id}` | Yêu cầu, người nhận, phản hồi, nhắc | Quản lý kho; người nhận đã liên kết |
| `lineApprovals/{id}`, `lineNotes/{id}` | Xin duyệt, ghi nhanh | Quản lý kho |
| `lineLinks/{uid}` | Liên kết tài khoản app ↔ LINE | Chính người đó, quản lý kho |
| `lineEvents/{id}`, `lineLinkCodes/{mã}` | Chống trùng, mã liên kết | Chỉ máy chủ |

---

## 5. Giao diện trên iPhone

Theo nguyên tắc thiết kế iOS của Apple và bộ giao diện **Liquid Glass** sẵn có của app (thanh điều hướng kính, nút kính, sheet, danh sách nhóm).

- Vào từ tab **Công việc › Bot LINE** (chỉ quản lý). Mọi người có **Hồ sơ › Liên kết LINE**.
- **Màn Bot LINE:** thẻ trạng thái (tên bot, vòng hạn mức đã dùng/500, trạng thái push đặc biệt) · Yêu cầu đang mở (tiến độ, đếm ngược) · Xin duyệt chờ quyết · Nhóm LINE · Thành viên · Ghi nhanh · Cài đặt.
- **Tạo yêu cầu:** sheet một màn: nội dung, loại, nhóm, hạn (nút nhanh + giờ), người nhận (checklist tên, tìm kiếm, chọn tất cả). Push đặc biệt chỉ hiện khi đã bật, kèm ước tính số tin sẽ tốn.
- **Chi tiết yêu cầu:** vòng tiến độ, ba danh sách tên, bảng nội dung trả lời, nút Nhắc trong LINE, Sao chép kết quả, Đóng.
- Nút và ô bấm tối thiểu 44 pt, hỗ trợ chế độ Tối và cỡ chữ của máy, vuốt để quay lại, vuốt hàng để thao tác.

---

## 6. Thứ tự triển khai

1. **A** — Yêu cầu có hạn, phản hồi, tiến độ, màn hình quản lý, kết nối bot, liên kết tài khoản.
2. **B** — Nhắc ghép, thông báo app, push đặc biệt có kiểm hạn mức.
3. **C** — `/xacnhan`, `/viec`, `/xinphep`, `/ghi`, công tắc theo nhóm.

Hướng dẫn tạo kênh LINE và kết nối bot: [BOT-LINE-TAO-KENH.md](BOT-LINE-TAO-KENH.md).

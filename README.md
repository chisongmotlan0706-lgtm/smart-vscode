# Smart VScode by Quam

Bộ cài AI trọn gói cho **Windows**. Cài 1 lần, sau đó **tự cập nhật** mỗi lần mở VS Code.

Biến VS Code thành "văn phòng AI": Claude Code, Codex, Copilot chạy full quyền, Sếp giao việc và trả lời AI ngay trên **Telegram** khi không ngồi máy, mọi dự án tự sao lưu lên GitHub mỗi đêm.

> **Cần có mật khẩu của Quam mới dùng được.** Chưa có thì nhắn Quam trước khi cài.
>
> Chỉ dùng cho Windows 10/11. Giao diện và tin nhắn bằng tiếng Việt.

---

## Bắt đầu trong 4 bước

1. Cài extension **Smart VScode by Quam** (tìm "Smart VScode" trong kho Extension).
2. Ở trang **Mở khoá Smart VScode**, nhập mật khẩu Quam đưa rồi bấm **Mở khoá**. Mỗi máy chỉ nhập 1 lần.
3. VS Code hiện thông báo *"máy này chưa cài bộ AI"* → bấm **Cài đặt**. Bộ cài tự cài Node.js, Git, Claude Code, Codex, gh và hỏi tên máy, bot Telegram (có nút **Lấy tự động** và **Gửi thử**).
4. Bấm nút **✨ Smart** ở góc dưới bên trái → **Mở file API key**, dán key Gemini (lấy miễn phí ở aistudio.google.com/apikey) để nghe tin thoại trên Telegram.

Xong. Từ đây mọi bản mới tự về.

---

## Tính năng

### 🔄 Tự cập nhật, không bao giờ làm gián đoạn
- Chỉ xem bản mới **đúng lúc vừa mở VS Code** (1 lần mỗi lần mở). Đang làm việc thì không bao giờ tự cập nhật.
- Bản mới tải ngầm, **lần mở VS Code sau mới dùng**. Tuyệt đối không tự khởi động lại VS Code.
- Mỗi bản đều có chữ ký số và mã kiểm tra: file bị sửa hay tải lỗi là không cài.
- Lên bản xong, Telegram báo đúng 1 dòng: *"✅ Smart VScode đã lên bản …"*.
- File API key của máy luôn được giữ nguyên, không bao giờ bị ghi đè.

### 🤖 AI full quyền, gọn nhẹ
- Cài sẵn và cấp full quyền cho **Claude Code**, **Codex**, **Copilot**, **Antigravity**: AI làm trọn việc, không hỏi xin phép từng lệnh.
- Khung chat Claude chỉ hiện tin của bạn và câu trả lời tiếng Việt, ẩn các dòng lệnh, đọc file, "3 tool calls".
- Tự sửa lỗi **"Codex could not start"** (kể cả khi Codex lên bản mới).
- **context-mode** cho Claude: chạy lệnh, đọc file lớn trong "hộp riêng", tiết kiệm bộ nhớ hội thoại.
- Dọn luật chung, kỹ năng, hook thừa (sao lưu zip trước khi dọn) để mọi phiên AI nhẹ và đúng luật dự án.
- Chỉ giữ các extension AI cần thiết cho nhẹ máy. Extension không cập nhật giữa chừng (tránh AI đang làm bị treo).

### 📊 Quota và tự Accept (gộp sẵn, không cần cài thêm extension nào)
- Thanh trạng thái hiện quota 5 giờ / 7 ngày của **Claude**, **Codex**, **Antigravity** (logo từng AI), kèm lượt reset quota miễn phí và nút dùng ngay.
- Tự bấm **Accept** các thay đổi file của Gemini trong Antigravity.
- Extension cập nhật đúng lúc vừa mở VS Code, đang dùng thì không cập nhật giữa chừng.

### 📱 Telegram 2 chiều (mỗi máy 1 bot riêng)
- Giao việc cho AI từ điện thoại: `/new` chọn AI và mô hình, `/ai` đổi mô hình giữa cuộc, `/tiep` nối tiếp cuộc cũ (kể cả cuộc đang mở trên VS Code).
- **Đồng bộ VS Code ↔ Telegram**: ngồi máy thì tin về Telegram im lặng; rời máy thì có chuông, tin thoại và **nút bấm trả lời từ xa** đổ thẳng vào đúng phiên AI đang chờ trên VS Code.
- Reply đúng tin của bot là vào đúng dự án + AI + cuộc trò chuyện. Nhắn trơn thì có nút chọn nhanh, không đoán bừa.
- Tin báo gọn 4 dòng: trạng thái và thời gian, dự án, tên cuộc trò chuyện, AI và mô hình.
- `/duan` chọn hoặc tạo dự án mới, `/quota` xem quota cả 3 AI, `/trangthai` máy đang làm gì, `/kiemtra` AI nào dùng được, `/dung` dừng việc, `/chedo` đổi chế độ báo, `/giongnoi` chọn giọng đọc.
- Đọc tin thành **tin thoại** bằng Gemini (nhiều key: hết lượt miễn phí key này tự sang key sau).
- Gửi file, ảnh từ máy về điện thoại.
- Cầu nối chạy ngầm cùng Windows, tự bật lại nếu bị tắt; lên bản mới thì tự chạy lại lúc rảnh.

### 📁 Dự án
- **Vào dự án**: chọn thư mục rỗng = tạo dự án mới; dự án cũ = chuyển sang luật mới (sao lưu luật cũ); dự án đã dùng bộ cài = cập nhật phần máy móc, giữ nguyên code.
- Mỗi dự án có sẵn luật cho AI (AGENTS.md, CLAUDE.md) và hồ sơ dự án.
- **03:00 sáng** mỗi ngày tự sao lưu mọi dự án lên kho GitHub **riêng tư**. Lỗi thì báo Telegram.
- Cắm sạc thì máy không ngủ, để AI và Telegram chạy suốt đêm.

### 🧰 Menu nhanh (nút ✨ Smart ở thanh trạng thái)
| Mục | Làm gì |
|---|---|
| Cài máy / Cập nhật máy | Cài đủ mọi thứ. Chạy lại bao nhiêu lần cũng được. |
| Vào dự án | Tạo mới, chuyển cũ, cập nhật dự án. |
| Mở file API key | Dán key Gemini, lưu file là máy tự nhận trong 1 phút. |
| Mở thư mục bộ cài | |
| Khôi phục như trước khi cài | Trả cấu hình, luật, extension, chế độ ngủ về như cũ (không xoá phần mềm, không đụng dự án). |
| Kiểm tra bản mới | Tải ngầm, lần mở VS Code sau mới dùng. |
| Xem nhật ký | |

Thêm trong Ctrl+Shift+P: **Quota: Làm mới ngay**, **Quota: Dùng lượt reset miễn phí**, **Telegram: Xem hội thoại đồng bộ**.

Tất cả cũng có trong Ctrl+Shift+P, gõ **Smart VScode**.

---

## Lưu ý
- **Cài máy** sẽ gỡ các extension VS Code không có trong danh sách của bộ cài (cho nhẹ máy). Danh sách extension trước khi cài được ghi lại, **Khôi phục như trước khi cài** trả lại đúng như cũ.
- **Mật khẩu**: kiểm tra ngay trên máy, không cần mạng, không gửi đi đâu. Khi Quam đổi mật khẩu, máy lên bản mới sẽ hỏi lại mật khẩu mới.
- Token Telegram, Chat ID, API key, file và dự án nằm trong máy của bạn (`%LOCALAPPDATA%\BoCaiAI`), không gửi về cho Quam và không nằm trong extension.
- Lượt gọi AI tính vào tài khoản Claude, Codex, Gemini của chính bạn.

## Bản mới
Xem [CHANGELOG](CHANGELOG.md). Mã nguồn và các bản phát hành: [github.com/chisongmotlan0706-lgtm/smart-vscode](https://github.com/chisongmotlan0706-lgtm/smart-vscode).

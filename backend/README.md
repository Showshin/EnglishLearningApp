# Backend Engorace

API Express 5 và TypeScript phục vụ ứng dụng web. MariaDB/MySQL lưu tài khoản,
giáo trình, lượt học, ôn tập, vật phẩm và lịch sử hội thoại. Socket.IO phục vụ
đấu trường từ vựng qua `/socket.io`.

## Chạy local

Nạp schema và dữ liệu mẫu theo [README gốc](../README.md#2-cài-đặt-môi-trường-local).
Tạo `backend/.env` và điền kết nối cơ sở dữ liệu cùng `JWT_SECRET` ít nhất 32 ký tự.
Từ thư mục `backend`, chạy:

```bash
npm ci
npm run dev
```

`npm run dev` chạy nodemon. `npm run dev:tsx` chạy TSX ở chế độ theo dõi.
Backend mặc định lắng nghe cổng 3000. `GET /api/health` kiểm tra kết nối
SQL và trả HTTP 503 khi cơ sở dữ liệu chưa truy cập được.
[Kiểm tra backend](http://localhost:3000/api/health)

## Cấu hình theo tính năng

| Tính năng | Biến môi trường |
| --- | --- |
| Máy chủ và CSDL | `PORT`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` |
| Phiên và origin | `JWT_SECRET`, `JWT_EXPIRES_IN` (mặc định `1d`), `CORS_ORIGINS` (phân cách bằng dấu phẩy) |
| Email đăng ký | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; thời hạn và số lần thử nằm trong các biến `OTP_*` |
| Đăng nhập xã hội | `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` |
| Sinh văn bản | `TH_API_KEY`, `TH_API_URL`, `TH_MODEL` cho Token Harbor; `AI_API_KEY`, `AI_API_URL`, `AI_FALLBACK_MODEL` cho mô hình dự phòng; `BUDDY_FALLBACK_MODEL` dành riêng cho Bác Turbo |
| Nhận dạng giọng nói | `ASSEMBLYAI_API_KEY`, `SPEECH_MODEL`, `BUDDY_STREAMING_STT`; `SPEECH_TIMEOUT_MS`, `SPEECH_POLL_INTERVAL_MS`, `SPEECH_MAX_BYTES` điều chỉnh luồng gửi clip |
| Ảnh đại diện | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` cấu hình cùng nhau. Máy chủ lưu cục bộ dưới `public/avatars` khi cần dự phòng |
| Tệp nghe | `SUPABASE_URL`, `SUPABASE_BUCKET` để tạo URL cho các câu nghe dùng đường dẫn tương đối |

Ở môi trường phát triển, `OTP_DEBUG` mặc định bật và có thể trả mã qua `dev_code`.
Đặt `OTP_DEBUG=false` và cấu hình SMTP cho môi trường triển khai. Khi đặt
`NODE_ENV=production`, máy chủ kiểm tra cấu hình lúc khởi động.
[Xem biến và giá trị mặc định](src/config/env.ts)

## Điểm vào API

| Nhóm | Đường dẫn |
| --- | --- |
| Tài khoản và hồ sơ | `/api/auth` |
| Lộ trình & Đầu vào | `/api/stages`, `/api/lessons`, `/api/progress`, `/api/placement`, `/api/stage-tests` |
| Ôn tập và thống kê cá nhân | `/api/review`, `/api/analytics` |
| Video và Sổ từ vựng | `/api/videos`, `/api/vocabulary`, `/api/demo/video` |
| Dịch | `/api/translate`, `/api/translations` |
| Bác Turbo, chat AI và nhắc học | `/api/buddy`, `/api/ai`, `/api/reminders` |
| Nhận dạng, luyện nói và phát âm | `/api/speech` |
| Gara, ví, nhiệm vụ và hạng | `/api/shop`, `/api/wallet`, `/api/rewards`, `/api/league`, `/api/ranking`, `/api/badges` |
| Đấu trường | `/api/battle/summary` và `/socket.io` |
| Quản trị & Mô hình AI | `/api/admin` (gồm `/api/admin/placement/*` và `/api/admin/ml/status`, `/retrain`, `/policy`) |

Các route riêng tư nhận `Authorization: Bearer <JWT>`. Route quản trị yêu cầu
vai trò `admin`. JSON thường dùng envelope `{ success, data }`. Luồng NDJSON và
MP3 của các endpoint hỗ trợ có định dạng riêng.
[Xem cách gắn router](src/app.ts) · [Thuật toán AI Ba Chiều (BKT · HLR · NLP)](../thuat_toan_ai_ba_chieu.md) · [Hợp đồng AI và benchmark](src/modules/ai/README.md)

## Cơ sở dữ liệu và kiểm thử

- `database/init.sql` tạo schema hiện tại. `database/seeds.sql` nạp dữ liệu mẫu.
- Với cơ sở dữ liệu có sẵn, sao lưu trước khi áp dụng những migration còn thiếu
  theo thứ tự ngày. Có thể chạy từng tệp từ thư mục này với
  `npx tsx scripts/apply-migration.ts database/migrations/<tên-tệp>.sql`.
- `npm run seed:demo` tạo hoặc cập nhật 60 người học demo trong mùa đang hoạt động.
- `npm run seed:ml` nạp 5.400 lượt trả lời thô (idempotent) cho 60 người học `demo_*` vào `learning_answer_attempts` để chạy `POST /api/admin/ml/retrain` trực tiếp trên MariaDB (`data_source: "real_db"`). Toàn bộ bộ huấn luyện BKT & HLR chạy **100% thuần Node.js/TypeScript** tại `src/modules/admin/admin.ml.service.ts` và nạp nóng `model-weights.json` vào RAM mà không cần cài Python trên máy chủ.
- `npm run db:verify` dựng lại schema và seed trong DB tạm để đối chiếu số hàng với DB nguồn.
  Script xóa rồi tạo lại DB tạm. Dùng tên kiểm tra riêng, mặc định là
  `english_learning_verify`. [Script kiểm tra](scripts/verify-database-split.mjs)

```bash
npm run typecheck
npm test
npm run build
```

Dùng cơ sở dữ liệu phát triển cho bộ test vì các bài tích hợp ghi dữ liệu kiểm thử.
Test nhận dạng giọng nói qua HTTP dùng backend đang chạy tại cổng 3000,
tài khoản demo và AssemblyAI. Tùy cấu hình, test sẽ bỏ qua những bước thiếu dịch vụ.
[Test giọng nói](test/speech.integration.test.ts)

Để chạy bản build từ thư mục `backend`, đặt biến môi trường rồi chạy
`npm start` hoặc `node dist/server.js` sau khi build. Giữ ổ đĩa lưu
`public/avatars` nếu máy chủ dùng kho ảnh cục bộ, đồng thời chuyển tiếp
`/api`, `/media` và `/socket.io` từ máy chủ web.

# Hướng dẫn UML cho đồ án Engorace

[Báo cáo đồ án](../N141_UngDungHocTiengAnh_KLTN.docx) chứa danh sách tác nhân, danh mục và bảng đặc tả UC01–UC33. Sau use case tổng quát, báo cáo trình bày danh sách tác nhân, danh mục use case và từng tình huống. Mỗi tình huống gồm bảng đặc tả, biểu đồ hoạt động rồi đến biểu đồ tuần tự. Cách chia mục, bảng hai cột và ký pháp hình học được đối chiếu với mẫu báo cáo khóa luận Hệ thống Quản lý Thư viện Thông minh. [Sơ đồ tổng quát](Word_Images/UseCase/UseCase_TongQuat.png) hiển thị đầy đủ UC01–UC33. Các ký hiệu cùng tên ở hai bên ranh giới biểu diễn cùng một tác nhân. Các mã có hậu tố a hoặc b được mô tả trong đặc tả của ca tương ứng. Các hình theo nhóm trong thư mục ảnh dùng để tra cứu tác nhân hỗ trợ. Các đường include và extend được trình bày ở hình tổng quát.

## Phạm vi và căn cứ

| Nhóm | Mã use case | Sơ đồ |
|---|---|---|
| Tài khoản và truy cập | UC01–UC04, UC19–UC20 | [Tài khoản và truy cập](Word_Images/UseCase/UseCase_TaiKhoan.png) |
| Lộ trình và trợ lý | UC05–UC07, UC14–UC15, UC21, UC23, UC32 | [Lộ trình và trợ lý](Word_Images/UseCase/UseCase_HocTap.png) |
| Video và dịch thuật | UC08–UC13 | [Video và dịch thuật](Word_Images/UseCase/UseCase_VideoDich.png) |
| Thi đấu và thành tích | UC16–UC18, UC22, UC30 | [Thi đấu và thành tích](Word_Images/UseCase/UseCase_ThanhTich.png) |
| Quản trị | UC24–UC29, UC31, UC33 | [Quản trị](Word_Images/UseCase/UseCase_QuanTri.png) |

Bộ sơ đồ lấy giao diện web và backend làm luồng tham chiếu chính. UC07 và UC15 mô tả màn Kế hoạch và Lịch sử hội thoại trên mobile, qua [BacTurboAssistant](../../mobile/components/BacTurboAssistant.tsx). Trên web, UC14 và UC23 tham chiếu [VoiceOrb](../../web/src/components/ai/VoiceOrb.tsx). Khi ca chạy trên cả hai nền tảng, sequence có thể dùng một giao diện đại diện.

Các mã UC01–UC19 được giữ để tiện đối chiếu bản cũ. UC03 tập trung vào mục tiêu đăng xuất. UC14 mô tả hỏi đáp hiện tại trên web, còn UC15 dùng phần xem lại góp ý trong hội thoại trên mobile. UC30 mô tả luồng theo dõi và nhận thưởng nhiệm vụ ngày/tuần qua `GET /api/rewards` và `POST /api/rewards/quests/:code/claim` ([Các route phần thưởng](../../backend/src/modules/gamification/gamification.routes.ts)). UC31 mô tả thao tác quản trị kho vật phẩm người học qua `AdminUserInventoryDialog` (`/api/admin/users/:userId/inventory`). UC32 mô tả Kiểm tra đầu vào 20 câu (4 kỹ năng) và Học vượt chủ đề (≥ 75%). UC33 mô tả Quản trị đầu vào & Tái huấn luyện mô hình AI BKT/HLR thuần Node.js/TypeScript nạp nóng RAM (`/api/admin/ml/status`, `/retrain`, `/policy`). Các sơ đồ kiến trúc (Class, Component, AI Pipeline, Deployment) được lưu trong thư mục `Architecture/` và xuất ảnh tương ứng tại `Word_Images/Architecture/`.

Khi kiểm tra một hành vi, lần theo điểm vào ở [web](../../web/src/utils/learnerRoutes.ts), [quản trị](../../web/src/admin/adminRoute.ts) hoặc mobile rồi đối chiếu [đăng ký route của backend](../../backend/src/app.ts) và module xử lý. [Báo cáo SSRC](../Engorace_SSRC.docx) mô tả nghiệp vụ lộ trình và ôn tập. [Tài liệu kiến trúc AI](../ai-architecture.html) và [đặc tả quản trị](../SPEC-admin-crud-social-auth.md) cung cấp ngữ cảnh triển khai. [Kế hoạch bài tập nói](../PLAN-speaking-exercises.md) có cả phương án đề xuất, nên dùng mã đang chạy để xác định hành vi đưa vào sơ đồ.

## Đặt tên và vẽ use case

- Bắt đầu từ kết quả tác nhân muốn đạt được. Đặt tên bằng động từ và đối tượng, như **Ôn tập các mục đến hạn**. Một ca có thể bao gồm một nhóm thao tác cùng mục tiêu, chẳng hạn mua và trang bị vật phẩm trong Gara.
- Đặt hình bầu dục bên trong ranh giới Engorace. Đặt Khách, Người học, Quản trị viên và dịch vụ ngoài ở bên ngoài. Nối tác nhân với ca họ tham gia bằng đường liên kết. Điều kiện đã đăng nhập thuộc bảng đặc tả.
- `«include»` đi từ ca bao gồm đến ca được dùng lại. Dùng khi hành vi của ca được bao gồm là phần bắt buộc của ca gọi. `«extend»` đi từ ca mở rộng đến ca gốc và gắn với điểm mở rộng cùng điều kiện. Giữ một nhánh nhỏ trong đặc tả khi nó chỉ là lựa chọn trong cùng mục tiêu.
- Chỉ dùng khái quát hóa khi vai trò con có thể thay thế vai trò cha trong các tương tác được thừa hưởng. Trong sơ đồ này, phân quyền người học và quản trị được ghi bằng liên kết trực tiếp.

| Quan hệ trên sơ đồ | Điều kiện nghiệp vụ |
|---|---|
| UC01 → UC01a `«include»` | Khách phải xác nhận email bằng mã trước khi hệ thống tạo tài khoản. |
| UC01b → UC01a `«extend»` | Khách chọn gửi lại tại bước nhập mã và đã qua thời gian chờ. |
| UC06a → UC06 `«extend»` | Câu hiện tại là câu nói và người học chọn thu âm thay vì nhập câu trả lời. |
| UC12 → UC08 `«extend»` | Người học chọn một từ trong phụ đề của đoạn đang luyện. |
| UC08a → UC08 `«extend»` | Người học chọn thu âm theo câu mẫu của đoạn video. |

Nguồn ký pháp [OMG UML 2.5.1, chương Use Cases](https://www.omg.org/spec/UML/2.5.1/About-UML) và [PlantUML Use case](https://plantuml.com/use-case-diagram).

## Viết bảng đặc tả

Bảng bắt đầu bằng Mô tả, Tác nhân, Tiền điều kiện và Hậu điều kiện. Đặt hành động kích hoạt ở bước đầu của luồng chính. Ghi dịch vụ ngoài trực tiếp tham gia cùng tác nhân trong ca tương ứng.

| Mục | Cách ghi |
|---|---|
| Tiền điều kiện | Trạng thái có trước khi bắt đầu, như người học đã đăng nhập. Kiểm tra email có trùng diễn ra trong luồng đăng ký. |
| Kích hoạt | Hành động hay sự kiện bắt đầu ca. Chẳng hạn khách chọn Đăng ký. |
| Hậu điều kiện | Điều có thể xác nhận sau khi ca hoàn tất, như tài khoản được tạo sau khi xác thực mã. Ghi kết quả thất bại khi cần làm rõ dữ liệu nào vẫn giữ nguyên. |
| Luồng chính | Một lần đi đến mục tiêu. Đánh số liên tục qua hai cột **Người dùng** và **Hệ thống**. Cho phép nhiều bước liên tiếp ở cùng một cột. |
| Luồng thay thế | Gắn với bước chính bằng mã như `4.1` ở cột Người dùng và `4.1.1` ở cột Hệ thống. Ghi điều kiện, phản hồi và bước quay lại hoặc kết thúc khi cần. Có thể là phương thức khác, trạng thái trống hoặc lỗi. |

Viết từ góc nhìn hành vi quan sát được. UC01 mô tả gửi, nhập và kiểm tra mã xác nhận. Sequence mới cần thể hiện vị trí lưu đăng ký chờ và dịch vụ gửi email. Một bước đặc tả có thể tương ứng với nhiều thông điệp hoặc được thể hiện cùng bước liền kề trong sơ đồ.

## Vẽ biểu đồ hoạt động

- Phân vùng bên trái dành cho hành động của tác nhân. Phân vùng bên phải dành cho việc kiểm tra, lưu hoặc phản hồi của Engorace. Đọc theo đầu mũi tên từ nút bắt đầu.
- Đặt nút quyết định sau khi đã có dữ liệu để rẽ nhánh. Ghi điều kiện trong ngoặc vuông trên từng đường ra, ví dụ `[Có]` và `[Không]`. Dùng nút gộp để nối các đường thay thế cùng đi tiếp, và nút kết thúc riêng cho nhánh dừng.
- Dùng fork và join khi có hành vi chạy song song và cần đồng bộ. Xem [UC21](Word_Images/Activity/UC21_Activity.png) để đối chiếu phiên ôn lặp theo từng mục và nhánh chưa có nội dung đến hạn. [PlantUML Activity](https://plantuml.com/activity-diagram-beta)

## Vẽ biểu đồ tuần tự

| Lifeline | Vai trò và ví dụ hiện tại |
|---|---|
| Tác nhân | Hình người que biểu diễn vai trò bên ngoài, chẳng hạn Người học hoặc Google và Facebook khi xác thực. |
| Boundary | Hình tròn nối với một vạch dọc, dùng cho thành phần giao tiếp như `RegisterForm`, `LessonPlayer` hoặc `VoiceOrb`. |
| Control | Hình tròn có mũi tên, dùng cho thành phần điều phối hoặc xử lý như `auth.service`, `learning.service` hoặc `battle.socket`. |
| Entity | Hình tròn có gạch ngang phía dưới. Dùng khi một đối tượng nghiệp vụ tham gia tương tác qua đường sống riêng. |
| Kho dữ liệu | Hình trụ biểu diễn MySQL, kho cục bộ của trình duyệt hoặc vai trò truy xuất dữ liệu được thể hiện gọn bằng repository theo mẫu. Khi vẽ cả repository và MySQL, repository đứng ở lớp truy cập dữ liệu và MySQL mang hình trụ. |

- Đọc sequence từ trên xuống theo các đường sống nét đứt và thứ tự thông điệp. Hình chữ nhật hẹp trên đường sống biểu diễn thời gian một thành phần xử lý thông điệp.
- Trong PlantUML, `->` vẽ lời gọi đồng bộ bằng nét liền và đầu kín. `->>` vẽ thông điệp bất đồng bộ bằng nét liền và đầu mở, ví dụ sự kiện Socket.IO ở UC16. `-->>` vẽ phản hồi bằng nét đứt và đầu mở.
- Actor là vai trò bên ngoài. Boundary, control và entity là quy ước phân tích dùng để thể hiện trách nhiệm. Dùng Entity nếu mô hình thể hiện đối tượng nghiệp vụ có đường sống riêng. Ví dụ về hình dạng trong mẫu có thể đối chiếu với [ký hiệu sequence của Visual Paradigm](https://www.visual-paradigm.com/VPGallery/diagrams/Sequence.html). `ngườiChơi : ArenaView` và `đốiThủ : ArenaView` là hai thể hiện của cùng loại giao diện ở UC16.
- Ghi thông điệp bằng hành động ngắn hoặc bằng tên route khi nó làm rõ giao tiếp HTTP. Endpoint trong sơ đồ được rút gọn tiền tố `/api`. Khi bỏ qua controller để giữ sơ đồ gọn, thông điệp route biểu diễn yêu cầu đi vào API trước khi tới service. Các route quản trị đều qua xác thực và kiểm tra vai trò. [Route quản trị](../../backend/src/modules/admin/admin.routes.ts)
- Dùng `alt` cho các phương án loại trừ, `opt` cho hành vi có điều kiện, `loop` cho vòng lặp, `break` để dừng tương tác trong nhánh được chọn và `ref` để gọi tên một tương tác được đặc tả ở sơ đồ khác. Đặt điều kiện theo nghiệp vụ, chẳng hạn `[Có mục đến hạn]`. UC03 đi thẳng vì ca đăng xuất được mô tả ở mức thao tác cục bộ.
- Dùng thanh thực thi khi cần chỉ rõ khoảng xử lý của một lifeline và cân bằng lúc bắt đầu, kết thúc. Mô hình một số thành phần thật đủ để theo dõi luồng. [OMG UML 2.5.1, chương Interactions](https://www.omg.org/spec/UML/2.5.1/About-UML) và [PlantUML Sequence](https://plantuml.com/sequence-diagram)

## Tìm và xuất lại ảnh

Mỗi tệp PlantUML trong `UseCase/`, `Activity/` và `Sequence/` có một ảnh PNG cùng tên dưới `Word_Images/`. Chạy từ `docs/Engorace_UML` với Java, PlantUML, Graphviz và Python có Pillow. Sơ đồ tổng quát lấy quan hệ UML và vị trí từ `UseCase_TongQuat.puml` để lưu ảnh với tác nhân ở hai bên và các liên kết là đoạn thẳng.

```powershell
$plantUmlJar = 'C:/cong-cu/plantuml.jar'
foreach ($kind in 'UseCase', 'Activity', 'Sequence') {
    $sources = Get-ChildItem -LiteralPath $kind -Filter '*.puml' -File |
        Where-Object Name -ne 'UseCase_TongQuat.puml'
    java -jar $plantUmlJar -charset UTF-8 -failfast2 -tpng -o "../Word_Images/$kind" $sources.FullName
    if ($LASTEXITCODE -ne 0) { throw "Xuất ảnh $kind thất bại" }
}
python UseCase/render_overview.py
if ($LASTEXITCODE -ne 0) { throw "Xuất ảnh tổng quát thất bại" }
```

Khi cập nhật, mở kiểm tra ảnh và đối chiếu mã, tên ca, nhánh chính và nhánh thay thế với báo cáo trước khi thay hình trong Word.

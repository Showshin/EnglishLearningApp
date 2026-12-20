# Thuật Toán AI Ba Chiều — Lộ Trình Học Tập Thích Nghi (Engorace)

> Tài liệu tóm lược ngắn gọn, đầy đủ công thức toán học, luồng dữ liệu Database, cơ chế huấn luyện hội tụ và số liệu thực nghiệm của 3 mô hình **BKT**, **HLR**, **NLP** cùng cơ chế **Lộ trình 9 slot / 3 bài** và **Đổi dạng câu tại chỗ** đang chạy thật trong mã nguồn dự án.

---

## 1. Tổng Quan Kiến Trúc & Sự Phối Hợp Của 3 Mô-đun AI

Toàn bộ AI cá nhân hóa lộ trình chạy **100% cục bộ trên Backend Node.js / TypeScript** (`< 50 ms / phiên học`), không gọi LLM bên thứ ba và không cần cài Python trên máy chủ hosting (LLM chỉ dùng riêng cho hội thoại Bác Turbo, dịch thuật và tách phụ đề video).

### Ba mô-đun liên kết với nhau như thế nào?
Trong mã nguồn, **BKT, HLR và NLP chạy độc lập ở tầng tính toán** nhưng **hợp nhất tại bộ soạn bài `composeAdaptiveLesson()`** — mỗi mô-đun giải quyết đúng 1 chiều không trùng lặp:

| Mô-đun | Câu hỏi giải quyết | Đầu ra giao cho bộ soạn bài | Tệp mã nguồn |
| :--- | :--- | :--- | :--- |
| **BKT** | **Yếu kỹ năng nào & cần bù bao nhiêu câu?** | Xác suất làm chủ $P(L_n)$ cho 5 kỹ năng → chọn Top 3 điểm yếu và cấp `0..9` slot bù rải vào 3 bài kế tiếp | `backend/src/modules/learning/knowledge-tracing.ts` |
| **HLR** | **Khi nào sắp quên để nhắc bài cũ?** | Dự báo xác suất nhớ $p = 2^{-\Delta/h}$ từng câu hỏi → kéo câu có $p < 50\%$ lên đầu bài gắn nhãn **`↺ ÔN LẠI`** | `backend/src/modules/learning/knowledge-tracing.ts` |
| **NLP** | **Sai cụ thể lỗi gì & nên luyện dạng bài nào?** | So sánh câu trả lời với đáp án chuẩn → gán 1 trong 7 mã lỗi, hiện gợi ý tiếng Việt và kích hoạt đổi dạng bài (vd. lỗi `WORD_ORDER` → bài ghép câu) | `backend/src/modules/learning/error-diagnosis.ts` |

### Luồng dữ liệu đầu-cuối (End-to-End)
```text
Người học bấm Kiểm tra câu hỏi
  ├─▶ Ghi 1 dòng sự kiện thô vào MariaDB (`learning_answer_attempts`)
  └─▶ NLP chẩn đoán lỗi gốc trên RAM (< 1 ms) → trả gợi ý sửa lỗi tiếng Việt ngay trên UI

Người học hoàn thành bài / Mở bài tiếp theo
  ├─▶ Backend đọc lịch sử từ MariaDB (`getUserAttemptSamples`)
  ├─▶ Suy luận trên RAM bằng trọng số nạp sẵn trong `model-weights.json`:
  │     1. BKT → Xác suất hiểu thật P(L_n) của từng trong 5 kỹ năng
  │     2. HLR → Xác suất còn nhớ p = 2^(-Δ/h) của từng câu hỏi
  │     3. NLP → Tổng hợp các mã lỗi gốc lặp lại (7 loại lỗi)
  ├─▶ Lưu nhật ký quyết định vào `user_adaptive_decisions`
  └─▶ `composeAdaptiveLesson` bốc 7–10 ID câu từ bảng `questions` dùng chung
      (kèm Đổi dạng tại chỗ & gắn nhãn `↺ ÔN LẠI`) → trả JSON về Web/Mobile
```

---

## 2. Database & Trọng Số Thực Sự Lưu Gì?

Hệ thống **không tạo bảng ma trận BKT/HLR phình to** và **không cần Vector Embedding / Vector Database** (vì kho 2.332 câu hỏi trong MariaDB đã có nhãn cấu trúc rõ ràng theo chủ đề, kỹ năng, ngữ pháp và độ khó → truy vấn SQL + suy luận RAM dưới `50 ms` và hoàn toàn miễn phí API).

| Bảng / Tệp | Dữ liệu lưu trữ chính | File mã nguồn liên quan |
| :--- | :--- | :--- |
| `learning_answer_attempts` | Lịch sử trả lời thô: `user_id`, `question_id`, `submitted_answer`, `is_correct`, `response_time_ms`, `created_at` | `backend/src/modules/learning/learning.repository.ts` |
| `user_adaptive_decisions` | Nhật ký điều hướng: `steering_mode`, `primary_focus_skill`, `difficulty_band`, `focus_grammar_point`, `evidence_snapshot_json` | `backend/src/modules/learning/learning.repository.ts` |
| `review_items` | Lịch nhắc ôn từng mục: `user_id`, `kind`, `ref_id`, `ease`, `interval_days`, `repetitions`, `lapses`, `due_at` | `backend/src/modules/analytics/review.scheduler.ts` |
| `questions` & `answers` | Kho đề dùng chung toàn hệ thống (**20 chủ đề · 180 bài · 2.332 câu**), không nhân bản đề theo từng học viên | `backend/database/seeds.sql` |
| `model-weights.json` | Bộ trọng số chung của BKT & HLR + cấu hình ngưỡng % rơi rớt & 3 bậc yếu (nạp vào RAM, hỗ trợ nạp nóng không cần restart server) | `backend/src/modules/learning/model-weights.json` |

---

## 3. Ba Thuật Toán Cốt Lõi & Công Thức Toán Học

### 3.1. BKT — Truy Vết Tri Thức Bayes (*Bayesian Knowledge Tracing*)
- **Nguồn gốc**: Corbett & Anderson (1994, ĐH Carnegie Mellon); mở rộng lọc đoán mò theo tốc độ làm bài theo hướng *Response-Time / Gaming-the-System* của Baker et al. (2008).
- **Mục đích**: Ước lượng **xác suất thực sự nắm vững** $P(L_t) \in [0, 1]$ cho từng trong **5 kỹ năng** (*Từ vựng, Ngữ pháp, Nghe hiểu, Nói, Đọc & Viết*), phân biệt rõ hiểu thật với **đoán mò/ăn may** và **trượt tay**.
- **Tệp triển khai**: `backend/src/modules/learning/knowledge-tracing.ts` (`traceBktSkill`).

#### Bảng chú thích ký hiệu BKT (phân biệt rõ *của chung hệ thống* vs *của riêng từng người học*)

| Ký hiệu | Tiếng Anh & Ý nghĩa dễ hiểu | Phạm vi | Có thay đổi không? |
| :--- | :--- | :--- | :--- |
| **$P(L_0)$** (`pInit`) | *Initial Mastery* — Xác suất mặc định học viên đã biết sẵn kỹ năng lúc **chưa làm câu nào ($t=0$)** | Tham số chung hệ thống | Chỉ dùng 1 lần ở câu đầu tiên; đổi khi Admin bấm **Retrain** |
| **$P(L_t)$** | *Current Mastery* — Xác suất hiểu bài **tại thời điểm câu thứ $t$** | **Riêng từng học viên** | Cập nhật liên tục sau **mỗi câu trả lời** ($L_0 \to L_1 \to L_2 \dots$) |
| **$P(L_t \mid \text{đúng / sai})$** | *Posterior* — Xác suất hiểu bài **ngay sau khi nhìn thấy** học viên vừa làm đúng hay sai câu thứ $t$ | **Riêng từng học viên** | Tính tức thì ở Bước 1 (Định lý Bayes) |
| **$P(T)$** (`pLearn`) | *Transit / Learn* — Xác suất học viên **từ chưa hiểu chuyển sang hiểu** sau khi làm xong 1 câu | Tham số chung hệ thống | Đổi khi Admin **Retrain**; giảm một nửa nếu câu đó ngập ngừng `> 14s` |
| **$P(G)$** (`pGuess`) | *Guess* — Xác suất **chưa hiểu nhưng đoán mò (ăn may/rùa) vẫn trúng** | Tham số chung hệ thống | Đổi khi Admin **Retrain**; cộng thêm `+0.15` nếu trắc nghiệm bấm quá nhanh `< 1.5s` |
| **$P(S)$** (`pSlip`) | *Slip* — Xác suất **đã hiểu bài rồi nhưng sơ suất / trượt tay bấm sai** | Tham số chung hệ thống | Đổi khi Admin **Retrain** |
| **`fastCorrectMs` / `slowCorrectMs`** | Ngưỡng tốc độ phản xạ (`1.500 ms` / `14.000 ms`) — tham số kỹ thuật mở rộng do hệ thống cấu hình phù hợp bài học tiếng Anh | Cấu hình chung trong `model-weights.json` | Chỉnh được trong `model-weights.json` |

- **Bộ trọng số hiện tại trong `model-weights.json`** *(huấn luyện từ 5.400 lượt MariaDB)*:
  - **Nhận biết (Trắc nghiệm)**: $P(L_0) = 0.33,\; P(T) = 0.15,\; P(G) = 0.32,\; P(S) = 0.17$
  - **Tự tạo (Dịch, Ghép câu, Nói)**: $P(L_0) = 0.23,\; P(T) = 0.13,\; P(G) = 0.18,\; P(S) = 0.19$

#### Giải thích trực quan công thức cập nhật BKT (kèm ví dụ bấm số thật)
Mỗi lần làm câu thứ $t$ *(chỉ tính lần làm đầu tiên nhờ `extractFirstTryAttempts`)*, hệ thống đi qua **2 bước**:

1. **Bước 1 — Định lý Bayes: Tính lại xác suất "đang thật sự hiểu" sau khi thấy kết quả câu $t$**
   - **Trường hợp 1 — Học viên trả lời ĐÚNG:**
     $$P(L_t \mid \text{đúng}) = \frac{\overbrace{P(L_t) \cdot (1 - P(S))}^{\text{Hiểu thật và làm đúng}}}{\underbrace{P(L_t) \cdot (1 - P(S))}_{\text{Hiểu thật và làm đúng}} + \underbrace{(1 - P(L_t)) \cdot P(G)}_{\text{Chưa hiểu nhưng ăn may trúng}}}$$
     - *Ý nghĩa:* Lấy phần **"đúng do hiểu thật"** chia cho **tổng tất cả các cách để làm đúng** (hiểu thật + ăn may).
     - *Ví dụ bấm số thật* (dùng bộ trắc nghiệm: $P(L_0)=0.33,\; P(S)=0.17,\; P(G)=0.32,\; P(T)=0.15$):
       - Hiểu thật & đúng: $0.33 \times (1 - 0.17) = 0.2739$
       - Chưa hiểu nhưng rùa trúng: $(1 - 0.33) \times 0.32 = 0.2144$
       - $\Rightarrow P(L_t \mid \text{đúng}) = \dfrac{0.2739}{0.2739 + 0.2144} \approx \mathbf{0.561}$ (`56.1%`, tăng từ `33%` lên `56.1%` nhưng **chưa vọt lên 100%** vì máy vẫn trừ hao khả năng ăn may!).
   - **Trường hợp 2 — Học viên trả lời SAI:**
     $$P(L_t \mid \text{sai}) = \frac{\overbrace{P(L_t) \cdot P(S)}^{\text{Hiểu rồi nhưng trượt tay}}}{\underbrace{P(L_t) \cdot P(S)}_{\text{Hiểu rồi nhưng trượt tay}} + \underbrace{(1 - P(L_t)) \cdot (1 - P(G))}_{\text{Chưa hiểu nên làm sai}}}$$
     - *Ý nghĩa:* Lấy phần **"sai do lỡ trượt tay"** chia cho **tổng tất cả các cách để làm sai** (trượt tay + thật sự chưa hiểu).
     - *Ví dụ bấm số thật* (cùng bộ số trên):
       - Hiểu nhưng trượt tay: $0.33 \times 0.17 = 0.0561$
       - Chưa hiểu nên sai: $(1 - 0.33) \times (1 - 0.32) = 0.4556$
       - $\Rightarrow P(L_t \mid \text{sai}) = \dfrac{0.0561}{0.0561 + 0.4556} \approx \mathbf{0.110}$ (`11.0%`, tụt mạnh từ `33%` xuống `11.0%`, nhưng **không rơi về 0%** vì vẫn chừa chỗ cho khả năng bấm nhầm).

2. **Bước 2 — Cộng thêm khả năng "vừa làm câu đó xong thì vỡ ra thêm kiến thức":**
   $$P(L_{t+1}) = P(L_t \mid \text{obs}) + \bigl(1 - P(L_t \mid \text{obs})\bigr) \cdot P(T)$$
   - *Nối tiếp ví dụ trên ($P(T) = 0.15$):*
     - Sau câu **đúng**: $P(L_1) = 0.561 + (1 - 0.561) \times 0.15 = \mathbf{0.627}$ (`62.7%`).
     - Sau câu **sai** *(nhìn thấy đáp án đúng để rút kinh nghiệm)*: $P(L_1) = 0.110 + (1 - 0.110) \times 0.15 = \mathbf{0.244}$ (`24.4%`).
   - Sang câu kế tiếp ($t = 2$), máy lấy chính $P(L_1)$ này làm đầu vào $P(L_t)$ để tính tiếp $P(L_2)$, cứ thế nối đuôi nhau cho riêng từng học viên!

- **Chấm điểm kỹ năng tổng hợp (`0–100%`)** tại `computeStageMastery()` (`adaptive-mastery.ts`): trộn **50% BKT** + **50% Độ trôi chảy theo tốc độ phản xạ** − điểm trừ nhẹ nếu có lỗi hội thoại thực tế với Bác Turbo trong 14 ngày gần nhất.

---

### 3.2. HLR — Hồi Quy Chu Kỳ Bán Rã (*Half-Life Regression · Duolingo*)
- **Nguồn gốc**: Settles & Meeder (ACL 2016, Duolingo Research).
- **Mục đích**: Dự báo **xác suất còn nhớ** $p \in (0, 1]$ của **từng câu hỏi riêng lẻ** sau $\Delta$ ngày nghỉ để kéo lên ôn chống quên đúng lúc.
- **Tệp triển khai**: `backend/src/modules/learning/knowledge-tracing.ts` (`predictHlrRecall`, `computeHlrItemMap`) & `backend/src/modules/analytics/review.scheduler.ts`.

#### Bảng chú thích ký hiệu HLR

| Ký hiệu | Ý nghĩa dễ hiểu | Phạm vi |
| :--- | :--- | :--- |
| **$\Delta$** (`daysSinceLast`) | Số ngày đã trôi qua kể từ lần gần nhất học viên gặp câu hỏi đó | Riêng từng `(học viên, câu hỏi)` |
| **$x$** (Vector đặc trưng 5 chiều) | Hồ sơ lịch sử của riêng câu đó: `[1, √(1+right), √(1+wrong), slowRatio, normDiff]` *(hằng số 1, căn số lần đúng, căn số lần sai, tỷ lệ trả lời chậm >14s, độ khó chuẩn hóa 0..1)* | Riêng từng `(học viên, câu hỏi)` |
| **$\theta$** (Vector trọng số 5 chiều) | Độ ảnh hưởng của 5 yếu tố trên đến tốc độ nhớ/quên, hiện tại: `[+0.7000, +1.0310, -0.8052, -0.3347, -0.1000]` | Tham số chung trong `model-weights.json` (đổi khi Admin **Retrain**) |
| **$h$** (*Half-life*) | Chu kỳ bán rã (đơn vị: **ngày**) — số ngày cần để trí nhớ tụt còn `50%`, kẹp trong `[0.05, 274]` ngày | Riêng từng `(học viên, câu hỏi)` |
| **$p$** (*Recall probability*) | Xác suất học viên còn nhớ câu đó ngay lúc này (`0% – 100%`) | Riêng từng `(học viên, câu hỏi)` |

- **2 phương trình gốc**:
  1. **Chu kỳ bán rã $h$**:
     $$h = 2^{\;\theta \cdot x}$$
  2. **Xác suất còn nhớ sau $\Delta$ ngày**:
     $$p = 2^{-\Delta / h}$$
- **Kích hoạt chống quên**: Dù 10 câu học cùng lúc, mỗi câu có lịch sử đúng/sai/chậm/độ khó riêng nên sau vài ngày nghỉ sẽ có $p$ khác nhau. Câu nào tụt xuống **$p < \text{ngưỡng rơi rớt}$** *(mặc định `50%`, chỉnh được trong Admin)* sẽ được ưu tiên kéo lên đầu bài học kèm `adaptive_tag: "hlr_review"` để UI hiện chip **`↺ ÔN LẠI`**.

---

### 3.3. NLP — Bộ Chẩn Đoán Lỗi Gốc Cục Bộ (*Rule-based GEC*)
- **Mục đích**: So sánh trực tiếp câu trả lời tự luận/ghép từ/nói (`submitted_answer`) với đáp án chuẩn trên RAM trong `< 1 ms`, không gọi API ngoài.
- **Tệp triển khai**: `backend/src/modules/learning/error-diagnosis.ts` (`diagnoseSubmittedError`, `aggregateErrorDiagnostics`).
- **Kỹ thuật**: Tách từ (Tokenization) + so sánh tập từ (Multiset) + danh sách từ chức năng (`a/an/the`, giới từ, trợ động từ) + bảng gốc động từ bất quy tắc + khoảng cách chỉnh sửa **Levenshtein**.
- **7 mã lỗi được nhận diện**:

| # | Mã lỗi | Nguyên nhân gốc | Ví dụ | Hành động hệ thống |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `WORD_ORDER` | Đảo trật tự từ | `"blue is my bag"` → `"My bag is blue"` | Gợi ý tiếng Việt + **ép đổi dạng sang Ghép câu (`word_order`)** |
| 2 | `ARTICLE_ERROR` | Thiếu / sai mạo từ (`a/an/the`) | `"I have orange"` → `"I have an orange"` | Gợi ý tiếng Việt + gom vào `nlp_error_tags`, kéo bù theo kỹ năng & `grammar_point` |
| 3 | `PREPOSITION_ERROR` | Sai giới từ (`in/on/at/to...`) | `"go in school"` → `"go to school"` | Gợi ý tiếng Việt + gom lỗi, kéo bù theo kỹ năng & `grammar_point` |
| 4 | `SV_AGREEMENT_TENSE` | Sai chia động từ / thì | `"She go"` → `"She went"` | Gợi ý tiếng Việt + gom lỗi, kéo bù theo kỹ năng & `grammar_point` |
| 5 | `MISSING_WORD` | Thiếu từ trong câu | `"The sky blue"` → `"The sky is blue"` | Gợi ý tiếng Việt + gom lỗi, kéo bù theo kỹ năng |
| 6 | `SPELLING_TYPO` | Chính tả / trượt tay (Levenshtein `≤ 2`) | `"My bag is blu"` → `"My bag is blue"` | Gợi ý sửa chính tả |
| 7 | `LEXICAL_MISMATCH` | Nhầm nghĩa / sai từ hoàn toàn | Khác hẳn đáp án chuẩn | Gợi ý + củng cố từ vựng |

---

## 4. Lộ Trình Thích Nghi 9 Slot / 3 Bài & Đổi Dạng Câu (Dynamic Format Morphing)

**Tệp triển khai**: `backend/src/modules/learning/adaptive-mastery.ts` (`selectBalancedCore`, `computeSkillCycleSlots`, `computeCycleSupplementPlan`, `composeAdaptiveLesson`).

### 4.1. Cấu trúc 1 chủ đề (9 bài học)
- **3 bài đầu (Bài 1–3)**: Giai đoạn tạo nền chẩn đoán — luôn phát **7 câu lõi chuẩn (`0/7`)** cân bằng đủ 5 kỹ năng để gom dữ liệu BKT và tỷ lệ sai khách quan.
- **Từ Bài 4 trở đi**: Đánh giá theo cửa sổ trượt (**70%** từ 3 bài gần nhất + **30%** toàn chặng) kết hợp BKT & HLR để phân bổ bù bài.

### 4.2. Phân 4 bậc năng lực & ngân sách tối đa 9 slot cho 3 bài kế tiếp
Lọc các kỹ năng **chưa đạt chỉ tiêu** *(mặc định `< 70%`, tỷ lệ sai `≥ 15%`, chậm `≥ 2` câu hoặc HLR `< 50%`)*, lấy tối đa **Top 3 kỹ năng yếu nhất**, rồi chấm số slot cho **cả chu kỳ 3 bài kế tiếp**:

| Hạng | Mức năng lực | Điều kiện mặc định *(chỉnh được ở Admin)* | Số slot / 3 bài | Cách rải vào 3 bài tiếp |
| :-: | :--- | :--- | :-: | :--- |
| 1 | **Làm chủ (Đạt chuẩn)** | Điểm `≥ 70%`, sai `< 15%`, không do dự/quên | `0` slot | Cả 3 bài gọn **`7 câu (0/7)`** |
| 2 | **Hơi yếu** *(gồm do dự / HLR)* | Tụt `1–12đ`, sai `15–29%`, chậm `≥ 2` câu, hoặc HLR `< 50%` | **`1` slot** | Chỉ `+1` vào **1 trong 3 bài** (`[8, 7, 7]`) |
| 3 | **Yếu vừa** | Tụt `13–25đ` dưới chuẩn **hoặc** sai `30–59%` | **`2` slot** | Rải vào **2 trong 3 bài** (`[8, 8, 7]`) |
| 4 | **Yếu nặng** | Tụt `> 25đ` dưới chuẩn **hoặc** sai `≥ 60%` | **`3` slot** | Rải đều **mỗi bài 1 câu** (`[8, 8, 8]`) |

- **Tổng ngân sách 3 bài** = `KN1 + KN2 + KN3` $\in [0..9]$ slot, rải vòng tròn (round-robin) trên nền **7 câu lõi** → **độ dài mỗi bài co giãn tự nhiên `7–10` câu** (trần cứng `≤ 10` câu kể cả khi có thêm câu `↺ ÔN LẠI`, và mỗi kỹ năng tối đa `+1` câu bù/bài).

| Ví dụ hồ sơ sau 3 bài chuẩn | Tổng slot / 3 bài | Bài +1 | Bài +2 | Bài +3 |
| :--- | :-: | :-: | :-: | :-: |
| Đạt chỉ tiêu 5/5 kỹ năng | 0 | `7` | `7` | `7` |
| 1 kỹ năng hơi yếu | 1 | `8` | `7` | `7` |
| 2 kỹ năng hơi yếu (VD: 20% + 20%) | 2 | `8` | `8` | `7` |
| 1 yếu nặng + 1 yếu vừa | 5 | `9` | `9` | `8` |
| Top 3 kỹ năng đều yếu nặng | 9 | `10` | `10` | `10` |

### 4.3. Đổi Dạng Câu Tại Chỗ (*Dynamic Format Morphing*)
- **Hàm**: `morphCandidateForWeakSkill()` (`adaptive-mastery.ts`).
- **Cơ chế**: Giữ nguyên câu tiếng Anh chuẩn trong kho (chỉ chọn từ các dạng câu tiếng Anh đầy đủ `word_order`, `listening`, `translate`, `speaking` — tuyệt đối không đổi nhầm câu trắc nghiệm tiếng Việt), biến đổi giao diện ngay trên RAM:
  - Yếu **Nói** → đổi sang dạng **Nói (`speaking`)**.
  - Yếu **Ngữ pháp** / dính lỗi **`WORD_ORDER`** → tách từ và đổi sang dạng **Ghép câu (`word_order`)**.

### 4.4. Cơ Chế Chấm Điểm Chọn Câu Bù Theo `topic` & `grammar_point`
- **Hàm**: `scoreCandidate()` (`backend/src/modules/learning/adaptive-mastery.ts`, dòng `1230–1264`).
- **Thực tế dữ liệu trong bảng `questions` (MariaDB)**:
  - **`1.908 / 1.908` (100%)** câu hỏi bài học đều có cột **`topic`** (gồm **178 `topic` con** ứng với từng bài học trong 20 chặng) và **`1.278` câu** có thêm nhãn **`grammar_point`**.
  - Mỗi `topic` con có sẵn **3–5 câu từ vựng** (Chặng 7–20 đều **3 câu/topic**; Chặng 1–6 từ **3–5 câu/topic**). Do mỗi bài lõi 7 câu chỉ dùng `1–2` câu từ vựng, kho `stagePool` luôn còn dư sẵn `1–4` từ vựng **khác từ nhưng chung `topic`** để bù bài.
- **Thứ tự ưu tiên khi bốc câu bù**:
  1. **Chính câu từng làm sai / chậm / sắp quên (HLR)**: sai lặp `+10..24đ`, chậm `> 14s` `+16đ`, HLR `< 50%` `+26đ` (kèm tag `↺ ÔN LẠI`).
  2. **Câu khác nhưng cùng `grammar_point` / `topic` con đang yếu**: trùng `grammar_point` `+24..30đ`, trùng `topic` `+14đ`, câu mới chưa làm đúng `+12đ`.
  3. **Fallback cùng chủ đề lớn của Chặng (`stage_id`)** nếu đã ôn hết mọi câu trong `topic` con, ưu tiên độ khó thấp hơn nếu điểm kỹ năng `< 55%` hoặc sai `≥ 30%`.

---

## 5. Cơ Chế Huấn Luyện Hội Tụ, Quản Trị Admin & Số Liệu Thực Nghiệm

### 5.1. Tại sao huấn luyện lại chắc chắn hội tụ về đúng (không bị lệch sai)?
Toàn bộ bộ huấn luyện viết **100% thuần Node.js/TypeScript** tại `backend/src/modules/admin/admin.ml.service.ts` (BKT dùng Coordinate Search theo Log-Loss; HLR dùng Stochastic Gradient Descent theo Hàm mất mát Duolingo $L(\theta) = (\hat{p}-p)^2 + \alpha(\hat{h}-h)^2 + \frac{\lambda}{2}\|\theta\|^2$):

1. **Dấu đạo hàm tự ép trọng số đi xuống đáy sai số** (`theta[j] -= lr * grad`):
   - Đoán quá cao ($\hat{p} = 0.90$) mà thực tế làm sai ($p = 0.02$) → sai số `+0.88 > 0` → đạo hàm dương → trừ đi làm **giảm** trọng số.
   - Đoán quá thấp ($\hat{p} = 0.20$) mà thực tế làm đúng ($p = 0.98$) → sai số `-0.78 < 0` → đạo hàm âm → trừ số âm thành **cộng**, tự **tăng** trọng số.
2. **4 lớp lan can an toàn trong `fitHlr()`** (`admin.ml.service.ts`):
   - Tốc độ học nhỏ `lr = 0.012` (bước đi êm, không vọt qua đáy).
   - Cắt biên đạo hàm `clamp(gradDot, -2, 2)` (chống nhiễu khi học viên bấm bừa).
   - Phạt điều chuẩn L2 `l2 = 0.001` (chống học vẹt / overfitting).
   - Khóa dấu sư phạm (`right ∈ [0.35, 1.5]`, `wrong ∈ [-1.6, -0.55]`, `slowRatio ∈ [-0.8, -0.15]`, `difficulty ∈ [-0.6, -0.1]`).
3. **Kiểm chứng khách quan trên 20% người học độc lập** bằng 3 thước đo thực nghiệm:
   - **ROC-AUC** *(↑ cao hơn tốt)*: xác suất chấm điểm cao hơn cho câu thật sự làm đúng so với câu làm sai (`0.50` = tung đồng xu).
   - **Brier Score** *(↓ thấp hơn tốt)*: trung bình `(yTrue - yProb)²` — phạt rất nặng khi đoán sai nhưng tự tin cao.
   - **MAE** *(↓ thấp hơn tốt)*: độ lệch trung bình tuyệt đối `|yTrue - yProb|` giữa xác suất đoán và kết quả thật.

### 5.2. Quản trị & Nạp nóng RAM trong Admin
- **API quản trị**: `GET /api/admin/ml/status` · `POST /api/admin/ml/retrain` · `PUT /api/admin/ml/policy`
- **Giao diện**: `/admin/placement` → tab **`Mô hình AI (BKT & HLR)`** (`web/src/components/admin/AdminPlacementPanel.tsx`) — xem trọng số RAM, chỉnh ngưỡng `% rơi rớt (HLR)` & 3 mức yếu, bấm **Huấn luyện lại & Nạp nóng RAM** trong `< 500 ms`.
- **Script seed dữ liệu thô kiểm thử**: `npm run seed:ml` (`backend/scripts/seed-ml-attempts.ts`, nạp 5.400 lượt trả lời thô cho 60 tài khoản `demo_*` sẵn có, idempotent).

### 5.3. Kết quả đo thực tế trên MariaDB (`data_source: "real_db"`)
Đo trực tiếp qua `POST /api/admin/ml/retrain` trên **5.400 lượt trả lời / 60 học viên** trong MariaDB (tách **80% Train = 4.320 lượt / 48 học viên**, **20% Test = 1.080 lượt / 12 học viên độc lập**, thời gian chạy **469 ms**):

| Mô hình (trên 20% tập Test độc lập) | ROC-AUC *(↑)* | Brier Score *(↓)* | MAE *(↓)* |
| :--- | :-: | :-: | :-: |
| **Baseline** (đếm % đúng đơn thuần) | `0.6279` | `0.2596` | `0.4383` |
| **BKT** (truy vết làm chủ kỹ năng) | `0.6281` | `0.2536` | `0.4526` |
| **HLR** (dự báo chu kỳ bán rã trí nhớ) | **`0.7022`** | **`0.2255`** | **`0.4118`** |

---

## 6. Tài Liệu Tham Khảo Học Thuật (Dùng Cho Báo Cáo KLTN)

1. **BKT**: Corbett, A. T., & Anderson, J. R. (1994). *Knowledge tracing: Modeling the acquisition of procedural knowledge.* User Modeling and User-Adapted Interaction, 4(4), 253–278. https://doi.org/10.1007/BF01099821
2. **BKT Non-Degeneracy & Contextual Guess/Slip**: Baker, R. S. J. d., Corbett, A. T., & Aleven, V. (2008). *More Accurate Student Modeling through Contextual Estimation of Slip and Guess Probabilities in Bayesian Knowledge Tracing.* ITS 2008, Springer LNCS 5091, 406–415. https://doi.org/10.1007/978-3-540-69132-7_44
3. **HLR (Duolingo)**: Settles, B., & Meeder, B. (2016). *A Trainable Spaced Repetition Model for Language Learning.* Proceedings of the 54th Annual Meeting of the Association for Computational Linguistics (ACL 2016), Duolingo Research. https://aclanthology.org/P16-1174/ (mã nguồn tham khảo: https://github.com/duolingo/halflife-regression)
4. **NLP Error Taxonomy (ERRANT)**: Bryant, C., Felice, M., & Briscoe, T. (2017). *Automatic Annotation and Evaluation of Error Types for Grammatical Error Correction.* Proceedings of ACL 2017, University of Cambridge. https://aclanthology.org/P17-1074/
5. **Edit Distance**: Levenshtein, V. I. (1966). *Binary codes capable of correcting deletions, insertions, and reversals.* Soviet Physics Doklady, 10(8), 707–710. https://api.semanticscholar.org/CorpusID:60827152
6. **NLP Foundations**: Jurafsky, D., & Martin, J. H. (2025). *Speech and Language Processing* (3rd ed. draft), Stanford University. https://web.stanford.edu/~jurafsky/slp3/
7. **Chuẩn từ vựng theo CEFR**: Oxford University Press. *The Oxford 3000 and Oxford 5000 Word Lists (CEFR A1–C1).* https://www.oxfordlearnersdictionaries.com/wordlists/oxford3000-5000

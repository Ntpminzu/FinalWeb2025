# Spec: gợi ý khóa học thật khi đang gõ

Ngày 19/10/2026. Người dùng đã duyệt spec/plan và ra lệnh code riêng “bắt đầu”. Trạng thái: đã triển khai và kiểm thử local; bằng chứng ở [plan](course-search-suggestions-plan.md#7-kết-quả-triển-khai-và-kiểm-chứng). Đây là phần mở rộng sau [search v1](course-search-spec.md), không phải thay đổi engine hoặc nơi lưu dữ liệu.

Sau phần giao diện này, người dùng đã chốt nâng tìm gần đúng ở backend; dropdown kế thừa [quy tắc typo hiện tại](course-search-typo.md), gồm fuzzy prefix cuối và tối đa2 lượt tìm khi đủ điều kiện. Các bằng chứng ở plan gợi ý bên dưới thuộc thời điểm triển khai UI ban đầu.

## 1. Các yêu cầu đã xác nhận

- Gợi ý lấy những khóa học có thật trong hệ thống, không dùng lịch sử từ khóa của trình duyệt làm dữ liệu.
- Từ 2 ký tự, chờ khoảng 250 ms sau lần chỉnh sửa cuối và hiện tối đa 5 khóa phù hợp.
- Một dòng gồm ảnh nhỏ, tên và giá; bấm mở chi tiết khóa học. Có “Xem tất cả kết quả”.
- Áp dụng thanh điều hướng, ô tìm trang chủ và ô từ khóa trong trang danh sách.

Dữ liệu ứng dụng tiếp tục lưu ở Supabase, tìm chữ qua backend/Elasticsearch đã cấu hình; ảnh/giá/trạng thái công khai dùng DTO hiện tại từ PostgreSQL. Không seed/copy dữ liệu demo vào Supabase.

## 2. Baseline đã kiểm chứng từ source trước triển khai

Ba nơi hiện là input thường trong form riêng: [MainLayout.jsx](../client/src/layouts/MainLayout.jsx), [HomePage.jsx](../client/src/features/home/HomePage.jsx), [CourseListPage.jsx](../client/src/features/courses/CourseListPage.jsx). Navbar/home submit sang `/search?q=...`; list dùng `change('q', ...)`, giữ category/sort và xóa page. Form list được key bằng submitted q, không remount khi chỉ đổi category/sort; draft chưa submit hiện có thể được giữ lại.

API `GET /api/v1/courses` đã nhận `q, categoryId, sort, page, limit`. [course.dto.js](../backend/src/modules/courses/dto/course.dto.js) có ID/title/thumbnail/price/salePrice. [CourseCard.jsx](../client/src/features/courses/CourseCard.jsx) đã có `Price` dùng `salePrice ?? price` và ảnh fallback. [http.js](../client/src/lib/http.js) nhận `signal` và `auth:false`. [useResource.js](../client/src/lib/useResource.js) là hook resource theo path; chỉ đổi debounced path không đủ loại kết quả cũ ngay lúc gõ.

[style.css](../client/src/styles/style.css) có `.hero-brand { overflow:hidden }`, có thể cắt dropdown absolute; cần sửa có phạm vi, giữ bo góc phần nền trang chủ. MainLayout xử lý đóng menu theo pathname; component mới phải xử lý thêm query-only navigation và trạng thái menu mobile.

Đây là kết quả đọc source, chưa phải bằng chứng dropdown đã hoạt động.

## 3. Luồng và phạm vi tối thiểu

```text
Gõ vào một trong 3 ô
  -> điều kiện focus / >=2 ký tự / không composing
  -> debounce 250 ms
  -> api.request('/courses?...&page=1&limit=5', auth:false, signal)
  -> API search hiện có -> ES + PostgreSQL
  -> tối đa 5 khóa thật -> dropdown

Chọn dòng -> /courses/:id
Submit hoặc Xem tất cả -> form tìm kiếm hiện có
```

Dùng một `CourseSearchInput` thuộc feature courses, chỉ thay input và thêm popup. Giữ form, label, ID/name `q`, maxLength 200, nút tìm, handlers và cấu trúc trang hiện tại. Không tạo Page/Container, endpoint suggestions, cache/localStorage, store toàn cục, dependency UI/test mới hoặc đổi hook `useResource` dùng chung.

Chọn dùng lại API vì DTO đã đủ ảnh/tên/giá và backend đã kiểm tra visibility. Endpoint/index riêng chưa có số đo cho thấy cần thiết; thêm ngay sẽ mở rộng phạm vi học và vận hành. Effect cục bộ xử lý vòng đời gợi ý mà không thay hành vi của các màn hình đang dùng `useResource`. Không tự chọn dòng đầu để Enter tiếp tục tìm toàn bộ như người dùng đã quen.

Dropdown chỉ tìm các trường title/category theo semantics provider hiện tại. Không mở rộng sang substring mọi vị trí, AI, tìm giảng viên hay nội dung bài học. Provider postgres giữ FTS cũ; prefix/typo theo spec ES khi bật provider đó. Không thêm ô tìm mới trên route category vốn đang ẩn form.

## 4. Request và ngữ cảnh

| Nơi | Tham số gợi ý | Submit / Xem tất cả |
| --- | --- | --- |
| Navbar | q, relevance, page=1, limit=5; tìm toàn hệ thống | `/search?q=...` như hiện tại |
| Trang chủ | Như navbar | `/search?q=...` như hiện tại |
| Danh sách | q draft, categoryId và sort của lượt tìm sắp submit, page=1, limit=5 | Giữ category/sort hiện tại, thay q, xóa page |

Sort của gợi ý ở list là explicit `sort` trên URL nếu có, nếu không là `relevance` vì draft hợp lệ sẽ trở thành q của lượt tìm sắp submit. Đây là thứ tự dự kiến sau submit, không phải luôn bằng nhãn sort của danh sách đang hiển thị. Ví dụ `/courses` chưa có q/sort đang hiện “Mới nhất”; gõ React thì gợi ý theo relevance, submit cũng theo relevance. Nếu người dùng đã chọn “Giá tăng dần” thì cả gợi ý và full search giữ `price_asc`. Không tự ghi implicit sort hoặc limit=5 vào URL kết quả.

Ngưỡng 2 tính theo Unicode codepoint của chuỗi trim/NFC, vẫn giữ draft người dùng nhìn thấy; không tự sửa dấu hoặc chữ hoa trong ô. Chỉ khoảng trắng/ký hiệu không có chữ/số không gọi API. Xóa dưới ngưỡng hoặc focus ô rỗng không hiện danh sách mặc định. Đang nhập bằng IME thì không gọi API; bắt đầu lại 250 ms sau composition end.

Giới hạn 5 chỉ giảm response/render sau phân trang. Backend ES hiện vẫn lấy tập candidate đầy đủ tối đa 10.000 trước lọc SQL. Phần này không hứa giảm chi phí tìm kiếm xuống 5 document hoặc thay đổi giới hạn 422/503/text-index lag.

## 5. Trạng thái và chống kết quả cũ

Component dùng effect cục bộ với `api.request`, timer, `AbortController`, generation tăng đơn điệu và request context gồm q/category/sort. Không cần thêm custom hook.

- Mỗi lần sửa raw input, xóa, bắt đầu composition, đổi context hoặc đóng widget: vô hiệu hóa generation cũ và loại hit có thể chọn ngay; hủy timer/request trước khi đợi debounce mới.
- Hợp lệ sau 250 ms mới gọi API. Chỉ commit response khi generation/context vẫn hiện hành, signal chưa abort và widget còn đủ điều kiện mở. Việc q giống nhau không chứng minh response mới: `React → Python → React` vẫn phải đợi timer/request mới cho lần React cuối.
- Loading, zero-result và lỗi là ba trạng thái khác nhau. Zero-result chỉ xuất hiện sau response thành công rỗng. 422 hướng dẫn từ khóa cụ thể hơn; 503/network báo tạm không lấy được gợi ý. Không giữ các dòng cũ dưới trạng thái mới hoặc báo lỗi thành “không có khóa học”.
- Giữ submit full search hoạt động khi gợi ý loading/error/empty. Footer hiện khi popup cho query hợp lệ, kể cả trạng thái empty/error; không hiển thị total từ request cũ. Không retry vô hạn; sửa từ khóa/refocus tạo lượt mới, full search dùng luồng sẵn có.
- Escape, submit, rời widget, đóng menu mobile, điều hướng và unmount hủy/đóng. Escape hoặc điều hướng không được để response trễ mở lại popup; đợi edit/refocus mới.

**Phân biệt thay đổi URL:** tại list, thao tác chọn category/sort đổi trong cùng pathname và submitted q không đổi thì giữ draft, vô hiệu hóa request cũ và tải gợi ý theo context mới sau 250 ms nếu còn focus. Back/forward luôn ưu tiên đóng popup, kể cả chỉ đổi category/sort và giữ nguyên q; không suy ra loại điều hướng chỉ từ diff tham số. Submit q/chuyển trang hoặc điều hướng khác cũng đóng; submitted q thay đổi được đồng bộ qua form key hiện tại. Không remount cả form theo toàn bộ URL chỉ để đóng popup. Navbar/home không kế thừa bộ lọc của trang đang đứng.

MainLayout phải báo đúng visibility thực tế cho input navbar: menu mobile đóng thì cancel/hide dù control còn mounted; desktop vẫn hoạt động khi state `menu=false`. Không dựa vào pathname-only effect hoặc state menu đơn lẻ cho cả desktop.

## 6. Hiển thị, chọn và bàn phím

- Mỗi dòng: ảnh trang trí `alt=""`, tên render text React, `Price` hiện tại gồm sale price bằng 0; ảnh thiếu/lỗi dùng fallback có chặn vòng onError. Không dùng HTML từ query hoặc title.
- Manual-selection combobox, mặc định không chọn dòng đầu. Mỗi instance có ID riêng vì navbar và hero/list cùng tồn tại. ARIA tham chiếu node đang mounted; chỉ course options nằm trong listbox, không lồng link/button trong option. Trạng thái loading/empty/error nằm ngoài options, có thông báo polite phù hợp.
- ArrowDown/Up mới chủ động chọn dòng; giữ DOM focus ở input, cập nhật active descendant/selected và cuộn trong popup để thấy dòng đang chọn. Reset active khi query/context/result thay đổi.
- Enter **trên input** với một dòng hiện hành đã được chọn mở `/courses/:id` và ngăn submit form. Không có dòng chủ động chọn thì Enter vẫn chạy form cũ. Enter đang composition không điều hướng/submit; phải giữ được thao tác nhập IME.
- Nút tìm hiện tại và “Xem tất cả kết quả” luôn full search, kể cả có active row. Footer là `button type=submit` trong form hiện có, ở ngoài listbox nhưng trong vùng focus của widget; không thêm form lồng. Component cần nghe submit của form để đóng/cancel cả khi URL q không đổi, nhưng không được ngăn submit bình thường hoặc xóa draft.
- Escape đóng và giữ chữ. Tab đi tự nhiên, không tự nhận option hoặc giữ focus; footer có thể tới bằng bàn phím, options không thêm các Tab stop riêng.
- Blur/pointer phải cho click/tap hoàn tất trước khi loại target. `relatedTarget` có thể null trên mobile; không coi check contains đơn thuần là đủ. Không dùng timeout blur tùy tiện, không preventDefault toàn bộ touch pointerdown làm mất cuộn. Chọn chiến lược cụ thể bằng kiểm thử click/tap/scroll.
- Bounded width/max-height và z-index theo bố cục navbar/hero/list; không tràn viewport 390 px. Sửa clipping hero có phạm vi và giữ bo góc pseudo-element; chưa cần portal hay dependency mới.

Nguồn đối chiếu: [W3C combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/), [W3C listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/), [React input](https://react.dev/reference/react-dom/components/input). `autoComplete="off"` là yêu cầu best-effort để giảm popup lịch sử cạnh tranh, không cam kết điều khiển mọi browser/password manager.

Dữ liệu phản ánh snapshot API lúc nhận, không có live subscription: khóa vừa bị ẩn sau khi đã render có thể dẫn tới trang chi tiết báo không còn tồn tại. Backend tiếp tục kiểm tra quyền hiển thị; frontend không tự truy cập Supabase hay ES.

## 7. Tiêu chí nghiệm thu

| Mã | Hành vi phải chứng minh |
| --- | --- |
| SG01 | 0–1 ký tự/whitespace/composition không gọi gợi ý; 2 ký tự hợp lệ chờ 250 ms, tối đa 5 dòng; không tự điều hướng khi đang gõ |
| SG02 | Cả navbar/home/list có ảnh, tên, giá đúng DTO; miễn phí 0 đúng; ảnh lỗi fallback không lặp |
| SG03 | Response A trả sau B, clear dưới2, A→B→A, Escape, route change và unmount không cho hit cũ xuất hiện hoặc điều hướng được |
| SG04 | Click/tap và Arrow+Enter mở đúng detail; Enter chưa chọn dòng vẫn full search; submit button/footer luôn full search dù active row khác |
| SG05 | IME composition không gửi query trung gian, Enter xác nhận IME không submit; composition end bắt đầu debounce mới; giữ text đúng |
| SG06 | Escape giữ text, Tab tới footer/đi tiếp bình thường, focus không bị trap; ARIA IDs unique, active descendant chỉ node đang mounted |
| SG07 | List giữ category/explicit sort, không có explicit sort thì gợi ý theo relevance của draft; từ `/courses` chưa có q/sort, gợi ý và full search đều relevance; reset page khi submit, context đổi giữ draft, không đưa limit=5/page=1 gợi ý vào URL full search |
| SG08 | Query-only navigation/back-forward đóng, gồm POP chỉ đổi category/sort; thao tác chọn category/sort ở list xử lý refresh như mục5; đóng menu mobile cancel/hide, desktop vẫn hoạt động |
| SG09 | Loading/zero/error riêng; 422/503/network không giả zero hay giữ hit cũ; footer/full submit vẫn dùng được |
| SG10 | Dropdown không bị hero/header cắt, không tràn 390 px, active row scroll trong popup; touch tap/scroll không bị hỏng |
| SG11 | API không trả khóa ẩn/xóa; DTO giá lấy DB hiện tại; không lưu/copy dữ liệu thật vào localStorage hoặc thay đổi backend/index |
| SG12 | Default provider tests vẫn qua; ES browser opt-in chứng minh prefix/typo/không dấu với khóa thật trong fixture, không chỉ response mock |

## 8. Cổng duyệt

Hai agent đã phản biện hai vòng; không cần vòng ba. Agent thứ ba đã review độc lập và recheck bản sửa: finding bắt buộc về implicit sort đã xử lý bằng sort dự kiến sau submit; làm rõ thêm ưu tiên POP/back-forward, chặn parent navigation khi IME composing và trách nhiệm test Enter trong default suite. Không còn blocker hoặc lựa chọn sản phẩm đang bỏ ngỏ ở mức spec/plan.

Người dùng đã duyệt các chi tiết này, sau đó ra lệnh triển khai riêng. Review ở giai đoạn lập spec dựa trên source; bằng chứng build/test/runtime sau triển khai được ghi riêng ở cuối plan, không coi review tài liệu là bằng chứng runtime.

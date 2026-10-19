# Spec đề xuất: tìm khóa học bằng Elasticsearch

Lập ngày 17/10/2026; người dùng đã duyệt spec/plan và ra lệnh triển khai riêng ngày 19/10/2026. Trạng thái: đã triển khai local và kiểm thử; bằng chứng ở cuối [course-search-plan.md](course-search-plan.md).

Tài liệu này giữ baseline search v1 gửi form/Enter. Phần mở rộng dropdown được duyệt và triển khai riêng: [spec gợi ý](course-search-suggestions-spec.md), [plan gợi ý](course-search-suggestions-plan.md); không thay engine/backend của v1.

Các giới hạn typo5 ký tự, không fuzzy-prefix và một lượt ES bên dưới là lịch sử v1. Quy tắc hiện tại được người dùng chốt/triển khai sau đó ở [course-search-typo.md](course-search-typo.md): từ3 cho1 edit, từ8 fallback2 edits sau SQL zero, fuzzy prefix cuối và relevance theo nhóm cố định; mappingv2.

## 1. Yêu cầu đã xác nhận và ý kiến đề xuất

Người dùng muốn học và đưa search engine vào FinalWeb2025; cần được tư vấn phương án. Phiên bản đầu tìm có/không dấu, chịu lỗi gõ nhẹ, khớp tiền tố như `React` → `ReactJS`, gửi form/Enter để xem kết quả. Chạy local bằng Docker trước, có hướng triển khai online sau. Số khóa học và lượng truy cập chưa rõ.

**Recommended: Elasticsearch cho mục tiêu học này.** Người học sẽ làm việc với analyzer, mapping, Query DSL, relevance, bulk indexing và index alias. Đây là lựa chọn theo mục tiêu học, chưa phải kết luận PostgreSQL đang chậm hoặc hệ thống cần Elasticsearch vì tải lớn.

| Phương án | Phù hợp khi | Đánh đổi trong bài toán này |
| --- | --- | --- |
| Elasticsearch — đề xuất | Muốn học một engine với mapping/analyzer/query và vòng đời index | Thêm tiến trình Docker, tài nguyên, đồng bộ và kiểm thử engine thật |
| Meilisearch | Ưu tiên nhanh có trải nghiệm typo/prefix với cấu hình mặc định | Là lựa chọn khác đáng cân nhắc, nhưng không học được chính stack Elasticsearch |
| PostgreSQL nâng cấp FTS/trigram | Ưu tiên ít thành phần vận hành, tiếp tục tận dụng DB | Không đạt mục tiêu tích hợp engine riêng theo cùng cách |

Meilisearch có typo tolerance cấu hình được; PostgreSQL có `pg_trgm` hỗ trợ tìm tương tự. Đây là khả năng của công cụ, không phải benchmark so sánh trên dự án. Nguồn: [Meilisearch specifications](https://specs.meilisearch.dev/specifications/text/0117-typo-tolerance-setting-api.html), [PostgreSQL pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html).

## 2. Hiện trạng đã đọc từ source trước triển khai

- [course.service.js](../backend/src/modules/courses/services/course.service.js): `listCoursesForApi()` dùng FTS khi có `q`; query rỗng dùng listing PostgreSQL. `searchCourses()` là luồng public Handlebars còn tồn tại.
- [course.repository.js](../backend/src/modules/courses/repositories/course.repository.js): FTS cấu hình `simple`, tìm trên title + category, loại `is_disabled=true`. Không có điều kiện bắt buộc `Status=true`; trường này thể hiện hoàn thành, không tự đổi thành điều kiện xuất bản.
- Query có từ khóa hiện xếp giá theo `price`; listing rỗng dùng `COALESCE(sale_price, price)`. Một số sort FTS thiếu tie-breaker.
- [course.schema.js](../backend/src/modules/courses/schemas/course.schema.js): API trim/cắt `q` ở 200 ký tự, có `categoryId`, sáu sort, page mặc định 1, limit mặc định 12 và tối đa 50. Legacy search dùng 8 mục/trang và `default`, `rating_desc`, `price_asc`.
- [CourseListPage.jsx](../client/src/features/courses/CourseListPage.jsx): tìm bằng form, trạng thái nằm trong URL; đổi q/category/sort reset page. [http.js](../client/src/lib/http.js) gọi `/api/v1`; [Feedback.jsx](../client/src/components/Feedback.jsx) đã có trạng thái lỗi và nút thử lại.
- Tạo/sửa/xóa khóa nằm ở instructor service; admin có ẩn/xóa và đổi tên danh mục. Rating được cập nhật bởi trigger trong [001_initial_schema.js](../backend/database/migrations/001_initial_schema.js); xem chi tiết tăng `view_count`. Chỉ theo `courses.updated_at` sẽ bỏ sót một số thay đổi.
- Khi `SERVE_CLIENT=true`, SPA được phục vụ trước router Handlebars trong [app.js](../backend/src/app.js). Vì vậy cần giữ tương thích API/SPA và wrapper legacy có từ khóa, không làm lại giao diện legacy.

Các kết luận baseline trên là kết quả đọc source trước triển khai, không phải benchmark. Bằng chứng engine thật của bản triển khai ghi ở cuối plan.

## 3. Phạm vi

Áp dụng cho khách hoặc người dùng đã đăng nhập tìm khóa học công khai qua trang chủ, thanh tìm kiếm và trang danh sách. Giữ URL/DTO/phân trang hiện có. Wrapper Handlebars có từ khóa dùng cùng logic tìm; giữ page size và cách ánh xạ sort legacy.

Không thêm dropdown khi đang gõ, tìm theo ý nghĩa/AI, RAG/chatbot, tìm trong nội dung bài giảng/video, search quản trị/giảng viên, đề xuất cá nhân hóa hoặc đổi thiết kế UI. Không triển khai online, chạy migration live hay thay hạ tầng hiện tại trong công việc lập spec này.

## 4. Kiến trúc v1 để học local

```text
React / legacy controller
  -> course.service
  -> course-search.repository (Elasticsearch: toàn bộ ID + điểm khớp)
  -> CourseRepository (PostgreSQL: lọc hiện tại + sort + count + page + dữ liệu thẻ)
  -> DTO / response hiện có

Backend bootstrap (chỉ khi bật Elasticsearch)
  -> course-search-index.service
  -> CourseRepository đọc projection PostgreSQL
  -> course-search.repository dựng generation mới và chuyển alias
```

Controller không gọi repository; service không chạy SQL hoặc phụ thuộc Express. Elasticsearch là bản sao phục vụ tìm chữ, dựng lại được; PostgreSQL vẫn là nguồn dữ liệu gốc.

- Cấu hình backend `COURSE_SEARCH_PROVIDER=postgres|elasticsearch`; mặc định `postgres` để deployment và bộ test hiện tại không bất ngờ cần ES. Chọn provider lúc khởi động, không tự đổi theo từng lỗi request.
- Chỉ backend truy cập ES. Compose local bind cổng vào loopback, volume giữ index; cấu hình URL/credential ở backend, không đưa vào Vite/client. Học v1 cần một ES node; Kibana không bắt buộc.
- Projection chỉ gồm ID, title và tên category (null thành chuỗi rỗng), cùng trường text kết hợp/subfield phục vụ matching. Index tất cả khóa còn tồn tại, kể cả disabled. Không index giá/rating/views, tài khoản riêng tư, bài giảng hoặc video.
- Quyền hiển thị luôn kiểm tra ở PostgreSQL; ID của khóa disabled có thể là ứng viên nội bộ nhưng không được trả ra API/HTML hoặc tính vào total sau lọc.
- Chỉ hỗ trợ một backend/index publisher cho một cặp database + alias trong bản local này. Không mở thêm CLI publisher chạy song song.

## 5. Quy tắc tìm chữ và xếp hạng

1. API giữ trim/giới hạn 200 ký tự và validation sort/category/limit hiện có. Q rỗng hoặc toàn khoảng trắng tiếp tục listing PostgreSQL. Legacy q rỗng giữ hành vi cũ.
2. Trong chế độ ES, query chỉ dấu câu, không có token chữ/số, trả kết quả rỗng, total 0; không biến thành `match_all`, không cần gọi ES. Vẫn kiểm tra query parameters trước khi short-circuit.
3. Chuẩn hóa Unicode nhất quán ở dữ liệu index và query; lowercase, bỏ dấu, kiểm thử riêng `đ/Đ` → `d`, ký tự ghép/tách. Dùng analyzer không tạo stacked original/folded tokens trên trường fuzzy. Không khẳng định có phân tích ngữ nghĩa/tách từ chuyên biệt tiếng Việt.
4. Phạm vi text giữ title + category. Nhiều từ phải cùng được đáp ứng qua trường kết hợp; không trả một khóa chỉ khớp một từ vì OR quá rộng. Điều kiện matching chung quyết định candidate; title boost chỉ xếp hạng các candidate đã qua điều kiện đó, không được tự mở rộng kết quả. Query builder giữ thứ tự ưu tiên được chứng minh bằng fixture relevance, không hứa mọi điểm BM25 luôn tạo thứ tự tuyệt đối.
5. Nhánh exact/prefix cho `React` → `ReactJS`; trong query nhiều từ, chỉ token cuối được khớp prefix, các token trước phải khớp toàn từ. Nhánh fuzzy riêng cho typo toàn từ, tối đa một edit, có transposition, chỉ token từ 5 ký tự. Ví dụ `pyhton` → `Python`, `Javascrpit` → `JavaScript`. Giới hạn fuzzy expansions; token ngắn vẫn có thể khớp exact/prefix nhưng không được fuzzy. Không cam kết một query phối hợp cả typo và token prefix đang gõ dở; kiểm thử hai khả năng riêng ở v1.
6. Không cam kết typo trên chính tiền tố chưa đầy đủ, ví dụ `Recat` → `ReactJS`. Không thêm fuzzy edge-ngram ở v1. `match_bool_prefix` không áp fuzziness cho token prefix cuối; phải có nhánh fuzzy toàn từ riêng. Nguồn: [Elastic bool prefix](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-match-bool-prefix-query), [Elastic match](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-match-query), [ASCII folding](https://www.elastic.co/docs/reference/text-analysis/analysis-asciifolding-tokenfilter).

Không đưa nguyên q vào `query_string` hoặc SQL. Query builder dùng DSL cố định; mọi SQL dùng bindings.

## 6. Candidate, lọc, sort và phân trang

ES trả đủ candidate ID/score trong một search request, `track_total_hits=true`, size tối đa 10.000, thứ tự score giảm rồi ID giảm. Không prefilter category/disabled trong ES bằng bản sao có thể cũ. Không nhận timeout, partial shard result hoặc danh sách bị cắt như một kết quả thành công.

Nếu tổng candidate vượt 10.000, trả `422 SEARCH_QUERY_TOO_BROAD`: yêu cầu nhập từ khóa cụ thể hơn. Giới hạn tính trước bước lọc category/trạng thái ở PostgreSQL, kể cả candidate disabled. Chọn category hẹp không nhất thiết khắc phục lỗi này. Không âm thầm cắt ID, tăng result window hay fallback.

Với tập candidate đầy đủ, PostgreSQL lọc `is_disabled=false`, category hiện tại, join dữ liệu thẻ, rồi mới count/sort/page trong **một SQL statement có cùng snapshot**. Count vẫn trả đúng khi page ngoài phạm vi không có row. Không lấy một trang ES rồi hydrate và bỏ các dòng cũ sau đó.

| Sort | Thứ tự đề xuất khi q có từ khóa |
| --- | --- |
| relevance | Điểm ES giảm, ID giảm |
| newest | ID giảm, giữ ý nghĩa hiện tại |
| popular | view_count giảm, ID giảm |
| rating_desc | rating_avg giảm, rating_count giảm, ID giảm |
| price_asc / price_desc | `COALESCE(sale_price, price)` theo chiều chọn, ID giảm |

`salePrice=0` phải được giữ là miễn phí, không fallback sang giá gốc. Thống nhất sort giá tìm kiếm với giá đang hiển thị là **thay đổi hành vi được đề xuất để duyệt trong nhánh Elasticsearch**; provider postgres giữ FTS hiện có trong phạm vi v1 này. Q rỗng giữ logic listing hiện tại, kể cả relevance rỗng dùng thứ tự newest hiện có.

`total` chính xác với tập candidate từ text index đã truy vấn và dữ liệu DB ở snapshot của request. Nó không hứa recall theo title/category vừa sửa nhưng chưa sync. Hai trang được tải ở hai thời điểm khác nhau có thể thay đổi khi dữ liệu thay đổi; tie-breaker chỉ bảo đảm ổn định trên dữ liệu không đổi.

Thiết kế này chuyển O(số candidate) từ ES sang PostgreSQL mỗi lần tìm, tối đa 10.000. Giới hạn là ranh giới v1, không phải bằng chứng chịu tải 10.000 khóa hoặc một cam kết latency. Phải benchmark trước khi nâng quy mô; không chỉ tăng cap.

## 7. Đồng bộ và phục hồi

- Indexer chạy trong chính process backend khi bật ES, bắt đầu sau bootstrap. Demo/test dùng PGlite phải khởi tạo seed rồi chạy indexer cùng process API; process khác không chia sẻ được DB in-memory đó.
- Khởi động luôn dựng/kiểm tra generation mới từ một SELECT projection PostgreSQL có snapshot nhất quán. Có alias sẵn thì vẫn cho tìm bằng alias cũ trong lúc rebuild; chưa có alias thì q meaningful trả 503, không chặn HTTP server và các route không phụ thuộc search.
- Sau mỗi lần hoàn tất, chờ 15 giây rồi đọc projection có thứ tự ID và xác minh read alias còn trỏ đúng generation/mapping sẵn sàng. Fingerprint gồm ID/title/category và version mapping/analyzer. Chỉ bỏ qua build khi fingerprint không đổi và alias còn hợp lệ; alias bị mất/sai phải được phục hồi dù dữ liệu DB không đổi. Polling không chồng nhau; khởi tạo indexer lặp trong cùng process phải được chặn.
- Nếu đổi: tạo index version mới; bulk theo batch; kiểm tra mọi item lỗi; refresh; kiểm tra document count và mapping; chuyển read alias bằng một thao tác alias atomic. Chỉ ghi nhận fingerprint sau khi publish thành công. Không cập nhật dần index đang phục vụ.
- Rebuild lỗi giữ alias cũ, log lỗi và retry ở chu kỳ sau. Query có thể tiếp tục dùng text index cũ nếu alias đó đọc được; khi ES không đọc được alias thì 503. Không hứa text mới sau đúng 15 giây: độ trễ gồm thời gian chờ + build + lỗi/retry, có thể kéo dài khi indexer hỏng.
- Thay đổi trong lúc build sẽ vào lần đọc tiếp theo. Khóa mới hoặc tên/category mới có thể chưa được tìm; khóa đã ẩn/xóa commit trước snapshot PostgreSQL của request sẽ không xuất hiện, dù ES cũ. Khóa đã được index có thể được bật lại và tìm thấy ngay theo text cũ đang index.
- Rebuild thủ công v1 bằng restart backend (đi cùng startup rebuild), không tạo thêm endpoint/CLI publisher. Dừng process cần dừng timer, hủy/đợi tác vụ đang chạy và đóng ES client.
- Cleanup chỉ nhắm namespace index riêng; giữ generation đang được alias trỏ tới và tối đa một generation trước. Dọn generation tạm/bị bỏ dở khi có thể; lỗi cleanup phải được báo và retry, không biến publish thành mất index đang phục vụ.

Không cần migration DB, outbox, Redis, Kafka hoặc hook vào mọi mutation cho v1 này. Giá/rating/viewCount đọc từ DB hiện tại nên không phải đồng bộ vào ES. Nếu sau này cần nhiều instance hoặc freshness chặt, phải thiết kế lại cơ chế publisher/delivery trước khi deploy.

Nguồn: [Bulk API: lỗi theo từng item](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk), [refresh](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/refresh-parameter), [alias](https://www.elastic.co/docs/manage-data/data-store/aliases).

## 8. API, lỗi và giao diện

Giữ `GET /api/v1/courses?q=&categoryId=&sort=&page=&limit=` và response `{data, pagination:{page,limit,total,totalPages}}`, dùng course DTO hiện có. Không tạo endpoint search trùng chức năng. Legacy `default` ánh xạ relevance trong core search khi q có từ khóa.

| Điều kiện trong chế độ ES | Kết quả |
| --- | --- |
| Meaningful q, alias/engine không dùng được, timeout hoặc search partial | 503, `SEARCH_UNAVAILABLE`, thông báo thử lại |
| Quá 10.000 candidate | 422, `SEARCH_QUERY_TOO_BROAD`, thông báo nhập từ khóa cụ thể hơn |
| Không khớp hoặc chỉ dấu câu | 200, data rỗng, total 0 |
| Category/sort không hợp lệ | Giữ validation/API error hiện có |
| Q rỗng | Listing PostgreSQL, không cần ES |

Lỗi API JSON giữ envelope `{error:{code,message,status}}`; legacy Handlebars dùng HTTP status và HTML/text error handling hiện tại, không bắt buộc đổi thành JSON. Không đưa stack, credential hay ES response thô ra client. Reuse `AppError` và UI lỗi/thử lại hiện có. Form/URL/phân trang không đổi, không thêm request theo từng phím. Provider PostgreSQL giữ FTS cũ, đây là chế độ cấu hình rõ ràng; không phải fallback ngầm trong chế độ ES.

## 9. Tiêu chí nghiệm thu

| Mã | Kết quả quan sát được |
| --- | --- |
| AC01 | `lap trinh` tìm fixture `Lập trình`; uppercase, Unicode ghép/tách và `do hoa`/`Đồ họa` được kiểm thử qua ES thật |
| AC02 | `React` tìm `ReactJS`; `pyhton` tìm `Python`; token ngắn không fuzzy; không hứa `Recat` tìm `ReactJS` |
| AC03 | Fixture xếp title exact cao hơn kết quả category-only/fuzzy đã định; query nhiều từ khớp qua title/category, không trả khóa thiếu một từ; `co ban rea` khớp `ReactJS từ cơ bản` qua prefix cuối, không cam kết `React co ban` khớp cùng fixture |
| AC04 | Dấu câu-only trả rỗng ngay cả khi ES down; q whitespace vẫn browse; invalid params vẫn bị kiểm tra |
| AC05 | 30 candidate, DB vừa ẩn/xóa 5 ở đầu: total 25, trang đầu đủ 12 nếu còn đủ; page vượt cuối rỗng nhưng total vẫn 25 |
| AC06 | DB đổi category/giá/rating/views trước query SQL, chưa sync ES: filter và sort dùng số liệu hiện tại; sale_price=0 đúng; tie-breaker không lặp trang trên fixture không đổi |
| AC07 | Khóa `Status=false,is_disabled=false` giữ chính sách hiển thị; khóa đã index được bật lại có thể tìm ngay; khóa mới đợi sweep thành công |
| AC08 | Đúng 10.000 candidate không bị cắt; 10.001 báo 422; category hẹp không làm che giấu cap toàn cục; không có partial success |
| AC09 | Sau sweep publish thành công: tạo/sửa title/đổi tên category/xóa cập nhật kết quả theo generation mới; đổi giữa build hội tụ ở sweep tiếp theo |
| AC10 | Bulk item lỗi, refresh lỗi, alias swap lỗi hoặc process restart không public index xây dở; retry phục hồi; cleanup giữ index đang phục vụ |
| AC11 | ES down/missing alias/timeout/shard partial trả 503; UI cho thử lại; listing không q và detail vẫn hoạt động; alias cũ sẵn dùng được trong lúc rebuild |
| AC12 | Tìm từ navbar/home/list bằng Enter giữ URL, filter/sort reset page; DTO và API/legacy page size tương thích |
| AC13 | Root test/build/E2E ở provider mặc định vẫn chạy; bộ ES integration và ES browser flow riêng chứng minh engine thật, không chỉ fake adapter |
| AC14 | Alias mất/sai khi fingerprint DB không đổi: request 503 lúc alias chưa dùng được, sweep sau tự phục hồi không cần restart; không bỏ qua vô hạn vì cache bằng nhau |

## 10. Các quyết định đã được người dùng duyệt

Người dùng đã duyệt: chọn Elasticsearch; hybrid candidate + PostgreSQL; index all-course backend-only; cap 10.000 trước category; prefix chỉ token cuối và typo toàn từ riêng; text eventual consistency với polling 15 giây; lỗi 503 thay vì FTS fallback; sort giá theo giá thực trả trong nhánh ES. Đây là bản học local với một process, không phải thiết kế production nhiều instance.

Người dùng đã ra lệnh triển khai riêng. Các kết quả runtime được ghi ở cuối plan; chưa có sizing production, load test concurrency hoặc ngân sách hosting.

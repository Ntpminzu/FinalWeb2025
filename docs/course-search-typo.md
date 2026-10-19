# Tìm gần đúng khóa học — bản mở rộng

Ngày 19/10/2026. Người dùng đã chốt năm quy tắc và ra lệnh triển khai. Bản này thay các giới hạn typo của search v1 trong [spec gốc](course-search-spec.md), áp dụng đồng thời cho gợi ý và full search khi provider là Elasticsearch. API/DTO, dữ liệu Supabase và provider PostgreSQL không đổi.

## Quy tắc đã triển khai

Độ dài tính theo Unicode codepoint sau lowercase/bỏ dấu/chuẩn hóa đ. Query nhiều từ vẫn phải khớp đủ mọi từ qua title/category; chỉ từ cuối được dùng tiền tố, các từ trước phải khớp toàn từ với mức lỗi cho phép.

| Độ dài từ người dùng gõ | Lượt đầu | Lượt mở rộng |
| --- | --- | --- |
| 1–2 | Đúng hoặc tiền tố cuối, không fuzzy | Không fuzzy |
| 3–7 | Tối đa1 edit, gồm đảo hai ký tự liền nhau | Vẫn tối đa1 |
| Từ8 | Tối đa1 edit | Tối đa2, chỉ khi lượt đầu không có kết quả sau lọc SQL |

Ví dụ đã kiểm thử: `pyhton → Python`, `javascrip → JavaScript`, `lap trih → Lập trình`, `recat → ReactJS`; `javxscropt → JavaScript` cần lượt hai. Gợi ý vẫn bắt đầu từ2 ký tự và tối đa5 dòng; API/full form vẫn nhận q1 ký tự như trước.

`courseSearchQuery()` dùng `dis_max` với `constant_score` để bảo đảm thứ tự các nhóm khi sort relevance/default: khớp toàn từ trong title(7), toàn từ trong title/category(6), tiền tố trong title(5), tiền tố trong title/category(4), fuzzy(1). “Khớp đúng” ở đây là khớp các từ truy vấn, không yêu cầu toàn bộ tên khóa học bằng q. Trong cùng nhóm dùng ID giảm dần. Cách này thay BM25/phrase boost v1 bằng thứ tự nhóm cố định. Sort giá/newest/popular/rating vẫn lấy dữ liệu PostgreSQL hiện tại như trước.

## Luồng fallback và giới hạn

`listCoursesForApi()` và wrapper legacy `searchCourses()` cùng dùng `findSearchPage()`:

1. Lấy tập ES đầy đủ bằng tối đa1 edit/từ; kiểm tra cap/timeout/partial như trước.
2. SQL lọc public/danh mục, tính tổng và trang cùng snapshot.
3. Chỉ khi **totalCourses=0** và có từ dài từ8 mới gọi thêm một lượt ES với2 edits cho các từ đủ dài; SQL tiếp tục lọc/sort/count/page.
4. Trả kết quả lượt này, không gọi lượt thứ ba. Một trang vượt phạm vi nhưng total>0 không kích hoạt fallback. Lỗi503/422 không phải lý do mở rộng truy vấn và được trả nguyên trạng.

Mỗi lượt giữ cap10.000 candidate trước lọc SQL; q rỗng/punctuation và lỗi engine giữ contract cũ. Một request HTTP có thể cần tối đa hai lượt ES/SQL tuần tự; không hứa latency của lượt fallback bằng lượt thường. Text vẫn có độ trễ index; giá/trạng thái vẫn do DB quyết định. Không thêm AI, synonym hoặc tìm substring tùy vị trí.

## Thay đổi chỉ mục và file

`course-search.schema.js` nâng mapping version2, thêm `search_text.prefix` được index bằng edge-ngram từ3–200 ký tự, giữ original, search analyzer dùng normalizer/course_text cũ. Nhánh fuzzy dùng trường này riêng cho token cuối; `match_bool_prefix` vẫn dùng cho tiền tố đúng. Dữ liệu projection vẫn chỉ ID/title/category, không index giá hoặc trạng thái public. Giới hạn200 tương ứng q tối đa200 hiện có.

Indexer hiện tại tự dựng generation mới từ PostgreSQL khi backend khởi động/version đổi và hoán đổi alias sau validate. Mapping v1 bị xem là chưa sẵn sàng cho query v2: search có thể503 ngắn lúc nâng version; browse q rỗng tiếp tục hoạt động. Đây là rebuild chỉ mục local, không phải migration hay ghi dữ liệu Supabase. Trường n-gram làm tăng kích thước index; sizing online cần đo riêng.

| File | Trách nhiệm |
| --- | --- |
| `backend/src/modules/courses/schemas/course-search.schema.js` | Analyzer/mappingv2, ngưỡng edits, fuzzy prefix, thứ tự relevance cố định |
| `backend/src/modules/courses/repositories/course-search.repository.js` | Tham số relaxed cho một lượt ES; giữ guards/cap/ID-score contract |
| `backend/src/modules/courses/services/course.service.js` | Fallback sau tổng SQL bằng0, dùng chung API/legacy |
| `backend/tests/search/course-search.integration.test.js` | ES thật: ngưỡng2/3/7/8, typo/prefix, thứ tự, fallback, AND, cap và lifecycle |
| `backend/tests/api/course-search.test.js` | FakeES+PG thật: lọc trước fallback, page99, sort, legacy, hai lượt tối đa, 422/503 |
| `backend/scripts/demo-server.js`, `client/tests/e2e/search.spec.js` | Fixture JavaScript chỉ trong DB disposable/provider ES; browser chứng minh năm ví dụ ở gợi ý/full search và sort giá |

Nguồn đối chiếu: [Elastic fuzzy](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-fuzzy-query), [edge-ngram](https://www.elastic.co/docs/reference/text-analysis/analysis-edgengram-tokenfilter), [constant_score](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-constant-score-query). `max_expansions=25` tiếp tục giới hạn biến thể; fuzzy không phải cam kết đoán đúng mọi lỗi chính tả.

## Bằng chứng kiểm chứng

- Root `npm test` qua65 tests:18 backend unit,40 API/integration,7 client HTTP; focused API3 tests chạy lại sau bổ sung các ca zero/422/503 cũng qua.
- Root `npm run build` qua.
- Root `npm run test:search` qua4 tests với ES thật và PostgreSQL disposable, gồm10.000/10.001 candidate; fixture10k build899ms/query113ms là một lần đo local, không phải SLA.
- Root `npm run test:e2e:search` qua3 flows với ES thật: năm ví dụ lỗi, cả gợi ý/full search, detail/URL, category/sort và retry.
- Live read-only API trên backend4000 trả200 cho năm ví dụ; `recat` trả2 khóa React/ReactJS, `pyhton` trả1 Python, `javascrip` và `javxscropt` trả1 JavaScript, `lap trih` trả16 khóa. Alias local đang dùng mappingv2. Không dùng dữ liệu live làm fixture hoặc seed thêm khóa thật.
- Root `npm run test:e2e` qua19 flows mặc định, gồm9 ca gợi ý và10 regression. `git diff --check` qua. Graphify refresh thành công sau code/checks:1326 nodes,3254 edges,81 communities; không chạy LLM relabel. Các giới hạn AST extension/symbol của CLI vẫn áp dụng.

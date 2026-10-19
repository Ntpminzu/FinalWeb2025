# Plan đề xuất: Elasticsearch cho tìm khóa học

Lập ngày 17/10/2026, triển khai ngày 19/10/2026 theo lệnh riêng của người dùng. Áp dụng [course-search-spec.md](course-search-spec.md). Phần dưới giữ cấu trúc kế hoạch đã duyệt; tiến độ và bằng chứng thực tế ghi ở cuối. Không có migration live.

Phần gợi ý khi gõ được duyệt/triển khai sau baseline này; theo dõi riêng ở [course-search-suggestions-plan.md](course-search-suggestions-plan.md).

Mở rộng typo từ3 ký tự/fuzzy prefix/fallback2 edits và mappingv2 được triển khai sau các kết quả baseline bên dưới: [quy tắc, file và kiểm chứng hiện tại](course-search-typo.md).

## 1. Bước chuẩn bị sau khi được ra lệnh triển khai

1. Kiểm tra worktree, đọc lại Graphify theo symbols courses/search và xác minh source liên quan; giữ nguyên các thay đổi workflow đang có.
2. Chốt một bản Elasticsearch được hỗ trợ và `@elastic/elasticsearch` tương thích cùng major; pin Docker image version/package lock, không dùng tag `latest`. Node local hiện đọc được là `v22.21.0`; đối chiếu yêu cầu runtime và phiên bản deploy trước khi chọn dependency.
3. Xác nhận Docker Desktop và tài nguyên có thể dùng trên máy. Đặt resource limit có căn cứ từ smoke test, không hứa cấu hình RAM tối thiểu khi chưa chạy. Chỉ dùng API search tiêu chuẩn, không cần ML/Kibana cho v1.
4. Tạo namespace/alias riêng cho local và riêng cho từng test run; không tái sử dụng index production hoặc credential live.

Nguồn: [Elastic JavaScript compatibility](https://www.elastic.co/docs/reference/elasticsearch/clients/javascript/installation), [client breaking changes](https://www.elastic.co/docs/release-notes/elasticsearch/clients/javascript/breaking-changes), [single-node Docker](https://www.elastic.co/docs/deploy-manage/deploy/self-managed/install-elasticsearch-docker-basic).

## 2. Hạ tầng local và cấu hình

| File | Thay đổi dự kiến và lý do |
| --- | --- |
| `compose.search.yml` — mới | Một Elasticsearch node local, loopback port, named volume, healthcheck, version cụ thể; không tự bật restart ngoài ý muốn |
| `backend/.env.example` | Mô tả provider, ES URL/credential/index namespace và polling/timeout; chỉ giá trị mẫu |
| `backend/src/config/env.js` | Validate provider, URL/credential khi cần; provider mặc định postgres; config ES không bắt buộc khi đang dùng PostgreSQL |
| `backend/src/config/elasticsearch.js` — mới | Tạo/đóng official client ở backend, timeout và retry hữu hạn; không auto-connect client lúc import app trong provider postgres |
| `backend/package.json`, `backend/package-lock.json` | Thêm official client, script kiểm thử ES riêng; giữ root `npm test` không bắt buộc Docker |
| `package.json` | Wrapper lệnh kiểm tra search riêng để chạy từ repo root; không đổi `dev:demo` thành kết nối Supabase |

Checkpoint học: dùng `_analyze` so sánh token `Lập trình`, `lap trinh`, `Đồ họa`, Unicode tổ hợp; dùng `_explain`/search response đọc score của bộ fixture. Ghi lại kết quả thật trong tài liệu sau khi chạy, không điền kết quả dự kiến thành bằng chứng.

## 3. Repository ES và query có kiểm soát

Tạo `backend/src/modules/courses/repositories/course-search.repository.js` — mới. Repository này sở hữu các thao tác ES: mapping/analyzer version, tạo generation, bulk, refresh/count, quản lý alias/cleanup và search ID/score. Client connection chung ở config; không tạo một framework search nhiều provider vì chưa cần tái sử dụng rộng.

- Mapping chỉ ID/title/category cùng text combined/subfields; dùng course ID làm document `_id`, đồng thời giữ ID sortable numeric, không sort trực tiếp `_id`. Cùng normalization ở index/query, kiểm tra `đ` và Unicode, tách trường fuzzy khỏi stacked original tokens.
- Query meaningful terms dùng các nhánh exact/prefix token cuối và typo toàn từ riêng; không hứa prefix ở mọi vị trí trong query. Multiword AND trên text kết hợp là điều kiện eligibility; title boost chỉ xếp hạng những candidate hợp lệ, không nới eligibility. Hạn chế fuzziness/expansions, không raw query_string/wildcard tùy ý.
- Candidate response phải đủ: size 10.000, exact total, deterministic score/ID. Kiểm tra `timed_out`, shard errors, total relation và số hits thực nhận; không chấp nhận search bị terminate/partial. Có thể đặt `allow_partial_search_results=false` nhưng vẫn kiểm tra response.
- Tổng vượt cap thành `AppError` 422; engine/index/client lỗi thành `AppError` 503 với mã theo spec. Không bổ sung retry vô hạn hoặc FTS fallback.

Checkpoint: test thực ES chứng minh AC01–AC04, AC08 và lỗi partial; query DSL unit tests chỉ hỗ trợ kiểm tra điều phối, không thay thế bằng chứng analyzer/ranking thật.

## 4. Candidate đầy đủ sang PostgreSQL và tích hợp luồng đọc

| File | Trách nhiệm thay đổi |
| --- | --- |
| `backend/src/modules/courses/repositories/course.repository.js` | Thêm query projection ID/title/category bằng một SELECT; thêm method lọc/count/sort/page trên candidate đầy đủ, SQL bindings, một statement/snapshot; giữ total cho empty page |
| `backend/src/modules/courses/services/course.service.js` | Provider dispatch trong core search dùng chung; q rỗng/API giữ listing; ES q meaningful lấy candidate rồi gọi PG repository; wrapper legacy giữ q-empty cũ và page8/default mapping |
| `backend/src/modules/courses/schemas/course.schema.js` | Reuse query validation hiện có; thêm normalization/token guard chỉ nơi cần cho ES; không đổi query input của admin/instructor |
| `backend/src/modules/courses/controllers/course.api.controller.js` | Dự kiến không cần đổi: tiếp tục service → courseDto → pagination envelope; chỉ sửa nếu integration chứng minh cần |
| `backend/src/modules/courses/controllers/search.web.controller.js` | Dự kiến giữ controller/render hiện tại; xác minh legacy wrapper tương thích qua test |
| `client/src/features/courses/CourseListPage.jsx`, `client/src/lib/http.js`, `client/src/components/Feedback.jsx` | Dự kiến không cần sửa vì form, URL và error/retry đã đủ; chỉ sửa lỗi thực tế được phát hiện trong flow |

Thực hiện method PG bằng candidate recordset/CTE parameterized, lọc trước count/page; cùng statement trả count và items kể cả page vượt cuối. Không gọi find/count song song hai statement cho nhánh ES. Không dựng chuỗi CASE chứa ID/score từ request.

Numeric sorts dùng giá hiện tại, rating_count khi hòa rating, view_count và ID tie-breaker theo spec. Course DTO giữ nguyên, không trả internal ES score/disabled IDs. Không thêm điều kiện `Status=true`.

Checkpoint: AC05–AC08, AC11–AC12; giả lập index stale nhưng PostgreSQL vừa ẩn/xóa/chuyển category/đổi giá/rating/views. Kiểm tra cả giữa thời điểm đã lấy candidate và trước SELECT PostgreSQL.

## 5. Indexer trong cùng process và vòng đời generation

Tạo `backend/src/modules/courses/services/course-search-index.service.js` — mới. Service điều phối repository, không import DB/Knex trực tiếp. Nó cung cấp start/stop và một hàm chạy một lượt cho harness kiểm thử; không thêm public reindex endpoint.

Sửa `backend/src/server.js` để khởi động indexer duy nhất khi provider ES, giữ HTTP có thể phục vụ browse khi ES cold/down. Bổ sung shutdown timer/task/client, không để vòng sync chạy chồng khi bootstrap bị gọi lại. Mặc định PostgreSQL không tạo timer/client ES.

Một lượt:

1. Đọc toàn bộ projection theo ID bằng một SELECT để có snapshot nhất quán; null category thành empty text. Snapshot này gồm cả khóa disabled.
2. Fingerprint bao gồm mapping/analyzer version. Startup luôn rebuild; các lượt sau chỉ bỏ qua publish nếu dữ liệu không đổi và alias/generation/mapping vẫn hợp lệ. Alias bị mất/sai cần phục hồi dù fingerprint không đổi.
3. Tạo generation duy nhất trong namespace; bulk theo batch và kiểm tra từng lỗi. Refresh và so count bằng snapshot, gồm case zero courses.
4. Đổi alias atomic, xử lý đúng initial alias chưa có và alias cũ đã có; kiểm tra toàn bộ kết quả alias action/acknowledgement. Không để lỗi remove alias đi kèm add thành công tạo alias trỏ nhiều generation. Khi lỗi/ack không rõ, đọc lại alias và xác minh generation phục vụ trước khi ghi nhận fingerprint/cleanup.
5. Chỉ đánh dấu fingerprint đã publish khi xác minh publish thành công. Chỉ không rebuild khi fingerprint không đổi và alias/generation/mapping vẫn hợp lệ; lỗi thì giữ fingerprint cũ để retry.
6. Dọn generation tạm/obsolete trong đúng namespace, bảo vệ mọi index đang được alias trỏ tới, giữ tối đa một generation trước. Log/retry cleanup failure.
7. Lên lượt tiếp theo sau 15 giây kể từ lượt trước hoàn tất; biến động khi build sẽ được đọc lần sau.

Không gọi ES trong transaction mutation course/review/view. Không sửa các service instructor/admin/reviews để thêm hooks. Rebuild thủ công bằng restart backend với cùng cấu hình; không có publisher process thứ hai. Đây là ràng buộc local một instance, không nhận là cơ chế distributed locking.

Checkpoint: AC09–AC11 và AC14; kiểm thử alias đang phục vụ, startup không chặn browse, partial bulk/refresh/swap failure, fingerprint không advance, alias mất dù fingerprint không đổi, restart và cleanup không xóa active index.

## 6. Kiểm thử có bằng chứng phân biệt

| Bộ kiểm tra | File dự kiến | Bằng chứng cần có |
| --- | --- | --- |
| Unit/luồng với fake adapter | `backend/tests/unit/course-search.test.js` — mới; cập nhật test:unit script nếu cần | Guard query/config, provider dispatch, lỗi, publisher lifecycle; không viết test chỉ đối chiếu nguyên chuỗi DSL |
| API + disposable PostgreSQL | `backend/tests/api/course-search.test.js` — mới | Filter trước page, count/sort cùng snapshot, out-of-range page, DTO, visibility và legacy compatibility |
| ES thật + disposable PostgreSQL | `backend/tests/search/course-search.integration.test.js` — mới | Analyzer, typo/prefix, relevance fixtures, cap, alias/bulk/refresh và stale-index safety |
| Browser thông thường | `client/tests/e2e/academy.spec.js` | Flow hiện tại provider postgres tiếp tục đạt |
| Browser ES riêng | `client/tests/e2e/search.spec.js` — mới; cập nhật `servers.js`/Playwright config để opt-in | Từ navbar/home/list, Enter, không dấu/typo/prefix, category/sort/page/URL, lỗi503 và retry |

Test ES dùng index namespace duy nhất mỗi run và cleanup có kiểm tra phạm vi; không wipe index dùng chung. Real integration kiểm tra ES response, không gọi fake rồi báo đã test ES. Cap 10.000/10.001 cần ít nhất một fixture engine thật có đủ document, ngoài các test lỗi giả lập.

Normal `npm test`, `npm run build`, `npm run test:e2e` tiếp tục không yêu cầu ES. Đề xuất lệnh mới `npm run test:search` và `npm run test:e2e:search` cho các bộ opt-in; mọi lệnh test phải ép provider/namespace rõ, không bị backend/.env hoặc shell vô tình bật live ES.

Sửa `backend/scripts/demo-server.js` và `client/tests/e2e/servers.js` khi làm bộ ES browser: seed PGlite trước, chạy API/indexer trong cùng process, chờ readiness có deadline ở harness; không chạy worker ở process khác, không biến demo thành dùng Supabase. Dùng namespace riêng, dọn sau khi dừng indexer. Browser spec ES phải được tách khỏi default discovery hoặc skip rõ ở provider postgres.

Sau khi code xong, chạy theo thứ tự: root `npm test` → `npm run build` → `npm run test:e2e` → ES integration → ES E2E. Chromium và Docker/engine là điều kiện của bộ liên quan. Nếu thiếu điều kiện phải báo bộ nào chưa chạy; không nhận test mặc định là bằng chứng ES chạy được.

Đo thêm dataset fixture có kích thước ghi rõ, thời gian build, candidate count và latency end-to-end để đánh giá cap/RAM. Đây là measurement ban đầu, chưa phải load test hay SLA concurrency.

## 7. Cập nhật hợp đồng và tài liệu sau khi triển khai

- `docs/openapi-v1.yaml`, `docs/api-v1.md`: mô tả ES opt-in, ngữ nghĩa matching, 422/503, pagination exact trong candidate set và text lag; giữ response DTO.
- `docs/frontend.md`: sửa ghi chú hiện tại “React không khớp ReactJS” để phân biệt provider postgres/ES; giữ form submit, URL và lỗi/retry.
- `README.md` và hai tài liệu spec/plan này: hướng dẫn Docker local, biến mẫu, startup/rebuild bằng restart, shutdown/cleanup, lệnh test mới và kết quả thực tế.
- Chạy `git diff --check`, kiểm tra hợp đồng bằng validator hiện có và `graphify update .` sau final code/checks. Nếu sửa code tiếp thì refresh lại; báo rõ graph refresh khác với test/runtime proof.

## 8. Hướng triển khai online sau — công việc riêng

1. Đo catalog/thống kê tìm kiếm thật và chốt ngân sách, yêu cầu uptime/freshness. So lại hybrid toàn bộ candidate nếu dữ liệu/traffic vượt phạm vi local; không chỉ tăng cap.
2. Chọn managed Elasticsearch hoặc hạ tầng có persistent storage/tài nguyên phù hợp. Xác minh chi phí tại thời điểm quyết định; chưa có giả định hosting miễn phí, chưa tạo tài khoản hay dịch vụ trả phí.
3. Backend gọi ES bằng TLS/credential quyền tối thiểu; không mở engine trực tiếp cho browser. Quyết định một publisher riêng hoặc cơ chế điều phối/durable delivery trước khi chạy nhiều backend instance.
4. Bootstrap index từ PostgreSQL ở môi trường mới, kiểm tra alias/readiness, chạy smoke và so chất lượng trước khi bật provider ES. Môi trường local không được ghi index online.
5. Có log sync failures, thời điểm publish thành công, index size, timeout/candidate cap và cleanup. Thiết kế backup/rebuild phù hợp vì PostgreSQL giữ nguồn gốc.
6. Rollback cấu hình sang provider postgres phải có chủ ý, thông báo semantics FTS cũ; không tự fallback trong từng request. Volume/index cleanup là hành động riêng có scope rõ.

V1 không thêm schema PostgreSQL nên không có migration bắt buộc. Nếu phase online chọn outbox/CDC và phát sinh migration, đó là thay đổi spec và deployment riêng cần duyệt; không chạy pending migrations trên Supabase trong task frontend/search local.

## 9. Trạng thái review và cổng triển khai

- Agent A và B đã hoàn tất hai vòng phản biện: chọn ES theo mục tiêu học, bỏ phương án phân trang ES rồi loại stale IDs, chốt hướng complete-candidate/PG và generation rebuild cho v1 local. Không cần vòng thứ ba nếu reviewer không phát hiện vấn đề quan trọng mới.
- Reviewer độc lập đã kiểm tra source, spec/plan và tài liệu chính thức; không còn blocker kiến trúc được ghi nhận. Đã bổ sung phân biệt lỗi API/legacy HTML, giới hạn prefix token cuối, và test phục hồi alias dù DB không đổi. Đây là review tài liệu, không phải xác nhận runtime.
- Người dùng đã duyệt các lựa chọn ở mục 10 của spec và đã ra lệnh triển khai riêng ngày 19/10/2026.

Ở thời điểm lập plan ban đầu chỉ đã đọc source/tài liệu. Kết quả triển khai và các lệnh đã chạy được ghi dưới đây.

## 10. Kết quả triển khai local — 19/10/2026

Đã thêm Compose ES 9.3.8 (official client 9.3.4), cấu hình opt-in, analyzer/query, repository candidate và SQL CTE cùng snapshot, publisher trong process, lifecycle server/demo, test harness và hợp đồng API. Không sửa UI vì form/URL/error-retry hiện có đáp ứng flow. Không thêm migration, mutation hooks, Redis/outbox hoặc deploy online. Không thay đổi `backend/.env` đang dùng.

| Kiểm tra đã chạy | Kết quả quan sát |
| --- | --- |
| `npm test` | Qua 18 unit backend + 39 API/integration + 7 unit client; validator kiểm tra 165 JS files và module boundaries/templates |
| `npm run build` | React/Vite build thành công |
| `npm run test:e2e` | 10/10 browser flows qua với provider postgres và DB tạm |
| `npm run test:search` | 3/3 integration qua với ES thật và PGlite; accent/Unicode/đ, prefix/typo/relevance, stale visibility, rebuild/bulk/refresh/alias failure, lost acknowledgement, alias repair, concurrent update, cleanup và cap |
| `npm run test:e2e:search` | 1/1 browser flow qua với ES thật: navbar/home/list, Enter/URL, typo, không dấu, category/sort, lỗi503 và retry |
| `git diff --check` và liên kết docs | Qua |

Đo fixture cuối: 10.000 document, build khoảng **1.511 ms**, query lấy toàn bộ candidate khoảng **206 ms**; thử 10.001 document trả `SEARCH_QUERY_TOO_BROAD` thật. Đây là một lần đo local, cache/tải máy làm các lần khác thay đổi; chưa đo concurrency, latency end-to-end hoặc sizing production. Container chạy với limit 2 GiB và heap 512 MiB.

Các bài ES dùng alias ngẫu nhiên riêng từng run, cleanup chỉ namespace đó. Bộ browser mặc định và ES được chọn bằng wrapper riêng để shell/backend/.env không vô tình chuyển provider; demo vẫn dùng DB nhúng. UI lỗi/retry được giả lập503 trong browser, còn missing-alias503 và bảo toàn dữ liệu được kiểm tra qua backend + engine thật. Những bằng chứng này không chứng minh deployment online, HA hoặc nhiều publisher đã sẵn sàng.

Để dùng thử an toàn: làm theo phần Elasticsearch local trong README, chọn alias riêng rồi chạy `npm run dev:demo`. Container ES local được giữ chạy; các server fixture test đã dừng. Mặc định ứng dụng vẫn provider postgres đến khi người dùng bật ES. Graphify được cập nhật sau checks; kết quả lệnh được báo trong phần bàn giao.

# Plan: dropdown gợi ý khóa học

Ngày 19/10/2026. Áp dụng [spec gợi ý](course-search-suggestions-spec.md). Người dùng đã duyệt tài liệu và sau đó ra lệnh code riêng “bắt đầu”. Đã triển khai và kiểm thử local. Các mục dưới giữ kế hoạch đã duyệt; bằng chứng thực tế ghi ở cuối. Không đổi engine/Supabase hoặc chạy migration.

Phần mở rộng typo sau UI này được theo dõi ở [course-search-typo.md](course-search-typo.md); các mô tả baseline về fuzzy toàn từ riêng bên dưới không phải giới hạn hiện tại.

## 1. Một component dùng tại ba form

Tạo `client/src/features/courses/CourseSearchInput.jsx` — **mới**. Component sở hữu input, dropdown, draft, active option và vòng đời request. Nhận ID/name/initial value/presentation class và context cần thiết từ caller; không tạo framework field, store, Page/Container hoặc hook trừu tượng mới.

Reuse `api.request(...,{auth:false,signal})`, `Price` ở CourseCard và ảnh fallback. Giữ nguyên label/id/name=q/maxLength200 và các handler form cũ để FormData/URL làm việc như trước. Draft visible không bị normalize thay chữ; query identity dùng trim/NFC và codepoint count. Không đổi `useResource`.

Lifecycle trong component:

1. Invalidate generation và hit cũ ngay khi raw input/context thay đổi; clear timer, abort request. Cần guard render/selection trước effect cleanup, không chỉ dựa vào q bằng debounced q.
2. Focused, visible, đủ2 và không composing: tạo timer250ms cho revision mới; khi tới hạn gọi public `/courses` page1/limit5 theo context.
3. Publish state chỉ nếu captured generation/context còn đúng, signal chưa abort và widget còn mở/eligible. Kiểm tra cả A→B→A, clear và response lỗi trễ.
4. Tách loading/success-empty/error; không cache data/history hoặc retry nền không giới hạn. Active row luôn reset khi generation/result đổi.
5. Đóng/cancel khi submit/Escape/outside focus/menu hidden/navigation/unmount; giữ dismissed state đến edit/refocus, không response-trễ hoặc focus cũ tự mở lại.

Trên list, phân biệt thao tác chọn category/sort (preserve draft + request mới nếu focus) với submit/back-forward/điều hướng khác (close). POP back/forward luôn ưu tiên đóng, dù chỉ đổi category/sort và giữ q; dùng loại điều hướng của router, không chỉ diff URL. Sort gợi ý dùng explicit URL sort nếu có, nếu không dùng relevance cho draft hợp lệ, tương ứng full search sắp submit; không lấy newest chỉ vì danh sách chưa submit q. Đổi URL q được form key=q hiện tại reset, không key toàn bộ form bằng fullURL. Navbar/home không kế thừa context của list.

## 2. Tích hợp có phạm vi

| File | Thay đổi dự kiến |
| --- | --- |
| `client/src/layouts/MainLayout.jsx` | Thay input navbar bằng component, giữ icon/button/form handler; truyền visibility theo breakpoint + menu để đóng mobile không hỏng desktop; giữ global relevance |
| `client/src/features/home/HomePage.jsx` | Thay input hero, giữ label/form/navigation và grid; không đổi các danh sách trang chủ |
| `client/src/features/courses/CourseListPage.jsx` | Thay input q, truyền initial submitted q, current category và explicit sort hoặc relevance cho draft; giữ form key=q, change()/page reset và filter controls |
| `client/src/styles/style.css` | Style wrapper/popup/option/price/focus/loading; tương thích Bootstrap input-group và hero grid, min-width0/max-height/scroll/z-index; xử lý `.hero-brand overflow:hidden` và pseudo-element bo góc |
| `client/src/features/courses/CourseSearchInput.jsx` — mới | Toàn bộ hành vi input/dropdown và API effect; chỉ sửa tại feature courses |

Không cần thay course API/service/repository, schema SQL, DTO, indexer hay cấu hình provider. Không thêm data fixture vào Supabase. Không mở form trên route category đang ẩn form.

## 3. Keyboard, focus và submit

- Manual combobox/listbox: useId và ID từ caller, aria-expanded/controls/autocomplete/activedescendant/selected phù hợp node đang mounted; role option chỉ là course row, không lồng button/link. Trạng thái ngoài options, polite announcement có nội dung ngắn.
- Handle Arrow/Enter chỉ trên input. Khi không có active course hợp lệ giữ form submit cũ; course active thì detail. Không biến focus hoặc response thành tự chọn dòng đầu.
- Footer `type=submit` ngoài listbox, trong wrapper, dùng containing form. Gắn/cleanup listener submit hẹp vào `inputRef.current.form` hoặc tích hợp tương đương để dismiss/cancel, không preventDefault normal submit hay sửa q. Khi còn composition, bảo vệ Enter và submit để parent React onSubmit không chạy navigate/setParams; chỉ preventDefault native submit là chưa đủ vì handlers hiện gọi điều hướng trực tiếp. Có thể chặn propagation của submit riêng trường hợp composition hoặc thêm guard tương đương tại caller; bảo toàn thao tác nhập text và submit bình thường.
- Escape/Tab/focus-within/pointer logic phải giữ footer có thể tới bằng Tab. Chọn row bằng click/tap không được mất target khi blur relatedTarget=null. Không suppress touch scroll; không dựa vào một timeout blur cố định.
- Menu mobile, media query và query-only navigation phải có close/cancel rõ. Không dùng menu=false làm disabled trên desktop. Không để active scrollIntoView kéo cả trang khi chỉ muốn cuộn danh sách.

## 4. Bằng chứng kiểm thử cần thêm

Không thêm React testing library chỉ cho phần này: client hiện chạy unit HTTP bằng Node. Dùng Playwright hiện có để kiểm tra hành vi quan sát được; không tạo test chỉ so text/style/class implementation.

| Bộ | File dự kiến | Trường hợp |
| --- | --- | --- |
| Generic UI mặc định | `client/tests/e2e/course-suggestions.spec.js` — mới, nằm ngoài `search.spec.js` bị default ignore | SG01–SG10: threshold/debounce, data render, latest response/ABA/clear, IME, keys/footer, context/URL, errors, image0/fallback, mobile |
| Regression browser | `client/tests/e2e/academy.spec.js` | Giữ browse/direct-URL/search/detail flows hiện có; chỉ sửa selector nếu role mới đòi hỏi semantics đúng. Regression Enter ở default suite cần bổ sung trong generic UI mới, không coi file này đã có |
| Engine thật opt-in | `client/tests/e2e/search.spec.js` | Mở dropdown trước Enter với React/pyhton/lap trinh, chọn detail và View-all, verify cùng API thật/category/sort; không nhận mock là bằng chứng ES |
| Backend regression | Root `npm test`, `npm run test:search` | Bảo đảm API/visibility/DTO/indexing hiện có vẫn đúng nếu phát sinh thay đổi liên quan; không sửa backend chỉ để autocomplete |

Generic routing chỉ intercept request **gợi ý có limit=5**, không nuốt request full listing/detail. Fake response có shape DTO thật và delay theo request để chứng minh stale behavior, giữ cancellation quan sát được. Mock503/422 khác true zero. Kiểm tra từ `/courses` không q/sort: gợi ý relevance và submit giữ implicit relevance; explicit price_asc được giữ ở cả hai; POP chỉ đổi category vẫn đóng. Kiểm tra submit event khi composing không chạy parent navigation, Enter không chọn dòng vẫn full search ở cả ba form, nút tìm khi active row, Tab tới footer, click và mobile tap/scroll; min1 và debounce requests được đếm/timing kiểm soát trong browser, không dùng sleep tùy tiện để che race.

Synthetic composition events chỉ chứng minh logic composition của ứng dụng. Kiểm tra thao tác nhập tiếng Việt/IME trong Chromium khi môi trường hỗ trợ và ghi rõ browser/giới hạn; không tuyên bố mọi hệ điều hành/IME đã được xác minh. `autoComplete=off` best-effort, không hứa tắt mọi browser UI.

Default E2E tiếp tục provider postgres + DB disposable; opt-in search E2E dùng ES thật + cùng-process PGlite đã có và namespace riêng. Không chạy unit/E2E lên Supabase thật. Sau khi có lệnh code và triển khai xong: root `npm test` → `npm run build` → `npm run test:e2e` → `npm run test:e2e:search`; chạy lại `npm run test:search` nếu integration đổi hoặc kiểm tra backend semantics cần xác nhận. `git diff --check` và `graphify update .` sau final code/checks.

## 5. Tài liệu và bàn giao

Update `docs/frontend.md`/README và các spec search để phân biệt v1 submit-only với phần gợi ý đã được duyệt/triển khai sau này. Không xóa lịch sử baseline hoặc đổi trạng thái feature mới sang hoàn tất khi chưa code.

Bàn giao mô tả hành vi tại ba ô, kiểm tra đã chạy, ảnh desktop/mobile khi triển khai, và giới hạn kế thừa của ES: prefix token cuối/fuzzy toàn từ riêng, cap10k ứng viên và text lag. `limit=5` không chứng minh tối ưu backend hay latency. Nếu đo thấy cần endpoint/tối ưu index riêng thì là thay đổi scope phải trình trước, không tự thêm ở bước này.

## 6. Trạng thái review

Hai agent đã hoàn tất hai vòng: thống nhất component feature-owned/effect cục bộ, giữ form/context, sửa race ABA, keyboard/footer và hero clipping. Không cần vòng3. Reviewer thứ ba đã review độc lập và focused recheck, xác nhận không còn blocker trong tài liệu sau khi sửa prospective sort và bổ sung POP category-only, IME submit thực sự chặn parent navigation, default regression Enter. Đây là review từ source, không phải bằng chứng runtime.

Kết luận review trên thuộc giai đoạn lập spec, chưa có app code/runtime ở thời điểm đó. Sau lệnh triển khai riêng mới bắt đầu sửa application code và kiểm thử; không dùng Supabase làm fixture test.

## 7. Kết quả triển khai và kiểm chứng

Đã thêm `CourseSearchInput.jsx` và tích hợp đúng ba form, giữ label/ID/handler hiện có. API công khai, DTO và backend/indexer không đổi. Component dùng timer250ms, AbortController và generation để xử lý ABA, clear, stale success/error và cancel; có manual combobox, IME guard, footer submit và touch scroll/tap. Navbar theo visibility thực tế của breakpoint/menu; hero bỏ clipping và giữ bo góc nền. Không thêm package, hook/store/cache, endpoint, migration hoặc seed vào Supabase.

Hai chi tiết được sửa qua browser tests: giữ footer submitter mounted tới khi React xử lý xong submit ở root, sau đó mới dismiss tại document bubble; giữ pointer context qua compatibility mouse events để touch blur không làm mất click. Listbox đặt tabindex=-1 để scroll container không tự trở thành một Tab stop trong Chromium. Tab từ input đến footer, Enter của input vẫn giữ semantics đã chốt.

| Kiểm tra đã chạy | Kết quả |
| --- | --- |
| Root `npm test` | Qua: 18 backend unit +39 API/integration +7 client HTTP =64 tests; backend validate/import/module checks qua |
| Root `npm run build` | Qua, Vite777 modules |
| Root `npm run test:e2e` | Qua19: 10 regression +9 gợi ý; gồm debounce/ABA/late failure/cancel/unmount, IME, keyboard/form/footer, context/POP, error, ảnh/giá0 và mobile touch scroll/tap |
| Root `npm run test:e2e:search` | Qua2: regression search và gợi ý ở cả ba ô với ES thật, prefix React, typo pyhton, không dấu lap trinh, chi tiết và filtered full search |
| Live read-only smoke tại localhost5173/4000 | Truy vấn thiet ke trả5/8 kết quả; dropdown desktop1280px/mobile390px hiện5 tên/giá từ API, không lỗi JavaScript hoặc tràn ngang |

Trên Windows đã dùng `npm.cmd` cho các lệnh trên vì PowerShell chặn npm.ps1. Các bộ unit/E2E dùng PostgreSQL disposable; ES E2E dùng namespace ngẫu nhiên và cleanup. Không dùng live Supabase làm fixture. Live smoke chỉ mở trang chủ và search, không chọn detail để tránh tăng lượt xem. Ảnh đã xem: [desktop](../client/test-results/live-suggestions-desktop.png), [mobile](../client/test-results/live-suggestions-mobile.png); đây là artifacts local bị gitignore.

Không chạy lại bộ backend ES integration riêng (`test:search`) vì không sửa backend/index. Synthetic IME đã qua trong Chromium, chưa kiểm chứng bộ gõ native của mọi hệ điều hành; mobile dùng Chromium emulation/CDP touch, chưa phải thiết bị thật. Tối đa5 dòng vẫn kế thừa cap10k candidate, 422/503 và text lag của backend. Chưa deploy online. `git diff --check` qua; `graphify update .` đã chạy thành công sau final code/checks:1319 nodes,3232 edges,70 communities. Graph AST có giới hạn extension/symbol như CLI đã báo; không chạy LLM relabel vì không cần cho thay đổi này.

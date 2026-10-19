# Khôi phục đăng nhập API trên Supabase

Triển khai ngày19/10/2026 sau khi người dùng yêu cầu áp dụng kế hoạch. Nguyên nhân login500: database đang có schema cũ và mới ghi nhận migration004 chatbot; thiếu `auth_sessions`, `refresh_tokens`, `cart_items` của API JWT. `idempotency_keys` đã có đủ cột và dữ liệu cần giữ. Các bảng nền vượt qua preflight cột của migration runner; không có nhóm username/email trùng khi lower-case.

## Thay đổi đã thực hiện

- `002_api_tokens_and_cart.js`: tạo ba bảng còn thiếu, giữ idempotency history hiện có.
- `003_legacy_constraints.js`: thêm unique indexes lower(username/email); bỏ ràng buộc watchlist chỉ có một người lưu mỗi course, giữ uniqueness theo user/course.
- **Mới** `005_api_private_tables.js`: bật RLS và revoke quyền PUBLIC/anon/authenticated trên bốn bảng API private; revoke quyền sequence idempotency. Backend kết nối bằng role owner/bypass RLS tiếp tục truy cập. Bảng này dùng qua API Express/JWT, không qua PostgREST trực tiếp. `down()` không tự cấp lại quyền browser.
- `scripts/migrate.js`: toàn bộ lần chạy nằm trong một transaction, gồm bảng mới, constraints, RLS/grants và migration history; lỗi bất kỳ bước nào rollback cả lần chạy. Runner vẫn nhận diện legacy baseline và bỏ qua001 khi schema đã có đủ cột.
- `.gitignore`: bỏ qua `.backups/`.

Live đã commit002,003,005; giữ nguyên004 đã chạy. Không chạy001 hoặc seed. Chỉ bốn bảng API private và sequence liên quan bị đổi quyền; không thay quyền mặc định toàn database hoặc schema Auth/Storage do Supabase quản lý.

## Sao lưu và bảo toàn dữ liệu

Backup tại `.backups/supabase-api-2026-10-19T07-15-57-937Z/`, có Windows ACL giới hạn cho tài khoản người dùng, tài khoản agent của phiên làm việc và SYSTEM; bị gitignore. Backup không chứa file .env. Archive chứa schema public và dữ liệu ứng dụng, gồm dữ liệu riêng tư; không commit hoặc chia sẻ công khai.

- `public.dump`: pg_dump18.3 custom format từ PostgreSQL17.6, snapshot repeatable-read/exported dùng chung với checksum manifest;430.777bytes.
- SHA256: `d56a848d6dbb4f2a8fda58ce7a7ab6fd8fae532345ee33d7cf42a077e66be0b3`.
- `manifest.json`: metadata và checksum17 bảng public trước triển khai.
- `deployment.json`: các migration và kiểm tra trong transaction trước commit.
- `api-smoke.json`: trạng thái HTTP của kiểm tra chức năng thật.
- `final-verification.json`: kiểm tra sau dọn dữ liệu xác minh.

Archive đã đọc bằng pg_restore --list và chuyển thành SQL tới NUL để kiểm tra đọc/decompress; chưa chạy restore trên database khác. Snapshot chỉ gồm public, không phải bản sao toàn bộ hạ tầng Supabase managed.

15 bảng ứng dụng cũ (loại trừ hai bảng metadata migration) có cùng số hàng và checksum trước/sau, cả sau live smoke. Vẫn có19 người dùng,60 khóa học. Sequence users/watchlist có thể tăng do account/row xác minh đã tạo rồi xóa; không reset sequence trong database đang hoạt động.

## Kiểm chứng

| Phạm vi | Kết quả |
| --- | --- |
| Root npm test | Qua67 tests:18 unit backend +42 API/integration +7 HTTP client |
| Fresh migration test mới, chạy riêng | Qua1; fresh DB tạo đủ5 migrations, private tables có RLS, rerun không thêm gì |
| Migration tests trong bộ API | Qua: giữ users/idempotency, lỗi003 rollback002 và migration metadata, sửa watchlist, revoke browser grants và RLS chặn đọc kể cả khi cấp lại SELECT |
| Root build | Qua |
| Root test:e2e | Qua19 flows trên PostgreSQL disposable, gồm login/cart/watchlist/reload và gợi ý |
| Live API, tài khoản xác minh tạm | Register201, login200, me200, refresh200, me-after-refresh200; sai password401; cart add/read/remove200; watchlist add/read200/remove204; logout204 và me sau logout401 |
| Live multi-user watchlist | Thêm thành công vào khóa đã có người khác lưu, rồi xóa đúng row kiểm tra |
| Live cleanup | Xóa account/rows/sessions xác minh; cuối kiểm tra19 users,60 courses, auth_sessions/refresh_tokens/cart_items đều0 |
| Frontend proxy | localhost5173/api/v1/health trả200 |

Smoke thật không gọi checkout hoặc tạo giao dịch mua; password/token chỉ tồn tại trong tiến trình kiểm tra, không ghi vào báo cáo/chat. Không sửa mật khẩu hoặc đăng nhập bằng tài khoản của người dùng. Hai tài khoản xác minh theo các lượt kiểm tra đã được dọn sạch. Request kiểm tra đầu dùng nhầm /me/cart trả404 đã được sửa sang route thật /cart và chạy lại toàn bộ thành công.

`git diff --check` qua; Graphify refresh thành công sau final code/checks:1336 nodes,3272 edges,61 communities. AST có giới hạn extension/symbol theo CLI; không chạy LLM relabel.

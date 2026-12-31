# Database: Production và Test

## Kiến trúc

| | Production | Test |
|---|---|---|
| Dùng cho | Dữ liệu thật | Phát triển, debug, kiểm thử, QA |
| Biến kết nối | `DATABASE_URL_PRODUCTION` | `DATABASE_URL_TEST` |
| Tài khoản | App/migration: tài khoản admin · Refresh: `prod_readonly` (chỉ đọc) | `test_app` (không kết nối được vào Production) |
| Tên DB | Không được chứa `test` | Phải chứa `test`, không được chứa `prod` |
| Thay đổi schema | `migration:run:production` | `migration:run:test` |

Production chạy trên Aiven. Test chạy ở một trong hai nơi, chỉ khác `DATABASE_URL_TEST`:

- **Trên máy dev** (khuyên dùng): Postgres 17 bằng Docker, xem `docker-compose.yml`. Chỉ máy
  đó kết nối được, dữ liệu nằm trong volume `dieglevel_postgres-data`.
- **Trên Aiven**, cùng server với Production bằng tài khoản `test_app`: khi nhiều người dùng chung.

App không bao giờ tự đồng bộ schema (`synchronize: false`). App từ chối khởi động nếu trỏ vào
Production mà `NODE_ENV` khác `production`.

## Biến môi trường

| File (không commit) | Ai cần | Nội dung |
|---|---|---|
| `.env.local` | Mọi dev | `DATABASE_ENV=test`, `DATABASE_URL_TEST`; Postgres local: `LOCAL_DB_PASSWORD`, `LOCAL_DB_PORT` (mặc định 5433) |
| `.env.refresh` | Người được phép refresh | `DATABASE_URL_PRODUCTION` (tài khoản `prod_readonly`), `DATABASE_REFRESH_DATA`, `DATABASE_MAINTENANCE_DB`, `SANITIZE_LOGIN_PASSWORD` |
| `.env.prod` | Người chạy migration Production | `NODE_ENV=production`, `DATABASE_ENV=production`, `DATABASE_URL_PRODUCTION` (tài khoản admin) |

- Dạng URL: `postgresql://user:password@host:port/database?sslmode=require`. Ký tự đặc biệt
  trong mật khẩu phải mã hóa kiểu URL (`@` → `%40`).
- `sslmode`: `require` (mặc định, mã hóa nhưng không kiểm tra chứng chỉ), `verify-full` kèm
  `&sslrootcert=/duong/dan/ca.pem` (nên dùng), hoặc `disable` (mặc định cho localhost).
- `DATABASE_MAINTENANCE_DB`: DB có sẵn để chạy `CREATE/DROP DATABASE`. Mặc định `postgres`;
  Test trên Aiven thì đặt `defaultdb`.
- `DATABASE_REFRESH_DATA`: `sanitized` (mặc định) hoặc `real`. `real` giữ nguyên dữ liệu và tài
  khoản thật, và **chỉ chạy được khi Test ở localhost**.
- `SANITIZE_LOGIN_PASSWORD`: mật khẩu chung cho mọi tài khoản trong Test. Bỏ trống thì không
  tài khoản cũ nào đăng nhập được.
- Các biến `POSTGRES_*` cũ vẫn chạy khi chưa đặt `DATABASE_ENV`, trừ lệnh refresh.
- Dùng `JWT_SECRET` khác nhau cho hai môi trường, nếu không token của Test dùng được ở Production.

## Cài đặt lần đầu

1. Cài PostgreSQL client, phiên bản major ≥ server: `pg_dump --version`.
2. Tạo tài khoản, bằng tài khoản admin và **đang kết nối vào Production** (chỉ đổi quyền,
   không động tới dữ liệu):

   ```bash
   psql "<admin url>/production" -v ON_ERROR_STOP=1 -f docs/database/setup-roles.sql
   psql "<admin url>/production"
   # trong psql:
   \password prod_readonly
   \password test_app
   ```

3. Tạo `.env.refresh` và sửa `.env.local` theo bảng trên. **Không tự tạo DB Test**: lệnh
   refresh sẽ tạo và chỉ xóa DB do chính nó tạo.
4. Test trên máy dev: `npm run db:local:up` (`db:local:down` để tắt, dữ liệu vẫn còn).
5. `npm run db:status`, rồi `npm run db:refresh-test`.

## Refresh Test từ Production

```bash
npm run db:refresh-test                            # hỏi gõ lại tên DB Test
npm run db:refresh-test -- --confirm=dieglevel_test  # không có terminal (CI)
npm run migration:run:test                         # chạy migration mới của nhánh đang làm
```

**Toàn bộ dữ liệu cũ trong Test sẽ mất.** Các bước:

1. Kiểm tra kết nối, phiên bản, quyền; mọi cột nhạy cảm đều đã có quy tắc.
2. `pg_dump` Production bằng tài khoản chỉ đọc (một snapshot nhất quán), kiểm tra file.
3. Tạo DB tạm `<test>_refreshing`, `pg_restore` vào đó, xóa file dump.
4. Kiểm tra schema, làm sạch dữ liệu, `VACUUM FULL`.
5. Ngắt kết nối tới Test, xóa Test cũ, đổi tên DB tạm thành Test.

Làm trên DB tạm trước nên nếu lỗi ở bước 1–4 thì Test cũ còn nguyên, và dữ liệu chưa làm sạch
không bao giờ xuất hiện trong Test. App đang nối tới Test sẽ bị ngắt; khởi động lại nếu cần.

### Các lớp bảo vệ

- Tên DB bị xóa phải chứa `test`, không giống production, không phải DB hệ thống, khác tên
  Production, và mang dấu do chính lệnh này ghi (`COMMENT ON DATABASE`).
- Từ chối nếu nguồn và đích là một (so cả cấu hình lẫn server đang chạy), dùng chung tài
  khoản hoặc mật khẩu, tài khoản nguồn ghi được, hoặc tài khoản Test vào được Production.
- Chỉ một lần refresh chạy tại một thời điểm.
- Mật khẩu truyền cho `pg_dump` qua biến môi trường; log được che mật khẩu và URL.

## Làm sạch dữ liệu

Phần này áp dụng cho `DATABASE_REFRESH_DATA=sanitized`. Ở chế độ `real`, chỉ phiên đăng nhập,
phản hồi API đã lưu và đường dẫn file bị bỏ. Khi đó Test chứa dữ liệu cá nhân thật: không chia
sẻ volume hay bản dump của nó.

Quy tắc nằm ở `src/common/database/tools/sanitize.config.ts`:

| Khai báo | Ý nghĩa |
|---|---|
| `rule("<SQL>")` | Thay giá trị; `NULL` giữ nguyên `NULL` |
| `KEEP` | Đã xem xét, không nhạy cảm |
| `EXCLUDE_DATA` | Không sao chép dữ liệu của bảng |

**Thêm cột chữ/JSON mới thì phải thêm vào file này**, nếu không refresh dừng trước khi sao chép.

- Email và username thành `user<id>`; tên người, mô tả, ghi chú, nội dung thông báo bị thay.
- Phiên đăng nhập và phản hồi API đã lưu không được sao chép. API key được băm với salt ngẫu
  nhiên, nên webhook ngân hàng của Production không dùng được với Test.
- Đường dẫn file bị thay để Test không thể xóa ảnh Cloudinary của Production.
- ID, khóa ngoại, số tiền và ngày tháng **được giữ nguyên**. Tên danh mục và tên ngân hàng cũng
  được giữ. Người biết rõ chủ tài khoản vẫn có thể đoán ra, nên vẫn cần giới hạn ai vào được Test.

## Migration

```bash
npm run migration:generate -- src/common/database/migrations/TenMigration  # so với Test
npm run migration:run:test
npm run migration:revert              # chỉ Test
npm run migration:run:production      # hỏi gõ lại tên DB Production
```

Lệnh Production chỉ chạy khi migration đã commit, và liệt kê những gì sắp chạy trước khi hỏi.
`migration:run` và `migration:run:local` giờ là tên khác của `migration:run:test`.

Quy trình: viết migration → chạy trên Test → commit → kiểm tra backup → chạy trên Production.
Không có lệnh revert cho Production: hãy viết migration mới để sửa.

## Sao lưu và khôi phục

- Production được Aiven tự sao lưu (kiểm tra trong mục Backups). Khôi phục bằng cách fork
  service tại một thời điểm rồi kiểm tra trên bản fork trước khi chuyển sang.
- Sao lưu tay trước thay đổi lớn, lưu **ngoài repo** ở nơi được mã hóa:
  `pg_dump --format=custom --no-owner --file=/noi/an/toan/production-YYYYMMDD.dump`
  (kết nối bằng `PGHOST`, `PGUSER`, `PGPASSWORD`...). File này chứa dữ liệu thật chưa làm sạch.
- Khôi phục thử vào một DB mới, không khôi phục đè lên Production.
- Test không cần sao lưu: chạy lại refresh.

## Xử lý sự cố

| Thông báo | Cách xử lý |
|---|---|
| Refresh lỗi giữa chừng | Chạy lại. DB tạm và file dump được tự dọn |
| `... it was not created by db:refresh-test` | DB trùng tên do người khác tạo. Đổi tên trong `DATABASE_URL_TEST`, hoặc tự xóa sau khi kiểm tra |
| `Columns without a sanitization policy` | Thêm cột vào `sanitize.config.ts` |
| `must be read-only` / `can connect to Production` | Chạy lại phần quyền trong `docs/database/setup-roles.sql` |
| `pg_dump ... is older than the server` | Nâng cấp PostgreSQL client |
| `permission denied for table` khi dump | Bảng tạo bởi tài khoản khác: `GRANT SELECT` cho `prod_readonly` |
| `database "postgres" does not exist` | Đặt `DATABASE_MAINTENANCE_DB=defaultdb` |
| `unrecognized parameter "pg_attver"` | Chỉ gặp khi tự khôi phục bản dump Aiven vào Postgres thường (lệnh refresh đã tự bỏ thuộc tính này). Xuất ra SQL rồi xóa các dòng đó |
| `ECONNREFUSED 127.0.0.1:5433` | Postgres local chưa chạy: mở Docker rồi `npm run db:local:up` |
| Lỗi giữa lúc xóa Test và đổi tên | Test tạm thời không tồn tại. Chạy lại refresh |
| Máy tắt đột ngột khi đang refresh | Lần chạy sau tự dọn. Nếu không chạy lại, xóa `db-refresh-*` trong thư mục tạm và DB `<test>_refreshing` vì có thể còn dữ liệu thật |

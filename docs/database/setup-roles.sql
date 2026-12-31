-- Tạo hai tài khoản tách biệt cho db:refresh-test. Chạy MỘT LẦN bằng tài khoản
-- admin, khi đang kết nối vào Production:
--
--   psql "<admin url>/production" -v ON_ERROR_STOP=1 -f docs/database/setup-roles.sql
--
-- Sau đó đặt mật khẩu trong psql (không ghi vào file nào trong repo):
--
--   \password prod_readonly
--   \password test_app
--
-- Script chỉ thay đổi quyền, không động tới dữ liệu.
SELECT current_database() AS production_db \gset

BEGIN;

-- Chỉ đọc Production, dùng cho pg_dump
CREATE ROLE prod_readonly LOGIN;
ALTER ROLE prod_readonly SET default_transaction_read_only = on;

-- Sở hữu Test; CREATEDB để lệnh refresh tạo lại DB
CREATE ROLE test_app LOGIN CREATEDB;

-- Mặc định Postgres cho MỌI tài khoản kết nối vào mọi DB: bỏ quyền đó ở Production
REVOKE ALL ON DATABASE :"production_db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"production_db" TO prod_readonly;

GRANT USAGE ON SCHEMA public TO prod_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO prod_readonly;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO prod_readonly;

-- Bảng do migration tạo sau này (chạy bằng chính tài khoản admin này)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO prod_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO prod_readonly;

COMMIT;

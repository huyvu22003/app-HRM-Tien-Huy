-- Nối đơn nghỉ thai sản với hồ sơ theo dõi thai kỳ.
-- Production áp bước tương đương qua api/src/migrate.ts (035_maternity_leave_link).

ALTER TABLE leave_requests ADD COLUMN ts_kind TEXT; -- checkup | medical | birth (chỉ đơn TS)
ALTER TABLE prenatal_checkups ADD COLUMN leave_request_id INTEGER; -- lần khám ghi tự động từ đơn nghỉ
CREATE INDEX IF NOT EXISTS idx_prenatal_leave ON prenatal_checkups(leave_request_id);

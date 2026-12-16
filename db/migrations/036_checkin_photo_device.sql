-- Chấm công "chụp – lưu – đối chiếu sau" + gắn tài khoản với 1 điện thoại.
-- (Worker tự áp qua api/src/migrate.ts bước 036_checkin_photo_device.)
ALTER TABLE users ADD COLUMN device_id TEXT;
ALTER TABLE users ADD COLUMN device_label TEXT;
ALTER TABLE users ADD COLUMN device_bound_at TEXT;
ALTER TABLE checkins ADD COLUMN face_similarity_out REAL;
ALTER TABLE checkins ADD COLUMN device_id TEXT;
ALTER TABLE checkins ADD COLUMN review_status TEXT;
ALTER TABLE checkins ADD COLUMN review_note TEXT;
ALTER TABLE checkins ADD COLUMN reviewed_by INTEGER;
ALTER TABLE checkins ADD COLUMN reviewed_at TEXT;

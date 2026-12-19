-- Điểm chống ảnh giả cho lượt ra ca (áp tự động qua api/src/migrate.ts bước 039).
ALTER TABLE checkins ADD COLUMN face_real_out REAL;
ALTER TABLE checkins ADD COLUMN face_live_out REAL;

-- Ca làm việc (áp tự động qua api/src/migrate.ts bước 041).
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,   -- HH:MM
  end_time TEXT NOT NULL,     -- HH:MM; <= start_time nghĩa là ca qua đêm
  break_start TEXT,
  break_end TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO shifts (code, name, start_time, end_time, break_start, break_end)
VALUES ('HC', 'Hành chính', '07:30', '16:30', '12:00', '13:00');

-- Lịch xếp ca theo ngày (ghi đè ca mặc định). off = 1: ngày nghỉ.
CREATE TABLE IF NOT EXISTS shift_assignments (
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  date TEXT NOT NULL,
  shift_id INTEGER REFERENCES shifts(id),
  off INTEGER NOT NULL DEFAULT 0,
  assigned_by INTEGER REFERENCES users(id),
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (employee_id, date)
);
CREATE INDEX IF NOT EXISTS idx_shift_assignments_date ON shift_assignments(date);

ALTER TABLE employees ADD COLUMN default_shift_id INTEGER REFERENCES shifts(id);

-- Ca tại thời điểm chấm (date của lượt = NGÀY BẮT ĐẦU ca; ca đêm chấm ra sáng hôm sau).
ALTER TABLE checkins ADD COLUMN shift_code TEXT;
ALTER TABLE checkins ADD COLUMN shift_name TEXT;
ALTER TABLE checkins ADD COLUMN shift_start TEXT;
ALTER TABLE checkins ADD COLUMN shift_end TEXT;
ALTER TABLE checkins ADD COLUMN shift_break_start TEXT;
ALTER TABLE checkins ADD COLUMN shift_break_end TEXT;

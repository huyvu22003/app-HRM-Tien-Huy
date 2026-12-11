-- Cho phép công nhân chọn đầy đủ loại nghỉ trên đơn phép.
-- Production áp bước tương đương qua api/src/migrate.ts.

CREATE TABLE leave_requests_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER REFERENCES employees(id),
  type_code TEXT NOT NULL CHECK(type_code IN ('PN','PB','VR','TS','PC','PT','TNLD','NL','KP')),
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  days REAL NOT NULL,
  reason TEXT,
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending','approved_l1','approved_l2','approved','rejected')),
  current_step INTEGER DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  approved_l1_by INTEGER REFERENCES users(id),
  approved_l1_at TEXT,
  approved_l2_by INTEGER REFERENCES users(id),
  approved_l2_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  applied INTEGER DEFAULT 0,
  approved_l3_by INTEGER REFERENCES users(id),
  approved_l3_at TEXT,
  rejected_by INTEGER REFERENCES users(id),
  rejected_at TEXT,
  rejected_step INTEGER,
  rejection_reason TEXT
);

INSERT INTO leave_requests_new
  (id, employee_id, type_code, from_date, to_date, days, reason, status, current_step,
   created_by, approved_l1_by, approved_l1_at, approved_l2_by, approved_l2_at, created_at,
   applied, approved_l3_by, approved_l3_at, rejected_by, rejected_at, rejected_step, rejection_reason)
SELECT id, employee_id, type_code, from_date, to_date, days, reason, status, current_step,
       created_by, approved_l1_by, approved_l1_at, approved_l2_by, approved_l2_at, created_at,
       applied, approved_l3_by, approved_l3_at, rejected_by, rejected_at, rejected_step, rejection_reason
FROM leave_requests;

DROP TABLE leave_requests;
ALTER TABLE leave_requests_new RENAME TO leave_requests;

import type { Env } from "./middleware/auth";

/**
 * Trình migrate CSDL chạy TRONG Worker (tự động khi deploy).
 *
 * GitHub Actions chỉ chạy `wrangler deploy` chứ không áp migration, còn
 * `wrangler d1 migrations apply` lại chạy lại toàn bộ file 001–010 trên DB
 * production (vốn migrate thủ công) gây lỗi "table/column đã tồn tại". Nên ở đây
 * mỗi isolate mới (sau mỗi lần deploy) tự áp các BƯỚC còn thiếu và ghi sổ vào
 * bảng schema_migrations.
 *
 * QUY TẮC: mỗi bước phải IDEMPOTENT (chạy lại vẫn an toàn) —
 *   - Bảng: CREATE TABLE IF NOT EXISTS
 *   - Cột : kiểm tra PRAGMA rồi mới ALTER TABLE ADD COLUMN
 * Thêm bước mới vào CUỐI mảng STEPS, không sửa id của bước cũ.
 */

let ensured = false;

async function hasColumn(env: Env, table: string, col: string): Promise<boolean> {
  const info = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  return info.results.some((c) => c.name === col);
}

async function addColumn(env: Env, table: string, col: string, type: string): Promise<void> {
  if (!(await hasColumn(env, table, col))) {
    await env.DB.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

const STEPS: { id: string; run: (env: Env) => Promise<void> }[] = [
  {
    id: "009_overtime_daily",
    run: async (env) => {
      await env.DB.exec(
        "CREATE TABLE IF NOT EXISTS overtime_daily (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, period TEXT NOT NULL, day INTEGER NOT NULL, hours REAL NOT NULL DEFAULT 0, note TEXT, UNIQUE(employee_id, period, day))",
      );
      await env.DB.exec(
        "CREATE INDEX IF NOT EXISTS idx_ot_daily_emp_period ON overtime_daily(employee_id, period)",
      );
    },
  },
  {
    id: "010_employee_specialization",
    run: async (env) => {
      await addColumn(env, "employees", "specialization", "TEXT");
    },
  },
  {
    id: "011_attendance_leave_types",
    run: async (env) => {
      await addColumn(env, "attendance", "pc", "REAL DEFAULT 0"); // phép cưới
      await addColumn(env, "attendance", "pts", "REAL DEFAULT 0"); // phép thai sản
      await addColumn(env, "attendance", "pt", "REAL DEFAULT 0"); // phép tang
      await addColumn(env, "attendance", "tnld", "REAL DEFAULT 0"); // tai nạn lao động
    },
  },
  {
    id: "012_overtime_no_meal",
    run: async (env) => {
      await addColumn(env, "overtime_daily", "no_meal", "INTEGER DEFAULT 0"); // buổi OT không tính cơm
    },
  },
  {
    id: "013_maternity_tracking",
    run: async (env) => {
      await addColumn(env, "maternity_leaves", "notified_date", "TEXT");
      await addColumn(env, "maternity_leaves", "due_date", "TEXT");
      await addColumn(env, "maternity_leaves", "note", "TEXT");
      await env.DB.exec(
        "CREATE TABLE IF NOT EXISTS prenatal_checkups (id INTEGER PRIMARY KEY AUTOINCREMENT, maternity_id INTEGER NOT NULL, seq INTEGER NOT NULL, checkup_date TEXT, days REAL NOT NULL DEFAULT 1, special INTEGER NOT NULL DEFAULT 0, doc_submitted INTEGER NOT NULL DEFAULT 0, note TEXT, UNIQUE(maternity_id, seq))",
      );
      await env.DB.exec(
        "CREATE INDEX IF NOT EXISTS idx_prenatal_maternity ON prenatal_checkups(maternity_id)",
      );
    },
  },
  {
    id: "014_prenatal_doc_file",
    run: async (env) => {
      await addColumn(env, "prenatal_checkups", "doc_key", "TEXT"); // key tệp giấy BHXH trên R2
      await addColumn(env, "prenatal_checkups", "doc_name", "TEXT"); // tên gốc tệp để hiển thị
    },
  },
  {
    id: "015_leave_applied_flag",
    run: async (env) => {
      // Đánh dấu đơn nghỉ đã duyệt đã được áp vào bảng chấm công (tránh cộng trùng).
      await addColumn(env, "leave_requests", "applied", "INTEGER DEFAULT 0");
    },
  },
  {
    id: "016_prenatal_applied_flag",
    run: async (env) => {
      // Đánh dấu lần khám thai đã được áp vào bảng chấm công (cột PTS).
      await addColumn(env, "prenatal_checkups", "applied", "INTEGER DEFAULT 0");
    },
  },
  {
    id: "017_selfie_checkins",
    run: async (env) => {
      // Chấm công selfie có định vị (mỗi nhân viên 1 dòng/ngày; vào & ra).
      await env.DB.exec(
        "CREATE TABLE IF NOT EXISTS checkins (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, date TEXT NOT NULL, time_in TEXT, time_out TEXT, lat REAL, lng REAL, accuracy REAL, photo_key TEXT, photo_out_key TEXT, workplace TEXT, created_at TEXT DEFAULT (datetime('now')), UNIQUE(employee_id, date))",
      );
      await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_checkins_emp_date ON checkins(employee_id, date)");
    },
  },
  {
    id: "018_daily_reports",
    run: async (env) => {
      // Báo cáo công việc ngày (nhân viên nộp; tổ trưởng/HR xác nhận).
      await env.DB.exec(
        "CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, date TEXT NOT NULL, content TEXT NOT NULL, quantity REAL DEFAULT 0, ng_count REAL DEFAULT 0, note TEXT, status TEXT DEFAULT 'pending', submitted_at TEXT DEFAULT (datetime('now')), verified_by INTEGER, verified_at TEXT)",
      );
      await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(date)");
      await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_reports_emp ON reports(employee_id)");
    },
  },

  {
    id: "019_link_hr_it_accounts",
    run: async (env) => {
      // Gắn tài khoản test HR/IT với đúng hồ sơ nhân viên và số điện thoại trong danh sách.
      await env.DB.prepare(
        `UPDATE users
         SET employee_id = (SELECT id FROM employees WHERE code = '0088'),
             phone = (SELECT phone FROM employees WHERE code = '0088'),
             updated_at = datetime('now')
         WHERE phone IN ('0909000002', '0985040797')
            OR employee_id = (SELECT id FROM employees WHERE code = '0088')`,
      ).run();
      await env.DB.prepare(
        `UPDATE employees
         SET phone = '0937454099',
             updated_at = datetime('now')
         WHERE code = 'IT-001'`,
      ).run();
      await env.DB.prepare(
        `UPDATE users
         SET employee_id = (SELECT id FROM employees WHERE code = 'IT-001'),
             phone = '0937454099',
             updated_at = datetime('now')
         WHERE phone IN ('0909000005', '0966703958', '0937454099')
            OR employee_id = (SELECT id FROM employees WHERE code = 'IT-001')`,
      ).run();
    },
  },
  {
    id: "020_ensure_hr_it_accounts",
    run: async (env) => {
      // Migration 019 only updated existing rows. Some production databases do
      // not contain the legacy HR row, so upsert the two canonical accounts.
      const defaultPasswordHash =
        "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92";
      await env.DB.prepare(
        `INSERT INTO users (employee_id, phone, password_hash, role, active)
         VALUES ((SELECT id FROM employees WHERE code = '0088'), '0985040797', ?, 'hr', 1)
         ON CONFLICT(phone) DO UPDATE SET
           employee_id = excluded.employee_id,
           password_hash = excluded.password_hash,
           role = excluded.role,
           active = 1,
           updated_at = datetime('now')`,
      ).bind(defaultPasswordHash).run();
      await env.DB.prepare(
        `INSERT INTO users (employee_id, phone, password_hash, role, active)
         VALUES ((SELECT id FROM employees WHERE code = 'IT-001'), '0937454099', ?, 'super', 1)
         ON CONFLICT(phone) DO UPDATE SET
           employee_id = excluded.employee_id,
           password_hash = excluded.password_hash,
           role = excluded.role,
           active = 1,
           updated_at = datetime('now')`,
      ).bind(defaultPasswordHash).run();
    },
  },
  {
    id: "021_ensure_it_employee_link",
    run: async (env) => {
      await env.DB.prepare(
        `INSERT INTO employees (code, name, phone, position, status)
         VALUES ('IT-001', '_Huy (IT)', '0937454099', 'Quản trị hệ thống', 'Đang làm việc')
         ON CONFLICT(code) DO UPDATE SET
           name = excluded.name,
           phone = excluded.phone,
           position = excluded.position,
           status = excluded.status,
           updated_at = datetime('now')`,
      ).run();
      await env.DB.prepare(
        `UPDATE users
         SET employee_id = (SELECT id FROM employees WHERE code = 'IT-001'),
             updated_at = datetime('now')
         WHERE phone = '0937454099'`,
      ).run();
    },
  },
  {
    id: "022_salary_advances_2026_09",
    run: async (env) => {
      await env.DB.prepare("INSERT OR IGNORE INTO compensation (employee_id) SELECT id FROM employees WHERE status = 'Đang làm việc'").run();
      await env.DB.prepare("UPDATE compensation SET advance = 0, advance_ck = 0, advance_tm = 0 WHERE employee_id IN (SELECT id FROM employees WHERE status = 'Đang làm việc')").run();
      const advances: Array<[string, number]> = [
        ["0006", 3000000],
        ["0007", 3000000],
        ["0037", 2500000],
        ["0016", 5000000],
        ["0038", 4000000],
        ["0033", 3000000],
        ["0021", 5000000],
        ["0067", 1000000],
        ["0024", 3000000],
        ["0065", 4000000],
        ["0073", 3000000],
        ["0068", 3000000],
        ["0039", 4000000],
        ["0057", 1000000],
        ["0077", 3500000],
        ["0027", 5000000],
        ["0028", 3000000],
        ["0012", 3000000],
        ["0082", 2000000],
        ["0078", 3000000],
        ["0100", 3000000],
        ["0107", 3000000],
        ["0169", 2000000],
        ["0172", 3000000],
        ["0187", 5000000],
        ["0202", 5000000],
        ["0184", 2000000],
        ["0197", 5000000],
        ["0173", 2000000],
        ["0261", 3000000],
        ["0176", 3000000],
        ["0258", 3000000],
      ];
      for (const [code, amount] of advances) {
        await env.DB.prepare(
          `UPDATE compensation SET advance = ?, advance_ck = ?, advance_tm = 0 WHERE employee_id = (SELECT id FROM employees WHERE code = ?)`,
        ).bind(amount, amount, code).run();
      }
    },
  },
  {
    id: "023_insurance_manual_overrides",
    run: async (env) => {
      await addColumn(env, "insurance", "bhxh_manual", "REAL");
      await addColumn(env, "insurance", "bhyt_manual", "REAL");
      await addColumn(env, "insurance", "bhtn_manual", "REAL");
    },
  },
  {
    id: "024_password_lifecycle",
    run: async (env) => {
      await addColumn(env, "users", "must_change_password", "INTEGER DEFAULT 0");
      await addColumn(env, "users", "password_changed_at", "TEXT");
      await addColumn(env, "users", "token_version", "INTEGER DEFAULT 0");
      await addColumn(env, "users", "temporary_password_expires_at", "TEXT");
      // Chỉ buộc đổi với tài khoản còn dùng đúng mật khẩu mặc định cũ.
      await env.DB.prepare(
        `UPDATE users
         SET must_change_password = 1,
             token_version = COALESCE(token_version, 0) + 1,
             updated_at = datetime('now')
         WHERE password_hash = '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92'`,
      ).run();
    },
  },
  {
    id: "025_remove_demo_accounts",
    run: async (env) => {
      const demoUsers = "SELECT id FROM users WHERE phone IN ('0909000001', '0909000003', '0909000004')";
      // Giữ lịch sử nghiệp vụ nhưng bỏ liên kết tới các tài khoản demo trước khi xóa.
      await env.DB.exec(`
        UPDATE leave_requests SET created_by = NULL WHERE created_by IN (${demoUsers});
        UPDATE leave_requests SET approved_l1_by = NULL WHERE approved_l1_by IN (${demoUsers});
        UPDATE leave_requests SET approved_l2_by = NULL WHERE approved_l2_by IN (${demoUsers});
        UPDATE kpi_scores SET signed_l1_by = NULL WHERE signed_l1_by IN (${demoUsers});
        UPDATE kpi_scores SET signed_l2_by = NULL WHERE signed_l2_by IN (${demoUsers});
        UPDATE period_close SET signed_l1_by = NULL WHERE signed_l1_by IN (${demoUsers});
        UPDATE period_close SET signed_l2_by = NULL WHERE signed_l2_by IN (${demoUsers});
        UPDATE notifications SET user_id = NULL WHERE user_id IN (${demoUsers});
        UPDATE audit_log SET user_id = NULL WHERE user_id IN (${demoUsers});
        UPDATE rewards SET proposed_by = NULL WHERE proposed_by IN (${demoUsers});
        UPDATE rewards SET approved_by = NULL WHERE approved_by IN (${demoUsers});
        DELETE FROM users WHERE phone IN ('0909000001', '0909000003', '0909000004');
      `);
    },
  },
  {
    id: "026_remove_duplicate_hr_account",
    run: async (env) => {
      const canonicalHr = "SELECT id FROM users WHERE phone = '0903373178'";
      const duplicateHr = "SELECT id FROM users WHERE phone = '0985040797'";
      const canonicalExists = "EXISTS (SELECT 1 FROM users WHERE phone = '0903373178')";
      await env.DB.exec(`
        UPDATE leave_requests SET created_by = (${canonicalHr}) WHERE created_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE leave_requests SET approved_l1_by = (${canonicalHr}) WHERE approved_l1_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE leave_requests SET approved_l2_by = (${canonicalHr}) WHERE approved_l2_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE kpi_scores SET signed_l1_by = (${canonicalHr}) WHERE signed_l1_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE kpi_scores SET signed_l2_by = (${canonicalHr}) WHERE signed_l2_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE period_close SET signed_l1_by = (${canonicalHr}) WHERE signed_l1_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE period_close SET signed_l2_by = (${canonicalHr}) WHERE signed_l2_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE notifications SET user_id = (${canonicalHr}) WHERE user_id IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE audit_log SET user_id = (${canonicalHr}) WHERE user_id IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE rewards SET proposed_by = (${canonicalHr}) WHERE proposed_by IN (${duplicateHr}) AND ${canonicalExists};
        UPDATE rewards SET approved_by = (${canonicalHr}) WHERE approved_by IN (${duplicateHr}) AND ${canonicalExists};
        DELETE FROM users WHERE phone = '0985040797' AND ${canonicalExists};
      `);
    },
  },
  {
    id: "027_special_account_profiles",
    run: async (env) => {
      await addColumn(env, "users", "account_type", "TEXT DEFAULT 'employee'");
      await addColumn(env, "users", "display_name", "TEXT");
      await addColumn(env, "users", "title", "TEXT");
    },
  },
  {
    id: "028_salary_manual_pit",
    run: async (env) => {
      await addColumn(env, "compensation", "pit_manual", "REAL DEFAULT 0");
    },
  },
  {
    id: "029_checkin_face_verification",
    run: async (env) => {
      await addColumn(env, "checkins", "face_similarity", "REAL");
      await addColumn(env, "checkins", "face_real", "REAL");
      await addColumn(env, "checkins", "face_live", "REAL");
    },
  },
  {
    id: "030_sync_resignation_status",
    run: async (env) => {
      await env.DB.prepare(
        `UPDATE employees
         SET status = 'Nghỉ việc', updated_at = datetime('now')
         WHERE resign_date IS NOT NULL
           AND trim(resign_date) <> ''
           AND status <> 'Nghỉ việc'`,
      ).run();
    },
  },
  {
    id: "031_three_step_leave_approval",
    run: async (env) => {
      await addColumn(env, "leave_requests", "approved_l3_by", "INTEGER REFERENCES users(id)");
      await addColumn(env, "leave_requests", "approved_l3_at", "TEXT");
      // Chuẩn hóa các đơn từng được HR duyệt vượt cấp: thiếu tổ trưởng thì quay
      // về bước 1; đủ tổ trưởng + HR thì chờ BGĐ ở bước 3.
      await env.DB.prepare(
        `UPDATE leave_requests
         SET status = 'pending', current_step = 1,
             approved_l2_by = NULL, approved_l2_at = NULL
         WHERE status = 'approved' AND approved_l1_by IS NULL`,
      ).run();
      await env.DB.prepare(
        `UPDATE leave_requests
         SET status = 'approved_l1', current_step = 2
         WHERE status = 'approved'
           AND approved_l1_by IS NOT NULL AND approved_l2_by IS NULL`,
      ).run();
      await env.DB.prepare(
        `UPDATE leave_requests
         SET status = 'approved_l2', current_step = 3
         WHERE status = 'approved'
           AND approved_l1_by IS NOT NULL AND approved_l2_by IS NOT NULL
           AND approved_l3_by IS NULL`,
      ).run();
    },
  },
  {
    id: "032_leave_rejection_details",
    run: async (env) => {
      await addColumn(env, "leave_requests", "rejected_by", "INTEGER REFERENCES users(id)");
      await addColumn(env, "leave_requests", "rejected_at", "TEXT");
      await addColumn(env, "leave_requests", "rejected_step", "INTEGER");
      await addColumn(env, "leave_requests", "rejection_reason", "TEXT");
    },
  },
  {
    id: '033_isolated_it_selfie_test',
    run: async (env) => {
      // Physically separate test data: no changes to checkins/attendance/payroll.
      await env.DB.exec("CREATE TABLE IF NOT EXISTS selfie_test_profiles (user_id INTEGER PRIMARY KEY, photo_key TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')))");
      await env.DB.exec("CREATE TABLE IF NOT EXISTS selfie_test_checkins (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, date TEXT NOT NULL, time_in TEXT, time_out TEXT, lat REAL, lng REAL, accuracy REAL, photo_key TEXT, photo_out_key TEXT, workplace TEXT, face_similarity REAL, face_real REAL, face_live REAL, created_at TEXT DEFAULT (datetime('now')), UNIQUE(user_id, date))");
    },
  },
  {
    id: "034_expand_leave_request_types",
    run: async (env) => {
      const definition = await env.DB.prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'leave_requests'",
      ).first<{ sql: string | null }>();
      const sql = definition?.sql ?? "";
      if (!sql.includes("CHECK(type_code") || (sql.includes("'PC'") && sql.includes("'PT'") && sql.includes("'TNLD'"))) return;

      await env.DB.prepare("DROP TABLE IF EXISTS leave_requests_new").run();
      await env.DB.prepare(
        `CREATE TABLE leave_requests_new (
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
        )`,
      ).run();
      await env.DB.prepare(
        `INSERT INTO leave_requests_new
          (id, employee_id, type_code, from_date, to_date, days, reason, status, current_step,
           created_by, approved_l1_by, approved_l1_at, approved_l2_by, approved_l2_at, created_at,
           applied, approved_l3_by, approved_l3_at, rejected_by, rejected_at, rejected_step, rejection_reason)
         SELECT id, employee_id, type_code, from_date, to_date, days, reason, status, current_step,
                created_by, approved_l1_by, approved_l1_at, approved_l2_by, approved_l2_at, created_at,
                applied, approved_l3_by, approved_l3_at, rejected_by, rejected_at, rejected_step, rejection_reason
         FROM leave_requests`,
      ).run();
      await env.DB.prepare("DROP TABLE leave_requests").run();
      await env.DB.prepare("ALTER TABLE leave_requests_new RENAME TO leave_requests").run();
    },
  },
  {
    // Chỉ THÊM cột/chỉ mục (không sửa dữ liệu cũ, chạy lại an toàn):
    // - leave_requests.ts_kind: lý do của đơn thai sản (checkup = khám thai
    //   định kỳ, medical = bệnh lý thai / y tế khác, birth = nghỉ sinh).
    // - prenatal_checkups.leave_request_id: lần khám được ghi tự động từ đơn
    //   nghỉ nào — đơn đó đã cộng công PTS nên lần khám không được áp lại.
    // LƯU Ý: nếu sau này dựng lại bảng leave_requests (kiểu bước 034), phải giữ
    // cột ts_kind trong danh sách cột.
    id: "035_maternity_leave_link",
    run: async (env) => {
      await addColumn(env, "leave_requests", "ts_kind", "TEXT");
      await addColumn(env, "prenatal_checkups", "leave_request_id", "INTEGER");
      await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_prenatal_leave ON prenatal_checkups(leave_request_id)");
    },
  },
  {
    // Chấm công "chụp – lưu – đối chiếu sau" + gắn tài khoản với 1 điện thoại.
    // Chỉ THÊM cột (không sửa dữ liệu cũ, chạy lại an toàn):
    // - users.device_*: điện thoại được phép chấm công (gắn ở lượt chấm đầu, HR gỡ).
    // - checkins.face_similarity_out: điểm giống ảnh hồ sơ của ảnh chấm ra
    //   (face_similarity giữ cho ảnh chấm vào).
    // - checkins.review_*: HR xác nhận ảnh đúng người / không đúng.
    id: "036_checkin_photo_device",
    run: async (env) => {
      await addColumn(env, "users", "device_id", "TEXT");
      await addColumn(env, "users", "device_label", "TEXT");
      await addColumn(env, "users", "device_bound_at", "TEXT");
      await addColumn(env, "checkins", "face_similarity_out", "REAL");
      await addColumn(env, "checkins", "device_id", "TEXT");
      await addColumn(env, "checkins", "review_status", "TEXT");
      await addColumn(env, "checkins", "review_note", "TEXT");
      await addColumn(env, "checkins", "reviewed_by", "INTEGER");
      await addColumn(env, "checkins", "reviewed_at", "TEXT");
    },
  },
  {
    id: "037_checkin_out_location",
    run: async (env) => {
      await addColumn(env, "checkins", "lat_out", "REAL");
      await addColumn(env, "checkins", "lng_out", "REAL");
      await addColumn(env, "checkins", "accuracy_out", "REAL");
      await addColumn(env, "checkins", "workplace_out", "TEXT");
    },
  },
  {
    // Dữ liệu cũ mặc định manual để đồng bộ selfie không ghi đè dữ liệu HR.
    id: "038_attendance_checkin_source",
    run: async (env) => {
      await addColumn(env, "attendance", "source", "TEXT DEFAULT 'manual'");
    },
  },
  {
    // Điểm chống ảnh giả cho lượt ra ca (lượt vào dùng face_real/face_live có sẵn).
    id: "039_checkin_out_antispoof",
    run: async (env) => {
      await addColumn(env, "checkins", "face_real_out", "REAL");
      await addColumn(env, "checkins", "face_live_out", "REAL");
    },
  },
  {
    // Thông báo đẩy nhắc chấm công: máy đã bật nhắc + nhật ký đã nhắc (chống gửi trùng).
    id: "040_push_reminders",
    run: async (env) => {
      await env.DB.exec("CREATE TABLE IF NOT EXISTS push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, user_agent TEXT, fail_count INTEGER DEFAULT 0, last_success_at TEXT, created_at TEXT DEFAULT (datetime('now')))");
      await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id)");
      await env.DB.exec("CREATE TABLE IF NOT EXISTS push_reminder_log (user_id INTEGER NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, sent_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (user_id, date, kind))");
    },
  },
  {
    // Ca làm việc: danh mục ca, ca mặc định từng người, lịch xếp ca theo ngày,
    // và "chụp" ca vào mỗi lượt chấm (đổi ca sau này không làm sai công cũ).
    id: "041_work_shifts",
    run: async (env) => {
      await env.DB.exec("CREATE TABLE IF NOT EXISTS shifts (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, break_start TEXT, break_end TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))");
      await env.DB.exec("INSERT OR IGNORE INTO shifts (code, name, start_time, end_time, break_start, break_end) VALUES ('HC', 'Hành chính', '07:30', '16:30', '12:00', '13:00')");
      await env.DB.exec("CREATE TABLE IF NOT EXISTS shift_assignments (employee_id INTEGER NOT NULL REFERENCES employees(id), date TEXT NOT NULL, shift_id INTEGER REFERENCES shifts(id), off INTEGER NOT NULL DEFAULT 0, assigned_by INTEGER REFERENCES users(id), updated_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (employee_id, date))");
      await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_shift_assignments_date ON shift_assignments(date)");
      await addColumn(env, "employees", "default_shift_id", "INTEGER REFERENCES shifts(id)");
      for (const col of ["shift_code", "shift_name", "shift_start", "shift_end", "shift_break_start", "shift_break_end"]) {
        await addColumn(env, "checkins", col, "TEXT");
      }
    },
  },
  {
    // Đơn cũ của bộ phận không có người duyệt cấp 1 không được để treo. Chỉ
    // chuyển các đơn còn pending; các đơn đã được xử lý giữ nguyên lịch sử.
    id: "042_skip_missing_leave_level_one",
    run: async (env) => {
      await env.DB.prepare(
        `UPDATE leave_requests
         SET status = 'approved_l1', current_step = 2
         WHERE status = 'pending'
           AND (
             SELECT COALESCE(
               (
                 SELECT direct_manager.id FROM employees direct_manager
                 WHERE direct_manager.id = e.manager_employee_id
                   AND direct_manager.department_id = e.department_id
                   AND direct_manager.status = 'Đang làm việc'
                   AND (
                     direct_manager.position LIKE '%Tổ trưởng%'
                     OR direct_manager.level LIKE '%Tổ trưởng%'
                     OR direct_manager.position LIKE '%Trưởng phòng%'
                     OR direct_manager.level LIKE '%Trưởng phòng%'
                   )
                 LIMIT 1
               ),
               (
                 SELECT team_lead.id FROM employees team_lead
                 WHERE team_lead.department_id = e.department_id
                   AND team_lead.status = 'Đang làm việc'
                   AND (team_lead.position LIKE '%Tổ trưởng%' OR team_lead.level LIKE '%Tổ trưởng%')
                 ORDER BY team_lead.id LIMIT 1
               ),
               (
                 SELECT configured_head.id FROM employees configured_head
                 WHERE configured_head.id = d.head_employee_id
                   AND configured_head.department_id = e.department_id
                   AND configured_head.status = 'Đang làm việc'
                 LIMIT 1
               ),
               (
                 SELECT department_head.id FROM employees department_head
                 WHERE department_head.department_id = e.department_id
                   AND department_head.status = 'Đang làm việc'
                   AND (department_head.position LIKE '%Trưởng phòng%' OR department_head.level LIKE '%Trưởng phòng%')
                 ORDER BY department_head.id LIMIT 1
               )
             )
             FROM employees e
             LEFT JOIN departments d ON d.id = e.department_id
             WHERE e.id = leave_requests.employee_id
           ) IS NULL`,
      ).run();
    },
  },
];

/** Áp các bước migrate còn thiếu (một lần cho mỗi isolate). */
export async function ensureSchema(env: Env): Promise<void> {
  if (ensured) return;
  await env.DB.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')))",
  );
  const done = await env.DB.prepare("SELECT id FROM schema_migrations").all<{ id: string }>();
  const applied = new Set(done.results.map((r) => r.id));
  for (const step of STEPS) {
    if (applied.has(step.id)) continue;
    await step.run(env);
    await env.DB.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES (?)")
      .bind(step.id)
      .run();
  }
  ensured = true;
}

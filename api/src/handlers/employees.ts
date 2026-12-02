import type { Env } from "../middleware/auth";
import { json, error, readJson, getParams } from "../utils";
import { getActorEmployeeScope } from "./access-scope";

// Các trường lương/BHXH/định danh nhạy cảm — chỉ super/hr được xem. Các vai trò
// khác (lead/staff) vẫn đọc được danh sách nhân viên nhưng bị ẩn các trường này.
const SENSITIVE_EMP_KEYS = [
  "base_salary", "allowance", "dependents", "responsibility_salary", "gas_allowance",
  "attendance_bonus", "salary_base", "ins_status", "ins_salary_base",
  "cccd", "bank", "tax_code",
];

function canSeeSensitive(role: string): boolean {
  return role === "super" || role === "hr";
}

function stripSensitive<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row };
  for (const k of SENSITIVE_EMP_KEYS) delete (out as Record<string, unknown>)[k];
  return out;
}

export async function listEmployees(request: Request, env: Env, role = "", userId = 0): Promise<Response> {
  const url = new URL(request.url);
  const params = getParams(url);
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(params.pageSize || "20", 10) || 20));
  const search = (params.search || params.q || "").trim();
  const departmentId = params.departmentId || params.department;

  const conditions: string[] = [];
  const args: unknown[] = [];

  if (role === "staff" || role === "lead") {
    const actor = await getActorEmployeeScope(env, userId);
    if (role === "staff") {
      if (!actor.employeeId) return json({ data: [], total: 0, page: 1, pageSize, totalPages: 1 });
      conditions.push("e.id = ?");
      args.push(actor.employeeId);
    } else {
      if (actor.departmentId == null) return json({ data: [], total: 0, page: 1, pageSize, totalPages: 1 });
      conditions.push("e.department_id = ?");
      args.push(actor.departmentId);
    }
  }

  if (search) {
    conditions.push("(e.name LIKE ? OR e.code LIKE ? OR e.phone LIKE ?)");
    const like = `%${search}%`;
    args.push(like, like, like);
  }
  if (departmentId) {
    conditions.push("e.department_id = ?");
    args.push(departmentId);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const countRow = await env.DB.prepare(
    `SELECT COUNT(*) as total FROM employees e ${where}`
  )
    .bind(...args)
    .first<{ total: number }>();
  const total = countRow?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const offset = (Math.min(page, totalPages) - 1) * pageSize;

  const { results } = await env.DB.prepare(
    `SELECT e.*, d.name as department_name, manager_employee.name as manager_name,
            c.dependents, c.base_salary, c.allowance,
            c.responsibility_salary, c.gas_allowance, c.attendance_bonus,
            ins.status as ins_status, ins.salary_base as ins_salary_base
     FROM employees e
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN employees manager_employee ON manager_employee.id = e.manager_employee_id
     LEFT JOIN compensation c ON c.employee_id = e.id
     LEFT JOIN insurance ins ON ins.employee_id = e.id
     ${where}
     ORDER BY e.id
     LIMIT ? OFFSET ?`
  )
    .bind(...args, pageSize, offset)
    .all();

  const data = canSeeSensitive(role)
    ? results
    : (results as Record<string, unknown>[]).map(stripSensitive);
  return json({ data, total, page, pageSize, totalPages });
}

export async function getEmployee(request: Request, env: Env, id: string, role = "", userId = 0): Promise<Response> {
  const actor = role === "staff" || role === "lead" ? await getActorEmployeeScope(env, userId) : null;
  if (role === "staff" && actor?.employeeId !== Number(id)) return error("Bạn không có quyền xem nhân viên này.", 403);
  if (role === "lead") {
    const target = await env.DB.prepare("SELECT department_id FROM employees WHERE id = ?")
      .bind(id)
      .first<{ department_id: number | null }>();
    if (actor?.departmentId == null || target?.department_id !== actor.departmentId) {
      return error("Bạn chỉ được xem nhân viên thuộc bộ phận của mình.", 403);
    }
  }
  const employee = await env.DB.prepare(
    `SELECT e.*, d.name as department_name, manager_employee.name as manager_name
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN employees manager_employee ON manager_employee.id = e.manager_employee_id
     WHERE e.id = ?`
  )
    .bind(id)
    .first();
  if (!employee) return error("Không tìm thấy nhân viên", 404);

  // Vai trò không đủ: ẩn toàn bộ lương/BHXH + trường định danh nhạy cảm.
  if (!canSeeSensitive(role)) {
    return json({ employee: stripSensitive(employee as Record<string, unknown>), compensation: null, insurance: null });
  }

  const compensation = await env.DB.prepare("SELECT * FROM compensation WHERE employee_id = ?")
    .bind(id)
    .first();
  const insurance = await env.DB.prepare("SELECT * FROM insurance WHERE employee_id = ?")
    .bind(id)
    .first();

  return json({ employee, compensation, insurance });
}

interface CompensationBody {
  baseSalary?: number;
  allowance?: number;
  dependents?: number;
  responsibilitySalary?: number;
  gasAllowance?: number;
  attendanceBonus?: number;
}

interface InsuranceBody {
  status?: string;
  insCode?: string;
  bhxhBook?: string;
  bhytCode?: string;
  bhytClinic?: string;
  startDate?: string;
  salaryBase?: number;
}

interface EmployeeBody {
  code?: string;
  name?: string;
  gender?: string;
  dob?: string;
  phone?: string;
  cccd?: string;
  address?: string;
  email?: string;
  departmentId?: number | null;
  departmentName?: string;
  position?: string;
  workplace?: string;
  contractType?: string;
  contractEnd?: string;
  resignDate?: string | null;
  bhxhNo?: string | null;
  joinDate?: string;
  status?: string;
  manager?: string;
  level?: string;
  bank?: string;
  taxCode?: string;
  specialization?: string | null;
  photoUrl?: string | null;
  compensation?: CompensationBody;
  insurance?: InsuranceBody;
}

export function normalizeEmploymentState(input: {
  status?: string;
  resignDate?: string | null;
  existingResignDate?: string | null;
  today?: string;
}): { status?: string; resignDate?: string | null } {
  const dateWasProvided = input.resignDate !== undefined;
  const normalizedDate = typeof input.resignDate === "string"
    ? input.resignDate.trim() || null
    : input.resignDate;
  const today = input.today ?? new Date().toISOString().slice(0, 10);

  if (normalizedDate) {
    return { status: "Nghỉ việc", resignDate: normalizedDate };
  }
  if (input.status === "Nghỉ việc") {
    return { status: "Nghỉ việc", resignDate: input.existingResignDate || today };
  }
  if (dateWasProvided && normalizedDate === null) {
    return { status: input.status ?? "Đang làm việc", resignDate: null };
  }
  return { status: input.status, resignDate: input.resignDate };
}

// CI không tự chạy migration nên đảm bảo cột mở rộng tồn tại theo kiểu "thêm nếu
// chưa có" (SQLite không hỗ trợ ADD COLUMN IF NOT EXISTS → kiểm tra qua PRAGMA).
let employeeColsEnsured = false;
async function ensureEmployeeColumns(env: Env): Promise<void> {
  if (employeeColsEnsured) return;
  const info = await env.DB.prepare("PRAGMA table_info(employees)").all<{ name: string }>();
  const names = new Set(info.results.map((c) => c.name));
  if (!names.has("specialization")) {
    await env.DB.exec("ALTER TABLE employees ADD COLUMN specialization TEXT");
  }
  employeeColsEnsured = true;
}

export async function createEmployee(request: Request, env: Env): Promise<Response> {
  const body = await readJson<EmployeeBody>(request);
  if (!body.code || !body.name) {
    return error("Thiếu mã nhân viên hoặc họ tên", 400);
  }

  const employment = normalizeEmploymentState({
    status: body.status ?? "Đang làm việc",
    resignDate: body.resignDate,
  });
  const result = await env.DB.prepare(
    `INSERT INTO employees
      (code, name, gender, dob, phone, cccd, address, email, department_id, position,
       workplace, contract_type, contract_end, join_date, resign_date, status, manager, level, bank, tax_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      body.code,
      body.name,
      body.gender ?? null,
      body.dob ?? null,
      body.phone ?? null,
      body.cccd ?? null,
      body.address ?? null,
      body.email ?? null,
      body.departmentId ?? null,
      body.position ?? null,
      body.workplace ?? null,
      body.contractType ?? null,
      body.contractEnd ?? null,
      body.joinDate ?? null,
      employment.resignDate ?? null,
      employment.status ?? "Đang làm việc",
      body.manager ?? null,
      body.level ?? null,
      body.bank ?? null,
      body.taxCode ?? null
    )
    .run();

  return json({ id: result.meta.last_row_id }, 201);
}

export async function importEmployees(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ employees?: Array<Record<string, unknown>>; mode?: string }>(request);
  const rows = Array.isArray(body.employees) ? body.employees : [];
  await ensureEmployeeColumns(env);
  // "replace" = đồng bộ sạch (xoá trắng ô trống + XOÁ VĨNH VIỄN NV vắng mặt).
  // "soft"    = đồng bộ mềm: NV vắng mặt được ĐÁNH DẤU "Nghỉ việc" nhưng GIỮ NGUYÊN
  //             dữ liệu (chấm công/lương/KPI của các kỳ trước không bị mất).
  const isReplace = body.mode === "replace";
  const isSoft = body.mode === "soft";
  const fileCodes = new Set<string>();
  let created = 0;
  let updated = 0;
  let deleted = 0;
  let resigned = 0;

  for (const r of rows) {
    const code = String(r.code ?? "").trim();
    const name = String(r.name ?? "").trim();
    if (!code || !name) continue;
    fileCodes.add(code);

    // Resolve department by name
    let departmentId: number | null = null;
    const deptName = String(r.department_name ?? r.department ?? "").trim();
    if (deptName) {
      const dept = await env.DB.prepare("SELECT id FROM departments WHERE name = ?")
        .bind(deptName)
        .first<{ id: number }>();
      departmentId = dept?.id ?? null;
    }

    const existing = await env.DB.prepare("SELECT id, status, resign_date FROM employees WHERE code = ?")
      .bind(code)
      .first<{ id: number; status: string | null; resign_date: string | null }>();

    // Chỉ nhận field CÓ MẶT trong dòng import (tránh ghi đè null lên dữ liệu cũ).
    const has = (k: string) => r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== "";
    const strField = (k: string) => String(r[k]).trim();
    const cols: Record<string, unknown> = {};
    for (const k of ["gender", "dob", "phone", "cccd", "address", "email", "position",
                     "workplace", "contract_type", "contract_end", "join_date", "resign_date", "status",
                     "manager", "level", "bank", "tax_code",
                     // Phase 2: các trường hồ sơ mở rộng
                     "resign_reason", "contract_date_1", "contract_date_2", "contract_date_3",
                     "birth_year", "birth_place", "education", "specialization", "temp_address",
                     "cccd_issue_date", "cccd_issue_place", "nationality", "religion", "ethnicity",
                     "bank_account", "bank_branch", "bhxh_no", "bhxh_increase_date",
                     "bhxh_decrease_date", "relative_name", "relative_relation", "relative_phone"]) {
      if (has(k)) cols[k] = strField(k);
      else if (isReplace) cols[k] = null; // đồng bộ sạch: xoá trắng ô trống trong file
    }
    // Trạng thái là trường chức năng — nếu file để trống thì mặc định "Đang làm việc".
    if (isReplace && !has("status")) cols.status = "Đang làm việc";
    const employment = normalizeEmploymentState({
      status: cols.status as string | undefined,
      resignDate: Object.prototype.hasOwnProperty.call(cols, "resign_date")
        ? cols.resign_date as string | null
        : undefined,
      existingResignDate: existing?.resign_date ?? null,
    });
    if (employment.status !== undefined) cols.status = employment.status;
    if (employment.resignDate !== undefined) cols.resign_date = employment.resignDate;
    if (deptName) cols.department_id = departmentId;
    else if (isReplace) cols.department_id = null;

    let empId: number;
    if (existing) {
      empId = existing.id;
      // name có thể đổi; luôn cho phép cập nhật name khi có.
      cols.name = name;
      const sets = Object.keys(cols).map((k) => `${k} = ?`).join(", ");
      if (sets) {
        await env.DB.prepare(`UPDATE employees SET ${sets} WHERE id = ?`)
          .bind(...Object.values(cols), existing.id)
          .run();
      }
      updated++;
    } else {
      const insertCols = { name, status: (cols.status as string) ?? "Đang làm việc", ...cols };
      const keys = ["code", ...Object.keys(insertCols)];
      const placeholders = keys.map(() => "?").join(", ");
      const res = await env.DB.prepare(`INSERT INTO employees (${keys.join(", ")}) VALUES (${placeholders})`)
        .bind(code, ...Object.values(insertCols))
        .run();
      empId = res.meta.last_row_id as number;
      created++;
    }

    // Lương / phụ cấp / người phụ thuộc → bảng compensation.
    const num = (k: string) => Number(String(r[k]).replace(/[^\d.-]/g, ""));
    const compMap: Record<string, string> = {
      base_salary: "base_salary", responsibility_salary: "responsibility_salary",
      allowance: "allowance", gas_allowance: "gas_allowance",
      attendance_bonus: "attendance_bonus", dependents: "dependents",
    };
    const comp: Record<string, number> = {};
    for (const k of Object.keys(compMap)) if (has(k) && !Number.isNaN(num(k))) comp[k] = num(k);
    // Đồng bộ sạch: ô lương để trống → 0 (ghi đè giá trị cũ).
    if (isReplace) for (const k of Object.keys(compMap)) if (!(k in comp)) comp[k] = 0;
    if (Object.keys(comp).length) {
      const existingComp = await env.DB.prepare("SELECT id FROM compensation WHERE employee_id = ?")
        .bind(empId).first<{ id: number }>();
      if (existingComp) {
        const sets = Object.keys(comp).map((k) => `${k} = ?`).join(", ");
        await env.DB.prepare(`UPDATE compensation SET ${sets} WHERE employee_id = ?`)
          .bind(...Object.values(comp), empId).run();
      } else {
        const keys = ["employee_id", ...Object.keys(comp)];
        const placeholders = keys.map(() => "?").join(", ");
        await env.DB.prepare(`INSERT INTO compensation (${keys.join(", ")}) VALUES (${placeholders})`)
          .bind(empId, ...Object.values(comp)).run();
      }
    }
  }

  // Đồng bộ sạch: xoá nhân viên KHÔNG có trong file (kèm dữ liệu con) để roster
  // khớp đúng file. Gỡ tham chiếu ngược trước để tránh lỗi khoá ngoại.
  if (isReplace) {
    const { results } = await env.DB.prepare("SELECT id, code FROM employees").all<{ id: number; code: string }>();
    const removed = (results ?? []).filter((e) => !fileCodes.has(String(e.code).trim())).map((e) => e.id);
    if (removed.length) {
      const ph = removed.map(() => "?").join(",");

      // Chỉ xoá ở các bảng con THỰC SỰ tồn tại. DB production migrate thủ công có
      // thể thiếu vài bảng; batch của D1 chạy nguyên khối nên một câu DELETE trỏ
      // bảng không tồn tại sẽ làm HỎNG TOÀN BỘ thao tác xoá → nhân viên cũ không
      // bị xoá (roster phình ra). Lọc theo sqlite_master để tránh lỗi này.
      const tblRes = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
      const existingTables = new Set((tblRes.results ?? []).map((t) => t.name));
      const childCandidates = [
        "compensation", "insurance", "attendance", "overtime_daily", "checkins",
        "leave_requests", "leave_balances", "maternity_leaves", "kpi_scores",
        "employee_documents", "rewards", "improvement_plans", "employee_custom_values",
      ];
      const stmts = childCandidates
        .filter((t) => existingTables.has(t))
        .map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE employee_id IN (${ph})`).bind(...removed));

      // Khám thai tham chiếu qua maternity_id → dọn trước khi xoá maternity_leaves.
      if (existingTables.has("prenatal_checkups") && existingTables.has("maternity_leaves")) {
        stmts.unshift(
          env.DB.prepare(`DELETE FROM prenatal_checkups WHERE maternity_id IN (SELECT id FROM maternity_leaves WHERE employee_id IN (${ph}))`).bind(...removed),
        );
      }

      stmts.push(env.DB.prepare(`UPDATE employees SET manager_employee_id = NULL WHERE manager_employee_id IN (${ph})`).bind(...removed));
      if (existingTables.has("departments")) stmts.push(env.DB.prepare(`UPDATE departments SET head_employee_id = NULL WHERE head_employee_id IN (${ph})`).bind(...removed));
      if (existingTables.has("users")) stmts.push(env.DB.prepare(`UPDATE users SET employee_id = NULL WHERE employee_id IN (${ph})`).bind(...removed));
      stmts.push(env.DB.prepare(`DELETE FROM employees WHERE id IN (${ph})`).bind(...removed));
      await env.DB.batch(stmts);
      deleted = removed.length;
    }
  }

  // Đồng bộ mềm: NV còn "đang làm" mà vắng mặt trong file → đánh dấu Nghỉ việc,
  // GIỮ NGUYÊN toàn bộ dữ liệu lịch sử. resign_date điền hôm nay nếu chưa có.
  if (isSoft) {
    const { results } = await env.DB.prepare("SELECT id, code FROM employees WHERE status != 'Nghỉ việc'").all<{ id: number; code: string }>();
    const toResign = (results ?? []).filter((e) => !fileCodes.has(String(e.code).trim())).map((e) => e.id);
    if (toResign.length) {
      const ph = toResign.map(() => "?").join(",");
      await env.DB.prepare(
        `UPDATE employees SET status = 'Nghỉ việc', resign_date = COALESCE(NULLIF(resign_date, ''), date('now')) WHERE id IN (${ph})`,
      )
        .bind(...toResign)
        .run();
      resigned = toResign.length;
    }
  }

  return json({ success: true, created, updated, deleted, resigned });
}

/** Xoá 1 nhân viên + dữ liệu con (chấm công, lương, BH, KPI, nghỉ phép…). */
export async function deleteEmployee(_request: Request, env: Env, id: string): Promise<Response> {
  const empId = Number(id);
  if (!Number.isFinite(empId)) return error("Thiếu id nhân viên", 400);
  const existing = await env.DB.prepare("SELECT id FROM employees WHERE id = ?").bind(empId).first();
  if (!existing) return error("Không tìm thấy nhân viên", 404);

  const childTables = [
    "compensation", "insurance", "attendance", "leave_requests", "leave_balances",
    "maternity_leaves", "kpi_scores", "employee_documents", "rewards",
    "improvement_plans", "employee_custom_values",
  ];
  const stmts = childTables.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE employee_id = ?`).bind(empId));
  stmts.push(env.DB.prepare("UPDATE employees SET manager_employee_id = NULL WHERE manager_employee_id = ?").bind(empId));
  stmts.push(env.DB.prepare("UPDATE departments SET head_employee_id = NULL WHERE head_employee_id = ?").bind(empId));
  stmts.push(env.DB.prepare("UPDATE users SET employee_id = NULL WHERE employee_id = ?").bind(empId));
  stmts.push(env.DB.prepare("DELETE FROM employees WHERE id = ?").bind(empId));
  await env.DB.batch(stmts);
  return json({ success: true });
}

export async function updateEmployee(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<EmployeeBody>(request);

  await ensureEmployeeColumns(env);
  const existing = await env.DB.prepare("SELECT * FROM employees WHERE id = ?").bind(id).first<{ resign_date: string | null } & Record<string, unknown>>();
  if (!existing) return error("Không tìm thấy nhân viên", 404);

  // Resolve department by name → id (falls back to explicit departmentId)
  let departmentId = body.departmentId;
  if (departmentId === undefined && body.departmentName !== undefined) {
    if (body.departmentName) {
      const dept = await env.DB.prepare("SELECT id FROM departments WHERE name = ?")
        .bind(body.departmentName)
        .first<{ id: number }>();
      departmentId = dept?.id ?? null;
    } else {
      departmentId = null;
    }
  }

  const fields: string[] = [];
  const args: unknown[] = [];
  const employment = normalizeEmploymentState({
    status: body.status,
    resignDate: body.resignDate,
    existingResignDate: existing.resign_date,
  });
  const map: Record<string, unknown> = {
    code: body.code,
    name: body.name,
    gender: body.gender,
    dob: body.dob,
    phone: body.phone,
    cccd: body.cccd,
    address: body.address,
    email: body.email,
    department_id: departmentId,
    position: body.position,
    workplace: body.workplace,
    contract_type: body.contractType,
    contract_end: body.contractEnd,
    resign_date: employment.resignDate,
    bhxh_no: body.bhxhNo,
    join_date: body.joinDate,
    status: employment.status,
    manager: body.manager,
    level: body.level,
    bank: body.bank,
    tax_code: body.taxCode,
    specialization: body.specialization,
    photo_url: body.photoUrl,
  };

  for (const [key, value] of Object.entries(map)) {
    if (value !== undefined) {
      fields.push(`${key} = ?`);
      args.push(value);
    }
  }

  if (fields.length > 0) {
    fields.push("updated_at = datetime('now')");
    args.push(id);
    await env.DB.prepare(`UPDATE employees SET ${fields.join(", ")} WHERE id = ?`)
      .bind(...args)
      .run();
  }

  // Upsert compensation (salary)
  if (body.compensation) {
    const c = body.compensation;
    await env.DB.prepare(
      `INSERT INTO compensation (employee_id, base_salary, allowance, dependents, responsibility_salary, gas_allowance, attendance_bonus)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(employee_id) DO UPDATE SET
         base_salary = excluded.base_salary,
         allowance = excluded.allowance,
         dependents = excluded.dependents,
         responsibility_salary = excluded.responsibility_salary,
         gas_allowance = excluded.gas_allowance,
         attendance_bonus = excluded.attendance_bonus`
    )
      .bind(id, c.baseSalary ?? 0, c.allowance ?? 0, c.dependents ?? 0, c.responsibilitySalary ?? 0, c.gasAllowance ?? 0, c.attendanceBonus ?? 0)
      .run();
  }

  // Upsert insurance
  if (body.insurance) {
    const ins = body.insurance;
    await env.DB.prepare(
      `INSERT INTO insurance (employee_id, status, ins_code, bhxh_book, bhyt_code, bhyt_clinic, start_date, salary_base)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(employee_id) DO UPDATE SET
         status = excluded.status,
         ins_code = excluded.ins_code,
         bhxh_book = excluded.bhxh_book,
         bhyt_code = excluded.bhyt_code,
         bhyt_clinic = excluded.bhyt_clinic,
         start_date = excluded.start_date,
         salary_base = excluded.salary_base`
    )
      .bind(
        id,
        ins.status ?? "Chưa tham gia",
        ins.insCode ?? null,
        ins.bhxhBook ?? null,
        ins.bhytCode ?? null,
        ins.bhytClinic ?? null,
        ins.startDate ?? null,
        ins.salaryBase ?? 0
      )
      .run();
  }

  await env.DB.prepare(
    `INSERT INTO audit_log (action, entity, entity_id, before_data, after_data)
     VALUES ('update', 'employees', ?, ?, ?)`
  )
    .bind(id, JSON.stringify(existing), JSON.stringify(body))
    .run();

  return json({ success: true });
}

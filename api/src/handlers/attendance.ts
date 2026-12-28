import type { Env } from "../middleware/auth";
import { json, error, readJson, getParams } from "../utils";
import { replaceOvertimeDaily, type OtDay } from "./overtime";
import { getActorEmployeeScope } from "./access-scope";
import { calculateDailyWorkHours, workDayFraction } from "../../../src/lib/work-time";
import { snapshotShift, type ShiftSnapshotRow } from "./shifts";

type CheckinWorkday = ShiftSnapshotRow & {
  employee_id: number;
  date: string;
  time_in: string | null;
  time_out: string | null;
};

type OvertimeWorkday = { employee_id: number; day: number; hours: number };

export { calculateDailyWorkHours };

/** Tổng hợp giờ chấm vào/ra thành ngày công; không ghi đè dữ liệu HR hoặc kỳ đã khóa. */
export async function syncCheckinsToAttendance(
  env: Env,
  period: string,
  employeeId?: number,
): Promise<number> {
  if (!/^\d{4}-\d{2}$/.test(period)) return 0;
  const employeeFilter = employeeId ? " AND employee_id = ?" : "";
  const statement = env.DB.prepare(
    `SELECT employee_id, date, time_in, time_out,
            shift_code, shift_name, shift_start, shift_end, shift_break_start, shift_break_end
     FROM checkins
     WHERE substr(date, 1, 7) = ? AND time_in IS NOT NULL
       AND COALESCE(review_status, '') <> 'rejected'${employeeFilter}
     ORDER BY employee_id, date`,
  );
  const { results } = employeeId
    ? await statement.bind(period, employeeId).all<CheckinWorkday>()
    : await statement.bind(period).all<CheckinWorkday>();

  const daysByEmployee = new Map<number, number>();
  for (const row of results) {
    // Công theo ca đã chụp lúc chấm (lượt cũ chưa có ca → ca Hành chính).
    const fraction = workDayFraction(row.time_in, row.time_out, snapshotShift(row));
    daysByEmployee.set(row.employee_id, (daysByEmployee.get(row.employee_id) ?? 0) + fraction);
  }

  for (const [rowEmployeeId, rawDays] of daysByEmployee) {
    const days = Number(rawDays.toFixed(4));
    await env.DB.prepare(
      `INSERT INTO attendance (employee_id, period, std_days, actual_days, kp, source)
       VALUES (?, ?, 26, ?, 0, 'checkin')
       ON CONFLICT(employee_id, period) DO UPDATE SET
         actual_days = excluded.actual_days
       WHERE attendance.source = 'checkin' AND attendance.locked = 0`,
    ).bind(rowEmployeeId, period, days).run();
  }
  return daysByEmployee.size;
}

export async function listAttendance(
  request: Request,
  env: Env,
  userId = 0,
  userRole = "",
): Promise<Response> {
  const url = new URL(request.url);
  const params = getParams(url);
  const period = params.period;
  if (!period) return error("Thiếu tham số period (VD: 2026-06)", 400);

  let employeeId: number | null = null;
  let departmentId: number | null = null;
  if (userRole === "staff" || userRole === "lead") {
    const actor = await getActorEmployeeScope(env, userId);
    if (userRole === "staff") {
      employeeId = actor.employeeId;
      if (!employeeId) return error("Tài khoản chưa gắn nhân viên", 404);
    } else {
      departmentId = actor.departmentId;
      if (departmentId == null) return error("Tài khoản Tổ trưởng chưa được gắn bộ phận", 403);
    }
  }

  await syncCheckinsToAttendance(env, period, employeeId ?? undefined);

  const statement = env.DB.prepare(
    `SELECT a.*, e.name as employee_name, e.code as employee_code
     FROM attendance a
     JOIN employees e ON e.id = a.employee_id
     WHERE a.period = ?${employeeId ? " AND a.employee_id = ?" : departmentId != null ? " AND e.department_id = ?" : ""}
     ORDER BY e.code`
  );
  const { results } = employeeId
    ? await statement.bind(period, employeeId).all()
    : departmentId != null
      ? await statement.bind(period, departmentId).all()
      : await statement.bind(period).all();

  const visibleEmployees = new Set(results.map((row) => Number(row.employee_id)));
  const { results: checkinDays } = await env.DB.prepare(
    `SELECT employee_id, date, time_in, time_out,
            shift_code, shift_name, shift_start, shift_end, shift_break_start, shift_break_end
     FROM checkins
     WHERE substr(date, 1, 7) = ? AND time_in IS NOT NULL
       AND COALESCE(review_status, '') <> 'rejected'
     ORDER BY employee_id, date`,
  ).bind(period).all<CheckinWorkday>();

  let overtimeDays: OvertimeWorkday[] = [];
  try {
    const overtime = await env.DB.prepare(
      "SELECT employee_id, day, hours FROM overtime_daily WHERE period = ? ORDER BY employee_id, day",
    ).bind(period).all<OvertimeWorkday>();
    overtimeDays = overtime.results;
  } catch {
    // Kỳ cũ chưa có bảng chi tiết OT: vẫn trả giờ công ngày bình thường.
  }

  const dailyByEmployee = new Map<number, Map<number, { day: number; date: string; work_hours: number; overtime_hours: number; is_sunday: boolean }>>();
  const dayCell = (rowEmployeeId: number, day: number) => {
    let employeeDays = dailyByEmployee.get(rowEmployeeId);
    if (!employeeDays) {
      employeeDays = new Map();
      dailyByEmployee.set(rowEmployeeId, employeeDays);
    }
    let cell = employeeDays.get(day);
    if (!cell) {
      const date = `${period}-${String(day).padStart(2, "0")}`;
      const [year, month] = period.split("-").map(Number);
      cell = { day, date, work_hours: 0, overtime_hours: 0, is_sunday: new Date(year, month - 1, day).getDay() === 0 };
      employeeDays.set(day, cell);
    }
    return cell;
  };

  for (const row of checkinDays) {
    if (!visibleEmployees.has(row.employee_id)) continue;
    const day = Number(row.date.slice(8, 10));
    dayCell(row.employee_id, day).work_hours = calculateDailyWorkHours(row.time_in, row.time_out, snapshotShift(row));
  }
  for (const row of overtimeDays) {
    if (!visibleEmployees.has(row.employee_id)) continue;
    dayCell(row.employee_id, Number(row.day)).overtime_hours = Number(row.hours) || 0;
  }

  return json({
    data: results.map((row) => ({
      ...row,
      work_hours: Number((Number(row.actual_days ?? 0) * 8).toFixed(2)),
      daily: [...(dailyByEmployee.get(Number(row.employee_id))?.values() ?? [])].sort((a, b) => a.day - b.day),
    })),
    period,
  });
}

interface AttendanceUpdateBody {
  employeeId?: number;
  period?: string;
  stdDays?: number;
  actualDays?: number;
  pn?: number;
  pb?: number;
  vr?: number;
  pc?: number;
  pts?: number;
  pt?: number;
  tnld?: number;
  otWeekdayHours?: number;
  otSundayHours?: number;
  otHolidayHours?: number;
  gasDays?: number;
  mealAllowance?: number;
  locked?: boolean;
}

interface AttendanceRow {
  id: number;
  locked: number;
  std_days: number;
  actual_days: number;
  pn: number;
  pb: number;
  vr: number;
  pc: number | null;
  pts: number | null;
  pt: number | null;
  tnld: number | null;
  ot_weekday_hours: number | null;
  ot_sunday_hours: number | null;
  ot_holiday_hours: number | null;
  gas_days: number | null;
  meal_allowance: number | null;
}

/**
 * Điều chỉnh chấm công 1 dòng. Cho phép sửa mọi số liệu (công, nghỉ phép, tăng ca,
 * phụ cấp) để HR bổ sung khi NV quên chấm OT, chấm trễ, hoặc thiếu giờ ra.
 * KP và Tổng OT được TỰ TÍNH LẠI từ các thành phần để luôn khớp bảng lương:
 *   - KP      = max(0, Công chuẩn − N.C − PN − PB − VR)
 *   - Tổng OT = OT ngày thường + OT chủ nhật + OT lễ
 */
export async function updateAttendance(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<AttendanceUpdateBody>(request);

  // Tìm bản ghi theo id; nếu không có (id cũ/không khớp), tra theo nhân viên + kỳ.
  let existing = await env.DB.prepare("SELECT * FROM attendance WHERE id = ?")
    .bind(id)
    .first<AttendanceRow>();
  if (!existing && body.employeeId && body.period) {
    existing = await env.DB.prepare("SELECT * FROM attendance WHERE employee_id = ? AND period = ?")
      .bind(body.employeeId, body.period)
      .first<AttendanceRow>();
  }

  // Thao tác khoá/mở khoá kỳ: chỉ đổi trạng thái, không đụng số liệu.
  if (body.locked !== undefined && Object.keys(body).length === 1) {
    if (!existing) return error("Không tìm thấy bản ghi chấm công", 404);
    await env.DB.prepare("UPDATE attendance SET locked = ? WHERE id = ?")
      .bind(body.locked ? 1 : 0, existing.id)
      .run();
    return json({ success: true });
  }

  if (existing?.locked) return error("Kỳ chấm công đã bị khóa", 423);

  // Trường nào không gửi thì giữ nguyên giá trị hiện có (bản ghi mới → mặc định 0).
  const keep = (v: number | undefined, cur: number | null | undefined): number =>
    v === undefined || v === null || Number.isNaN(Number(v)) ? Number(cur ?? 0) : Number(v);

  const std = keep(body.stdDays, existing?.std_days ?? 26);
  const nc = keep(body.actualDays, existing?.actual_days);
  const pn = keep(body.pn, existing?.pn);
  const pb = keep(body.pb, existing?.pb);
  const vr = keep(body.vr, existing?.vr);
  const pc = keep(body.pc, existing?.pc);
  const pts = keep(body.pts, existing?.pts);
  const pt = keep(body.pt, existing?.pt);
  const tnld = keep(body.tnld, existing?.tnld);
  const otW = keep(body.otWeekdayHours, existing?.ot_weekday_hours);
  const otS = keep(body.otSundayHours, existing?.ot_sunday_hours);
  const otH = keep(body.otHolidayHours, existing?.ot_holiday_hours);
  const gas = keep(body.gasDays, existing?.gas_days);
  const meal = keep(body.mealAllowance, existing?.meal_allowance);

  // KP = phần vắng không phép còn lại sau khi trừ mọi loại phép có lý do.
  const kp = Math.max(0, +(std - nc - pn - pb - vr - pc - pts - pt - tnld).toFixed(2));
  const otTotal = +(otW + otS + otH).toFixed(2);
  // Ngày phép hưởng 100% lương (bảng lương trả theo leave_days): PC + PT + TNLĐ.
  // PTS (thai sản) không hưởng lương → không tính vào leave_days.
  const leaveDays = +(pc + pt + tnld).toFixed(2);

  if (existing) {
    await env.DB.prepare(
      `UPDATE attendance SET
         std_days = ?, actual_days = ?, pn = ?, pb = ?, vr = ?,
         pc = ?, pts = ?, pt = ?, tnld = ?, kp = ?, leave_days = ?,
         ot_weekday_hours = ?, ot_sunday_hours = ?, ot_holiday_hours = ?, overtime_hours = ?,
         gas_days = ?, meal_allowance = ?, is_edited = 1, source = 'manual'
       WHERE id = ?`,
    )
      .bind(std, nc, pn, pb, vr, pc, pts, pt, tnld, kp, leaveDays, otW, otS, otH, otTotal, gas, meal, existing.id)
      .run();
    return json({ success: true });
  }

  // Chưa có bản ghi nào → tạo bản ghi điều chỉnh mới cho nhân viên + kỳ (upsert).
  if (!body.employeeId || !body.period) {
    return error("Không tìm thấy bản ghi chấm công (thiếu nhân viên/kỳ để tạo mới)", 404);
  }
  await env.DB.prepare(
    `INSERT INTO attendance
       (employee_id, period, std_days, actual_days, pn, pb, vr, pc, pts, pt, tnld, kp, leave_days,
        ot_weekday_hours, ot_sunday_hours, ot_holiday_hours, overtime_hours, gas_days, meal_allowance, is_edited, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'manual')
     ON CONFLICT(employee_id, period) DO UPDATE SET
       std_days = excluded.std_days, actual_days = excluded.actual_days, pn = excluded.pn, pb = excluded.pb, vr = excluded.vr,
       pc = excluded.pc, pts = excluded.pts, pt = excluded.pt, tnld = excluded.tnld, kp = excluded.kp, leave_days = excluded.leave_days,
       ot_weekday_hours = excluded.ot_weekday_hours, ot_sunday_hours = excluded.ot_sunday_hours, ot_holiday_hours = excluded.ot_holiday_hours,
       overtime_hours = excluded.overtime_hours, gas_days = excluded.gas_days, meal_allowance = excluded.meal_allowance,
       is_edited = 1, source = 'manual'`,
  )
    .bind(body.employeeId, body.period, std, nc, pn, pb, vr, pc, pts, pt, tnld, kp, leaveDays, otW, otS, otH, otTotal, gas, meal)
    .run();

  return json({ success: true, created: true });
}

/** Danh sách các kỳ (period) đã có dữ liệu chấm công, mới nhất trước. */
export async function listAttendancePeriods(_request: Request, env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT period FROM attendance
     UNION
     SELECT substr(date, 1, 7) AS period FROM checkins WHERE time_in IS NOT NULL
     ORDER BY period DESC`,
  ).all<{ period: string }>();
  return json({ data: results.map((r) => r.period) });
}

// Loại đơn nghỉ → cột chấm công tương ứng.
const LEAVE_COL: Record<string, "pn" | "pb" | "vr" | "pc" | "pts" | "pt" | "tnld"> = {
  PN: "pn", PB: "pb", VR: "vr", PC: "pc", TS: "pts", PT: "pt", TNLD: "tnld",
};

export interface ApprovedLeaveRecord {
  id: number;
  employee_id: number;
  type_code: string;
  days: number;
  from_date: string;
  status: string;
  applied: number | null;
}

export type AttendanceLeaveLink =
  | { state: "linked"; column: string; days: number; period: string }
  | { state: "already_linked" }
  | { state: "queued_missing_attendance"; period: string }
  | { state: "queued_locked"; period: string }
  | { state: "unsupported_leave_type" };

/** Liên kết đơn đã duyệt đủ 3 cấp vào bảng công, hoặc giữ ở hàng chờ an toàn. */
export async function applyApprovedLeaveRecordToAttendance(
  env: Env,
  leave: ApprovedLeaveRecord,
): Promise<AttendanceLeaveLink> {
  if (leave.applied) return { state: "already_linked" };
  const col = LEAVE_COL[leave.type_code];
  if (!col) return { state: "unsupported_leave_type" };

  const period = leave.from_date.slice(0, 7);
  const row = await env.DB.prepare(
    "SELECT * FROM attendance WHERE employee_id = ? AND period = ?",
  ).bind(leave.employee_id, period).first<AttendanceRow & { id: number }>();
  if (!row) return { state: "queued_missing_attendance", period };
  if (row.locked) return { state: "queued_locked", period };

  const cur = {
    pn: Number(row.pn ?? 0), pb: Number(row.pb ?? 0), vr: Number(row.vr ?? 0),
    pc: Number(row.pc ?? 0), pts: Number(row.pts ?? 0), pt: Number(row.pt ?? 0), tnld: Number(row.tnld ?? 0),
  };
  cur[col] = +(cur[col] + Number(leave.days)).toFixed(2);
  const std = Number(row.std_days ?? 0);
  const nc = Number(row.actual_days ?? 0);
  const kp = Math.max(0, +(std - nc - cur.pn - cur.pb - cur.vr - cur.pc - cur.pts - cur.pt - cur.tnld).toFixed(2));
  const leaveDays = +(cur.pc + cur.pt + cur.tnld).toFixed(2);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE attendance SET pn = ?, pb = ?, vr = ?, pc = ?, pts = ?, pt = ?, tnld = ?, kp = ?, leave_days = ?, is_edited = 1 WHERE id = ?`,
    ).bind(cur.pn, cur.pb, cur.vr, cur.pc, cur.pts, cur.pt, cur.tnld, kp, leaveDays, row.id),
    env.DB.prepare("UPDATE leave_requests SET applied = 1 WHERE id = ? AND COALESCE(applied, 0) = 0").bind(leave.id),
  ]);
  return { state: "linked", column: col, days: leave.days, period };
}

/**
 * GET /api/attendance/leave-suggestions?period=YYYY-MM
 * Các đơn nghỉ ĐÃ DUYỆT trong kỳ nhưng CHƯA áp vào bảng chấm công — để HR xác nhận.
 */
export async function listLeaveSuggestions(request: Request, env: Env): Promise<Response> {
  const params = getParams(new URL(request.url));
  const period = params.period;
  if (!period) return error("Thiếu tham số period (VD: 2026-06)", 400);

  const { results } = await env.DB.prepare(
    `SELECT lr.id, lr.employee_id, lr.type_code, lr.days, lr.from_date, lr.to_date,
            e.name AS employee_name, e.code AS employee_code,
            a.id AS attendance_id, a.locked AS attendance_locked
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     LEFT JOIN attendance a ON a.employee_id = lr.employee_id AND a.period = ?
     WHERE lr.status = 'approved'
       AND COALESCE(lr.applied, 0) = 0
       AND strftime('%Y-%m', lr.from_date) = ?
       AND lr.type_code IN ('PN','PB','VR','PC','TS','PT','TNLD')
     ORDER BY e.code`,
  )
    .bind(period, period)
    .all();

  return json({ data: results, period });
}

/**
 * POST /api/attendance/apply-leave { leaveId }
 * Cộng số ngày của đơn nghỉ đã duyệt vào đúng cột (PN/PB/VR/PC/PTS/PT/TNLĐ) của dòng
 * chấm công kỳ tương ứng, tính lại KP & ngày phép 100%, rồi đánh dấu đơn đã áp.
 */
export async function applyLeaveToAttendance(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ leaveId?: number }>(request);
  if (!body.leaveId) return error("Thiếu leaveId", 400);

  const leave = await env.DB.prepare(
    "SELECT * FROM leave_requests WHERE id = ?",
  )
    .bind(body.leaveId)
    .first<ApprovedLeaveRecord>();
  if (!leave) return error("Không tìm thấy đơn nghỉ", 404);
  if (leave.status !== "approved") return error("Đơn chưa được duyệt xong", 409);
  const link = await applyApprovedLeaveRecordToAttendance(env, leave);
  if (link.state === "queued_missing_attendance") return error(`Chưa có dòng chấm công kỳ ${link.period} cho nhân viên này. Hãy nhập chấm công trước.`, 409);
  if (link.state === "queued_locked") return error("Kỳ chấm công đã bị khóa", 423);
  if (link.state === "unsupported_leave_type") return error("Loại nghỉ này không áp vào chấm công", 400);
  if (link.state === "already_linked") return json({ success: true, alreadyApplied: true });
  return json({ success: true, column: link.column, days: link.days, period: link.period });
}

/**
 * Lần khám thai đã được tính công qua ĐƠN NGHỈ thai sản thì không gợi ý/áp lại:
 * lần khám ghi từ đơn (leave_request_id) hoặc trùng ngày với một đơn TS đã duyệt
 * của cùng nhân viên — tránh cộng PTS hai lần.
 */
const CHECKUP_COVERED_BY_LEAVE_SQL = `(c.leave_request_id IS NOT NULL OR EXISTS (
  SELECT 1 FROM leave_requests lr
  WHERE lr.employee_id = m.employee_id AND lr.type_code = 'TS' AND lr.status = 'approved'
    AND lr.from_date <= c.checkup_date AND lr.to_date >= c.checkup_date))`;

/**
 * GET /api/attendance/checkup-suggestions?period=YYYY-MM
 * Các lần khám thai đã ghi trong kỳ nhưng CHƯA áp vào cột PTS (thai sản) của
 * bảng chấm công — để HR xác nhận. Chỉ HR/super (gác ở index.ts).
 */
export async function listCheckupSuggestions(request: Request, env: Env): Promise<Response> {
  const params = getParams(new URL(request.url));
  const period = params.period;
  if (!period) return error("Thiếu tham số period (VD: 2026-06)", 400);

  const { results } = await env.DB.prepare(
    `SELECT c.id, c.seq, c.checkup_date, c.days,
            m.employee_id, e.name AS employee_name, e.code AS employee_code,
            a.id AS attendance_id, a.locked AS attendance_locked
     FROM prenatal_checkups c
     JOIN maternity_leaves m ON m.id = c.maternity_id
     JOIN employees e ON e.id = m.employee_id
     LEFT JOIN attendance a ON a.employee_id = m.employee_id AND a.period = ?
     WHERE c.checkup_date IS NOT NULL AND c.checkup_date != ''
       AND COALESCE(c.applied, 0) = 0
       AND NOT ${CHECKUP_COVERED_BY_LEAVE_SQL}
       AND strftime('%Y-%m', c.checkup_date) = ?
     ORDER BY e.code, c.seq`,
  )
    .bind(period, period)
    .all();

  return json({ data: results, period });
}

/**
 * POST /api/attendance/apply-checkup { checkupId }
 * Cộng số ngày nghỉ khám thai vào cột PTS của dòng chấm công kỳ tương ứng, tính
 * lại KP, rồi đánh dấu lần khám đã áp. Mặc định quyền HR (gác ở index.ts).
 */
export async function applyCheckupToAttendance(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ checkupId?: number }>(request);
  if (!body.checkupId) return error("Thiếu checkupId", 400);

  const c = await env.DB.prepare(
    `SELECT c.id, c.days, c.checkup_date, c.applied, m.employee_id,
            ${CHECKUP_COVERED_BY_LEAVE_SQL} AS covered_by_leave
     FROM prenatal_checkups c JOIN maternity_leaves m ON m.id = c.maternity_id
     WHERE c.id = ?`,
  )
    .bind(body.checkupId)
    .first<{ id: number; days: number; checkup_date: string | null; applied: number | null; employee_id: number; covered_by_leave: number }>();
  if (!c) return error("Không tìm thấy lần khám", 404);
  if (!c.checkup_date) return error("Lần khám chưa có ngày", 400);
  if (c.applied) return json({ success: true, alreadyApplied: true });
  if (Number(c.covered_by_leave) === 1) {
    return error("Lần khám này đã được tính công qua đơn nghỉ thai sản đã duyệt — không cộng PTS lần nữa.", 409);
  }

  const period = c.checkup_date.slice(0, 7);
  const row = await env.DB.prepare(
    "SELECT * FROM attendance WHERE employee_id = ? AND period = ?",
  )
    .bind(c.employee_id, period)
    .first<AttendanceRow & { id: number }>();
  if (!row) return error(`Chưa có dòng chấm công kỳ ${period} cho nhân viên này. Hãy nhập chấm công trước.`, 409);
  if (row.locked) return error("Kỳ chấm công đã bị khóa", 423);

  const pts = +((Number(row.pts ?? 0)) + Number(c.days)).toFixed(2);
  const std = Number(row.std_days ?? 0);
  const nc = Number(row.actual_days ?? 0);
  const pn = Number(row.pn ?? 0), pb = Number(row.pb ?? 0), vr = Number(row.vr ?? 0);
  const pc = Number(row.pc ?? 0), pt = Number(row.pt ?? 0), tnld = Number(row.tnld ?? 0);
  const kp = Math.max(0, +(std - nc - pn - pb - vr - pc - pts - pt - tnld).toFixed(2));

  await env.DB.prepare("UPDATE attendance SET pts = ?, kp = ?, is_edited = 1 WHERE id = ?")
    .bind(pts, kp, row.id)
    .run();
  await env.DB.prepare("UPDATE prenatal_checkups SET applied = 1 WHERE id = ?").bind(c.id).run();

  return json({ success: true, column: "pts", days: c.days, period });
}

interface ImportRow {
  code?: string;
  name?: string;
  stdDays?: number;
  actualDays?: number;
  pn?: number;
  pb?: number;
  vr?: number;
  overtimeHours?: number;
  otWeekdayHours?: number;
  otSundayHours?: number;
  otHolidayHours?: number;
  gasDays?: number;
  mealAllowance?: number;
  otDaily?: OtDay[];
}

/**
 * Nhập chấm công hàng loạt cho 1 kỳ từ file Excel (đã parse ở client).
 * Khớp nhân viên theo mã thẻ, rồi theo tên (bỏ khoảng trắng, không phân biệt hoa/thường).
 * PN/PB/VR do phân hệ nghỉ phép/HR quản lý — KHÔNG ghi đè nếu đã có; KP tính lại
 * theo công thức file: KP = công chuẩn − NC − PN − PB − VR.
 */
export async function importAttendance(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ period?: string; rows?: ImportRow[] }>(request);
  const period = (body.period || "").trim();
  if (!/^\d{4}-\d{2}$/.test(period)) return error("Thiếu hoặc sai kỳ (định dạng YYYY-MM)", 400);
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) return error("Không có dòng dữ liệu để nhập", 400);

  const { results: emps } = await env.DB.prepare("SELECT id, code, name FROM employees").all<{
    id: number;
    code: string;
    name: string;
  }>();
  const byCode = new Map(emps.map((e) => [String(e.code).trim(), e.id]));
  const byName = new Map(emps.map((e) => [String(e.name).trim().toLowerCase(), e.id]));

  let imported = 0;
  const unmatched: string[] = [];

  for (const r of rows) {
    let empId: number | undefined;
    const code = r.code ? String(r.code).trim() : "";
    const name = r.name ? String(r.name).trim().toLowerCase() : "";
    if (code && byCode.has(code)) empId = byCode.get(code);
    else if (name && byName.has(name)) empId = byName.get(name);
    if (!empId) {
      unmatched.push(r.name || r.code || "?");
      continue;
    }

    // Giữ các loại phép hiện có (do HR/nghỉ phép nhập); import không mang giá trị này.
    const ex = await env.DB.prepare(
      "SELECT pn, pb, vr, pc, pts, pt, tnld FROM attendance WHERE employee_id = ? AND period = ?",
    )
      .bind(empId, period)
      .first<{ pn: number; pb: number; vr: number; pc: number; pts: number; pt: number; tnld: number }>();
    const pn = ex?.pn ?? 0;
    const pb = ex?.pb ?? 0;
    const vr = ex?.vr ?? 0;
    const pc = ex?.pc ?? 0;
    const pts = ex?.pts ?? 0;
    const pt = ex?.pt ?? 0;
    const tnld = ex?.tnld ?? 0;

    const std = r.stdDays ?? 26;
    const nc = r.actualDays ?? 0;
    const kp = Math.max(0, +(std - nc - pn - pb - vr - pc - pts - pt - tnld).toFixed(2));
    const otW = r.otWeekdayHours ?? 0;
    const otS = r.otSundayHours ?? 0;
    const otH = r.otHolidayHours ?? 0;
    const otTotal = r.overtimeHours ?? otW + otS + otH;

    await env.DB.prepare(
      `INSERT INTO attendance
         (employee_id, period, std_days, actual_days, pn, pb, vr, kp,
          overtime_hours, ot_weekday_hours, ot_sunday_hours, ot_holiday_hours,
          gas_days, meal_allowance, is_edited, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'import')
       ON CONFLICT(employee_id, period) DO UPDATE SET
         std_days = excluded.std_days,
         actual_days = excluded.actual_days,
         kp = excluded.kp,
         overtime_hours = excluded.overtime_hours,
         ot_weekday_hours = excluded.ot_weekday_hours,
         ot_sunday_hours = excluded.ot_sunday_hours,
         ot_holiday_hours = excluded.ot_holiday_hours,
         gas_days = excluded.gas_days,
         meal_allowance = excluded.meal_allowance,
         is_edited = 0,
         source = 'import'`,
    )
      .bind(empId, period, std, nc, pn, pb, vr, kp, otTotal, otW, otS, otH, r.gasDays ?? 0, r.mealAllowance ?? 0)
      .run();

    // Chi tiết tăng ca theo ngày (file gốc có sẵn) — ghi đè để mở lưới ngày là
    // thấy sẵn số liệu; nhập lại cùng kỳ sẽ reset chi tiết cũ.
    await replaceOvertimeDaily(env, empId, period, Array.isArray(r.otDaily) ? r.otDaily : []);
    imported++;
  }

  return json({ success: true, imported, unmatched });
}

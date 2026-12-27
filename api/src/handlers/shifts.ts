import type { Env } from "../middleware/auth";
import { json, error, readJson } from "../utils";
import { getActorEmployeeScope } from "./access-scope";
import { OFFICE_SHIFT, isOvernight as isOvernightShift, shiftError, shiftSpan as spanOf, snapshotShift, type ShiftSnapshotRow, type ShiftTimes } from "../../../src/lib/work-time";

/**
 * Ca làm việc (giai đoạn 2):
 * - Danh mục ca do HR tạo (ca HC 07:30–16:30 có sẵn, không tắt được).
 * - Mỗi nhân viên có ca mặc định (trống = HC). Chủ nhật mặc định nghỉ.
 * - Lịch xếp ca theo ngày (HR toàn công ty, Tổ trưởng bộ phận mình) ghi đè ca mặc định,
 *   gồm cả "Nghỉ".
 * Thứ tự ưu tiên khi xác định ca của 1 người trong 1 ngày: lịch xếp ca → (Chủ nhật: nghỉ)
 * → ca mặc định → ca HC.
 */

export interface ShiftRow {
  id: number;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
  break_start: string | null;
  break_end: string | null;
  active: number;
}

export type Shift = ShiftTimes & { id: number | null };
export type ShiftSource = "roster" | "default" | "office" | "sunday" | "roster_off";

export interface ResolvedShift {
  shift: Shift | null; // null = nghỉ
  source: ShiftSource;
}

export function rowToShift(r: ShiftRow): Shift {
  return { id: r.id, code: r.code, name: r.name, start: r.start_time, end: r.end_time, breakStart: r.break_start, breakEnd: r.break_end };
}

const OFFICE: Shift = { ...OFFICE_SHIFT, id: null };

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Quyết định ca của 1 người trong 1 ngày (thuần, để test). */
export function pickShift(
  date: string,
  assignment: { shift_id: number | null; off: number } | undefined,
  defaultShiftId: number | null | undefined,
  shifts: Map<number, Shift>,
): ResolvedShift {
  if (assignment) {
    if (assignment.off) return { shift: null, source: "roster_off" };
    const s = assignment.shift_id != null ? shifts.get(assignment.shift_id) : undefined;
    if (s) return { shift: s, source: "roster" };
  }
  if (weekday(date) === 0) return { shift: null, source: "sunday" };
  const def = defaultShiftId != null ? shifts.get(defaultShiftId) : undefined;
  if (def) return { shift: def, source: "default" };
  return { shift: shifts.get(-1) ?? OFFICE, source: "office" };
}

export async function loadShifts(env: Env): Promise<Map<number, Shift>> {
  const { results } = await env.DB.prepare("SELECT * FROM shifts").all<ShiftRow>();
  const map = new Map<number, Shift>();
  for (const r of results) {
    map.set(r.id, rowToShift(r));
    if (r.code === "HC") map.set(-1, rowToShift(r)); // ca HC theo dữ liệu (HR có thể chỉnh giờ)
  }
  return map;
}

/** Ca của nhiều người trong các ngày [from, to]. Key: `${employeeId}|${date}`. */
export async function resolveShifts(env: Env, employeeIds: number[], from: string, to: string): Promise<Map<string, ResolvedShift>> {
  const out = new Map<string, ResolvedShift>();
  if (!employeeIds.length) return out;
  const shifts = await loadShifts(env);
  const ids = new Set(employeeIds);
  const [{ results: defaults }, { results: assigns }] = await Promise.all([
    env.DB.prepare("SELECT id, default_shift_id FROM employees").all<{ id: number; default_shift_id: number | null }>(),
    env.DB.prepare("SELECT employee_id, date, shift_id, off FROM shift_assignments WHERE date BETWEEN ? AND ?").bind(from, to)
      .all<{ employee_id: number; date: string; shift_id: number | null; off: number }>(),
  ]);
  const defMap = new Map(defaults.filter((d) => ids.has(d.id)).map((d) => [d.id, d.default_shift_id]));
  const asg = new Map(assigns.filter((a) => ids.has(a.employee_id)).map((a) => [`${a.employee_id}|${a.date}`, a]));
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const id of employeeIds) out.set(`${id}|${d}`, pickShift(d, asg.get(`${id}|${d}`), defMap.get(id), shifts));
  }
  return out;
}

export async function resolveShift(env: Env, employeeId: number, date: string): Promise<ResolvedShift> {
  return (await resolveShifts(env, [employeeId], date, date)).get(`${employeeId}|${date}`)!;
}

/* ---------------- Danh mục ca ---------------- */

/** GET /api/shifts */
export async function listShifts(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare("SELECT * FROM shifts ORDER BY active DESC, start_time, code").all<ShiftRow>();
  return json({ data: results });
}

interface ShiftBody { code?: unknown; name?: unknown; start?: unknown; end?: unknown; breakStart?: unknown; breakEnd?: unknown; active?: unknown }

function parseShiftBody(b: ShiftBody, requireCode: boolean): { value?: { code: string; name: string; start: string; end: string; breakStart: string | null; breakEnd: string | null; active: number }; error?: string } {
  const code = typeof b.code === "string" ? b.code.trim().toUpperCase() : "";
  if (requireCode && !/^[A-Z0-9_-]{1,10}$/.test(code)) return { error: "Mã ca 1–10 ký tự (chữ, số, - hoặc _)." };
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
  if (!name) return { error: "Nhập tên ca." };
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const start = str(b.start), end = str(b.end), breakStart = str(b.breakStart), breakEnd = str(b.breakEnd);
  if (!start || !end) return { error: "Nhập giờ vào và giờ ra ca." };
  const err = shiftError({ start, end, breakStart, breakEnd });
  if (err) return { error: err };
  const pad = (t: string) => t.length === 4 ? `0${t}` : t.slice(0, 5);
  return { value: { code, name, start: pad(start), end: pad(end), breakStart: breakStart && pad(breakStart), breakEnd: breakEnd && pad(breakEnd), active: b.active === false ? 0 : 1 } };
}

/** POST /api/shifts (HR) */
export async function createShift(request: Request, env: Env, userId: number): Promise<Response> {
  const parsed = parseShiftBody(await readJson<ShiftBody>(request), true);
  if (!parsed.value) return error(parsed.error!, 400);
  const v = parsed.value;
  const exists = await env.DB.prepare("SELECT id FROM shifts WHERE code = ?").bind(v.code).first();
  if (exists) return error("Mã ca đã tồn tại.", 409);
  const res = await env.DB.prepare("INSERT INTO shifts (code, name, start_time, end_time, break_start, break_end, active) VALUES (?, ?, ?, ?, ?, ?, 1)")
    .bind(v.code, v.name, v.start, v.end, v.breakStart, v.breakEnd).run();
  const id = Number(res.meta.last_row_id);
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, after_data) VALUES (?, 'create_shift', 'shifts', ?, ?)")
    .bind(userId, String(id), JSON.stringify(v)).run();
  return json({ success: true, id }, 201);
}

/** PUT /api/shifts/:id (HR) — sửa giờ/tên, bật/tắt. Lượt chấm cũ giữ ca đã chụp. */
export async function updateShift(request: Request, env: Env, id: number, userId: number): Promise<Response> {
  const before = await env.DB.prepare("SELECT * FROM shifts WHERE id = ?").bind(id).first<ShiftRow>();
  if (!before) return error("Không tìm thấy ca", 404);
  const body = await readJson<ShiftBody>(request);
  const parsed = parseShiftBody({ ...body, code: before.code }, false);
  if (!parsed.value) return error(parsed.error!, 400);
  const v = parsed.value;
  if (before.code === "HC" && !v.active) return error("Không tắt được ca Hành chính (ca mặc định).", 400);
  await env.DB.prepare("UPDATE shifts SET name = ?, start_time = ?, end_time = ?, break_start = ?, break_end = ?, active = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(v.name, v.start, v.end, v.breakStart, v.breakEnd, v.active, id).run();
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, before_data, after_data) VALUES (?, 'update_shift', 'shifts', ?, ?, ?)")
    .bind(userId, String(id), JSON.stringify(before), JSON.stringify(v)).run();
  return json({ success: true });
}

/* ---------------- Lịch xếp ca ---------------- */

interface RosterEmployee { id: number; code: string; name: string; department_id: number | null; department_name: string | null; default_shift_id: number | null }

/** Phạm vi nhân viên người xem được xếp/xem: HR/BGĐ toàn công ty, Tổ trưởng bộ phận mình. */
async function rosterScope(env: Env, userId: number, role: string): Promise<{ departmentId: number | null; all: boolean } | null> {
  if (role === "super" || role === "hr" || role === "director") return { departmentId: null, all: true };
  if (role === "lead") {
    const actor = await getActorEmployeeScope(env, userId);
    return actor.departmentId == null ? null : { departmentId: actor.departmentId, all: false };
  }
  return null;
}

/** GET /api/shift-roster?from=YYYY-MM-DD&days=7&department_id= */
export async function getRoster(request: Request, env: Env, userId: number, role: string): Promise<Response> {
  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "";
  if (!DATE_RE.test(from)) return error("Thiếu ngày bắt đầu (from=YYYY-MM-DD)", 400);
  const days = Math.min(31, Math.max(1, Number(url.searchParams.get("days") ?? 7) || 7));
  const to = addDays(from, days - 1);
  const scope = await rosterScope(env, userId, role);
  if (!scope) return error("Tài khoản chưa được gắn bộ phận để xếp ca.", 403);
  const deptParam = url.searchParams.get("department_id");
  const deptId = scope.all ? (deptParam ? Number(deptParam) : null) : scope.departmentId;
  const { results: employees } = await env.DB.prepare(
    `SELECT e.id, e.code, e.name, e.department_id, d.name AS department_name, e.default_shift_id
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.status = 'Đang làm việc'${deptId != null ? " AND e.department_id = ?" : ""}
     ORDER BY d.name, e.name`,
  ).bind(...(deptId != null ? [deptId] : [])).all<RosterEmployee>();
  const resolved = await resolveShifts(env, employees.map((e) => e.id), from, to);
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const cells: Record<number, Record<string, { shift_id: number | null; off: boolean; source: ShiftSource }>> = {};
  for (const e of employees) {
    cells[e.id] = {};
    for (const d of dates) {
      const r = resolved.get(`${e.id}|${d}`)!;
      cells[e.id][d] = { shift_id: r.shift?.id ?? null, off: !r.shift, source: r.source };
    }
  }
  const { results: shifts } = await env.DB.prepare("SELECT * FROM shifts ORDER BY active DESC, start_time, code").all<ShiftRow>();
  return json({ from, to, dates, employees, cells, shifts, canEdit: role === "super" || role === "hr" || role === "lead", canSetDefault: role === "super" || role === "hr" });
}

type RosterValue = "default" | "off" | number;
interface RosterItem { employee_id?: unknown; date?: unknown; value?: unknown }

/** PUT /api/shift-roster — { items: [{ employee_id, date, value: "default" | "off" | shiftId }] } */
export async function saveRoster(request: Request, env: Env, userId: number, role: string): Promise<Response> {
  const body = await readJson<{ items?: RosterItem[] }>(request);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return error("Không có thay đổi nào.", 400);
  if (items.length > 1000) return error("Tối đa 1.000 ô mỗi lần lưu.", 400);
  const scope = await rosterScope(env, userId, role);
  if (!scope || role === "director") return error("Bạn không có quyền xếp ca.", 403);
  const shifts = await loadShifts(env);
  const clean: { employee_id: number; date: string; value: RosterValue }[] = [];
  for (const it of items) {
    const employeeId = Number(it.employee_id);
    const date = typeof it.date === "string" ? it.date : "";
    const value = it.value === "default" || it.value === "off" ? it.value : Number(it.value);
    if (!Number.isInteger(employeeId) || !DATE_RE.test(date)) return error("Dữ liệu xếp ca không hợp lệ.", 400);
    if (typeof value === "number" && (!Number.isInteger(value) || !shifts.has(value))) return error("Ca không tồn tại.", 400);
    clean.push({ employee_id: employeeId, date, value });
  }
  if (!scope.all) {
    const ids = [...new Set(clean.map((c) => c.employee_id))];
    const { results } = await env.DB.prepare("SELECT id, department_id FROM employees").all<{ id: number; department_id: number | null }>();
    const dept = new Map(results.map((r) => [r.id, r.department_id]));
    if (ids.some((id) => dept.get(id) !== scope.departmentId)) return error("Tổ trưởng chỉ xếp ca cho bộ phận mình.", 403);
  }
  const stmts = clean.map((c) => c.value === "default"
    ? env.DB.prepare("DELETE FROM shift_assignments WHERE employee_id = ? AND date = ?").bind(c.employee_id, c.date)
    : env.DB.prepare(
      `INSERT INTO shift_assignments (employee_id, date, shift_id, off, assigned_by, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(employee_id, date) DO UPDATE SET shift_id = excluded.shift_id, off = excluded.off, assigned_by = excluded.assigned_by, updated_at = excluded.updated_at`,
    ).bind(c.employee_id, c.date, c.value === "off" ? null : c.value, c.value === "off" ? 1 : 0, userId));
  for (let i = 0; i < stmts.length; i += 90) await env.DB.batch(stmts.slice(i, i + 90));
  const dates = clean.map((c) => c.date).sort();
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, after_data) VALUES (?, 'save_shift_roster', 'shift_assignments', ?, ?)")
    .bind(userId, `${dates[0]}..${dates[dates.length - 1]}`, JSON.stringify({ count: clean.length })).run();
  return json({ success: true, saved: clean.length });
}

/** PUT /api/shift-roster/default — { employee_id, shift_id | null } (HR) */
export async function setDefaultShift(request: Request, env: Env, userId: number): Promise<Response> {
  const body = await readJson<{ employee_id?: unknown; shift_id?: unknown }>(request);
  const employeeId = Number(body.employee_id);
  const shiftId = body.shift_id == null ? null : Number(body.shift_id);
  if (!Number.isInteger(employeeId)) return error("Thiếu nhân viên", 400);
  if (shiftId != null) {
    const s = await env.DB.prepare("SELECT active FROM shifts WHERE id = ?").bind(shiftId).first<{ active: number }>();
    if (!s?.active) return error("Ca không tồn tại hoặc đã tắt.", 400);
  }
  const res = await env.DB.prepare("UPDATE employees SET default_shift_id = ? WHERE id = ?").bind(shiftId, employeeId).run();
  if (!(res.meta.changes ?? 0)) return error("Không tìm thấy nhân viên", 404);
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id, after_data) VALUES (?, 'set_default_shift', 'employees', ?, ?)")
    .bind(userId, String(employeeId), JSON.stringify({ shift_id: shiftId })).run();
  return json({ success: true });
}

/** GET /api/my-shifts?from=YYYY-MM-DD&days=7 — lịch ca của chính mình. */
export async function getMyShifts(request: Request, env: Env, userId: number): Promise<Response> {
  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "";
  if (!DATE_RE.test(from)) return error("Thiếu ngày bắt đầu (from=YYYY-MM-DD)", 400);
  const days = Math.min(31, Math.max(1, Number(url.searchParams.get("days") ?? 7) || 7));
  const actor = await getActorEmployeeScope(env, userId);
  if (!actor.employeeId) return json({ data: [] });
  const to = addDays(from, days - 1);
  const resolved = await resolveShifts(env, [actor.employeeId], from, to);
  const data = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = resolved.get(`${actor.employeeId}|${d}`)!;
    data.push({ date: d, shift: r.shift, source: r.source });
  }
  return json({ data });
}

/* ---------------- Ca trên lượt chấm công ---------------- */

export { snapshotShift, type ShiftSnapshotRow };

export function snapshotValues(shift: ShiftTimes | null): (string | null)[] {
  const s = shift ?? OFFICE_SHIFT;
  return [s.code, s.name, s.start, s.end, s.breakStart ?? null, s.breakEnd ?? null];
}

interface OpenRow { time_in: string | null; time_out: string | null }

/**
 * Lượt chấm hiện tại thuộc NGÀY nào (ngày bắt đầu ca):
 * - Ra ca: nếu hôm qua có lượt ca đêm đang mở → đóng lượt hôm qua.
 * - Vào ca: nếu hôm qua là ca đêm, chưa chấm vào và vẫn còn trong ca → tính cho hôm qua.
 * - Còn lại: hôm nay.
 */
export function pickWorkDate(o: {
  today: string; nowMinutes: number;
  todayRow: OpenRow | null; yesterdayRow: (OpenRow & ShiftSnapshotRow) | null;
  yesterdayShift: ShiftTimes | null;
}): "today" | "yesterday" {
  const ySnap = o.yesterdayRow?.time_in ? snapshotShift(o.yesterdayRow) : null;
  if (ySnap && !o.yesterdayRow!.time_out && isOvernightShift(ySnap) && !o.todayRow?.time_in) {
    const span = spanOf(ySnap);
    // Còn trong ca đêm hôm qua hoặc tối đa 6 giờ sau giờ ra → vẫn là lượt hôm qua.
    if (span && o.nowMinutes + 1440 <= span.end + 360) return "yesterday";
  }
  if (!o.yesterdayRow?.time_in && o.yesterdayShift && isOvernightShift(o.yesterdayShift) && !o.todayRow?.time_in) {
    const span = spanOf(o.yesterdayShift);
    if (span && o.nowMinutes + 1440 < span.end) return "yesterday";
  }
  return "today";
}

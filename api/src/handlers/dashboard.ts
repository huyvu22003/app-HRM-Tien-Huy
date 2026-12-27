import type { Env } from "../middleware/auth";
import { error, getParams, json } from "../utils";
import { getActorEmployeeScope } from "./access-scope";
import { daysWithin } from "./leave";
import { computeSalary, type SalaryInputRow } from "../../../src/lib/salary-compute";
import { WORK_START, lateMinutes } from "../../../src/lib/work-time";
import { snapshotShift, type ShiftSnapshotRow } from "./shifts";

/**
 * GET /api/dashboard?period=YYYY-MM — số liệu tổng hợp cho Dashboard HR/BGĐ.
 *
 * Chỉ dùng dữ liệu THẬT đang có. Mỗi phân hệ trả kèm `available` để giao diện
 * tự hiện khi phân hệ đó bắt đầu có số liệu (triển khai theo giai đoạn):
 *   - Nhân sự (hồ sơ): luôn có.
 *   - Chấm công khuôn mặt: khi bảng checkins có lượt chấm.
 *   - Bảng công / vắng mặt: khi kỳ có dòng chấm công.
 *   - Nghỉ phép: khi có đơn.
 *   - Lương: chỉ BGĐ/HR/super, tính bằng CÙNG công thức bảng lương.
 *   - KPI: khi kỳ có điểm.
 *
 * Phạm vi: super/hr/director xem toàn công ty; lead chỉ bộ phận mình và không
 * có phần lương.
 */

const MONTHS_TREND = 12;
const MONTHS_SHORT = 6;
const CHECKIN_DAYS = 14;
const ACTIVE_STATUSES = ["Đang làm việc", "Thử việc", "Nghỉ thai sản"] as const;

/* ------------------------------------------------------------------ */
/* Hàm thuần (có test)                                                 */
/* ------------------------------------------------------------------ */

/** Chuẩn hoá ngày về YYYY-MM-DD (nhận cả YYYY-MM-DD… và DD/MM/YYYY). */
export function parseDay(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** n kỳ liên tiếp kết thúc ở `period` (cũ → mới). */
export function periodsBack(period: string, n: number): string[] {
  const [y, mo] = period.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function monthEnd(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Số tháng tròn giữa hai ngày ISO. */
function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}

export interface WorkforceEmployee {
  id: number;
  status: string | null;
  gender: string | null;
  dob: string | null;
  join_date: string | null;
  resign_date: string | null;
  contract_type: string | null;
  contract_end: string | null;
  resign_request_date: string | null;
  department_name: string | null;
  name?: string;
  code?: string;
}

export interface Band { label: string; count: number }

const AGE_BANDS: Array<[string, number, number]> = [
  ["Dưới 25", 0, 25], ["25–34", 25, 35], ["35–44", 35, 45], ["45–54", 45, 55], ["Từ 55", 55, 200],
];
const TENURE_BANDS: Array<[string, number, number]> = [
  ["Dưới 3 tháng", 0, 3], ["3–12 tháng", 3, 12], ["1–3 năm", 12, 36], ["3–5 năm", 36, 60],
  ["5–10 năm", 60, 120], ["Trên 10 năm", 120, 100000],
];

function bandsOf(values: Array<number | null>, defs: Array<[string, number, number]>): { bands: Band[]; unknown: number } {
  const bands = defs.map(([label]) => ({ label, count: 0 }));
  let unknown = 0;
  for (const v of values) {
    if (v == null || v < 0) { unknown++; continue; }
    const i = defs.findIndex(([, lo, hi]) => v >= lo && v < hi);
    if (i >= 0) bands[i].count++; else unknown++;
  }
  return { bands, unknown };
}

function countBy(values: Array<string | null>, fallback: string): Band[] {
  const map = new Map<string, number>();
  for (const v of values) {
    const key = v && v.trim() ? v.trim() : fallback;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}

function isActiveNow(e: WorkforceEmployee): boolean {
  return e.status !== "Nghỉ việc";
}

/** Có mặt trong danh sách tại cuối ngày `day` (theo ngày vào/nghỉ). */
function onPayrollAt(e: WorkforceEmployee, day: string): boolean {
  const join = parseDay(e.join_date);
  if (join && join > day) return false;
  const resign = parseDay(e.resign_date);
  if (resign) return resign > day;
  // Nghỉ việc mà không có ngày nghỉ: không tính vào bất kỳ thời điểm nào.
  return e.status !== "Nghỉ việc";
}

export interface WorkforceTrendPoint {
  period: string;
  headcount: number;
  hires: number;
  exits: number;
  /** Tỷ lệ nghỉ việc tháng (%) = nghỉ / bình quân đầu & cuối kỳ. */
  turnover: number;
}

export function buildWorkforce(employees: WorkforceEmployee[], period: string, today: string) {
  const periods = periodsBack(period, MONTHS_TREND);
  const trend: WorkforceTrendPoint[] = periods.map((p) => {
    const end = monthEnd(p);
    const start = `${p}-01`;
    const before = addDays(start, -1);
    const headStart = employees.filter((e) => onPayrollAt(e, before)).length;
    const headEnd = employees.filter((e) => onPayrollAt(e, end)).length;
    const hires = employees.filter((e) => {
      const d = parseDay(e.join_date);
      return d != null && d >= start && d <= end;
    }).length;
    const exits = employees.filter((e) => {
      const d = parseDay(e.resign_date);
      return d != null && d >= start && d <= end;
    }).length;
    const avg = (headStart + headEnd) / 2;
    return { period: p, headcount: headEnd, hires, exits, turnover: avg ? +((exits / avg) * 100).toFixed(2) : 0 };
  });

  // Tỷ lệ nghỉ việc 12 tháng (chuẩn quốc tế) = tổng nghỉ 12 tháng / nhân sự bình quân.
  const exits12 = trend.reduce((s, t) => s + t.exits, 0);
  const avgHead12 = trend.reduce((s, t) => s + t.headcount, 0) / trend.length;
  const turnover12m = avgHead12 ? +((exits12 / avgHead12) * 100).toFixed(1) : 0;

  const active = employees.filter(isActiveNow);
  const ages = active.map((e) => {
    const dob = parseDay(e.dob);
    return dob ? Math.floor(monthsBetween(dob, today) / 12) : null;
  });
  const tenures = active.map((e) => {
    const join = parseDay(e.join_date);
    return join && join <= today ? monthsBetween(join, today) : null;
  });
  const ageBands = bandsOf(ages, AGE_BANDS);
  const tenureBands = bandsOf(tenures, TENURE_BANDS);
  const knownAges = ages.filter((a): a is number => a != null && a >= 0);
  const knownTenure = tenures.filter((t): t is number => t != null && t >= 0);

  const gender = { male: 0, female: 0, unknown: 0 };
  for (const e of active) {
    const g = (e.gender ?? "").trim().toLowerCase();
    if (g === "nam" || g === "male" || g === "m") gender.male++;
    else if (g === "nữ" || g === "nu" || g === "female" || g === "f") gender.female++;
    else gender.unknown++;
  }

  const in30 = addDays(today, 30);
  const contractsExpiring = active
    .filter((e) => {
      const end = parseDay(e.contract_end);
      return end != null && end >= today && end <= in30;
    })
    .map((e) => ({ id: e.id, name: e.name ?? "", code: e.code ?? "", date: parseDay(e.contract_end) as string }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const contractsExpired = active.filter((e) => {
    const end = parseDay(e.contract_end);
    return end != null && end < today;
  }).length;
  const month = today.slice(5, 7);
  const birthdays = active
    .filter((e) => parseDay(e.dob)?.slice(5, 7) === month)
    .map((e) => ({ id: e.id, name: e.name ?? "", code: e.code ?? "", date: parseDay(e.dob) as string }))
    .sort((a, b) => a.date.slice(8).localeCompare(b.date.slice(8)));
  const resignPending = active
    .filter((e) => parseDay(e.resign_request_date))
    .map((e) => ({ id: e.id, name: e.name ?? "", code: e.code ?? "", date: parseDay(e.resign_request_date) as string }));

  const current = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  return {
    active: active.length,
    by_status: ACTIVE_STATUSES.map((s) => ({ label: s, count: active.filter((e) => (e.status ?? "Đang làm việc") === s).length })),
    resigned_total: employees.length - active.length,
    headcount_change: current.headcount - (previous?.headcount ?? current.headcount),
    hires_month: current.hires,
    exits_month: current.exits,
    turnover_month: current.turnover,
    turnover_12m: turnover12m,
    trend,
    gender,
    age_bands: ageBands.bands,
    age_unknown: ageBands.unknown,
    avg_age: knownAges.length ? +(knownAges.reduce((s, a) => s + a, 0) / knownAges.length).toFixed(1) : null,
    tenure_bands: tenureBands.bands,
    tenure_unknown: tenureBands.unknown,
    avg_tenure_years: knownTenure.length ? +(knownTenure.reduce((s, t) => s + t, 0) / knownTenure.length / 12).toFixed(1) : null,
    contract_types: countBy(active.map((e) => e.contract_type), "Chưa ghi"),
    departments: countBy(active.map((e) => e.department_name), "Chưa gán bộ phận"),
    alerts: {
      contracts_expiring: contractsExpiring,
      contracts_expired: contractsExpired,
      birthdays,
      resign_pending: resignPending,
    },
  };
}

/** Tỷ lệ vắng mặt (%) = (ốm + việc riêng + không phép) / ngày công chuẩn. */
export function absenteeismRate(row: { std: number; pb: number; vr: number; kp: number }): number {
  return row.std > 0 ? +(((row.pb + row.vr + row.kp) / row.std) * 100).toFixed(2) : 0;
}

/* ------------------------------------------------------------------ */
/* Đi trễ                                                              */
/* ------------------------------------------------------------------ */

export { lateMinutes };

export interface CheckinForLate extends ShiftSnapshotRow {
  employee_id: number;
  date: string;
  time_in: string | null;
  time_out: string | null;
  name: string;
  code: string;
}

export function buildLateStats(
  rows: CheckinForLate[],
  o: { workStart: string; today: string; since: string; periodStart: string; periodEnd: string },
) {
  const daily: Array<{ date: string; checked_in: number; checked_out: number; late: number }> = [];
  for (let d = o.since; d <= o.today; d = addDays(d, 1)) daily.push({ date: d, checked_in: 0, checked_out: 0, late: 0 });
  const dayIdx = new Map(daily.map((x, i) => [x.date, i]));
  const lateToday: Array<{ id: number; name: string; code: string; time_in: string; minutes: number }> = [];
  const byEmp = new Map<number, { id: number; name: string; code: string; count: number; minutes: number }>();
  let monthCheckins = 0, monthLate = 0, monthMinutes = 0;

  for (const r of rows) {
    // Trễ so với giờ vào của ca đã chụp; lượt cũ chưa có ca → giờ vào chung.
    const minutes = r.shift_start ? lateMinutes(r.time_in, snapshotShift(r)) : lateMinutes(r.time_in, o.workStart);
    const i = dayIdx.get(r.date);
    if (i !== undefined) {
      daily[i].checked_in++;
      if (r.time_out) daily[i].checked_out++;
      if (minutes > 0) daily[i].late++;
    }
    if (r.date === o.today && minutes > 0) {
      lateToday.push({ id: Number(r.employee_id), name: r.name, code: r.code, time_in: (r.time_in ?? "").slice(0, 5), minutes });
    }
    if (r.date >= o.periodStart && r.date <= o.periodEnd) {
      monthCheckins++;
      if (minutes > 0) {
        monthLate++;
        monthMinutes += minutes;
        const cur = byEmp.get(Number(r.employee_id)) ?? { id: Number(r.employee_id), name: r.name, code: r.code, count: 0, minutes: 0 };
        cur.count++;
        cur.minutes += minutes;
        byEmp.set(cur.id, cur);
      }
    }
  }
  lateToday.sort((a, b) => b.minutes - a.minutes);
  const top = [...byEmp.values()].sort((a, b) => b.count - a.count || b.minutes - a.minutes);
  return {
    daily,
    lateToday,
    month: {
      checkins: monthCheckins,
      late: monthLate,
      late_people: byEmp.size,
      /** % lượt chấm vào bị trễ trong kỳ. */
      late_rate: monthCheckins ? +((monthLate / monthCheckins) * 100).toFixed(1) : 0,
      avg_minutes: monthLate ? +(monthMinutes / monthLate).toFixed(1) : 0,
      top: top.slice(0, 10),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Handler                                                             */
/* ------------------------------------------------------------------ */

interface Scope {
  kind: "company" | "department";
  departmentId: number | null;
  /** Mệnh đề lọc nhân viên, alias `e`. */
  where: string;
  args: unknown[];
}

const LEAVE_CODES = ["PN", "PB", "VR", "TS", "PC", "PT", "TNLD"];

export async function getDashboard(request: Request, env: Env, userId: number, role: string): Promise<Response> {
  if (!["super", "hr", "director", "lead"].includes(role)) return error("Dashboard dành cho cấp quản lý.", 403);
  const params = getParams(new URL(request.url));
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10); // giờ Việt Nam
  const period = params.period && /^\d{4}-\d{2}$/.test(params.period) ? params.period : today.slice(0, 7);

  let scope: Scope = { kind: "company", departmentId: null, where: "1 = 1", args: [] };
  if (role === "lead") {
    const actor = await getActorEmployeeScope(env, userId);
    if (actor.departmentId == null) return error("Tài khoản chưa gắn bộ phận nên chưa xem được dashboard.", 403);
    scope = { kind: "department", departmentId: actor.departmentId, where: "e.department_id = ?", args: [actor.departmentId] };
  }
  const seePayroll = role === "super" || role === "hr" || role === "director";

  // ---------- Nhân sự ----------
  const { results: employees } = await env.DB.prepare(
    `SELECT e.id, e.code, e.name, e.status, e.gender, e.dob, e.join_date, e.resign_date,
            e.contract_type, e.contract_end, e.resign_request_date, d.name AS department_name
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE ${scope.where}`,
  ).bind(...scope.args).all<WorkforceEmployee>();
  const workforce = buildWorkforce(employees, period, today);
  const activeIds = new Set(employees.filter((e) => e.status !== "Nghỉ việc").map((e) => Number(e.id)));

  // ---------- Chấm công khuôn mặt + đi trễ ----------
  const workStart = WORK_START;
  const since = addDays(today, -(CHECKIN_DAYS - 1));
  const periodStart = `${period}-01`;
  const periodEnd = monthEnd(period);
  const rangeFrom = since < periodStart ? since : periodStart;
  const rangeTo = today > periodEnd ? today : periodEnd;
  const { results: checkinRows } = await env.DB.prepare(
    `SELECT c.employee_id, c.date, c.time_in, c.time_out, e.name, e.code,
            c.shift_code, c.shift_name, c.shift_start, c.shift_end, c.shift_break_start, c.shift_break_end
     FROM checkins c JOIN employees e ON e.id = c.employee_id
     WHERE c.date >= ? AND c.date <= ? AND c.time_in IS NOT NULL AND c.time_in <> '' AND ${scope.where}`,
  ).bind(rangeFrom, rangeTo, ...scope.args).all<CheckinForLate>();
  const checkinTotal = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM checkins c JOIN employees e ON e.id = c.employee_id WHERE ${scope.where}`,
  ).bind(...scope.args).first<{ n: number }>();
  const lateStats = buildLateStats(checkinRows, { workStart, today, since, periodStart, periodEnd });
  const checkin = {
    available: Number(checkinTotal?.n ?? 0) > 0,
    active: activeIds.size,
    work_start: workStart,
    today: lateStats.daily[lateStats.daily.length - 1],
    daily: lateStats.daily,
    late_today: lateStats.lateToday,
    month: lateStats.month,
  };

  // ---------- Bảng công: vắng mặt, tăng ca ----------
  const shortPeriods = periodsBack(period, MONTHS_SHORT);
  const { results: attRows } = await env.DB.prepare(
    `SELECT a.period, COUNT(*) AS rows_count,
            SUM(COALESCE(a.std_days, 0)) AS std, SUM(COALESCE(a.actual_days, 0)) AS actual,
            SUM(COALESCE(a.pn, 0)) AS pn, SUM(COALESCE(a.pb, 0)) AS pb, SUM(COALESCE(a.vr, 0)) AS vr,
            SUM(COALESCE(a.kp, 0)) AS kp, SUM(COALESCE(a.pts, 0)) AS pts,
            SUM(COALESCE(a.ot_weekday_hours, 0) + COALESCE(a.ot_sunday_hours, 0) + COALESCE(a.ot_holiday_hours, 0)) AS ot_hours
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.period IN (${shortPeriods.map(() => "?").join(",")}) AND ${scope.where}
     GROUP BY a.period`,
  ).bind(...shortPeriods, ...scope.args).all<Record<string, number | string>>();
  const attByPeriod = new Map(attRows.map((r) => [String(r.period), r]));
  const attendanceTrend = shortPeriods.map((p) => {
    const r = attByPeriod.get(p);
    const n = (k: string) => Number(r?.[k] ?? 0);
    return {
      period: p,
      rows: n("rows_count"),
      std: n("std"), actual: n("actual"), pn: n("pn"), pb: n("pb"), vr: n("vr"), kp: n("kp"), pts: n("pts"),
      ot_hours: +n("ot_hours").toFixed(1),
      absenteeism: absenteeismRate({ std: n("std"), pb: n("pb"), vr: n("vr"), kp: n("kp") }),
    };
  });
  const attendance = {
    available: attendanceTrend.some((t) => t.rows > 0),
    current: attendanceTrend[attendanceTrend.length - 1],
    trend: attendanceTrend,
  };

  // ---------- Nghỉ phép ----------
  const shortStart = `${shortPeriods[0]}-01`;
  const end = monthEnd(period);
  const { results: leaveRows } = await env.DB.prepare(
    `SELECT lr.employee_id, lr.type_code, lr.from_date, lr.to_date, lr.days, lr.status
     FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id
     WHERE lr.status <> 'rejected' AND lr.from_date <= ? AND lr.to_date >= ? AND ${scope.where}`,
  ).bind(end, shortStart, ...scope.args).all<{ employee_id: number; type_code: string; from_date: string; to_date: string; days: number; status: string }>();
  const pendingRow = await env.DB.prepare(
    `SELECT SUM(CASE WHEN lr.status = 'pending' THEN 1 ELSE 0 END) AS step1,
            SUM(CASE WHEN lr.status = 'approved_l1' THEN 1 ELSE 0 END) AS step2,
            SUM(CASE WHEN lr.status = 'approved_l2' THEN 1 ELSE 0 END) AS step3,
            COUNT(*) AS total_all
     FROM leave_requests lr JOIN employees e ON e.id = lr.employee_id
     WHERE ${scope.where}`,
  ).bind(...scope.args).first<{ step1: number; step2: number; step3: number; total_all: number }>();
  const leaveTrend = shortPeriods.map((p) => {
    const s = `${p}-01`;
    const e = monthEnd(p);
    let approved = 0;
    for (const r of leaveRows) if (r.status === "approved") approved += daysWithin(r, s, e);
    return { period: p, approved_days: +approved.toFixed(1) };
  });
  const byType = LEAVE_CODES.map((code) => ({
    code,
    days: +leaveRows
      .filter((r) => r.status === "approved" && r.type_code === code)
      .reduce((sum, r) => sum + daysWithin(r, `${period}-01`, end), 0)
      .toFixed(1),
  }));
  const onLeaveToday = new Set<number>();
  for (const r of leaveRows) if (r.status === "approved" && r.from_date <= today && r.to_date >= today) onLeaveToday.add(Number(r.employee_id));
  const leave = {
    available: Number(pendingRow?.total_all ?? 0) > 0,
    on_leave_today: onLeaveToday.size,
    pending: { step1: Number(pendingRow?.step1 ?? 0), step2: Number(pendingRow?.step2 ?? 0), step3: Number(pendingRow?.step3 ?? 0) },
    by_type: byType,
    trend: leaveTrend,
  };

  // ---------- KPI ----------
  const { results: kpiRows } = await env.DB.prepare(
    `SELECT k.period, k.score, k.rank
     FROM kpi_scores k JOIN employees e ON e.id = k.employee_id
     WHERE k.period IN (${shortPeriods.map(() => "?").join(",")}) AND ${scope.where}`,
  ).bind(...shortPeriods, ...scope.args).all<{ period: string; score: number; rank: string | null }>();
  const RANKS = ["Xuất sắc", "Tốt", "Khá", "Đạt", "Cần cải thiện"];
  const kpiCurrent = kpiRows.filter((r) => r.period === period);
  const kpi = {
    available: kpiRows.length > 0,
    count: kpiCurrent.length,
    avg: kpiCurrent.length ? +(kpiCurrent.reduce((s, r) => s + Number(r.score || 0), 0) / kpiCurrent.length).toFixed(1) : null,
    ranks: RANKS.map((label) => ({ label, count: kpiCurrent.filter((r) => r.rank === label).length })),
    trend: shortPeriods.map((p) => {
      const rows = kpiRows.filter((r) => r.period === p);
      return { period: p, count: rows.length, avg: rows.length ? +(rows.reduce((s, r) => s + Number(r.score || 0), 0) / rows.length).toFixed(1) : null };
    }),
  };

  // ---------- Lương (BGĐ/HR) ----------
  let payroll: unknown = null;
  if (seePayroll) {
    const { results: salaryRows } = await env.DB.prepare(
      `SELECT a.period, d.name AS department_name,
              c.base_salary, c.allowance, c.responsibility_salary, c.gas_allowance, c.attendance_bonus,
              c.dependents, c.advance, c.advance_ck, c.advance_tm, c.company_debt, c.pit_manual,
              a.actual_days, a.pn, a.vr, a.kp, a.gas_days,
              a.ot_weekday_hours, a.ot_sunday_hours, a.ot_holiday_hours, a.ot_night_hours,
              a.meal_allowance, a.night_allowance, a.bonus,
              ins.salary_base AS ins_salary_base, ins.bhxh_manual, ins.bhyt_manual, ins.bhtn_manual
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       LEFT JOIN compensation c ON c.employee_id = e.id
       LEFT JOIN insurance ins ON ins.employee_id = e.id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE a.period IN (${shortPeriods.map(() => "?").join(",")})`,
    ).bind(...shortPeriods).all<SalaryInputRow & { period: string; department_name: string | null }>();
    const trend = shortPeriods.map((p) => {
      let gross = 0, net = 0, insurance = 0, ot = 0, people = 0;
      for (const r of salaryRows) {
        if (r.period !== p) continue;
        const s = computeSalary(r);
        gross += s.totalIncome; net += s.netPay; insurance += s.insuranceTotal;
        ot += s.otWeekday + s.otSunday + s.otHoliday; people++;
      }
      return { period: p, people, gross, net, insurance, overtime: ot, avg_gross: people ? Math.round(gross / people) : 0 };
    });
    // Kỳ đang xem có thể chưa có bảng công → cơ cấu theo kỳ gần nhất đã có.
    const deptPeriod = [...trend].reverse().find((t) => t.people > 0)?.period ?? period;
    const deptMap = new Map<string, { gross: number; people: number }>();
    for (const r of salaryRows) {
      if (r.period !== deptPeriod) continue;
      const key = r.department_name ?? "Chưa gán bộ phận";
      const cur = deptMap.get(key) ?? { gross: 0, people: 0 };
      cur.gross += computeSalary(r).totalIncome;
      cur.people++;
      deptMap.set(key, cur);
    }
    payroll = {
      available: trend.some((t) => t.people > 0),
      trend,
      by_department_period: deptPeriod,
      by_department: [...deptMap.entries()].map(([label, v]) => ({ label, gross: v.gross, people: v.people })).sort((a, b) => b.gross - a.gross),
    };
  }

  return json({
    period,
    today,
    scope: scope.kind,
    workforce,
    checkin,
    attendance,
    leave,
    kpi,
    payroll,
  });
}

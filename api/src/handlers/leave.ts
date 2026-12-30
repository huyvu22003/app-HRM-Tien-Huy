import type { Env } from "../middleware/auth";
import { json, error, readJson, getParams } from "../utils";
import { canAccessEmployee } from "./access-scope";
import { applyApprovedLeaveRecordToAttendance } from "./attendance";
import { maternityInfoForLeaves, syncCheckupLeaves, validateMaternityLeave } from "./maternity-sync";

export const LEAVE_TYPE_CODES = ["PN", "PB", "VR", "TS", "PC", "PT", "TNLD"] as const;
const LEAVE_SUMMARY_TYPES = ["VR", "PB", "TS", "PC", "PT", "TNLD"] as const;
type LeaveSummaryType = (typeof LEAVE_SUMMARY_TYPES)[number];

interface ApprovedLeaveForSummary {
  employee_id: number;
  employee_name: string;
  employee_code: string;
  type_code: string;
  from_date: string;
  to_date: string;
  days: number;
}

function overlapDays(from: string, to: string, rangeFrom: string, rangeTo: string): number {
  const start = Math.max(Date.parse(`${from}T00:00:00Z`), Date.parse(`${rangeFrom}T00:00:00Z`));
  const end = Math.min(Date.parse(`${to}T00:00:00Z`), Date.parse(`${rangeTo}T00:00:00Z`));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

function proratedDays(row: ApprovedLeaveForSummary, rangeFrom: string, rangeTo: string): number {
  const totalCalendarDays = overlapDays(row.from_date, row.to_date, row.from_date, row.to_date);
  if (!totalCalendarDays) return 0;
  const days = overlapDays(row.from_date, row.to_date, rangeFrom, rangeTo);
  return +((days * Number(row.days || 0)) / totalCalendarDays).toFixed(2);
}

export function buildLeaveSummary(rows: ApprovedLeaveForSummary[], period: string) {
  const [year, month] = period.split("-").map(Number);
  const monthStart = `${period}-01`;
  const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const yearStart = `${year}-01-01`;
  const byEmployee = new Map<number, {
    employee_id: number;
    employee_name: string;
    employee_code: string;
    monthly: Record<LeaveSummaryType, number>;
    cumulative: Record<LeaveSummaryType, number>;
  }>();
  const emptyTotals = () => Object.fromEntries(LEAVE_SUMMARY_TYPES.map((code) => [code, 0])) as Record<LeaveSummaryType, number>;

  for (const row of rows) {
    if (!LEAVE_SUMMARY_TYPES.includes(row.type_code as LeaveSummaryType)) continue;
    const code = row.type_code as LeaveSummaryType;
    const item = byEmployee.get(row.employee_id) ?? {
      employee_id: row.employee_id,
      employee_name: row.employee_name,
      employee_code: row.employee_code,
      monthly: emptyTotals(),
      cumulative: emptyTotals(),
    };
    item.monthly[code] = +(item.monthly[code] + proratedDays(row, monthStart, monthEnd)).toFixed(2);
    item.cumulative[code] = +(item.cumulative[code] + proratedDays(row, yearStart, monthEnd)).toFixed(2);
    byEmployee.set(row.employee_id, item);
  }

  return [...byEmployee.values()].sort((a, b) => a.employee_code.localeCompare(b.employee_code, "vi", { numeric: true }));
}

const PENDING_STATUSES = ["pending", "approved_l1", "approved_l2"];

export interface LeaveForMonthStats {
  id: number;
  employee_id: number;
  type_code: string;
  from_date: string;
  to_date: string;
  days: number;
  status: string;
}

export interface LeaveMonthStats {
  /** Kỳ YYYY-MM của ngày bắt đầu đơn. */
  period: string;
  /** Ngày nghỉ đã duyệt xong trong tháng (mọi loại, phân bổ theo ngày). */
  approved_total: number;
  approved_by_type: Record<string, number>;
  /** Ngày của các đơn KHÁC đang chờ duyệt trong cùng tháng. */
  pending_other: number;
  /** Phép năm đã duyệt xong từ đầu năm tới hết tháng đó. */
  year_pn_used: number;
}

function monthBounds(period: string): { start: string; end: string } {
  const [year, month] = period.split("-").map(Number);
  return { start: `${period}-01`, end: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
}

/** Số ngày của đơn rơi vào khoảng [rangeFrom, rangeTo], chia theo tỷ lệ ngày lịch. */
export function daysWithin(row: { from_date: string; to_date: string; days: number }, rangeFrom: string, rangeTo: string): number {
  const total = overlapDays(row.from_date, row.to_date, row.from_date, row.to_date);
  if (!total) return 0;
  return (overlapDays(row.from_date, row.to_date, rangeFrom, rangeTo) * Number(row.days || 0)) / total;
}

/**
 * Cho từng đơn: nhân viên đó trong tháng của đơn đã nghỉ bao nhiêu ngày (đã
 * duyệt), theo loại, và còn bao nhiêu ngày ở các đơn khác đang chờ duyệt.
 * Giúp người duyệt nhìn nhanh ngay trên đơn.
 */
export function buildLeaveMonthStats(
  targets: Array<Pick<LeaveForMonthStats, "id" | "employee_id" | "from_date">>,
  pool: LeaveForMonthStats[],
): Map<number, LeaveMonthStats> {
  const round = (n: number) => +n.toFixed(2);
  const byEmployee = new Map<number, LeaveForMonthStats[]>();
  for (const row of pool) {
    const list = byEmployee.get(row.employee_id) ?? [];
    list.push(row);
    byEmployee.set(row.employee_id, list);
  }
  const out = new Map<number, LeaveMonthStats>();
  for (const target of targets) {
    const period = target.from_date.slice(0, 7);
    const { start, end } = monthBounds(period);
    const yearStart = `${period.slice(0, 4)}-01-01`;
    const stats: LeaveMonthStats = { period, approved_total: 0, approved_by_type: {}, pending_other: 0, year_pn_used: 0 };
    for (const row of byEmployee.get(target.employee_id) ?? []) {
      if (row.status === "approved") {
        const inMonth = daysWithin(row, start, end);
        if (inMonth > 0) {
          stats.approved_total += inMonth;
          stats.approved_by_type[row.type_code] = round((stats.approved_by_type[row.type_code] ?? 0) + inMonth);
        }
        if (row.type_code === "PN") stats.year_pn_used += daysWithin(row, yearStart, end);
      } else if (row.id !== target.id && PENDING_STATUSES.includes(row.status)) {
        stats.pending_other += daysWithin(row, start, end);
      }
    }
    stats.approved_total = round(stats.approved_total);
    stats.pending_other = round(stats.pending_other);
    stats.year_pn_used = round(stats.year_pn_used);
    out.set(target.id, stats);
  }
  return out;
}

// Cấp duyệt đầu tiên là quản lý trực tiếp. Nếu bộ phận không có Tổ trưởng,
// dùng Trưởng phòng được khai báo cho bộ phận (hoặc theo chức danh) thay thế.
export const LEVEL_ONE_APPROVER_SQL = `
  COALESCE(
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
`;

/** Chức vụ/cấp bậc hoặc người đứng đầu bộ phận lấy từ hồ sơ, không từ client. */
export const APPLICANT_IS_DEPARTMENT_HEAD_SQL = `
  (e.status = 'Đang làm việc' AND (
    e.position LIKE '%Trưởng phòng%' OR e.level LIKE '%Trưởng phòng%'
    OR d.head_employee_id = e.id
  ))
`;

/** Nhân viên của đơn đang gắn với một tài khoản Nhân sự (HR) còn hoạt động. */
export const APPLICANT_IS_HR_SQL = `
  EXISTS (
    SELECT 1 FROM users hr_user
    WHERE hr_user.employee_id = lr.employee_id
      AND hr_user.role = 'hr'
      AND COALESCE(hr_user.active, 1) = 1
      AND COALESCE(hr_user.account_type, 'employee') <> 'director'
  )
`;

async function isHrEmployee(env: Env, employeeId: number): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS yes FROM users
     WHERE employee_id = ? AND role = 'hr' AND COALESCE(active, 1) = 1
       AND COALESCE(account_type, 'employee') <> 'director'
     LIMIT 1`,
  ).bind(employeeId).first<{ yes: number }>();
  return !!row;
}

/**
 * Trạng thái khởi đầu của đơn:
 *   - Đơn của nhân viên Nhân sự (HR) chuyển thẳng Ban Giám đốc duyệt, để HR
 *     không tự duyệt cấp 2 đơn của chính mình. Không ghi dấu duyệt cấp 1/2.
 *   - Tổ trưởng tự xin nghỉ: coi như đã xác nhận cấp 1, chuyển HR.
 *   - Bộ phận không có Tổ trưởng/Trưởng phòng: bỏ qua cấp 1, chuyển HR.
 *   - Còn lại bắt đầu từ cấp 1.
 */
export function getInitialLeaveWorkflow(
  role: string,
  applicantIsHr = false,
  hasLevelOneApprover = true,
): { status: "pending" | "approved_l1" | "approved_l2"; currentStep: 1 | 2 | 3 } {
  if (applicantIsHr) return { status: "approved_l2", currentStep: 3 };
  if (!hasLevelOneApprover) return { status: "approved_l1", currentStep: 2 };
  return role === "lead"
    ? { status: "approved_l1", currentStep: 2 }
    : { status: "pending", currentStep: 1 };
}

export function getLeaveApprovalStep(
  role: string,
  actorEmployeeId: number | null,
  levelOneApproverId: number | null,
  status: string,
  applicantEmployeeId: number | null = null,
  applicantIsHr = false,
  applicantIsDepartmentHead = false,
): 1 | 2 | 3 | null {
  // Đơn cũ/đơn nhập hộ của Tổ trưởng hoặc Trưởng phòng có thể còn ở cấp 1.
  // Cho chính quản lý xác nhận bước đầu, nhưng không tự duyệt HR/BGĐ.
  if (actorEmployeeId !== null && applicantEmployeeId !== null && actorEmployeeId === applicantEmployeeId) {
    return (role === "lead" || (role === "staff" && applicantIsDepartmentHead))
      && status === "pending" && !applicantIsHr ? 1 : null;
  }
  if (role === "lead" && actorEmployeeId !== null && levelOneApproverId === actorEmployeeId && status === "pending") {
    return 1;
  }
  // Đơn của HR không đi qua bước HR: HR khác cũng không duyệt cấp 2 thay.
  if (role === "hr" && status === "approved_l1" && !applicantIsHr) {
    return 2;
  }
  if (["super", "director"].includes(role)) {
    if (status === "approved_l2") return 3;
    // Đơn HR cũ đang dừng ở bước HR: BGĐ duyệt thẳng bước cuối.
    if (status === "approved_l1" && applicantIsHr) return 3;
  }
  return null;
}

/** Ngày dạng YYYY-MM-DD và là ngày có thật trên lịch. */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Kiểm tra đầu vào đơn nghỉ ở backend (không dựa vào kiểm tra trên UI).
 * Trả về thông báo lỗi, hoặc null nếu hợp lệ.
 */
export function validateLeaveRequestInput(body: {
  typeCode?: unknown;
  fromDate?: unknown;
  toDate?: unknown;
  days?: unknown;
}): string | null {
  if (typeof body.typeCode !== "string" || !(LEAVE_TYPE_CODES as readonly string[]).includes(body.typeCode)) {
    return "Loại nghỉ không hợp lệ.";
  }
  if (!isValidIsoDate(body.fromDate) || !isValidIsoDate(body.toDate)) {
    return "Ngày nghỉ không hợp lệ (định dạng YYYY-MM-DD).";
  }
  if (body.fromDate > body.toDate) return "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.";
  if (body.fromDate.slice(0, 4) !== body.toDate.slice(0, 4)) {
    return "Đơn nghỉ không được kéo sang năm sau. Vui lòng tách thành 2 đơn theo từng năm.";
  }
  const days = typeof body.days === "number" ? body.days : Number.NaN;
  if (!Number.isFinite(days) || days <= 0) return "Số ngày nghỉ phải lớn hơn 0.";
  if (!Number.isInteger(days * 2)) return "Số ngày nghỉ chỉ nhận bội số của 0,5 ngày.";
  const span =
    (Date.parse(`${body.toDate}T00:00:00Z`) - Date.parse(`${body.fromDate}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > span) return `Số ngày nghỉ (${days}) vượt quá số ngày trong khoảng đã chọn (${span}).`;
  return null;
}

export function getLeaveRejectionStep(
  role: string,
  actorEmployeeId: number | null,
  levelOneApproverId: number | null,
  status: string,
): 1 | 2 | 3 | null {
  if (status === "approved" || status === "rejected") return null;
  if (role === "lead" && actorEmployeeId !== null && levelOneApproverId === actorEmployeeId && status === "pending") {
    return 1;
  }
  if (role === "hr" && (status === "pending" || status === "approved_l1")) return 2;
  if (["super", "director"].includes(role) && ["pending", "approved_l1", "approved_l2"].includes(status)) return 3;
  return null;
}

export async function listLeaveRequests(
  request: Request,
  env: Env,
  userId: number,
  role: string,
): Promise<Response> {
  const url = new URL(request.url);
  const params = getParams(url);
  const conditions: string[] = [];
  const args: unknown[] = [];

  const account = await env.DB.prepare("SELECT employee_id FROM users WHERE id = ?")
    .bind(userId)
    .first<{ employee_id: number | null }>();
  const actorEmployeeId = account?.employee_id ?? null;

  if (role === "staff") {
    if (!actorEmployeeId) return json({ data: [] });
    conditions.push("lr.employee_id = ?");
    args.push(actorEmployeeId);
  } else if (role === "lead") {
    if (!actorEmployeeId) return json({ data: [] });
    conditions.push(`(lr.employee_id = ? OR (${LEVEL_ONE_APPROVER_SQL}) = ?)`);
    args.push(actorEmployeeId, actorEmployeeId);
  }

  if (params.employeeId) {
    conditions.push("lr.employee_id = ?");
    args.push(params.employeeId);
  }
  if (params.status) {
    conditions.push("lr.status = ?");
    args.push(params.status);
  }
  if (params.period && /^\d{4}-\d{2}$/.test(params.period)) {
    const [year, month] = params.period.split("-").map(Number);
    const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    conditions.push("lr.from_date < ? AND lr.to_date >= ?");
    args.push(nextMonth, `${params.period}-01`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const { results } = await env.DB.prepare(
    `SELECT lr.*, e.name as employee_name, e.code as employee_code,
            (${LEVEL_ONE_APPROVER_SQL}) AS level_one_approver_id,
            ${APPLICANT_IS_HR_SQL} AS applicant_is_hr,
            ${APPLICANT_IS_DEPARTMENT_HEAD_SQL} AS applicant_is_department_head
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     ${where}
     ORDER BY lr.created_at DESC`
  )
    .bind(...args)
    .all();

  const data = (results as Array<Record<string, unknown>>).map((row) => {
    const status = String(row.status ?? "");
    const employeeId = Number(row.employee_id);
    const levelOneApproverId = row.level_one_approver_id == null ? null : Number(row.level_one_approver_id);
    const applicantIsHr = Number(row.applicant_is_hr) === 1;
    const approvalStep = getLeaveApprovalStep(role, actorEmployeeId, levelOneApproverId, status, employeeId, applicantIsHr, Number(row.applicant_is_department_head) === 1);
    const rejectionStep = getLeaveRejectionStep(role, actorEmployeeId, levelOneApproverId, status);
    return {
      ...row,
      can_approve: approvalStep !== null,
      approval_step: approvalStep,
      can_reject: rejectionStep !== null,
      rejection_step: rejectionStep,
      is_own: actorEmployeeId === employeeId,
    };
  });

  // Thống kê nghỉ trong tháng cho từng đơn. Chỉ tính cho nhân viên đã có
  // trong danh sách (đã lọc quyền), nên không lộ dữ liệu ngoài phạm vi xem.
  const dataRows = data as unknown as Array<Record<string, unknown>>;
  const visible = dataRows.filter((row) => typeof row.from_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.from_date as string));
  if (visible.length) {
    const periods = visible.map((row) => (row.from_date as string).slice(0, 7)).sort();
    const rangeStart = `${periods[0].slice(0, 4)}-01-01`;
    const rangeEnd = monthBounds(periods[periods.length - 1]).end;
    const employeeIds = new Set(visible.map((row) => Number(row.employee_id)));
    const { results: poolRows } = await env.DB.prepare(
      `SELECT id, employee_id, type_code, from_date, to_date, days, status
       FROM leave_requests
       WHERE status != 'rejected' AND from_date <= ? AND to_date >= ?`,
    ).bind(rangeEnd, rangeStart).all<LeaveForMonthStats>();
    const pool = poolRows.filter((row) => employeeIds.has(Number(row.employee_id)));
    const stats = buildLeaveMonthStats(
      visible.map((row) => ({ id: Number(row.id), employee_id: Number(row.employee_id), from_date: row.from_date as string })),
      pool,
    );
    for (const row of dataRows) row.month_stats = stats.get(Number(row.id)) ?? null;
  }

  // Đơn thai sản: cho người duyệt biết hồ sơ thai kỳ đã khám mấy lần / 5.
  const maternityInfo = await maternityInfoForLeaves(
    env,
    dataRows.map((row) => ({ id: Number(row.id), employee_id: Number(row.employee_id), type_code: String(row.type_code ?? "") })),
  );
  for (const row of dataRows) row.maternity_info = maternityInfo.get(Number(row.id)) ?? null;

  let summary: ReturnType<typeof buildLeaveSummary> = [];
  if (params.period && /^\d{4}-\d{2}$/.test(params.period)) {
    const [year, month] = params.period.split("-").map(Number);
    const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    const summaryConditions = ["lr.status = 'approved'", "lr.from_date < ?", "lr.to_date >= ?"];
    const summaryArgs: unknown[] = [nextMonth, `${year}-01-01`];
    if (role === "staff") {
      if (!actorEmployeeId) return json({ data, summary });
      summaryConditions.push("lr.employee_id = ?");
      summaryArgs.push(actorEmployeeId);
    } else if (role === "lead") {
      if (!actorEmployeeId) return json({ data, summary });
      summaryConditions.push(`(lr.employee_id = ? OR (${LEVEL_ONE_APPROVER_SQL}) = ?)`);
      summaryArgs.push(actorEmployeeId, actorEmployeeId);
    }
    if (params.employeeId) {
      summaryConditions.push("lr.employee_id = ?");
      summaryArgs.push(params.employeeId);
    }
    const summaryRows = await env.DB.prepare(
      `SELECT lr.employee_id, e.name AS employee_name, e.code AS employee_code,
              lr.type_code, lr.from_date, lr.to_date, lr.days
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE ${summaryConditions.join(" AND ")}
       ORDER BY e.code, lr.from_date`,
    ).bind(...summaryArgs).all<ApprovedLeaveForSummary>();
    summary = buildLeaveSummary(summaryRows.results, params.period);
  }

  return json({ data, summary, summary_period: params.period ?? null });
}

interface LeaveRequestBody {
  employeeId?: number;
  typeCode?: string;
  fromDate?: string;
  toDate?: string;
  days?: number;
  reason?: string;
  /** Chỉ cho đơn thai sản (TS): checkup | medical | birth. */
  tsKind?: string;
}

export async function createLeaveRequest(request: Request, env: Env, userId: number, role: string): Promise<Response> {
  const body = await readJson<LeaveRequestBody>(request);
  if (!body.employeeId || !body.typeCode || !body.fromDate || !body.toDate || body.days === undefined) {
    return error("Thiếu thông tin đơn nghỉ phép", 400);
  }
  const invalid = validateLeaveRequestInput(body) ?? validateMaternityLeave(body);
  if (invalid) return error(invalid, 400);
  const tsKind = body.typeCode === "TS" ? (body.tsKind as string) : null;
  const fromDate = body.fromDate as string;
  const toDate = body.toDate as string;
  const days = body.days as number;

  const employee = await env.DB.prepare(
    `SELECT e.id, e.join_date, (${LEVEL_ONE_APPROVER_SQL}) AS level_one_approver_id
     FROM employees e
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.id = ?`,
  )
    .bind(body.employeeId)
    .first<{ id: number; join_date: string | null; level_one_approver_id: number | null }>();
  if (!employee) return error("Không tìm thấy nhân viên", 404);

  if (role === "staff" || role === "lead") {
    const account = await env.DB.prepare("SELECT employee_id FROM users WHERE id = ?")
      .bind(userId)
      .first<{ employee_id: number | null }>();
    if (!account?.employee_id || account.employee_id !== body.employeeId) {
      return error("Bạn chỉ được tạo đơn nghỉ cho chính mình.", 403);
    }
  }

  const overlapping = await env.DB.prepare(
    `SELECT id FROM leave_requests
     WHERE employee_id = ? AND status != 'rejected'
       AND from_date <= ? AND to_date >= ?
     LIMIT 1`,
  ).bind(body.employeeId, toDate, fromDate).first<{ id: number }>();
  if (overlapping) {
    return error("Ngày nghỉ bị trùng với một đơn đã gửi trước đó. Vui lòng chọn ngày khác.", 409);
  }

  // Phép năm tự nộp (nhân viên/Tổ trưởng): không vượt số phép còn có thể dùng.
  // HR nhập hộ được phép vượt để xử lý trường hợp đặc biệt đã thống nhất.
  if (body.typeCode === "PN" && (role === "staff" || role === "lead")) {
    const year = Number(fromDate.slice(0, 4));
    const balance = await computeAnnualLeaveBalance(env, body.employeeId, employee.join_date, year, new Date());
    const available = balance.remaining - balance.pending;
    if (days > available) {
      return error(
        `Không đủ phép năm: còn ${Math.max(0, available)} ngày có thể dùng (đã trừ ${balance.pending} ngày đang chờ duyệt).`,
        400,
      );
    }
  }

  const applicantIsHr = await isHrEmployee(env, body.employeeId);
  // Tổ trưởng tự xin nghỉ được tính là đã xác nhận ở cấp Tổ trưởng. Bộ phận
  // không có người duyệt cấp 1 cũng chuyển thẳng Nhân sự. Đơn của HR chuyển
  // thẳng Ban Giám đốc.
  const selfApprovedByLead = role === "lead" && !applicantIsHr;
  const initialWorkflow = getInitialLeaveWorkflow(
    role,
    applicantIsHr,
    employee.level_one_approver_id !== null,
  );
  const result = await env.DB.prepare(
    `INSERT INTO leave_requests
       (employee_id, type_code, from_date, to_date, days, reason, created_by,
        status, current_step, approved_l1_by, approved_l1_at, ts_kind)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      body.employeeId, body.typeCode, fromDate, toDate, days,
      body.reason ?? null, userId,
      initialWorkflow.status,
      initialWorkflow.currentStep,
      selfApprovedByLead ? userId : null,
      selfApprovedByLead ? new Date().toISOString() : null,
      tsKind,
    )
    .run();

  await env.DB.prepare(
    `UPDATE leave_balances SET pending = pending + ?
     WHERE employee_id = ? AND year = CAST(strftime('%Y', ?) AS INTEGER)`
  )
    .bind(days, body.employeeId, fromDate)
    .run();

  return json({ id: result.meta.last_row_id, status: initialWorkflow.status }, 201);
}

const ALREADY_CHANGED = "Đơn nghỉ vừa được người khác xử lý. Vui lòng tải lại danh sách.";

interface LeaveApprovalBody {
  action?: "approve" | "reject";
  step?: 1 | 2 | 3;
  rejectionReason?: string;
}

export async function updateLeaveRequest(
  request: Request,
  env: Env,
  id: string,
  userId: number,
  role: string,
): Promise<Response> {
  const body = await readJson<LeaveApprovalBody>(request);
  const leave = await env.DB.prepare(
    `SELECT lr.*, (${LEVEL_ONE_APPROVER_SQL}) AS level_one_approver_id,
            ${APPLICANT_IS_HR_SQL} AS applicant_is_hr,
            ${APPLICANT_IS_DEPARTMENT_HEAD_SQL} AS applicant_is_department_head
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE lr.id = ?`,
  ).bind(id).first<{
    employee_id: number;
    level_one_approver_id: number | null;
    applicant_is_hr: number;
    applicant_is_department_head: number;
    type_code: string;
    ts_kind: string | null;
    days: number;
    from_date: string;
    status: string;
    applied: number | null;
  }>();
  if (!leave) return error("Không tìm thấy đơn nghỉ phép", 404);

  const account = await env.DB.prepare("SELECT employee_id FROM users WHERE id = ?")
    .bind(userId)
    .first<{ employee_id: number | null }>();
  const actorEmployeeId = account?.employee_id ?? null;
  const approvalStep = getLeaveApprovalStep(
    role, actorEmployeeId, leave.level_one_approver_id, leave.status,
    leave.employee_id, Number(leave.applicant_is_hr) === 1,
    Number(leave.applicant_is_department_head) === 1,
  );
  const rejectionStep = getLeaveRejectionStep(role, actorEmployeeId, leave.level_one_approver_id, leave.status);
  if (leave.status === "approved" || leave.status === "rejected") {
    return error("Đơn nghỉ này đã được xử lý.", 409);
  }

  if (body.action === "reject") {
    if (!rejectionStep) return error("Bạn không có quyền từ chối đơn nghỉ này.", 403);
    const rejectionReason = body.rejectionReason?.trim();
    if (!rejectionReason) return error("Vui lòng nhập lý do không duyệt phép.", 400);
    const rejected = await env.DB.prepare(
      `UPDATE leave_requests
       SET status = 'rejected', current_step = 0,
           rejected_by = ?, rejected_at = datetime('now'), rejected_step = ?, rejection_reason = ?
       WHERE id = ? AND status = ?`,
    ).bind(userId, rejectionStep, rejectionReason, id, leave.status).run();
    if (!rejected.meta.changes) return error(ALREADY_CHANGED, 409);
    await env.DB.prepare(
      `UPDATE leave_balances SET pending = MAX(0, pending - ?)
       WHERE employee_id = ? AND year = CAST(strftime('%Y', ?) AS INTEGER)`
    )
      .bind(leave.days, leave.employee_id, leave.from_date)
      .run();
    return json({ success: true, status: "rejected" });
  }

  if (body.action === "approve") {
    if (!approvalStep) return error("Bạn chưa đến lượt duyệt đơn nghỉ này.", 403);
    if (approvalStep === 1) {
      const res = await env.DB.prepare(
        "UPDATE leave_requests SET status = 'approved_l1', current_step = 2, approved_l1_by = ?, approved_l1_at = datetime('now') WHERE id = ? AND status = ?"
      )
        .bind(userId, id, leave.status)
        .run();
      if (!res.meta.changes) return error(ALREADY_CHANGED, 409);
      return json({ success: true, status: "approved_l1" });
    }

    if (approvalStep === 2) {
      const res = await env.DB.prepare(
        "UPDATE leave_requests SET status = 'approved_l2', current_step = 3, approved_l2_by = ?, approved_l2_at = datetime('now') WHERE id = ? AND status = ?"
      )
        .bind(userId, id, leave.status)
        .run();
      if (!res.meta.changes) return error(ALREADY_CHANGED, 409);
      return json({ success: true, status: "approved_l2" });
    }

    const finalRes = await env.DB.prepare(
      "UPDATE leave_requests SET status = 'approved', current_step = 4, approved_l3_by = ?, approved_l3_at = datetime('now') WHERE id = ? AND status = ?"
    )
      .bind(userId, id, leave.status)
      .run();
    // Chỉ người cập nhật thành công mới cộng số phép/áp công — tránh cộng đôi
    // khi hai người cùng bấm duyệt.
    if (!finalRes.meta.changes) return error(ALREADY_CHANGED, 409);

    await env.DB.prepare(
      `UPDATE leave_balances SET used = used + ?, pending = MAX(0, pending - ?)
       WHERE employee_id = ? AND year = CAST(strftime('%Y', ?) AS INTEGER)`
    )
      .bind(leave.days, leave.days, leave.employee_id, leave.from_date)
      .run();

    // Nếu kỳ chấm công đã tồn tại và chưa khóa, liên kết ngay đơn đã duyệt.
    // Nếu chưa có bảng công, đơn vẫn chờ HR đồng bộ sau khi bảng công được nhập.
    let attendanceLink: unknown;
    try {
      attendanceLink = await applyApprovedLeaveRecordToAttendance(env, {
        id: Number(id), employee_id: leave.employee_id,
        type_code: leave.type_code, days: leave.days, from_date: leave.from_date,
        status: "approved", applied: leave.applied,
      });
    } catch {
      // Không hủy kết quả duyệt nếu bảng công tạm thời chưa đồng bộ được.
      // Đơn vẫn có mặt trong danh sách chờ để HR áp lại sau.
      attendanceLink = { state: "queued_sync_error" };
    }

    // Đơn khám thai định kỳ: tự ghi vào lần khám trống tiếp theo của hồ sơ.
    // Chưa có hồ sơ thì đơn vẫn duyệt xong; HR được nhắc tạo hồ sơ và đơn sẽ
    // tự được ghi vào khi hồ sơ được tạo.
    let maternitySync: unknown;
    if (leave.type_code === "TS" && leave.ts_kind === "checkup") {
      try {
        maternitySync = await syncCheckupLeaves(env, leave.employee_id);
      } catch {
        maternitySync = { state: "sync_error" };
      }
    }

    return json({ success: true, status: "approved", attendanceLink, maternitySync });
  }

  return error("Thiếu tham số action (approve|reject)", 400);
}

/** Phép năm được cấp: 12 ngày cơ bản + 1 ngày cho mỗi 5 năm thâm niên. */
function annualEntitlement(joinDate: string | null | undefined, now: Date): number {
  const base = 12;
  if (!joinDate) return base;
  const start = new Date(joinDate);
  if (Number.isNaN(start.getTime())) return base;
  let years = now.getFullYear() - start.getFullYear();
  const m = now.getMonth() - start.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < start.getDate())) years -= 1;
  return base + Math.floor(Math.max(0, years) / 5);
}

/**
 * Số dư phép năm tính TRỰC TIẾP từ dữ liệu nguồn (không phụ thuộc bộ đếm
 * leave_balances vốn cộng nhầm cả phép khác loại):
 *   - entitled: theo thâm niên từ ngày vào làm.
 *   - used   : tổng ngày đơn PN (phép năm) đã duyệt xong trong năm.
 *   - pending: tổng ngày đơn PN đang chờ duyệt (cả 3 cấp) trong năm.
 *   - carried: chuyển kỳ từ bảng leave_balances nếu có, mặc định 0.
 */
export async function computeAnnualLeaveBalance(
  env: Env,
  employeeId: number,
  joinDate: string | null,
  year: number,
  now: Date,
): Promise<{ entitled: number; carried: number; used: number; pending: number; remaining: number }> {
  const agg = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'approved' THEN days ELSE 0 END), 0) AS used,
       COALESCE(SUM(CASE WHEN status IN ('pending', 'approved_l1', 'approved_l2') THEN days ELSE 0 END), 0) AS pending
     FROM leave_requests
     WHERE employee_id = ? AND type_code = 'PN'
       AND CAST(strftime('%Y', from_date) AS INTEGER) = ?`
  )
    .bind(employeeId, year)
    .first<{ used: number; pending: number }>();

  const stored = await env.DB.prepare(
    "SELECT carried FROM leave_balances WHERE employee_id = ? AND year = ?"
  )
    .bind(employeeId, year)
    .first<{ carried: number }>();

  const entitled = annualEntitlement(joinDate, now);
  const carried = stored?.carried ?? 0;
  const used = agg?.used ?? 0;
  const pending = agg?.pending ?? 0;
  return { entitled, carried, used, pending, remaining: entitled + carried - used };
}

export async function getLeaveBalance(_request: Request, env: Env, employeeId: string, userId = 0, role = ""): Promise<Response> {
  if (!(await canAccessEmployee(env, userId, role, Number(employeeId)))) {
    return error("Bạn không có quyền xem phép của nhân viên này.", 403);
  }
  const now = new Date();
  const year = now.getFullYear();

  const emp = await env.DB.prepare("SELECT join_date FROM employees WHERE id = ?")
    .bind(employeeId)
    .first<{ join_date: string | null }>();
  if (!emp) return error("Không tìm thấy nhân viên", 404);

  const balance = await computeAnnualLeaveBalance(env, Number(employeeId), emp.join_date, year, now);

  return json({
    data: {
      employee_id: Number(employeeId),
      year,
      ...balance,
    },
  });
}

import type { Env } from "../middleware/auth";
import { json, error, readJson, getParams } from "../utils";
import { canAccessEmployee } from "./access-scope";
import { applyApprovedLeaveRecordToAttendance } from "./attendance";

// Cấp duyệt đầu tiên là quản lý trực tiếp. Nếu bộ phận không có Tổ trưởng,
// dùng Trưởng phòng được khai báo cho bộ phận (hoặc theo chức danh) thay thế.
export const LEVEL_ONE_APPROVER_SQL = `
  COALESCE(
    e.manager_employee_id,
    (
      SELECT team_lead.id FROM employees team_lead
      WHERE team_lead.department_id = e.department_id
        AND team_lead.status = 'Đang làm việc'
        AND (team_lead.position LIKE '%Tổ trưởng%' OR team_lead.level LIKE '%Tổ trưởng%')
      ORDER BY team_lead.id LIMIT 1
    ),
    d.head_employee_id,
    (
      SELECT department_head.id FROM employees department_head
      WHERE department_head.department_id = e.department_id
        AND department_head.status = 'Đang làm việc'
        AND (department_head.position LIKE '%Trưởng phòng%' OR department_head.level LIKE '%Trưởng phòng%')
      ORDER BY department_head.id LIMIT 1
    )
  )
`;

export function getInitialLeaveWorkflow(role: string): { status: "pending" | "approved_l1"; currentStep: 1 | 2 } {
  return role === "lead"
    ? { status: "approved_l1", currentStep: 2 }
    : { status: "pending", currentStep: 1 };
}

export function getLeaveApprovalStep(
  role: string,
  actorEmployeeId: number | null,
  levelOneApproverId: number | null,
  status: string,
): 1 | 2 | 3 | null {
  if (role === "lead" && actorEmployeeId !== null && levelOneApproverId === actorEmployeeId && status === "pending") {
    return 1;
  }
  if (role === "hr" && status === "approved_l1") {
    return 2;
  }
  if (["super", "director"].includes(role) && status === "approved_l2") return 3;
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
            (${LEVEL_ONE_APPROVER_SQL}) AS level_one_approver_id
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
    const approvalStep = getLeaveApprovalStep(role, actorEmployeeId, levelOneApproverId, status);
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

  return json({ data });
}

interface LeaveRequestBody {
  employeeId?: number;
  typeCode?: string;
  fromDate?: string;
  toDate?: string;
  days?: number;
  reason?: string;
}

export async function createLeaveRequest(request: Request, env: Env, userId: number, role: string): Promise<Response> {
  const body = await readJson<LeaveRequestBody>(request);
  if (!body.employeeId || !body.typeCode || !body.fromDate || !body.toDate || body.days === undefined) {
    return error("Thiếu thông tin đơn nghỉ phép", 400);
  }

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
  ).bind(body.employeeId, body.toDate, body.fromDate).first<{ id: number }>();
  if (overlapping) {
    return error("Ngày nghỉ bị trùng với một đơn đã gửi trước đó. Vui lòng chọn ngày khác.", 409);
  }

  // Tổ trưởng tự xin nghỉ được tính là đã xác nhận ở cấp Tổ trưởng và chuyển
  // thẳng sang Nhân sự. Các vai trò khác vẫn bắt đầu từ bước 1.
  const selfApprovedByLead = role === "lead";
  const initialWorkflow = getInitialLeaveWorkflow(role);
  const result = await env.DB.prepare(
    `INSERT INTO leave_requests
       (employee_id, type_code, from_date, to_date, days, reason, created_by,
        status, current_step, approved_l1_by, approved_l1_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      body.employeeId, body.typeCode, body.fromDate, body.toDate, body.days,
      body.reason ?? null, userId,
      initialWorkflow.status,
      initialWorkflow.currentStep,
      selfApprovedByLead ? userId : null,
      selfApprovedByLead ? new Date().toISOString() : null,
    )
    .run();

  await env.DB.prepare(
    `UPDATE leave_balances SET pending = pending + ?
     WHERE employee_id = ? AND year = CAST(strftime('%Y', ?) AS INTEGER)`
  )
    .bind(body.days, body.employeeId, body.fromDate)
    .run();

  return json({ id: result.meta.last_row_id }, 201);
}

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
    `SELECT lr.*, (${LEVEL_ONE_APPROVER_SQL}) AS level_one_approver_id
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE lr.id = ?`,
  ).bind(id).first<{
    employee_id: number;
    level_one_approver_id: number | null;
    type_code: string;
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
  const approvalStep = getLeaveApprovalStep(role, actorEmployeeId, leave.level_one_approver_id, leave.status);
  const rejectionStep = getLeaveRejectionStep(role, actorEmployeeId, leave.level_one_approver_id, leave.status);
  if (leave.status === "approved" || leave.status === "rejected") {
    return error("Đơn nghỉ này đã được xử lý.", 409);
  }

  if (body.action === "reject") {
    if (!rejectionStep) return error("Bạn không có quyền từ chối đơn nghỉ này.", 403);
    const rejectionReason = body.rejectionReason?.trim();
    if (!rejectionReason) return error("Vui lòng nhập lý do không duyệt phép.", 400);
    await env.DB.prepare(
      `UPDATE leave_requests
       SET status = 'rejected', current_step = 0,
           rejected_by = ?, rejected_at = datetime('now'), rejected_step = ?, rejection_reason = ?
       WHERE id = ?`,
    ).bind(userId, rejectionStep, rejectionReason, id).run();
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
      await env.DB.prepare(
        "UPDATE leave_requests SET status = 'approved_l1', current_step = 2, approved_l1_by = ?, approved_l1_at = datetime('now') WHERE id = ?"
      )
        .bind(userId, id)
        .run();
      return json({ success: true, status: "approved_l1" });
    }

    if (approvalStep === 2) {
      await env.DB.prepare(
        "UPDATE leave_requests SET status = 'approved_l2', current_step = 3, approved_l2_by = ?, approved_l2_at = datetime('now') WHERE id = ?"
      )
        .bind(userId, id)
        .run();
      return json({ success: true, status: "approved_l2" });
    }

    await env.DB.prepare(
      "UPDATE leave_requests SET status = 'approved', current_step = 4, approved_l3_by = ?, approved_l3_at = datetime('now') WHERE id = ?"
    )
      .bind(userId, id)
      .run();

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

    return json({ success: true, status: "approved", attendanceLink });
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
 *   - pending: tổng ngày đơn PN đang chờ duyệt trong năm.
 *   - carried: chuyển kỳ từ bảng leave_balances nếu có, mặc định 0.
 */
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

  const agg = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'approved' THEN days ELSE 0 END), 0) AS used,
       COALESCE(SUM(CASE WHEN status IN ('pending', 'approved_l1') THEN days ELSE 0 END), 0) AS pending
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

  const entitled = annualEntitlement(emp.join_date, now);
  const carried = stored?.carried ?? 0;
  const used = agg?.used ?? 0;
  const pending = agg?.pending ?? 0;
  const remaining = entitled + carried - used;

  return json({
    data: {
      employee_id: Number(employeeId),
      year,
      entitled,
      carried,
      used,
      pending,
      remaining,
    },
  });
}

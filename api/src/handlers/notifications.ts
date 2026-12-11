import type { Env } from "../middleware/auth";
import { json } from "../utils";
import { LEVEL_ONE_APPROVER_SQL } from "./leave";
import { unlinkedCheckupLeaves } from "./maternity-sync";

/**
 * Thông báo cho người đăng nhập, suy ra TỪ DỮ LIỆU THẬT (không bảng riêng):
 *   - Quản lý (lead/hr/super): đơn nghỉ đang chờ duyệt.
 *   - HR/super: đơn khám thai đã duyệt nhưng chưa ghi được vào hồ sơ thai kỳ
 *     (chưa có hồ sơ, hoặc hồ sơ đã đủ 5 lần).
 *   - Nhân viên: đơn nghỉ của mình vừa được duyệt/từ chối; báo cáo ngày được duyệt.
 * `unread` = sự kiện trong 2 ngày gần nhất (heuristic, chưa lưu trạng thái đã đọc).
 */

const LEAVE_LABEL: Record<string, string> = { PN: "Phép năm", PB: "Phép bệnh", VR: "Việc riêng", TS: "Phép thai sản", PC: "Phép cưới", PT: "Phép tang", TNLD: "Tai nạn LĐ" };

interface Notif {
  id: string;
  kind: "leave_pending" | "leave_approved" | "leave_rejected" | "report" | "maternity_checkup";
  tone: "warning" | "success" | "danger" | "accent";
  title: string;
  body: string;
  at: string;
  unread: boolean;
}

function isRecent(at: string | null): boolean {
  if (!at) return false;
  const t = new Date(at.includes("T") ? at : at.replace(" ", "T") + "Z").getTime();
  return Number.isFinite(t) && Date.now() - t < 2 * 24 * 3600 * 1000;
}

export async function getNotifications(_request: Request, env: Env, userId: number, role: string): Promise<Response> {
  const out: Notif[] = [];
  const isManager = role === "super" || role === "director" || role === "hr" || role === "lead";
  const acc = await env.DB.prepare("SELECT employee_id FROM users WHERE id = ?").bind(userId).first<{ employee_id: number | null }>();
  const empId = acc?.employee_id ?? null;
  let pendingLeaveCount = 0;

  if (isManager) {
    const leadScope = role === "lead";
    if (!leadScope || empId) {
    const pendingCondition = leadScope
      ? `lr.status = 'pending' AND (${LEVEL_ONE_APPROVER_SQL}) = ?`
      : role === "hr"
        ? "lr.status IN ('pending','approved_l1')"
        : "lr.status IN ('pending','approved_l1','approved_l2')";
    const { results } = await env.DB.prepare(
      `SELECT lr.id, lr.type_code, lr.days, lr.created_at, e.name AS employee_name
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE ${pendingCondition}
       ORDER BY lr.created_at DESC LIMIT 30`,
    ).bind(...(leadScope ? [empId] : [])).all<{ id: number; type_code: string; days: number; created_at: string; employee_name: string }>();
    pendingLeaveCount = results.length;
    for (const r of results) {
      out.push({
        id: `lp-${r.id}`, kind: "leave_pending", tone: "warning",
        title: "Đơn nghỉ chờ duyệt",
        body: `${r.employee_name} xin ${LEAVE_LABEL[r.type_code] ?? r.type_code} ${r.days} ngày`,
        at: r.created_at, unread: isRecent(r.created_at),
      });
    }
    }
  }

  if (role === "hr" || role === "super") {
    for (const r of await unlinkedCheckupLeaves(env)) {
      const noRecord = Number(r.has_record) !== 1;
      out.push({
        id: `mc-${r.id}`, kind: "maternity_checkup", tone: "warning",
        title: noRecord ? "Cần tạo hồ sơ thai sản" : "Hồ sơ thai sản đã đủ 5 lần khám",
        body: noRecord
          ? `${r.employee_name} nghỉ khám thai ngày ${r.from_date} (đơn #${r.id}) nhưng chưa có hồ sơ theo dõi thai kỳ. Tạo hồ sơ để ghi lần khám.`
          : `${r.employee_name} nghỉ khám thai ngày ${r.from_date} (đơn #${r.id}) nhưng hồ sơ đã đủ 5 lần — kiểm tra lại.`,
        at: r.at, unread: isRecent(r.at),
      });
    }
  }

  if (empId) {
    const { results } = await env.DB.prepare(
      `SELECT id, type_code, days, status, created_at, rejection_reason, rejected_step,
              COALESCE(rejected_at, approved_l3_at, created_at) AS decided_at
       FROM leave_requests
       WHERE employee_id = ? AND status IN ('approved', 'rejected')
       ORDER BY decided_at DESC LIMIT 12`,
    ).bind(empId).all<{ id: number; type_code: string; days: number; status: string; decided_at: string; rejection_reason: string | null; rejected_step: number | null }>();
    for (const r of results) {
      const rejected = r.status === "rejected";
      out.push({
        id: `ld-${r.id}`,
        kind: rejected ? "leave_rejected" : "leave_approved",
        tone: rejected ? "danger" : "success",
        title: rejected ? "Đơn nghỉ bị từ chối" : "Đơn nghỉ đã được duyệt",
        body: rejected
          ? `${LEAVE_LABEL[r.type_code] ?? r.type_code} · ${r.days} ngày · Lý do: ${r.rejection_reason || "Không được duyệt"}`
          : `${LEAVE_LABEL[r.type_code] ?? r.type_code} · ${r.days} ngày`,
        at: r.decided_at, unread: isRecent(r.decided_at),
      });
    }

    const rep = await env.DB.prepare(
      `SELECT id, status, verified_at, date FROM reports
       WHERE employee_id = ? AND status IN ('verified', 'rejected') AND verified_at IS NOT NULL
       ORDER BY verified_at DESC LIMIT 6`,
    ).bind(empId).all<{ id: number; status: string; verified_at: string; date: string }>();
    for (const r of rep.results) {
      const rejected = r.status === "rejected";
      out.push({
        id: `rp-${r.id}`, kind: "report", tone: rejected ? "danger" : "accent",
        title: rejected ? "Báo cáo bị trả lại" : "Báo cáo đã được duyệt",
        body: `Báo cáo ngày ${r.date}`,
        at: r.verified_at, unread: isRecent(r.verified_at),
      });
    }
  }

  out.sort((a, b) => (new Date(b.at).getTime() || 0) - (new Date(a.at).getTime() || 0));
  return json({
    data: out.slice(0, 30),
    unread: out.filter((n) => n.unread).length,
    pendingLeaveCount,
  });
}

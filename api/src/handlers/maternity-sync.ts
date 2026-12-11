import type { Env } from "../middleware/auth";

/**
 * Nối đơn nghỉ thai sản (type_code = 'TS') với hồ sơ theo dõi thai kỳ.
 *
 *  - checkup : khám thai định kỳ — tối đa 5 lần, mỗi lần 1 ngày (2 ngày nếu
 *              thai bệnh lý / ở xa cơ sở y tế). Đơn duyệt xong được TỰ ĐIỀN vào
 *              lần khám trống tiếp theo của hồ sơ, gắn leave_request_id.
 *  - medical : bệnh lý thai / y tế khác liên quan thai — không tính vào 5 lần.
 *  - birth   : nghỉ sinh.
 *
 * Chống cộng trùng công PTS: đơn nghỉ đã tự cộng vào PTS khi được duyệt/áp,
 * nên lần khám gắn với đơn (leave_request_id) KHÔNG bao giờ được áp lại; lần
 * khám HR nhập tay mà trùng ngày với một đơn TS đã duyệt cũng bị bỏ qua.
 */

export const TS_KINDS = ["checkup", "medical", "birth"] as const;
export type TsKind = (typeof TS_KINDS)[number];
export const MAX_CHECKUPS = 5;

export function isTsKind(value: unknown): value is TsKind {
  return typeof value === "string" && (TS_KINDS as readonly string[]).includes(value);
}

/** Kiểm tra riêng cho đơn thai sản. Trả về thông báo lỗi hoặc null. */
export function validateMaternityLeave(body: { typeCode?: unknown; tsKind?: unknown; days?: unknown }): string | null {
  if (body.typeCode !== "TS") return null;
  if (!isTsKind(body.tsKind)) {
    return "Đơn thai sản cần chọn lý do: Khám thai định kỳ, Bệnh lý thai / y tế khác, hoặc Nghỉ sinh.";
  }
  if (body.tsKind === "checkup") {
    const days = Number(body.days);
    if (days !== 1 && days !== 2) {
      return "Khám thai định kỳ nghỉ 1 ngày mỗi lần (2 ngày nếu thai bệnh lý hoặc ở xa cơ sở y tế).";
    }
  }
  return null;
}

/** Các số lần khám (1..5) còn trống, theo thứ tự, đủ cho `count` đơn. */
export function nextCheckupSeqs(usedSeqs: number[], count: number): number[] {
  const used = new Set(usedSeqs);
  const free: number[] = [];
  for (let seq = 1; seq <= MAX_CHECKUPS && free.length < count; seq++) if (!used.has(seq)) free.push(seq);
  return free;
}

/** Hồ sơ thai kỳ đang theo dõi (chưa "Đã quay lại") mới nhất của nhân viên. */
async function activeMaternityId(env: Env, employeeId: number): Promise<number | null> {
  const row = await env.DB.prepare(
    `SELECT id FROM maternity_leaves
     WHERE employee_id = ? AND COALESCE(status, 'soon') <> 'done'
     ORDER BY id DESC LIMIT 1`,
  ).bind(employeeId).first<{ id: number }>();
  return row?.id ?? null;
}

export type CheckupSyncResult =
  | { state: "no_record"; pending: number }
  | { state: "synced"; linked: number; full: number };

/**
 * Ghi các đơn "khám thai định kỳ" đã duyệt xong nhưng chưa có trong hồ sơ vào
 * các lần khám trống. Gọi sau khi duyệt cấp cuối và sau khi HR tạo hồ sơ (để
 * nhận các đơn đã duyệt từ trước khi có hồ sơ). Chạy lại an toàn.
 */
export async function syncCheckupLeaves(env: Env, employeeId: number): Promise<CheckupSyncResult> {
  const { results: leaves } = await env.DB.prepare(
    `SELECT lr.id, lr.from_date, lr.days
     FROM leave_requests lr
     WHERE lr.employee_id = ? AND lr.type_code = 'TS' AND lr.ts_kind = 'checkup' AND lr.status = 'approved'
       AND NOT EXISTS (SELECT 1 FROM prenatal_checkups c WHERE c.leave_request_id = lr.id)
     ORDER BY lr.from_date, lr.id`,
  ).bind(employeeId).all<{ id: number; from_date: string; days: number }>();

  const maternityId = await activeMaternityId(env, employeeId);
  if (!maternityId) return { state: "no_record", pending: leaves.length };
  if (!leaves.length) return { state: "synced", linked: 0, full: 0 };

  const { results: existing } = await env.DB.prepare(
    "SELECT seq FROM prenatal_checkups WHERE maternity_id = ?",
  ).bind(maternityId).all<{ seq: number }>();
  const seqs = nextCheckupSeqs(existing.map((c) => Number(c.seq)), leaves.length);

  let linked = 0;
  for (let i = 0; i < seqs.length; i++) {
    const leave = leaves[i];
    const days = Number(leave.days) >= 2 ? 2 : 1;
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO prenatal_checkups
         (maternity_id, seq, checkup_date, days, special, doc_submitted, note, leave_request_id, applied)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0)`,
    ).bind(maternityId, seqs[i], leave.from_date, days, days === 2 ? 1 : 0, `Từ đơn nghỉ #${leave.id}`, leave.id).run();
    if (res.meta.changes) linked += 1;
  }
  return { state: "synced", linked, full: leaves.length - seqs.length };
}

export interface MaternityLeaveInfo {
  /** Nhân viên có hồ sơ thai kỳ đang theo dõi không. */
  has_record: boolean;
  /** Số lần khám đã ghi trong hồ sơ (gồm cả lần tự điền từ đơn). */
  used: number;
  /** Lần khám mà đơn này đã được ghi vào (nếu có). */
  linked_seq: number | null;
  max: number;
}

/**
 * Thông tin hồ sơ cho từng đơn thai sản trong danh sách duyệt: chỉ trả SỐ LẦN
 * khám (không trả chi tiết y tế) để người duyệt biết đơn này là lần thứ mấy.
 */
export async function maternityInfoForLeaves(
  env: Env,
  rows: Array<{ id: number; employee_id: number; type_code: string }>,
): Promise<Map<number, MaternityLeaveInfo>> {
  const out = new Map<number, MaternityLeaveInfo>();
  const tsRows = rows.filter((row) => row.type_code === "TS");
  if (!tsRows.length) return out;
  const { results: records } = await env.DB.prepare(
    `SELECT m.id, m.employee_id,
            (SELECT COUNT(*) FROM prenatal_checkups c WHERE c.maternity_id = m.id) AS used
     FROM maternity_leaves m
     WHERE COALESCE(m.status, 'soon') <> 'done'
     ORDER BY m.id DESC`,
  ).all<{ id: number; employee_id: number; used: number }>();
  const recordByEmployee = new Map<number, { id: number; used: number }>();
  for (const r of records) if (!recordByEmployee.has(Number(r.employee_id))) recordByEmployee.set(Number(r.employee_id), { id: r.id, used: Number(r.used) });
  const { results: links } = await env.DB.prepare(
    "SELECT leave_request_id, seq FROM prenatal_checkups WHERE leave_request_id IS NOT NULL",
  ).all<{ leave_request_id: number; seq: number }>();
  const seqByLeave = new Map(links.map((l) => [Number(l.leave_request_id), Number(l.seq)]));
  for (const row of tsRows) {
    const record = recordByEmployee.get(Number(row.employee_id));
    out.set(Number(row.id), {
      has_record: !!record,
      used: record?.used ?? 0,
      linked_seq: seqByLeave.get(Number(row.id)) ?? null,
      max: MAX_CHECKUPS,
    });
  }
  return out;
}

/**
 * Đơn khám thai đã duyệt xong nhưng CHƯA được ghi vào hồ sơ — để báo HR:
 * nhân viên chưa có hồ sơ thai sản (has_record = 0), hoặc hồ sơ đã đủ 5 lần.
 */
export async function unlinkedCheckupLeaves(env: Env): Promise<Array<{ id: number; employee_name: string; from_date: string; at: string; has_record: number }>> {
  const { results } = await env.DB.prepare(
    `SELECT lr.id, e.name AS employee_name, lr.from_date, COALESCE(lr.approved_l3_at, lr.created_at) AS at,
            EXISTS (SELECT 1 FROM maternity_leaves m WHERE m.employee_id = lr.employee_id AND COALESCE(m.status, 'soon') <> 'done') AS has_record
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     WHERE lr.type_code = 'TS' AND lr.ts_kind = 'checkup' AND lr.status = 'approved'
       AND NOT EXISTS (SELECT 1 FROM prenatal_checkups c WHERE c.leave_request_id = lr.id)
     ORDER BY at DESC LIMIT 20`,
  ).all<{ id: number; employee_name: string; from_date: string; at: string; has_record: number }>();
  return results;
}

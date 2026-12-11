import type { Env } from "../middleware/auth";
import { json, error, readJson, parseIdFromPath } from "../utils";
import { MAX_CHECKUPS, syncCheckupLeaves } from "./maternity-sync";

/**
 * Theo dõi thai kỳ: hồ sơ từ lúc báo mang thai → nghỉ sanh, kèm các lần khám
 * thai định kỳ (tối đa 5 lần; 1 ngày/lần, 2 ngày nếu thai bệnh lý/ở xa cơ sở y
 * tế; tính theo ngày làm việc). Mỗi lần khám cần giấy chứng nhận nghỉ hưởng BHXH.
 */

interface CheckupBody {
  seq: number;
  date?: string | null;
  days?: number;
  special?: boolean;
  docSubmitted?: boolean;
  docKey?: string | null;
  docName?: string | null;
  note?: string | null;
}

interface MaternityBody {
  employeeId?: number;
  notifiedDate?: string | null;
  dueDate?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  months?: number;
  children?: number;
  status?: string;
  note?: string | null;
}

const STATUSES = new Set(["soon", "active", "returning", "done"]);

/** GET /api/maternity — danh sách hồ sơ thai kỳ + các lần khám. */
export async function listMaternity(_request: Request, env: Env): Promise<Response> {
  const { results: records } = await env.DB.prepare(
    `SELECT m.*, e.name AS employee_name, e.code AS employee_code, d.name AS department_name
     FROM maternity_leaves m
     JOIN employees e ON e.id = m.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     ORDER BY COALESCE(m.notified_date, m.start_date) DESC`,
  ).all();

  const { results: checkups } = await env.DB.prepare(
    "SELECT * FROM prenatal_checkups ORDER BY maternity_id, seq",
  ).all<{ maternity_id: number }>();

  const byRecord = new Map<number, unknown[]>();
  for (const c of checkups) {
    const arr = byRecord.get(c.maternity_id) ?? [];
    arr.push(c);
    byRecord.set(c.maternity_id, arr);
  }
  // Các đơn nghỉ thai sản (không tính đơn bị từ chối) của từng nhân viên:
  // khám định kỳ, bệnh lý thai / y tế khác, nghỉ sinh — hiển thị riêng, chỉ
  // đơn khám định kỳ mới được tính vào 5 lần khám.
  const { results: tsLeaves } = await env.DB.prepare(
    `SELECT lr.id, lr.employee_id, lr.ts_kind, lr.from_date, lr.to_date, lr.days, lr.status, lr.reason,
            (SELECT c.seq FROM prenatal_checkups c WHERE c.leave_request_id = lr.id LIMIT 1) AS linked_seq
     FROM leave_requests lr
     WHERE lr.type_code = 'TS' AND lr.status <> 'rejected'
     ORDER BY lr.from_date DESC, lr.id DESC`,
  ).all<{ employee_id: number }>();
  const leavesByEmployee = new Map<number, unknown[]>();
  for (const l of tsLeaves) {
    const arr = leavesByEmployee.get(Number(l.employee_id)) ?? [];
    arr.push(l);
    leavesByEmployee.set(Number(l.employee_id), arr);
  }

  const data = records.map((r) => {
    const rec = r as { id: number; employee_id: number };
    return {
      ...r,
      checkups: byRecord.get(rec.id) ?? [],
      related_leaves: leavesByEmployee.get(Number(rec.employee_id)) ?? [],
    };
  });
  return json({ data });
}

/** POST /api/maternity — tạo hồ sơ thai kỳ mới. */
export async function createMaternity(request: Request, env: Env): Promise<Response> {
  const body = await readJson<MaternityBody>(request);
  if (!body.employeeId) return error("Thiếu nhân viên", 400);
  const status = body.status && STATUSES.has(body.status) ? body.status : "soon";
  const res = await env.DB.prepare(
    `INSERT INTO maternity_leaves
       (employee_id, notified_date, due_date, start_date, end_date, months, children, status, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      body.employeeId,
      body.notifiedDate ?? null,
      body.dueDate ?? null,
      body.startDate ?? "",
      body.endDate ?? "",
      body.months ?? 6,
      body.children ?? 1,
      status,
      body.note ?? null,
    )
    .run();
  // Ghi luôn các đơn khám thai đã duyệt từ trước khi có hồ sơ.
  let checkupSync: unknown = null;
  try {
    checkupSync = await syncCheckupLeaves(env, body.employeeId);
  } catch {
    checkupSync = { state: "sync_error" };
  }
  return json({ id: res.meta.last_row_id, checkupSync }, 201);
}

/** PUT /api/maternity/:id — cập nhật hồ sơ thai kỳ. */
export async function updateMaternity(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<MaternityBody>(request);
  const map: Record<string, unknown> = {
    notified_date: body.notifiedDate,
    due_date: body.dueDate,
    start_date: body.startDate,
    end_date: body.endDate,
    months: body.months,
    children: body.children,
    status: body.status && STATUSES.has(body.status) ? body.status : undefined,
    note: body.note,
  };
  const fields: string[] = [];
  const args: unknown[] = [];
  for (const [k, v] of Object.entries(map)) {
    if (v !== undefined) {
      fields.push(`${k} = ?`);
      args.push(v);
    }
  }
  if (!fields.length) return json({ success: true, unchanged: true });
  args.push(id);
  await env.DB.prepare(`UPDATE maternity_leaves SET ${fields.join(", ")} WHERE id = ?`)
    .bind(...args)
    .run();
  return json({ success: true });
}

interface ExistingCheckup {
  id: number;
  seq: number;
  leave_request_id: number | null;
}

/**
 * PUT /api/maternity/:id/checkups — lưu các lần khám theo từng lần (1..5).
 *
 *  - Cập nhật tại chỗ để KHÔNG mất cờ `applied` (đã cộng công) và liên kết đơn
 *    nghỉ (`leave_request_id`).
 *  - Lần khám ghi từ đơn nghỉ: khóa ngày/số ngày (lấy theo đơn), chỉ sửa được
 *    ghi chú và giấy BHXH; không bị xóa khi HR bỏ trống.
 *  - Lần khám HR nhập tay mà bị bỏ trống ngày thì xóa.
 */
export async function saveCheckups(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<{ checkups?: CheckupBody[] }>(request);
  const list = Array.isArray(body.checkups) ? body.checkups : [];
  const { results: existingRows } = await env.DB.prepare(
    "SELECT id, seq, leave_request_id FROM prenatal_checkups WHERE maternity_id = ?",
  ).bind(id).all<ExistingCheckup>();
  const existing = new Map(existingRows.map((c) => [Number(c.seq), c]));

  const incoming = new Map<number, CheckupBody>();
  for (const c of list) {
    const seq = Number(c.seq);
    if (Number.isInteger(seq) && seq >= 1 && seq <= MAX_CHECKUPS) incoming.set(seq, c);
  }

  let count = 0;
  for (let seq = 1; seq <= MAX_CHECKUPS; seq++) {
    const c = incoming.get(seq);
    const row = existing.get(seq);
    const linked = row?.leave_request_id != null;
    if (!c || !c.date) {
      // Bỏ trống: chỉ xóa lần khám nhập tay; lần khám từ đơn nghỉ được giữ.
      if (row && !linked) await env.DB.prepare("DELETE FROM prenatal_checkups WHERE id = ?").bind(row.id).run();
      if (linked) count += 1;
      continue;
    }
    // Đã đính kèm giấy BHXH thì mặc nhiên coi là đã nộp.
    const submitted = c.docKey || c.docSubmitted ? 1 : 0;
    count += 1;
    if (linked) {
      await env.DB.prepare(
        "UPDATE prenatal_checkups SET doc_submitted = ?, doc_key = ?, doc_name = ?, note = ? WHERE id = ?",
      ).bind(submitted, c.docKey ?? null, c.docName ?? null, c.note ?? null, row.id).run();
      continue;
    }
    const special = c.special ? 1 : 0;
    const days = c.days ?? (special ? 2 : 1);
    if (row) {
      await env.DB.prepare(
        `UPDATE prenatal_checkups
         SET checkup_date = ?, days = ?, special = ?, doc_submitted = ?, doc_key = ?, doc_name = ?, note = ?
         WHERE id = ?`,
      ).bind(c.date, days, special, submitted, c.docKey ?? null, c.docName ?? null, c.note ?? null, row.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO prenatal_checkups
           (maternity_id, seq, checkup_date, days, special, doc_submitted, doc_key, doc_name, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, seq, c.date, days, special, submitted, c.docKey ?? null, c.docName ?? null, c.note ?? null).run();
    }
  }
  return json({ success: true, count });
}

/** Điều hướng phụ: tách id từ /api/maternity/:id[/checkups]. */
export function maternityId(pathname: string): string | null {
  return parseIdFromPath(pathname, "/api/maternity/");
}

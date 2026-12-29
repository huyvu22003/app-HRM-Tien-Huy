import type { Env } from "../middleware/auth";
import { json, error, readJson } from "../utils";
import { getActorEmployeeScope } from "./access-scope";
import { getItSelfieTester, getTodayItSelfieTest, saveItSelfieTest, canReadItTestPhoto, decodeTestPhoto, vietnamTestStamp } from './it-selfie-test';

import { getCheckinLocationPolicy, validateCheckinLocation } from "./checkin-location";
import { checkinFlag, deviceLabel, parseFaceScore, requireFaceCapture, validDeviceId } from "./checkin-validation";
import { syncCheckinsToAttendance } from "./attendance";
import { addDays, pickWorkDate, resolveShift, snapshotShift, snapshotValues, type ResolvedShift, type ShiftSnapshotRow } from "./shifts";

interface CheckinEmployee {
  id: number;
  code: string;
  photo_url: string | null;
}

/** Nhân viên gắn với tài khoản đăng nhập. */
async function employeeOf(env: Env, userId: number): Promise<CheckinEmployee | null> {
  return env.DB.prepare(
    `SELECT e.id, e.code, e.photo_url
     FROM users u
     JOIN employees e ON e.id = u.employee_id
     WHERE u.id = ? AND u.active = 1 AND e.status = 'Đang làm việc'`,
  ).bind(userId).first<CheckinEmployee>();
}

interface CheckinRow {
  id: number; employee_id: number; date: string;
  time_in: string | null; time_out: string | null;
  lat: number | null; lng: number | null; accuracy: number | null;
  lat_out: number | null; lng_out: number | null; accuracy_out: number | null;
  photo_key: string | null; photo_out_key: string | null; workplace: string | null;
  workplace_out: string | null;
}

type CheckinShiftRow = CheckinRow & ShiftSnapshotRow;

/**
 * Lượt chấm đang áp dụng: ngày làm việc (ngày bắt đầu ca — ca đêm chấm ra sáng hôm sau
 * vẫn thuộc hôm trước), bản ghi của ngày đó và ca của ngày đó.
 */
async function currentWorkday(env: Env, employeeId: number, now = vietnamTestStamp()): Promise<{ date: string; row: CheckinShiftRow | null; resolved: ResolvedShift }> {
  const today = now.date;
  const yesterday = addDays(today, -1);
  const [todayRow, yesterdayRow, yShift] = await Promise.all([
    env.DB.prepare("SELECT * FROM checkins WHERE employee_id = ? AND date = ?").bind(employeeId, today).first<CheckinShiftRow>(),
    env.DB.prepare("SELECT * FROM checkins WHERE employee_id = ? AND date = ?").bind(employeeId, yesterday).first<CheckinShiftRow>(),
    resolveShift(env, employeeId, yesterday),
  ]);
  const [h, m] = now.time.split(":").map(Number);
  const which = pickWorkDate({ today, nowMinutes: h * 60 + m, todayRow: todayRow ?? null, yesterdayRow: yesterdayRow ?? null, yesterdayShift: yShift.shift });
  if (which === "yesterday") {
    const resolved = yesterdayRow?.time_in ? { shift: { ...snapshotShift(yesterdayRow), id: null }, source: yShift.source } : yShift;
    return { date: yesterday, row: yesterdayRow ?? null, resolved };
  }
  const resolved = todayRow?.time_in ? { shift: { ...snapshotShift(todayRow), id: null }, source: "roster" as const } : await resolveShift(env, employeeId, today);
  return { date: today, row: todayRow ?? null, resolved };
}

function todayStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** GET /api/attendance/checkin/today — trạng thái chấm công hôm nay của người đăng nhập. */
export async function getTodayCheckin(_request: Request, env: Env, userId: number): Promise<Response> {
  const tester = await getItSelfieTester(env, userId);
  if (tester) return getTodayItSelfieTest(env, tester);
  const employee = await employeeOf(env, userId);
  if (!employee) return json({ data: null, enabled: false });
  const work = await currentWorkday(env, employee.id);
  return json({
    data: work.row, enabled: true, referencePhotoUrl: employee.photo_url, locationPolicy: getCheckinLocationPolicy(env),
    workDate: work.date, shift: work.resolved.shift, shiftSource: work.resolved.source,
  });
}

interface CheckinBody {
  type?: "in" | "out";
  lat?: number; lng?: number; accuracy?: number;
  workplace?: string;
  photo?: string; // data URL
  /** Điểm giống ảnh hồ sơ do máy tính (0..1); bỏ trống nếu máy không tính được. */
  faceSimilarity?: number | null;
  /** Điểm chống ảnh giả và khuôn mặt sống (0..1) do máy tính. */
  faceReal?: number | null;
  faceLive?: number | null;
  /** Máy đã xác nhận đúng một khuôn mặt nằm trọn trong khung và nhìn thẳng. */
  faceFullyVisible?: boolean;
  faceUnobstructed?: boolean;
  /** Mã ngẫu nhiên app tạo và lưu trên điện thoại — gắn tài khoản với 1 máy. */
  deviceId?: string;
  deviceLabel?: string;
}

export const DEVICE_MISMATCH_MESSAGE =
  "Tài khoản đã gắn với một điện thoại khác. Hãy chấm công trên điện thoại đã đăng ký hoặc nhờ Nhân sự gỡ gắn máy.";

/**
 * Gắn tài khoản với điện thoại ở lượt chấm công đầu tiên; các lượt sau phải
 * đúng máy đó. Trả về thông báo lỗi hoặc null nếu hợp lệ.
 */
export async function ensureDevice(env: Env, userId: number, deviceId: string, label: string | null): Promise<string | null> {
  const user = await env.DB.prepare("SELECT device_id FROM users WHERE id = ?").bind(userId).first<{ device_id: string | null }>();
  if (user?.device_id) return user.device_id === deviceId ? null : DEVICE_MISMATCH_MESSAGE;
  await env.DB.prepare(
    "UPDATE users SET device_id = ?, device_label = ?, device_bound_at = datetime('now') WHERE id = ? AND device_id IS NULL",
  ).bind(deviceId, label, userId).run();
  // Đọc lại: nếu hai máy chấm cùng lúc, chỉ máy ghi trước được giữ.
  const after = await env.DB.prepare("SELECT device_id FROM users WHERE id = ?").bind(userId).first<{ device_id: string | null }>();
  return after?.device_id === deviceId ? null : DEVICE_MISMATCH_MESSAGE;
}

/**
 * POST /api/attendance/checkin — ghi nhận chấm công vào/ra kèm ảnh selfie + toạ độ.
 * Ảnh bằng chứng bắt buộc lưu R2; giờ chấm công lấy từ máy chủ (Việt Nam).
 * Bắt buộc trọn mặt, ảnh chụp trực tiếp và khớp ảnh hồ sơ trước khi lưu.
 */
export async function saveCheckin(request: Request, env: Env, userId: number): Promise<Response> {
  const tester = await getItSelfieTester(env, userId);
  if (tester) return saveItSelfieTest(request, env, tester);
  const employee = await employeeOf(env, userId);
  if (!employee) return error("Tài khoản chưa gắn nhân viên đang làm việc", 404);
  if (!employee.photo_url) return error("Hồ sơ nhân viên chưa có ảnh khuôn mặt chuẩn", 400);
  const empId = employee.id;

  const body = await readJson<CheckinBody>(request);
  if (typeof body.lat !== "number" || !Number.isFinite(body.lat)
    || Math.abs(body.lat) > 90 || typeof body.lng !== "number" || !Number.isFinite(body.lng) || Math.abs(body.lng) > 180) {
    return error("Phải bật định vị GPS để chấm công", 400);
  }
  if (body.type !== 'in' && body.type !== 'out') return error('Chọn chấm công vào hoặc ra', 400);
  if (typeof body.accuracy !== 'number' || !Number.isFinite(body.accuracy) || body.accuracy < 0) return error('Không đọc được độ chính xác GPS', 400);
  const locationPolicy = getCheckinLocationPolicy(env);
  if (!locationPolicy) return error('Vị trí chấm công của công ty chưa được cấu hình. Vui lòng liên hệ Nhân sự', 503);
  const locationCheck = validateCheckinLocation(locationPolicy, body.lat, body.lng, body.accuracy);
  if (!locationCheck.ok) return error(locationCheck.message, 403);
  if (!validDeviceId(body.deviceId)) return error('Ứng dụng đã cập nhật. Vui lòng tải lại trang rồi chấm công lại.', 400);
  const score = parseFaceScore(body.faceSimilarity);
  const real = parseFaceScore(body.faceReal);
  const live = parseFaceScore(body.faceLive);
  if (score === "invalid" || real === "invalid" || live === "invalid") return error('Kết quả đối chiếu khuôn mặt không hợp lệ', 400);
  const captureError = requireFaceCapture(score, body.faceFullyVisible, body.faceUnobstructed);
  if (captureError) return error(captureError, 403);
  const photo = decodeTestPhoto(body.photo, 5 * 1024 * 1024);
  if (!photo) return error('Cần ảnh selfie JPEG/PNG hợp lệ, tối đa 5 MB', 400);
  if (!env.STORAGE) return error('Kho ảnh chưa sẵn sàng, chưa ghi nhận chấm công', 503);
  const deviceError = await ensureDevice(env, userId, body.deviceId, deviceLabel(body.deviceLabel));
  if (deviceError) return error(deviceError, 403);
  const type = body.type;
  const stamp = vietnamTestStamp();
  const { time } = stamp;
  // Ngày của lượt = ngày bắt đầu ca (ca đêm chấm ra sáng hôm sau vẫn thuộc hôm trước).
  const work = await currentWorkday(env, empId, stamp);
  const date = work.date;
  const existing = work.row;
  if (type === 'in' && existing?.time_in) return error('Đã chấm vào ca này. Vui lòng tải lại trạng thái', 409);
  if (type === 'out' && (!existing?.time_in || existing.time_out)) return error('Chưa chấm vào hoặc đã chấm ra ca này', 409);
  // Ngày nghỉ (lịch ca/Chủ nhật) vẫn chấm được (làm thêm) — tính theo ca Hành chính.
  const snapshot = snapshotValues(work.resolved.shift);

  const photoKey = `checkin-${empId}-${date}-${type}-${crypto.randomUUID()}.${photo.ext}`;
  await env.STORAGE.put(photoKey, photo.bytes, { httpMetadata: { contentType: photo.type } });
  try {
    const result = !existing
      ? await env.DB.prepare(
        "INSERT INTO checkins (employee_id, date, time_in, time_out, lat, lng, accuracy, photo_key, photo_out_key, workplace, face_similarity, face_real, face_live, device_id, shift_code, shift_name, shift_start, shift_end, shift_break_start, shift_break_end) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(employee_id, date) DO NOTHING",
      ).bind(empId, date, time, body.lat, body.lng, body.accuracy, photoKey, locationPolicy.name, score, real, live, body.deviceId, ...snapshot).run()
      : await env.DB.prepare(type === 'in'
        ? 'UPDATE checkins SET time_in = ?, lat = ?, lng = ?, accuracy = ?, photo_key = ?, workplace = ?, face_similarity = ?, face_real = ?, face_live = ?, device_id = ?, shift_code = ?, shift_name = ?, shift_start = ?, shift_end = ?, shift_break_start = ?, shift_break_end = ? WHERE id = ? AND time_in IS NULL'
        : 'UPDATE checkins SET time_out = ?, lat_out = ?, lng_out = ?, accuracy_out = ?, photo_out_key = ?, workplace_out = ?, face_similarity_out = ?, face_real_out = ?, face_live_out = ?, device_id = ? WHERE id = ? AND time_in IS NOT NULL AND time_out IS NULL'
      ).bind(time, body.lat, body.lng, body.accuracy, photoKey, locationPolicy.name, score, real, live, body.deviceId, ...(type === 'in' ? snapshot : []), existing.id).run();
    if (!(result.meta.changes ?? 0)) {
      await env.STORAGE.delete(photoKey);
      return error('Lượt chấm công đã tồn tại. Vui lòng tải lại trạng thái', 409);
    }
  } catch (err) {
    await env.STORAGE.delete(photoKey);
    throw err;
  }

  const row = await env.DB.prepare("SELECT * FROM checkins WHERE employee_id = ? AND date = ?").bind(empId, date).first<CheckinRow>();
  try {
    await syncCheckinsToAttendance(env, date.slice(0, 7), empId);
  } catch (syncError) {
    // Lượt chấm đã lưu thành công; màn hình bảng công sẽ tự đồng bộ lại khi HR mở kỳ.
    console.error("attendance sync after check-in failed", syncError);
  }
  return json({ success: true, data: row, flag: checkinFlag(photoKey, score, real, live) }, 201);
}

/** GET /api/checkins?date=YYYY-MM-DD — nhật ký chấm công selfie trong ngày (quản lý). */
export async function listCheckins(request: Request, env: Env, userId = 0, role = ""): Promise<Response> {
  const url = new URL(request.url);
  const date = url.searchParams.get("date") || todayStr();
  const actor = role === "lead" ? await getActorEmployeeScope(env, userId) : null;
  if (role === "lead" && actor?.departmentId == null) return json({ data: [], date });
  const leadFilter = role === "lead" ? " AND e.department_id = ?" : "";
  const { results } = await env.DB.prepare(
    `SELECT c.*, e.name AS employee_name, e.code AS employee_code, e.photo_url AS employee_photo_url,
            d.name AS department_name, ru.display_name AS reviewed_by_name, ru.phone AS reviewed_by_phone
     FROM checkins c
     JOIN employees e ON e.id = c.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN users ru ON ru.id = c.reviewed_by
     WHERE c.date = ?${leadFilter}
     ORDER BY e.code`,
  )
    .bind(...(role === "lead" ? [date, actor!.departmentId] : [date]))
    .all<Record<string, unknown> & { photo_key: string | null; photo_out_key: string | null; face_similarity: number | null; face_similarity_out: number | null; face_real: number | null; face_real_out: number | null; face_live: number | null; face_live_out: number | null }>();
  const data = results.map((r) => ({
    ...r,
    flag_in: checkinFlag(r.photo_key, r.face_similarity, r.face_real, r.face_live),
    flag_out: checkinFlag(r.photo_out_key, r.face_similarity_out, r.face_real_out, r.face_live_out),
  }));
  return json({ data, date });
}

/** GET /api/checkin-photos/:key — phục vụ ảnh chấm công (yêu cầu đăng nhập). */
export async function serveCheckinPhoto(_request: Request, env: Env, key: string, userId = 0, role = ""): Promise<Response> {
  if (key.startsWith('it-selfie-test-') && !await canReadItTestPhoto(env, key, userId)) return error('Không có quyền xem ảnh thử này.', 403);
  if (role === "lead") {
    const actor = await getActorEmployeeScope(env, userId);
    const allowed = actor.departmentId == null ? null : await env.DB.prepare(
      `SELECT c.id FROM checkins c
       JOIN employees e ON e.id = c.employee_id
       WHERE (c.photo_in_key = ? OR c.photo_out_key = ?) AND e.department_id = ?`,
    ).bind(key, key, actor.departmentId).first();
    if (!allowed) return error("Bạn chỉ được xem ảnh chấm công của bộ phận mình.", 403);
  }
  if (!env.STORAGE) return error("Kho lưu trữ R2 chưa được bật.", 503);
  const obj = await env.STORAGE.get(key);
  if (!obj) return error("Không tìm thấy ảnh", 404);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  return new Response(obj.body, { headers });
}

/**
 * PUT /api/checkins/:id/review — HR xác nhận ảnh chấm công đúng người hay không.
 * Lượt bị xác nhận "không đúng người" bị loại khỏi công selfie của tháng đó
 * (chỉ áp với bảng công nguồn selfie, chưa khoá; dữ liệu HR nhập tay không bị đụng).
 */
export async function reviewCheckin(request: Request, env: Env, id: number, userId: number): Promise<Response> {
  const body = await readJson<{ status?: string; note?: string }>(request);
  if (body.status !== "ok" && body.status !== "rejected" && body.status !== null) return error("Chọn Đúng người hoặc Không đúng", 400);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
  if (body.status === "rejected" && !note) return error("Nhập lý do khi đánh dấu Không đúng người", 400);
  const result = await env.DB.prepare(
    body.status === null
      ? "UPDATE checkins SET review_status = NULL, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?"
      : "UPDATE checkins SET review_status = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?",
  ).bind(...(body.status === null ? [id] : [body.status, note || null, userId, id])).run();
  if (!(result.meta.changes ?? 0)) return error("Không tìm thấy lượt chấm công", 404);
  // Lượt bị HR xác nhận "không đúng người" không được tính công → đồng bộ lại tháng đó.
  try {
    const row = await env.DB.prepare("SELECT employee_id, date FROM checkins WHERE id = ?")
      .bind(id).first<{ employee_id: number; date: string }>();
    if (row) {
      const period = row.date.slice(0, 7);
      const synced = await syncCheckinsToAttendance(env, period, row.employee_id);
      // Mọi lượt trong tháng đều bị loại → công từ selfie về 0 (không động vào dữ liệu HR nhập tay/đã khoá).
      if (!synced) {
        await env.DB.prepare(
          "UPDATE attendance SET actual_days = 0 WHERE employee_id = ? AND period = ? AND source = 'checkin' AND locked = 0",
        ).bind(row.employee_id, period).run();
      }
    }
  } catch (e) {
    console.error("resync attendance after review failed", e);
  }
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity, entity_id) VALUES (?, ?, 'checkins', ?)")
    .bind(userId, `checkin_review_${body.status ?? "clear"}`, String(id)).run();
  return json({ success: true });
}

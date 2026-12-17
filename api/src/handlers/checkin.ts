import type { Env } from "../middleware/auth";
import { json, error, readJson } from "../utils";
import { getActorEmployeeScope } from "./access-scope";
import { getItSelfieTester, getTodayItSelfieTest, saveItSelfieTest, canReadItTestPhoto, decodeTestPhoto, vietnamTestStamp } from './it-selfie-test';

import { validateFaceProof, type FaceProofInput } from "./checkin-validation";
import { getCheckinLocationPolicy, validateCheckinLocation } from "./checkin-location";
export { validateFaceProof } from "./checkin-validation";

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
  const row = await env.DB.prepare("SELECT * FROM checkins WHERE employee_id = ? AND date = ?")
    .bind(employee.id, todayStr())
    .first<CheckinRow>();
  return json({ data: row ?? null, enabled: true, referencePhotoUrl: employee.photo_url, locationPolicy: getCheckinLocationPolicy(env) });
}

interface CheckinBody extends FaceProofInput {
  type?: "in" | "out";
  time?: string;
  lat?: number; lng?: number; accuracy?: number;
  workplace?: string;
  photo?: string; // data URL
  faceSimilarity?: number;
  faceReal?: number;
  faceLive?: number;
  blinkVerified?: boolean;
}

/**
 * POST /api/attendance/checkin — ghi nhận chấm công vào/ra kèm ảnh selfie + toạ độ.
 * Ảnh bằng chứng bắt buộc lưu R2; giờ chấm công lấy từ máy chủ (Việt Nam).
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
  const photo = decodeTestPhoto(body.photo, 5 * 1024 * 1024);
  if (!photo) return error('Cần ảnh selfie JPEG/PNG hợp lệ, tối đa 5 MB', 400);
  const faceProofError = validateFaceProof(body);
  if (faceProofError) return error(faceProofError, 403);
  if (!env.STORAGE) return error('Kho ảnh chưa sẵn sàng, chưa ghi nhận chấm công', 503);
  const type = body.type;
  const { time, date } = vietnamTestStamp();
  const existing = await env.DB.prepare('SELECT * FROM checkins WHERE employee_id = ? AND date = ?')
    .bind(empId, date).first<CheckinRow>();
  if (type === 'in' && existing?.time_in) return error('Đã chấm vào hôm nay. Vui lòng tải lại trạng thái', 409);
  if (type === 'out' && (!existing?.time_in || existing.time_out)) return error('Chưa chấm vào hoặc đã chấm ra hôm nay', 409);

  const photoKey = `checkin-${empId}-${date}-${type}-${crypto.randomUUID()}.${photo.ext}`;
  await env.STORAGE.put(photoKey, photo.bytes, { httpMetadata: { contentType: photo.type } });
  try {
    const result = !existing
      ? await env.DB.prepare(
        "INSERT INTO checkins (employee_id, date, time_in, time_out, lat, lng, accuracy, photo_key, photo_out_key, workplace, face_similarity, face_real, face_live) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?) ON CONFLICT(employee_id, date) DO NOTHING",
      ).bind(empId, date, time, body.lat, body.lng, body.accuracy, photoKey, locationPolicy.name, body.faceSimilarity, body.faceReal, body.faceLive).run()
      : await env.DB.prepare(type === 'in'
        ? 'UPDATE checkins SET time_in = ?, lat = ?, lng = ?, accuracy = ?, photo_key = ?, workplace = ?, face_similarity = ?, face_real = ?, face_live = ? WHERE id = ? AND time_in IS NULL'
        : 'UPDATE checkins SET time_out = ?, lat_out = ?, lng_out = ?, accuracy_out = ?, photo_out_key = ?, workplace_out = ?, face_similarity = ?, face_real = ?, face_live = ? WHERE id = ? AND time_in IS NOT NULL AND time_out IS NULL'
      ).bind(time, body.lat, body.lng, body.accuracy, photoKey, locationPolicy.name, body.faceSimilarity, body.faceReal, body.faceLive, existing.id).run();
    if (!(result.meta.changes ?? 0)) {
      await env.STORAGE.delete(photoKey);
      return error('Lượt chấm công đã tồn tại. Vui lòng tải lại trạng thái', 409);
    }
  } catch (err) {
    await env.STORAGE.delete(photoKey);
    throw err;
  }

  const row = await env.DB.prepare("SELECT * FROM checkins WHERE employee_id = ? AND date = ?").bind(empId, date).first<CheckinRow>();
  return json({ success: true, data: row }, 201);
}

/** GET /api/checkins?date=YYYY-MM-DD — nhật ký chấm công selfie trong ngày (quản lý). */
export async function listCheckins(request: Request, env: Env, userId = 0, role = ""): Promise<Response> {
  const url = new URL(request.url);
  const date = url.searchParams.get("date") || todayStr();
  const actor = role === "lead" ? await getActorEmployeeScope(env, userId) : null;
  if (role === "lead" && actor?.departmentId == null) return json({ data: [], date });
  const leadFilter = role === "lead" ? " AND e.department_id = ?" : "";
  const { results } = await env.DB.prepare(
    `SELECT c.*, e.name AS employee_name, e.code AS employee_code, d.name AS department_name
     FROM checkins c
     JOIN employees e ON e.id = c.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE c.date = ?${leadFilter}
     ORDER BY e.code`,
  )
    .bind(...(role === "lead" ? [date, actor!.departmentId] : [date]))
    .all();
  return json({ data: results, date });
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

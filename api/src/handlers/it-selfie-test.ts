import type { Env } from '../middleware/auth';
import { error, json, readJson } from '../utils';
import { parseFaceScore, requireFaceCapture } from './checkin-validation';

type Tester = { id: number; phone: string; role: string; active: number; photo_url?: string | null };
type TestPhoto = { bytes: Uint8Array; type: string; ext: string };
type TestRow = { id: number; user_id: number; photo_key: string | null; photo_out_key: string | null; time_in: string | null; time_out: string | null };
const TEST_PHONE = '0937454099';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export function isItSelfieTester(user: Tester | null): boolean {
  return !!user && user.active === 1 && user.role === 'super' && user.phone === TEST_PHONE;
}

export async function getItSelfieTester(env: Env, userId: number): Promise<Tester | null> {
  const user = await env.DB.prepare('SELECT u.id, u.phone, u.role, u.active, e.photo_url FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ?').bind(userId).first<Tester>();
  return isItSelfieTester(user) ? user : null;
}

export function vietnamTestStamp(now = new Date()) {
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now),
  };
}

export function decodeTestPhoto(photo: unknown, maxBytes = MAX_IMAGE_BYTES): TestPhoto | null {
  if (typeof photo !== 'string' || photo.length > Math.ceil(maxBytes * 4 / 3) + 100) return null;
  const match = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!match) return null;
  try {
    const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
    const png = match[1] === 'png';
    if (bytes.length < 8 || bytes.length > maxBytes) return null;
    if (png ? ![137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v) : !(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)) return null;
    return { bytes, type: png ? 'image/png' : 'image/jpeg', ext: png ? 'png' : 'jpg' };
  } catch { return null; }
}

export function validateTestInput(body: Record<string, unknown>): string | null {
  if (body.type !== 'in' && body.type !== 'out') return 'Chọn chấm thử vào hoặc ra.';
  if (typeof body.lat !== 'number' || !Number.isFinite(body.lat) || Math.abs(body.lat) > 90 || typeof body.lng !== 'number' || !Number.isFinite(body.lng) || Math.abs(body.lng) > 180) return 'Cần vị trí GPS hợp lệ để chấm thử.';
  if (['faceSimilarity', 'faceReal', 'faceLive'].some(k => parseFaceScore(body[k]) === 'invalid')) return 'Kết quả kiểm tra khuôn mặt không hợp lệ.';
  // Chấm thử dùng ĐÚNG quy tắc chấm thật: trọn mặt, ảnh trực tiếp và khớp ảnh mẫu.
  const score = parseFaceScore(body.faceSimilarity);
  const real = parseFaceScore(body.faceReal);
  const live = parseFaceScore(body.faceLive);
  return requireFaceCapture(
    score === 'invalid' ? null : score,
    real === 'invalid' ? null : real,
    live === 'invalid' ? null : live,
    body.faceFullyVisible === true,
  );
}

const prefix = (id: number) => `it-selfie-test-${id}/`;
const testRecord = (row: unknown) => row ? { ...(row as object), employee_id: 0, is_test: true } : null;

export async function getTodayItSelfieTest(env: Env, tester: Tester): Promise<Response> {
  const date = vietnamTestStamp().date;
  const row = await env.DB.prepare('SELECT * FROM selfie_test_checkins WHERE user_id = ? AND date = ?').bind(tester.id, date).first();
  const profile = await env.DB.prepare('SELECT photo_key FROM selfie_test_profiles WHERE user_id = ?').bind(tester.id).first<{ photo_key: string }>();
  let referencePhotoUrl = tester.photo_url ?? null;
  if (profile && env.STORAGE) {
    const obj = await env.STORAGE.get(profile.photo_key);
    if (obj && obj.size <= MAX_IMAGE_BYTES) {
      const bytes = new Uint8Array(await obj.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      referencePhotoUrl = `data:${obj.httpMetadata?.contentType || 'image/jpeg'};base64,${btoa(binary)}`;
    }
  }
  return json({ enabled: true, testMode: true, data: testRecord(row), referencePhotoUrl });
}

export async function uploadItTestReference(request: Request, env: Env, userId: number): Promise<Response> {
  const tester = await getItSelfieTester(env, userId);
  if (!tester) return error('Chỉ tài khoản IT của Huy được dùng chế độ thử.', 403);
  if (!env.STORAGE) return error('Kho ảnh chưa sẵn sàng, chưa thể dùng thử.', 503);
  const body = await readJson<{ photo?: unknown }>(request);
  const photo = decodeTestPhoto(body.photo);
  if (!photo) return error('Chọn ảnh JPEG/PNG hợp lệ, tối đa 2 MB.', 400);
  const previous = await env.DB.prepare('SELECT photo_key FROM selfie_test_profiles WHERE user_id = ?').bind(userId).first<{ photo_key: string }>();
  const key = `${prefix(userId)}reference-${crypto.randomUUID()}.${photo.ext}`;
  await env.STORAGE.put(key, photo.bytes, { httpMetadata: { contentType: photo.type } });
  await env.DB.prepare("INSERT INTO selfie_test_profiles (user_id, photo_key) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET photo_key = excluded.photo_key, updated_at = datetime('now')").bind(userId, key).run();
  if (previous?.photo_key.startsWith(prefix(userId))) await env.STORAGE.delete(previous.photo_key);
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity) VALUES (?, 'upload_it_selfie_test_reference', 'selfie_test_profiles')").bind(userId).run();
  return json({ success: true, testMode: true });
}

export async function saveItSelfieTest(request: Request, env: Env, tester: Tester): Promise<Response> {
  if (!env.STORAGE) return error('Kho ảnh chưa sẵn sàng, chưa ghi nhận thử.', 503);
  const body = await readJson<Record<string, unknown>>(request);
  const invalid = validateTestInput(body);
  if (invalid) return error(invalid, 400);
  const photo = decodeTestPhoto(body.photo);
  if (!photo) return error('Cần ảnh selfie JPEG/PNG hợp lệ, tối đa 2 MB.', 400);
  const reference = await env.DB.prepare('SELECT photo_key FROM selfie_test_profiles WHERE user_id = ?').bind(tester.id).first();
  if (!reference && !tester.photo_url) return error('Cần thêm ảnh mẫu trước khi chấm thử.', 400);
  const stamp = vietnamTestStamp();
  const key = `${prefix(tester.id)}${stamp.date}-${body.type}-${crypto.randomUUID()}.${photo.ext}`;
  await env.STORAGE.put(key, photo.bytes, { httpMetadata: { contentType: photo.type } });
  let changed = false;
  try {
    const scores = [body.faceSimilarity ?? null, body.faceReal ?? null, body.faceLive ?? null];
    const accuracy = typeof body.accuracy === 'number' && Number.isFinite(body.accuracy) && body.accuracy >= 0 ? body.accuracy : null;
    const result = body.type === 'in'
      ? await env.DB.prepare("INSERT INTO selfie_test_checkins (user_id, date, time_in, lat, lng, accuracy, photo_key, workplace, face_similarity, face_real, face_live) VALUES (?, ?, ?, ?, ?, ?, ?, 'Chấm thử IT — không tính công', ?, ?, ?) ON CONFLICT(user_id, date) DO NOTHING").bind(tester.id, stamp.date, stamp.time, body.lat, body.lng, accuracy, key, ...scores).run()
      : await env.DB.prepare('UPDATE selfie_test_checkins SET time_out = ?, lat = ?, lng = ?, accuracy = ?, photo_out_key = ?, face_similarity = ?, face_real = ?, face_live = ? WHERE user_id = ? AND date = ? AND time_in IS NOT NULL AND time_out IS NULL').bind(stamp.time, body.lat, body.lng, accuracy, key, ...scores, tester.id, stamp.date).run();
    changed = (result.meta.changes ?? 0) > 0;
    if (!changed) {
      await env.STORAGE.delete(key);
      return error('Lượt thử đã tồn tại hoặc chưa chấm vào. Hãy tải lại lịch sử thử.', 409);
    }
  } catch (err) {
    if (!changed) await env.STORAGE.delete(key);
    throw err;
  }
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, entity) VALUES (?, ?, 'selfie_test_checkins')").bind(tester.id, body.type === 'in' ? 'it_selfie_test_in' : 'it_selfie_test_out').run();
  const row = await env.DB.prepare('SELECT * FROM selfie_test_checkins WHERE user_id = ? AND date = ?').bind(tester.id, stamp.date).first();
  return json({ success: true, testMode: true, data: testRecord(row) }, 201);
}

export async function listItSelfieTests(request: Request, env: Env, userId: number): Promise<Response> {
  if (!await getItSelfieTester(env, userId)) return error('Chỉ tài khoản IT của Huy được xem lịch sử thử này.', 403);
  const date = new URL(request.url).searchParams.get('date');
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) return error('Ngày xem lịch sử không hợp lệ.', 400);
  const rows = date
    ? await env.DB.prepare('SELECT * FROM selfie_test_checkins WHERE user_id = ? AND date = ? ORDER BY id DESC').bind(userId, date).all()
    : await env.DB.prepare('SELECT * FROM selfie_test_checkins WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 100').bind(userId).all();
  return json({ data: rows.results.map(testRecord), testMode: true });
}

export async function deleteItSelfieTests(_request: Request, env: Env, userId: number): Promise<Response> {
  if (!await getItSelfieTester(env, userId)) return error('Chỉ tài khoản IT của Huy được xóa dữ liệu thử của mình.', 403);
  const rows = await env.DB.prepare('SELECT id, user_id, photo_key, photo_out_key, time_in, time_out FROM selfie_test_checkins WHERE user_id = ?').bind(userId).all<TestRow>();
  const profile = await env.DB.prepare('SELECT photo_key FROM selfie_test_profiles WHERE user_id = ?').bind(userId).first<{ photo_key: string }>();
  const keys = [...rows.results.flatMap(r => [r.photo_key, r.photo_out_key]), profile?.photo_key].filter((k): k is string => !!k && k.startsWith(prefix(userId)));
  if (keys.length && !env.STORAGE) return error('Kho ảnh chưa sẵn sàng để xóa, hãy thử lại.', 503);
  if (env.STORAGE) for (const key of new Set(keys)) await env.STORAGE.delete(key);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM selfie_test_checkins WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM selfie_test_profiles WHERE user_id = ?').bind(userId),
    env.DB.prepare("INSERT INTO audit_log (user_id, action, entity) VALUES (?, 'delete_own_it_selfie_tests', 'selfie_test_checkins')").bind(userId),
  ]);
  return json({ success: true, deleted: rows.results.length, testMode: true });
}

export async function canReadItTestPhoto(env: Env, key: string, userId: number): Promise<boolean> {
  return !!await getItSelfieTester(env, userId) && key.startsWith(prefix(userId));
}

import { describe, expect, it } from 'vitest';
import type { Env } from '../middleware/auth';
import { getTodayCheckin, saveCheckin } from './checkin';
import { decodeTestPhoto, deleteItSelfieTests, isItSelfieTester, listItSelfieTests, uploadItTestReference, validateTestInput, vietnamTestStamp, canReadItTestPhoto } from './it-selfie-test';

const tester = { id: 77, phone: '0937454099', role: 'super', active: 1, photo_url: null };
const image = `data:image/jpeg;base64,${btoa(String.fromCharCode(255,216,255,224,0,16,74,70,73,70))}`;
const valid = { type: 'in', time: '99:99', lat: 10.7, lng: 106.6, accuracy: 5, photo: image, faceSimilarity: 0.8, faceReal: 0.9, faceLive: 0.9, faceFullyVisible: true, faceUnobstructed: true };
const request = (body: unknown) => new Request('https://test/api/attendance/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

function fixture(user: typeof tester | null = tester, hasReference = true) {
  const queries: string[] = [];
  const rows = new Map<number, Record<string, unknown>>();
  const profiles = new Map<number, string>(hasReference ? [[77, 'it-selfie-test-77/reference.jpg']] : []);
  const photos = new Map<string, Uint8Array>(hasReference ? [['it-selfie-test-77/reference.jpg', Uint8Array.from([255,216,255,224,0,16,74,70,73,70])]] : []);
  const deletedPhotos: string[] = [];
  const prepare = (sql: string) => {
    queries.push(sql);
    let args: unknown[] = [];
    const statement = {
      bind: (...values: unknown[]) => { args = values; return statement; },
      first: async () => {
        if (sql.includes('FROM users u')) return user;
        if (sql.includes('FROM selfie_test_profiles')) { const key = profiles.get(Number(args[0])); return key ? { photo_key: key } : null; }
        if (sql.includes('FROM selfie_test_checkins')) return rows.get(Number(args[0])) ?? null;
        throw new Error(`Unexpected read: ${sql}`);
      },
      all: async () => ({ results: sql.includes('selfie_test_checkins') ? [...rows.values()].filter(r => r.user_id === args[0] && (!sql.includes('AND date = ?') || r.date === args[1])) : [] }),
      run: async () => {
        if (sql.startsWith('INSERT INTO selfie_test_checkins')) {
          const id = Number(args[0]);
          if (rows.has(id)) return { meta: { changes: 0 } };
          rows.set(id, { id: 1, user_id: id, date: args[1], time_in: args[2], time_out: null, lat: args[3], lng: args[4], accuracy: args[5], photo_key: args[6], photo_out_key: null, face_similarity: args[7] });
        } else if (sql.startsWith('UPDATE selfie_test_checkins')) {
          const row = rows.get(Number(args[8]));
          if (!row?.time_in || row.time_out) return { meta: { changes: 0 } };
          Object.assign(row, { time_out: args[0], photo_out_key: args[4] });
        } else if (sql.startsWith('INSERT INTO selfie_test_profiles')) profiles.set(Number(args[0]), String(args[1]));
        else if (sql.startsWith('DELETE FROM selfie_test_checkins')) rows.delete(Number(args[0]));
        else if (sql.startsWith('DELETE FROM selfie_test_profiles')) profiles.delete(Number(args[0]));
        else if (!sql.startsWith('INSERT INTO audit_log')) throw new Error(`Unexpected write: ${sql}`);
        return { meta: { changes: 1 } };
      },
    };
    return statement;
  };
  const storage = {
    put: async (key: string, bytes: Uint8Array) => { photos.set(key, bytes); },
    delete: async (key: string) => { deletedPhotos.push(key); photos.delete(key); },
    get: async (key: string) => {
      const bytes = photos.get(key);
      return bytes ? { size: bytes.length, httpMetadata: { contentType: 'image/jpeg' }, arrayBuffer: async () => bytes.buffer } : null;
    },
  };
  const env = { DB: { prepare, batch: async (statements: ReturnType<typeof prepare>[]) => Promise.all(statements.map(s => s.run())) }, STORAGE: storage } as unknown as Env;
  return { env, queries, rows, profiles, photos, deletedPhotos };
}

describe('isolated IT selfie mode', () => {
  it('allows only the exact active owner IT account', () => {
    expect(isItSelfieTester(tester)).toBe(true);
    expect(isItSelfieTester({ ...tester, phone: '0900000000' })).toBe(false);
    expect(isItSelfieTester({ ...tester, role: 'hr' })).toBe(false);
    expect(isItSelfieTester({ ...tester, active: 0 })).toBe(false);
    expect(isItSelfieTester(null)).toBe(false);
  });
  it('uses the server Vietnam date/time even near UTC midnight', () => {
    expect(vietnamTestStamp(new Date('2026-12-05T18:30:10Z'))).toEqual({ date: '2026-12-06', time: '01:30:10' });
  });
  it('rejects non-finite, out-of-range GPS, fake scores and malformed images', () => {
    for (const patch of [{ lat: NaN }, { lat: 91 }, { lng: -181 }, { faceLive: Infinity }, { faceReal: 2 }, { faceSimilarity: -0.2 }]) expect(validateTestInput({ ...valid, ...patch })).not.toBeNull();
    expect(validateTestInput(valid)).toBeNull();
    // Chấm thử dùng đúng quy tắc chấm thật: thiếu điểm hoặc không khớp ảnh mẫu → từ chối.
    expect(validateTestInput({ ...valid, faceSimilarity: undefined, faceReal: undefined, faceLive: undefined })).toMatch(/chưa đối chiếu/);
    expect(validateTestInput({ ...valid, faceSimilarity: 0.4 })).toMatch(/không khớp/);
    expect(validateTestInput({ ...valid, faceFullyVisible: false })).toMatch(/trọn khuôn mặt/);
    expect(validateTestInput({ ...valid, faceSimilarity: 0.5, faceReal: 0.2, faceLive: 0.2 })).toBeNull();
    expect(validateTestInput({ ...valid, faceSimilarity: 0.4999 })).toMatch(/không khớp/);
    expect(validateTestInput({ ...valid, faceSimilarity: 0.54, faceReal: undefined, faceLive: undefined })).toBeNull();
    expect(validateTestInput({ ...valid, faceSimilarity: .99, faceUnobstructed: false })).toMatch(/khẩu trang/);
    expect(validateTestInput({ ...valid, faceUnobstructed: undefined })).toMatch(/tải lại trang/);
    expect(decodeTestPhoto(image)).not.toBeNull();
    expect(decodeTestPhoto('data:image/jpeg;base64,YWJjZA==')).toBeNull();
    expect(decodeTestPhoto('data:text/html;base64,YWJjZA==')).toBeNull();
  });
  it('routes today and save to isolated storage without touching official tables', async () => {
    const f = fixture();
    const preview = await getTodayCheckin(request({}), f.env, 77);
    expect(await preview.json()).toMatchObject({ enabled: true, testMode: true, data: null });
    const response = await saveCheckin(request(valid), f.env, 77);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ success: true, testMode: true, data: { is_test: true } });
    expect(f.rows.get(77)?.time_in).not.toBe('99:99');
    expect(f.queries.join('\n')).not.toMatch(/\b(?:FROM|INTO|UPDATE|DELETE FROM)\s+(?:checkins|attendance|compensation|employees)\b/);
  });
  it('preserves the first entry and cleans the extra photo on duplicate submissions', async () => {
    const f = fixture();
    expect((await saveCheckin(request(valid), f.env, 77)).status).toBe(201);
    const first = { ...f.rows.get(77) };
    expect((await saveCheckin(request(valid), f.env, 77)).status).toBe(409);
    expect(f.rows.get(77)).toEqual(first);
    expect(f.photos.size).toBe(2);
  });
  it('requires an entry before exit and accepts exactly one exit', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 77)).status).toBe(409);
    expect((await saveCheckin(request(valid), f.env, 77)).status).toBe(201);
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 77)).status).toBe(201);
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 77)).status).toBe(409);
  });
  it('stores a test reference without changing an employee profile', async () => {
    const f = fixture(tester, false);
    const response = await uploadItTestReference(request({ photo: image }), f.env, 77);
    expect(response.status).toBe(200);
    expect(f.profiles.get(77)).toMatch(/^it-selfie-test-77\/reference-/);
    expect(f.queries.join('\n')).not.toMatch(/(?:UPDATE|INSERT INTO) employees/);
  });
  it('does not record a test when the image store is unavailable', async () => {
    const f = fixture(); delete f.env.STORAGE;
    expect((await saveCheckin(request(valid), f.env, 77)).status).toBe(503);
    expect(f.rows.size).toBe(0);
  });
  it('forbids other accounts from reference upload, viewing or clearing test data', async () => {
    const f = fixture({ ...tester, role: 'hr' });
    expect((await uploadItTestReference(request({ photo: image }), f.env, 77)).status).toBe(403);
    expect((await listItSelfieTests(request({}), f.env, 77)).status).toBe(403);
    expect((await deleteItSelfieTests(request({}), f.env, 77)).status).toBe(403);
    expect(f.queries.join('\n')).not.toMatch(/\b(?:INSERT|UPDATE|DELETE)\b/);
  });
  it('restricts test photos to their owner even when another admin knows the key', async () => {
    const f = fixture();
    expect(await canReadItTestPhoto(f.env, 'it-selfie-test-77/photo.jpg', 77)).toBe(true);
    expect(await canReadItTestPhoto(f.env, 'it-selfie-test-78/photo.jpg', 77)).toBe(false);
  });
  it('clears only own isolated history and photos, leaving other users untouched', async () => {
    const f = fixture();
    await saveCheckin(request(valid), f.env, 77);
    f.rows.set(88, { id: 2, user_id: 88, photo_key: 'it-selfie-test-88/keep.jpg' });
    f.photos.set('it-selfie-test-88/keep.jpg', new Uint8Array());
    expect((await listItSelfieTests(request({}), f.env, 77)).status).toBe(200);
    const response = await deleteItSelfieTests(request({}), f.env, 77);
    expect(await response.json()).toMatchObject({ success: true, deleted: 1 });
    expect(f.rows.has(77)).toBe(false); expect(f.profiles.has(77)).toBe(false);
    expect(f.rows.has(88)).toBe(true); expect(f.photos.has('it-selfie-test-88/keep.jpg')).toBe(true);
    expect(f.deletedPhotos.every(k => k.startsWith('it-selfie-test-77/'))).toBe(true);
    expect(f.queries.join('\n')).not.toMatch(/DELETE FROM (?:checkins|attendance|employees)/);
  });
});

 describe('IT history date filter', () => {
  it('queries the chosen older day without the recent 100-day limit and keeps owner scope', async () => {
    const f = fixture();
    f.rows.set(1, { id: 1, user_id: 77, date: '2024-01-01' });
    f.rows.set(2, { id: 2, user_id: 77, date: '2026-12-11' });
    f.rows.set(3, { id: 3, user_id: 99, date: '2024-01-01' });
    const res = await listItSelfieTests(new Request('https://test/api/attendance/checkin/tests?date=2024-01-01'), f.env, 77);
    expect(res.status).toBe(200);
    expect((await res.json() as {data: {id: number}[]}).data.map(r => r.id)).toEqual([1]);
    expect(f.queries).toContain('SELECT * FROM selfie_test_checkins WHERE user_id = ? AND date = ? ORDER BY id DESC');
  });
  it.each(['2026-02-30', 'not-a-day', '2026-13-01'])('rejects invalid date %s', async (date) => {
    const f = fixture();
    const res = await listItSelfieTests(new Request(`https://test/api/attendance/checkin/tests?date=${date}`), f.env, 77);
    expect(res.status).toBe(400);
    expect(f.queries.some(q => q.includes('FROM selfie_test_checkins'))).toBe(false);
  });
});

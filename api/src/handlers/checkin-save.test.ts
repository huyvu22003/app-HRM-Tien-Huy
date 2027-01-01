import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../middleware/auth';
import { saveCheckin } from './checkin';

const photo = `data:image/jpeg;base64,${btoa(String.fromCharCode(255,216,255,224,0,16,74,70,73,70))}`;
const DEVICE = '0f8c2a7e-6d1b-4c33-9a10-5b7e2d9f1c44';
const valid = { type: 'in', time: '99:99', lat: 10.7, lng: 106.6, accuracy: 5, photo, faceSimilarity: .8, faceReal: .9, faceLive: .9, faceFullyVisible: true, faceUnobstructed: true, deviceId: DEVICE, deviceLabel: 'iPhone · Safari' };
const request = (body: unknown) => new Request('https://test/api/attendance/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
function fixture() {
  let row: Record<string, unknown> | null = null;
  const state = { conflict: false, fail: false, device: null as string | null };
  const queries: string[] = [];
  const put = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const prepare = (sql: string) => {
    queries.push(sql);
    let args: unknown[] = [];
    const stmt = {
      bind: (...values: unknown[]) => { args = values; return stmt; },
      first: async () => {
        if (sql.startsWith('SELECT device_id FROM users')) return { device_id: state.device };
        if (sql.includes('u.phone')) return { id: 1, phone: '0900000000', role: 'employee', active: 1 };
        if (sql.includes('JOIN employees e')) return { id: 2, code: 'NV02', photo_url: 'https://test/profile.jpg' };
        if (sql.includes('FROM checkins')) return row;
        throw new Error(`Unexpected query: ${sql}`);
      },
      all: async () => {
        if (sql.includes('SELECT employee_id, date, time_in, time_out')) {
          return { results: row ? [row] : [] };
        }
        // Chưa có danh mục/lịch ca → ca Hành chính mặc định.
        if (sql.includes('FROM shifts') || sql.includes('FROM employees') || sql.includes('FROM shift_assignments')) return { results: [] };
        throw new Error(`Unexpected list query: ${sql}`);
      },
      run: async () => {
        if (sql.startsWith('UPDATE users SET device_id')) { if (!state.device) state.device = args[0] as string; return { meta: { changes: 1 } }; }
        if (state.fail) throw new Error('D1 failed');
        if (state.conflict) return { meta: { changes: 0 } };
        if (sql.startsWith('INSERT INTO attendance')) {
          return { meta: { changes: 1 } };
        } else if (sql.startsWith('INSERT INTO checkins')) {
          expect(sql).toContain('ON CONFLICT(employee_id, date) DO NOTHING');
          row = { id: 3, employee_id: args[0], date: args[1], time_in: args[2], time_out: null, photo_key: args[6] };
        } else if (sql.startsWith('UPDATE checkins')) {
          expect(sql).toContain('AND time_in IS NOT NULL AND time_out IS NULL');
          row = { ...row, time_out: args[0], photo_out_key: args[4] };
        } else throw new Error(`Unexpected write: ${sql}`);
        return { meta: { changes: 1 } };
      },
    };
    return stmt;
  };
  const env = {
    DB: { prepare },
    STORAGE: { put, delete: remove },
    CHECKIN_SITE_LAT: "10.7",
    CHECKIN_SITE_LNG: "106.6",
    CHECKIN_RADIUS_METERS: "100",
    CHECKIN_MAX_ACCURACY_METERS: "50",
    CHECKIN_SITE_NAME: "Xưởng A",
  } as unknown as Env;
  return { env, state, queries, put, remove, get row() { return row; } };
}
afterEach(() => vi.useRealTimers());

describe('official selfie check-in persistence', () => {
  it('distinguishes missing framing data from an actually incomplete face at 79 percent', async () => {
    const f = fixture();
    const missing = await saveCheckin(request({ ...valid, faceSimilarity: .79, faceFullyVisible: undefined }), f.env, 1);
    expect(missing.status).toBe(403);
    expect(await missing.text()).toContain('bản cũ');
    expect(f.put).not.toHaveBeenCalled();
    expect((await saveCheckin(request({ ...valid, faceSimilarity: .79 }), f.env, 1)).status).toBe(201);
  });

  it('uses server Vietnam time and the employee from the session, ignoring client time/id', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-11T18:30:10Z'));
    const f = fixture();
    const result = await saveCheckin(request({ ...valid, staff_id: 999 }), f.env, 1);
    expect(result.status).toBe(201);
    expect(f.row).toMatchObject({ employee_id: 2, date: '2026-12-12', time_in: '01:30:10' });
    expect(f.put).toHaveBeenCalledOnce();
  });
  it('preserves the first check-in and check-out on retries', async () => {
    const f = fixture();
    expect((await saveCheckin(request(valid), f.env, 1)).status).toBe(201);
    const timeIn = f.row?.time_in;
    expect((await saveCheckin(request(valid), f.env, 1)).status).toBe(409);
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 1)).status).toBe(201);
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 1)).status).toBe(409);
    expect(f.row?.time_in).toBe(timeIn);
    expect(f.put).toHaveBeenCalledTimes(2);
  });
  it('does not allow check-out before check-in', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 1)).status).toBe(409);
    expect(f.put).not.toHaveBeenCalled();
  });
  it('rejects check-in and check-out outside the company geofence before storing photos', async () => {
    for (const type of ['in', 'out'] as const) {
      const f = fixture();
      const result = await saveCheckin(request({ ...valid, type, lat: 10.8, lng: 106.7 }), f.env, 1);
      expect(result.status).toBe(403);
      expect(f.put).not.toHaveBeenCalled();
    }
  });
  it('rejects an inaccurate GPS fix before storing photos', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, accuracy: 75 }), f.env, 1)).status).toBe(403);
    expect(f.put).not.toHaveBeenCalled();
  });
  it('rejects bad GPS, invalid type, fake image bytes and impossible scores before storage', async () => {
    for (const patch of [{ lat: 91 }, { lng: -181 }, { accuracy: -1 }, { type: 'anything' }, { photo: 'data:image/jpeg;base64,YWJjZA==' }, { faceSimilarity: 2 }, { faceSimilarity: -1 }]) {
      const f = fixture();
      expect((await saveCheckin(request({ ...valid, ...patch }), f.env, 1)).status).toBeGreaterThanOrEqual(400);
      expect(f.put).not.toHaveBeenCalled();
    }
  });
  it('fails safely when photo storage is unavailable', async () => {
    const f = fixture(); delete f.env.STORAGE;
    expect((await saveCheckin(request(valid), f.env, 1)).status).toBe(503);
    expect(f.queries.some(sql => sql.startsWith('INSERT INTO checkins'))).toBe(false);
  });
  it('cleans a photo when a concurrent request already saved the check-in', async () => {
    const f = fixture(); f.state.conflict = true;
    expect((await saveCheckin(request(valid), f.env, 1)).status).toBe(409);
    expect(f.remove).toHaveBeenCalledWith(f.put.mock.calls[0][0]);
  });
  it('cleans a photo on database failure without silently accepting attendance', async () => {
    const f = fixture(); f.state.fail = true;
    await expect(saveCheckin(request(valid), f.env, 1)).rejects.toThrow('D1 failed');
    expect(f.remove).toHaveBeenCalledWith(f.put.mock.calls[0][0]);
  });
  it('refuses a photo the phone could not compare with the profile photo, before storing it', async () => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceSimilarity: undefined }), f.env, 1);
    expect(res.status).toBe(403);
    expect(f.put).not.toHaveBeenCalled();
  });
  it('refuses a face that does not match the profile photo, before storing it', async () => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceSimilarity: 0.3 }), f.env, 1);
    expect(res.status).toBe(403);
    expect(f.put).not.toHaveBeenCalled();
  });
  it.each([0.5, 0.52, 0.54])('records a full face at the new match threshold (%s)', async (score) => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceSimilarity: score }), f.env, 1);
    expect(res.status).toBe(201);
    expect(f.put).toHaveBeenCalledTimes(1);
  });
  it('rejects below 50 percent before storing a photo', async () => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceSimilarity: 0.4999 }), f.env, 1);
    expect(res.status).toBe(403);
    expect(f.put).not.toHaveBeenCalled();
  });
  it.each([{ faceReal: 0.2, faceLive: 0.9 }, { faceReal: 0.9, faceLive: 0.2 }])('records and flags advisory scores for HR review (%j)', async (scores) => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceSimilarity: 0.54, ...scores }), f.env, 1);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ success: true, flag: 'suspect' });
    expect(f.put).toHaveBeenCalledTimes(1);
  });
  it('does not require advisory scores when face matching and framing pass', async () => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceSimilarity: 0.5, faceReal: undefined, faceLive: undefined }), f.env, 1);
    expect(res.status).toBe(201);
  });
  it('applies the same 50 percent rule to checkout', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, faceSimilarity: 0.5 }), f.env, 1)).status).toBe(201);
    expect((await saveCheckin(request({ ...valid, type: 'out', faceSimilarity: 0.54, faceReal: 0.2, faceLive: 0.2 }), f.env, 1)).status).toBe(201);
    expect(f.put).toHaveBeenCalledTimes(2);
  });
  it('rejects a cropped or partial face before storing it', async () => {
    const f = fixture();
    const res = await saveCheckin(request({ ...valid, faceFullyVisible: false }), f.env, 1);
    expect(res.status).toBe(403);
    expect(f.put).not.toHaveBeenCalled();
  });
  it('rejects a malformed anti-spoof score', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, faceReal: 'x' }), f.env, 1)).status).toBe(400);
  });
  it('binds the account to the first phone and refuses other phones before storing a photo', async () => {
    const f = fixture();
    expect((await saveCheckin(request(valid), f.env, 1)).status).toBe(201);
    expect(f.state.device).toBe(DEVICE);
    const other = await saveCheckin(request({ ...valid, type: 'out', deviceId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }), f.env, 1);
    expect(other.status).toBe(403);
    expect(f.put).toHaveBeenCalledTimes(1);
    expect((await saveCheckin(request({ ...valid, type: 'out' }), f.env, 1)).status).toBe(201);
  });
  it('requires a device id (old cached app) before storing anything', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, deviceId: undefined }), f.env, 1)).status).toBe(400);
    expect(f.put).not.toHaveBeenCalled();
  });
  it.each([0.5, 0.54, 0.99])('rejects a covered face regardless of matching score (%s)', async (score) => {
    const f = fixture();
    const response = await saveCheckin(request({ ...valid, faceSimilarity: score, faceUnobstructed: false }), f.env, 1);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/khẩu trang/) });
    expect(f.put).not.toHaveBeenCalled();
  });
  it('requires a new successful mask check from old cached applications', async () => {
    const f = fixture();
    const response = await saveCheckin(request({ ...valid, faceUnobstructed: undefined }), f.env, 1);
    expect(response.status).toBe(403);
    expect(f.put).not.toHaveBeenCalled();
  });
  it('also blocks masked checkout before any photo or attendance write', async () => {
    const f = fixture();
    expect((await saveCheckin(request(valid), f.env, 1)).status).toBe(201);
    const response = await saveCheckin(request({ ...valid, type: 'out', faceUnobstructed: false }), f.env, 1);
    expect(response.status).toBe(403);
    expect(f.put).toHaveBeenCalledTimes(1);
  });

});

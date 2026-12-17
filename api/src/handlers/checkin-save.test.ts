import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../middleware/auth';
import { saveCheckin } from './checkin';

const photo = `data:image/jpeg;base64,${btoa(String.fromCharCode(255,216,255,224,0,16,74,70,73,70))}`;
const valid = { type: 'in', time: '99:99', lat: 10.7, lng: 106.6, accuracy: 5, photo, faceSimilarity: .8, faceReal: .9, faceLive: .9, blinkVerified: true };
const request = (body: unknown) => new Request('https://test/api/attendance/checkin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
function fixture() {
  let row: Record<string, unknown> | null = null;
  const state = { conflict: false, fail: false };
  const queries: string[] = [];
  const put = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const prepare = (sql: string) => {
    queries.push(sql);
    let args: unknown[] = [];
    const stmt = {
      bind: (...values: unknown[]) => { args = values; return stmt; },
      first: async () => {
        if (sql.includes('u.phone')) return { id: 1, phone: '0900000000', role: 'employee', active: 1 };
        if (sql.includes('JOIN employees e')) return { id: 2, code: 'NV02', photo_url: 'https://test/profile.jpg' };
        if (sql.includes('FROM checkins')) return row;
        throw new Error(`Unexpected query: ${sql}`);
      },
      run: async () => {
        if (state.fail) throw new Error('D1 failed');
        if (state.conflict) return { meta: { changes: 0 } };
        if (sql.startsWith('INSERT INTO checkins')) {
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
    for (const patch of [{ lat: 91 }, { lng: -181 }, { accuracy: -1 }, { type: 'anything' }, { photo: 'data:image/jpeg;base64,YWJjZA==' }, { faceSimilarity: 2 }, { livenessChallenge: 'turn', livenessVerified: false }]) {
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
  it('accepts the head-turn proof in the official flow', async () => {
    const f = fixture();
    expect((await saveCheckin(request({ ...valid, blinkVerified: false, livenessChallenge: 'turn', livenessVerified: true }), f.env, 1)).status).toBe(201);
  });
});

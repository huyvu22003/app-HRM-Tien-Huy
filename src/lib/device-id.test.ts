import { describe, expect, it } from 'vitest';
import { describeDevice, getDeviceId } from './device-id';

function memory() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; }

describe('check-in device id', () => {
  it('creates one id per phone and keeps it', () => {
    const s = memory();
    const first = getDeviceId(s);
    expect(first).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    expect(getDeviceId(s)).toBe(first);
  });
  it('still returns a valid id when storage is blocked', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(getDeviceId(blocked)).toMatch(/^[A-Za-z0-9-]{16,64}$/);
  });
  it('describes common phones and in-app browsers', () => {
    expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')).toBe('iPhone · Safari');
    expect(describeDevice('Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 Zalo android')).toBe('SM-A536E · Zalo');
  });
});

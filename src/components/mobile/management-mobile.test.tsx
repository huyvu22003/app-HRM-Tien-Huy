import { describe, expect, it } from 'vitest';
import { passwordFormError } from './more';
import { managementTabs, recentPeriods } from './hr-mobile-app';

describe('mobile account settings', () => {
  it('validates the change-password form before calling the API', () => {
    expect(passwordFormError('', 'abcdefgh', 'abcdefgh')).toMatch(/hiện tại/);
    expect(passwordFormError('old12345', 'short', 'short')).toMatch(/8 ký tự/);
    expect(passwordFormError('same1234', 'same1234', 'same1234')).toMatch(/khác/);
    expect(passwordFormError('old12345', 'new12345', 'new12346')).toMatch(/khớp/);
    expect(passwordFormError('old12345', 'new12345', 'new12345')).toBeNull();
  });
});

describe('management mobile tabs', () => {
  it('gives directors the dashboard and an account tab, but not HR-only account issuing', () => {
    const tabs = managementTabs('director');
    expect(tabs).toContain('dashboard');
    expect(tabs).toContain('profile');
    expect(tabs).not.toContain('accounts');
  });
  it('keeps HR at six tabs with account issuing and a profile tab', () => {
    const tabs = managementTabs('hr');
    expect(tabs).toHaveLength(6);
    expect(tabs).toContain('accounts');
    expect(tabs).toContain('profile');
  });
});

describe('dashboard period picker', () => {
  it('lists recent months newest first across a year boundary', () => {
    expect(recentPeriods('2026-02', 4)).toEqual(['2026-02', '2026-01', '2025-12', '2025-11']);
  });
});

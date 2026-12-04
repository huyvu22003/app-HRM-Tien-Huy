import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPROVED, planProvisioning, buildProvisionSql } from './provision-approved-directors-20261204.mjs';

const employees = () => APPROVED.map((p, i) => ({ ...p, id: i + 1, position: 'Giám đốc', status: 'Đang làm việc', resign_date: null }));
test('plans exactly three approved employees without inventing phone numbers', () => {
  const plan = planProvisioning(employees(), []);
  assert.equal(plan.length, 3);
  assert.deepEqual(plan.map(p => p.phone), APPROVED.map(p => p.phone));
  assert.ok(plan.every(p => !p.existing));
});
test('allows approved independent directors without fabricating employee profiles', () => {
  const plan = planProvisioning([], []);
  assert.ok(plan.every(p => p.employeeId === null));
  assert.ok(buildProvisionSql(plan).includes("(null, '0909185730'"));
});
test('rejects duplicate, departed or mismatched employee profiles', () => {
  assert.throws(() => planProvisioning([...employees(), employees()[0]], []));
  for (const change of [{ phone: '0900000000' }, { status: 'Nghỉ việc' }, { resign_date: '2026-12-01' }]) {
    const rows = employees(); Object.assign(rows[0], change);
    assert.throws(() => planProvisioning(rows, []));
  }
});
test('refuses account collisions and existing IT privileges before writing', () => {
  const row = { id: 9, employee_id: 1, phone: APPROVED[0].phone, role: 'staff' };
  assert.equal(planProvisioning(employees(), [row])[0].existing, true);
  assert.throws(() => planProvisioning(employees(), [{ ...row, role: 'super' }]));
  assert.throws(() => planProvisioning(employees(), [{ ...row, employee_id: 2 }]));
  assert.throws(() => planProvisioning(employees(), [row, { ...row, id: 10, phone: '0900000000' }]));
  assert.throws(() => planProvisioning(employees(), [{ ...row, employee_id: null, display_name: 'Người khác' }]));
  assert.throws(() => planProvisioning([{id: 99, name: 'Người khác', phone: APPROVED[0].phone}], []));
});
test('one UPSERT preserves existing credentials and does not touch attendance/payroll', () => {
  const sql = buildProvisionSql(planProvisioning(employees(), []));
  const update = sql.split('ON CONFLICT(phone) DO UPDATE SET')[1];
  assert.ok(sql.includes("'director'"));
  assert.ok(sql.includes('!admin-reset-required!'));
  assert.ok(!update.includes('password_hash ='));
  assert.ok(!update.includes('must_change_password ='));
  assert.ok(!/\b(attendance|compensation|salary)\b/i.test(sql));
});

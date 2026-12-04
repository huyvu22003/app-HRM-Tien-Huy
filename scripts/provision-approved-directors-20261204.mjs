import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Exact scope approved by Huy on 2026-12-04. No passwords or credentials here.
export const APPROVED = [
  { name: 'Trương Thế Trung', phone: '0909185730' },
  { name: 'Trương Thế Nhẫn', phone: '0367033033' },
  { name: 'Bùi Diên Dưỡng', phone: '0985792727' },
];
const ACTION = 'grant_approved_director_20261204';
const RESET_REQUIRED = '!admin-reset-required!';
const RESET_ACTION = 'owner_approved_director_initial_password_20261204';
// Separate salted PBKDF2 hashes; no plaintext temporary password is committed.
export const INITIAL_HASHES = [
  'pbkdf2$100000$19207264b676a5f8ef58a0ed3f2660da$e7fbb74a03192229b18c4c3a09adf8eb9e68d79cb84cde0059b70a7646d67c8d',
  'pbkdf2$100000$1ebde855f6eeaa5df8697ffbb2ab49b9$278c8a9d1ee70268f4fcff1917d1d64935430ad8e5634b910a61b888c88b8010',
  'pbkdf2$100000$c072418f8744328b6f0baa230d18ad77$ba8de8b349f94ebbe093eb5bea417b927f95c7caa2286cf207ff4222488531d3',
];
const quote = value => `'${String(value).replaceAll("'", "''")}'`;
const nameKey = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
const phoneKey = value => String(value ?? '').replace(/\s+/g, '');

export function planProvisioning(employees, users) {
  return APPROVED.map(person => {
    const matches = employees.filter(e => nameKey(e.name) === nameKey(person.name));
    if (matches.length > 1) throw new Error(`${person.name}: có nhiều hồ sơ khớp họ tên; cần đối soát trước.`);
    const employee = matches[0];
    if (employees.some(e => phoneKey(e.phone) === person.phone && e.id !== employee?.id)) throw new Error(`${person.name}: số điện thoại đã thuộc hồ sơ khác.`);
    if (employee && phoneKey(employee.phone) !== person.phone) throw new Error(`${person.name}: số điện thoại trong hồ sơ khác số Huy xác nhận.`);
    if (employee && (employee.resign_date || nameKey(employee.status).includes('nghi viec'))) throw new Error(`${person.name}: hồ sơ đã nghỉ việc; chưa thay đổi tài khoản.`);
    const related = users.filter(u => u.phone === person.phone || (employee && u.employee_id === employee.id));
    if (related.length > 1) throw new Error(`${person.name}: có nhiều tài khoản liên quan; cần đối soát trước.`);
    const user = related[0];
    if (user) {
      if (user.phone !== person.phone || (user.employee_id != null && user.employee_id !== employee?.id)) throw new Error(`${person.name}: liên kết tài khoản không khớp hồ sơ.`);
      if (user.employee_id == null && nameKey(user.display_name) !== nameKey(person.name)) throw new Error(`${person.name}: tài khoản chưa liên kết và chưa xác minh được tên.`);
      if (user.role === 'super' && user.account_type !== 'director') throw new Error(`${person.name}: đang có quyền IT; không tự ý thay quyền.`);
    }
    return { ...person, employeeId: employee?.id ?? null, title: employee?.position?.trim() || 'Giám đốc', existing: Boolean(user) };
  });
}

export function buildProvisionSql(plan) {
  // One atomic UPSERT for all approved accounts. Existing passwords are retained.
  // New accounts cannot log in until IT uses the existing password-reset screen;
  // no shared, hard-coded, logged, or unrecoverable temporary password is issued.
  const rows = plan.map(p => `(${p.employeeId}, ${quote(p.phone)}, ${quote(RESET_REQUIRED)}, 'lead', 'director', ${quote(p.name)}, ${quote(p.title)}, 1, 1, '1970-01-01T00:00:00.000Z', 0)`);
  return `INSERT INTO users (employee_id, phone, password_hash, role, account_type, display_name, title, active, must_change_password, temporary_password_expires_at, token_version)
VALUES ${rows.join(',\n')}
ON CONFLICT(phone) DO UPDATE SET
  employee_id = excluded.employee_id, role = 'lead', account_type = 'director',
  display_name = excluded.display_name, title = excluded.title, active = 1,
  token_version = COALESCE(users.token_version, 0) + CASE WHEN COALESCE(users.account_type, '') <> 'director' OR users.role <> 'lead' OR COALESCE(users.active, 0) <> 1 THEN 1 ELSE 0 END,
  updated_at = datetime('now');`;
}

function query(sql) {
  const raw = execFileSync('npx', ['--no-install', 'wrangler', 'd1', 'execute', 'hrm-tien-huy-db', '--remote', '--json', '--command', sql], { cwd: 'api', encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const result = JSON.parse(raw);
  if (!Array.isArray(result) || result.some(r => r.success === false)) throw new Error('Thao tác dữ liệu chưa thành công.');
  return result.flatMap(r => r.results ?? []);
}

export function buildInitialPasswordSql(expiresAt) {
  const phones = APPROVED.map(p => quote(p.phone)).join(',');
  const cases = APPROVED.map((p, i) => `WHEN ${quote(p.phone)} THEN ${quote(INITIAL_HASHES[i])}`).join(' ');
  return `UPDATE users SET
  password_hash = CASE phone ${cases} END,
  must_change_password = 1,
  temporary_password_expires_at = ${quote(expiresAt)},
  token_version = COALESCE(token_version, 0) + 1,
  updated_at = datetime('now')
WHERE phone IN (${phones}) AND account_type = 'director' AND role = 'lead' AND active = 1
AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ${quote(RESET_ACTION)} AND a.entity = 'users' AND a.entity_id = CAST(users.id AS TEXT));`;
}

export function applyInitialPasswords(runQuery = query) {
  const phones = APPROVED.map(p => quote(p.phone)).join(',');
  // A completed one-time reset never runs again, even after the user changes it.
  const before = runQuery(`SELECT u.id, u.phone, EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ${quote(RESET_ACTION)} AND a.entity = 'users' AND a.entity_id = CAST(u.id AS TEXT)) AS reset_done FROM users u WHERE u.phone IN (${phones}) AND u.account_type = 'director' AND u.role = 'lead' AND u.active = 1`);
  if (before.length !== 3) throw new Error('Chưa đủ ba tài khoản Giám đốc hợp lệ để đặt mật khẩu.');
  const pending = before.filter(u => !u.reset_done);
  if (!pending.length) return;
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  runQuery(buildInitialPasswordSql(expiresAt));
  const conditions = APPROVED.map((p, i) => `(phone = ${quote(p.phone)} AND password_hash = ${quote(INITIAL_HASHES[i])})`).join(' OR ');
  const verified = runQuery(`SELECT id, phone FROM users WHERE must_change_password = 1 AND temporary_password_expires_at = ${quote(expiresAt)} AND (${conditions})`);
  if (pending.some(u => !verified.some(v => v.id === u.id && v.phone === u.phone))) throw new Error('Chưa xác minh đủ mật khẩu tạm và yêu cầu đổi mật khẩu.');
  runQuery(`INSERT INTO audit_log (user_id, action, entity, entity_id, after_data)
SELECT NULL, ${quote(RESET_ACTION)}, 'users', CAST(u.id AS TEXT), json_object('approved_by', 'Huy Vu / Telegram 7515048525', 'must_change_password', 1, 'sessions_revoked', 1)
FROM users u WHERE u.phone IN (${phones}) AND u.must_change_password = 1 AND u.temporary_password_expires_at = ${quote(expiresAt)}
AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ${quote(RESET_ACTION)} AND a.entity = 'users' AND a.entity_id = CAST(u.id AS TEXT));`);
}

export function main() {
  const employees = query('SELECT id, name, phone, position, status, resign_date FROM employees');
  const users = query('SELECT id, employee_id, phone, role, account_type, display_name, active FROM users');
  // All checks must pass before any write.
  const plan = planProvisioning(employees, users);
  query(buildProvisionSql(plan));
  const phones = APPROVED.map(p => quote(p.phone)).join(',');
  query(`INSERT INTO audit_log (user_id, action, entity, entity_id, after_data)
SELECT NULL, ${quote(ACTION)}, 'users', CAST(u.id AS TEXT), json_object('approved_by', 'Huy Vu / Telegram 7515048525', 'scope', 'director', 'employee_id', u.employee_id)
FROM users u WHERE u.phone IN (${phones}) AND u.account_type = 'director'
AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ${quote(ACTION)} AND a.entity = 'users' AND a.entity_id = CAST(u.id AS TEXT));`);
  const after = query(`SELECT phone, employee_id, role, account_type, active, CASE WHEN password_hash = ${quote(RESET_REQUIRED)} THEN 1 ELSE 0 END AS needs_initial_password FROM users WHERE phone IN (${phones})`);
  if (after.length !== 3 || plan.some(p => !after.some(u => u.phone === p.phone && u.employee_id === p.employeeId && u.role === 'lead' && u.account_type === 'director' && u.active === 1))) throw new Error('Chưa xác minh đủ 3 tài khoản Giám đốc.');
  applyInitialPasswords();
  const summary = ['## Cấp quyền Giám đốc theo duyệt ngày 04/12/2026', '', ...plan.map(p => {
    return `- ${p.name}: đã xác minh quyền Giám đốc (${p.employeeId == null ? 'tài khoản độc lập, không có hồ sơ nhân viên' : 'đã liên kết đúng hồ sơ'}); đã áp dụng một lần mật khẩu tạm do Huy chỉ định, bắt buộc đổi trước khi dùng app.`;
  }), '', 'Không cấp quyền Admin/IT. Không thay đổi bảng công, lương hoặc tài khoản ngoài danh sách.'].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) {
    // Do not print child-process stdout/stderr, which may contain connection details.
    const message = error.code || error.status ? 'Không hoàn tất truy cập D1; kiểm tra quyền Cloudflare của repository.' : error.message;
    console.error(message);
    if (process.env.GITHUB_ACTIONS) console.error(`::error title=Director provisioning::${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Chưa hoàn tất cấp quyền\n\n${message}\n`);
    process.exitCode = 1;
  }
}

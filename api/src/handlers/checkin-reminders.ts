import type { Env } from "../middleware/auth";
import { deliver } from "./push";
import type { PushMessage } from "./web-push";
import { addDays, resolveShifts, type Shift } from "./shifts";
import { formatMinutes, reminderWindows, shiftSpan, type ReminderKind, type ShiftTimes } from "../../../src/lib/work-time";

/**
 * Nhắc chấm công theo CA của từng người (giai đoạn 2).
 * Ca lấy từ lịch xếp ca → ca mặc định → ca Hành chính; ngày nghỉ trong lịch ca, Chủ nhật
 * (khi không xếp ca) và ngày nghỉ phép đã duyệt thì không nhắc. Ca đêm qua 0h tính theo
 * ngày bắt đầu ca. Cron chạy mỗi 5 phút; mỗi loại nhắc gửi tối đa 1 lần/người/ca
 * (bảng push_reminder_log, khoá theo ngày bắt đầu ca). Chỉ gửi cho máy đã bật nhắc.
 */

export type { ReminderKind };

/** Số người tối đa mỗi lượt cron (giới hạn số request của Worker); phần còn lại để lượt sau. */
export const MAX_USERS_PER_RUN = 30;

export function vietnamNow(now: Date): { date: string; minutes: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")), weekday };
}

/** Loại nhắc đang tới giờ của một ca; `minutes` tính trên trục của ngày bắt đầu ca. */
export function dueKind(shift: ShiftTimes, minutes: number): ReminderKind | null {
  const w = reminderWindows(shift);
  for (const kind of ["in_before", "in_late", "out"] as const) {
    if (minutes >= w[kind].from && minutes < w[kind].to) return kind;
  }
  return null;
}

export function reminderMessage(kind: ReminderKind, shift: ShiftTimes): PushMessage {
  const span = shiftSpan(shift);
  const start = span ? formatMinutes(span.start) : shift.start;
  const end = span ? formatMinutes(span.end) : shift.end;
  const label = shift.code === "HC" ? "" : ` (${shift.name})`;
  if (kind === "in_before") return { title: `Sắp vào ca ${start}${label}`, body: "Bạn chưa chấm công vào ca này. Mở app để chấm công.", url: "/?open=checkin", tag: "checkin-in" };
  if (kind === "in_late") return { title: "Bạn chưa chấm công vào", body: `Đã quá giờ vào ca ${start}${label}. Chấm công ngay nếu bạn đang ở xưởng.`, url: "/?open=checkin", tag: "checkin-in" };
  return { title: "Bạn chưa chấm công ra", body: `Đã qua giờ ra ca ${end}${label}. Nhớ chấm công ra trước khi về.`, url: "/?open=checkin", tag: "checkin-out" };
}

interface Candidate { user_id: number; employee_id: number }
export interface DueReminder { userId: number; date: string; kind: ReminderKind; shift: Shift }

/**
 * Chọn người cần nhắc (thuần, để test). Xét ca bắt đầu hôm qua (ca đêm), hôm nay và
 * ngày mai (ca bắt đầu ngay sau 0h — nhắc trước giờ vào rơi vào tối hôm trước).
 */
export function pickDueReminders(o: {
  today: string; minutes: number; candidates: Candidate[];
  shiftOf: (employeeId: number, date: string) => Shift | null;
  checkin: (employeeId: number, date: string) => { time_in: string | null; time_out: string | null } | undefined;
  onLeave: (employeeId: number, date: string) => boolean;
  alreadySent: (userId: number, date: string, kind: ReminderKind) => boolean;
}): DueReminder[] {
  const out: DueReminder[] = [];
  const days: [string, number][] = [[addDays(o.today, -1), 1440], [o.today, 0], [addDays(o.today, 1), -1440]];
  for (const c of o.candidates) {
    for (const [date, offset] of days) {
      const shift = o.shiftOf(c.employee_id, date);
      if (!shift) continue;
      const kind = dueKind(shift, o.minutes + offset);
      if (!kind || o.onLeave(c.employee_id, date) || o.alreadySent(c.user_id, date, kind)) continue;
      const row = o.checkin(c.employee_id, date);
      const pending = kind === "out" ? !!row?.time_in && !row.time_out : !row?.time_in;
      if (!pending) continue;
      out.push({ userId: c.user_id, date, kind, shift });
      break;
    }
    if (out.length >= MAX_USERS_PER_RUN) break;
  }
  return out;
}

export async function runCheckinReminders(env: Env, now = new Date()): Promise<number> {
  if (!env.VAPID_PRIVATE_JWK) return 0;
  const vn = vietnamNow(now);
  const from = addDays(vn.date, -1), to = addDays(vn.date, 1);
  const { results: candidates } = await env.DB.prepare(
    `SELECT u.id AS user_id, u.employee_id FROM users u
     JOIN employees e ON e.id = u.employee_id
     WHERE u.active = 1 AND e.status = 'Đang làm việc'
       AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id)
     ORDER BY u.id`,
  ).all<Candidate>();
  if (!candidates.length) return 0;
  const empIds = candidates.map((c) => c.employee_id);
  const [shifts, { results: checkins }, { results: leaves }, { results: logs }] = await Promise.all([
    resolveShifts(env, empIds, from, to),
    env.DB.prepare("SELECT employee_id, date, time_in, time_out FROM checkins WHERE date BETWEEN ? AND ?").bind(from, to)
      .all<{ employee_id: number; date: string; time_in: string | null; time_out: string | null }>(),
    env.DB.prepare("SELECT employee_id, from_date, to_date FROM leave_requests WHERE status = 'approved' AND to_date >= ? AND from_date <= ?").bind(from, to)
      .all<{ employee_id: number; from_date: string; to_date: string }>(),
    env.DB.prepare("SELECT user_id, date, kind FROM push_reminder_log WHERE date BETWEEN ? AND ?").bind(from, to)
      .all<{ user_id: number; date: string; kind: string }>(),
  ]);
  const checkinMap = new Map(checkins.map((r) => [`${r.employee_id}|${r.date}`, r]));
  const logSet = new Set(logs.map((l) => `${l.user_id}|${l.date}|${l.kind}`));
  const due = pickDueReminders({
    today: vn.date, minutes: vn.minutes, candidates,
    shiftOf: (id, d) => shifts.get(`${id}|${d}`)?.shift ?? null,
    checkin: (id, d) => checkinMap.get(`${id}|${d}`),
    onLeave: (id, d) => leaves.some((l) => l.employee_id === id && d >= l.from_date && d <= l.to_date),
    alreadySent: (u, d, k) => logSet.has(`${u}|${d}|${k}`),
  });
  if (!due.length) return 0;
  // Ghi nhật ký TRƯỚC khi gửi: hai lượt cron chồng nhau không gửi trùng.
  // Chỉ gửi cho dòng ghi được (dòng đã có = lượt cron khác vừa nhận gửi).
  const logged = await env.DB.batch(due.map((r) => env.DB.prepare("INSERT OR IGNORE INTO push_reminder_log (user_id, date, kind) VALUES (?, ?, ?)").bind(r.userId, r.date, r.kind)));
  const mine = due.filter((_, i) => (logged[i]?.meta?.changes ?? 1) > 0);
  let sent = 0;
  // Gom theo nội dung tin (cùng ca, cùng loại) để mỗi nhóm gửi một lượt.
  const groups = new Map<string, { message: PushMessage; userIds: number[] }>();
  for (const r of mine) {
    const message = reminderMessage(r.kind, r.shift);
    const key = JSON.stringify(message);
    const g = groups.get(key) ?? { message, userIds: [] };
    g.userIds.push(r.userId);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const { results: subs } = await env.DB.prepare(
      `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${g.userIds.map(() => "?").join(",")})`,
    ).bind(...g.userIds).all<{ id: number; endpoint: string; p256dh: string; auth: string }>();
    sent += await deliver(env, subs, g.message);
  }
  return sent;
}

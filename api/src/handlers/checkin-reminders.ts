import type { Env } from "../middleware/auth";
import { deliver } from "./push";
import type { PushMessage } from "./web-push";
import { REMINDER_WINDOWS as W, WORK_END, WORK_START } from "../../../src/lib/work-time";

/**
 * Nhắc chấm công (giai đoạn 1: một ca hành chính cho mọi nhân viên — giờ ca và khung
 * nhắc lấy từ src/lib/work-time.ts).
 * Cron chạy mỗi 5 phút; mỗi loại nhắc gửi tối đa 1 lần/người/ngày (bảng push_reminder_log).
 * Bỏ qua Chủ nhật và ngày có đơn nghỉ đã duyệt. Chỉ gửi cho máy đã bật nhắc.
 */

export type ReminderKind = "in_before" | "in_late" | "out";

interface Window { kind: ReminderKind; from: number; to: number; message: PushMessage }

const start = WORK_START.replace(/^0/, "");
const end = WORK_END.replace(/^0/, "");

export const REMINDER_WINDOWS: Window[] = [
  { kind: "in_before", ...W.in_before, message: { title: `Sắp vào ca ${start}`, body: "Bạn chưa chấm công vào hôm nay. Mở app để chấm công.", url: "/?open=checkin", tag: "checkin-in" } },
  { kind: "in_late", ...W.in_late, message: { title: "Bạn chưa chấm công vào", body: `Đã quá giờ vào ca ${start}. Chấm công ngay nếu bạn đang ở xưởng.`, url: "/?open=checkin", tag: "checkin-in" } },
  { kind: "out", ...W.out, message: { title: "Bạn chưa chấm công ra", body: `Đã qua giờ ra ca ${end}. Nhớ chấm công ra trước khi về.`, url: "/?open=checkin", tag: "checkin-out" } },
];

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

/** Loại nhắc đang tới giờ (null nếu không có hoặc là Chủ nhật). */
export function dueReminder(now: Date): { date: string; window: Window } | null {
  const vn = vietnamNow(now);
  if (vn.weekday === 0) return null;
  const window = REMINDER_WINDOWS.find((w) => vn.minutes >= w.from && vn.minutes < w.to);
  return window ? { date: vn.date, window } : null;
}

/** Người cần nhắc: có máy đăng ký, đang làm việc, chưa nhắc loại này hôm nay, không nghỉ phép. */
export function targetSql(kind: ReminderKind): string {
  const checkinCondition = kind === "out"
    ? "EXISTS (SELECT 1 FROM checkins c WHERE c.employee_id = u.employee_id AND c.date = ?1 AND c.time_in IS NOT NULL AND c.time_out IS NULL)"
    : "NOT EXISTS (SELECT 1 FROM checkins c WHERE c.employee_id = u.employee_id AND c.date = ?1 AND c.time_in IS NOT NULL)";
  return `SELECT u.id FROM users u
    JOIN employees e ON e.id = u.employee_id
    WHERE u.active = 1 AND e.status = 'Đang làm việc'
      AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM push_reminder_log l WHERE l.user_id = u.id AND l.date = ?1 AND l.kind = ?2)
      AND NOT EXISTS (SELECT 1 FROM leave_requests lr WHERE lr.employee_id = u.employee_id AND lr.status = 'approved' AND ?1 BETWEEN lr.from_date AND lr.to_date)
      AND ${checkinCondition}
    ORDER BY u.id LIMIT ${MAX_USERS_PER_RUN}`;
}

export async function runCheckinReminders(env: Env, now = new Date()): Promise<number> {
  if (!env.VAPID_PRIVATE_JWK) return 0;
  const due = dueReminder(now);
  if (!due) return 0;
  const { date, window } = due;
  const { results: users } = await env.DB.prepare(targetSql(window.kind)).bind(date, window.kind).all<{ id: number }>();
  if (!users.length) return 0;
  const ids = users.map((u) => u.id);
  // Ghi nhật ký TRƯỚC khi gửi: hai lượt cron chồng nhau không gửi trùng.
  await env.DB.batch(ids.map((id) => env.DB.prepare("INSERT OR IGNORE INTO push_reminder_log (user_id, date, kind) VALUES (?, ?, ?)").bind(id, date, window.kind)));
  const { results: subs } = await env.DB.prepare(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${ids.map(() => "?").join(",")})`,
  ).bind(...ids).all<{ id: number; endpoint: string; p256dh: string; auth: string }>();
  return deliver(env, subs, window.message);
}

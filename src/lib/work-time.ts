// Quy tắc giờ làm DÙNG CHUNG cho Worker (tính công, dashboard, nhắc chấm công) và
// giao diện (màn chấm công, nhật ký). Đổi giờ ca: chỉ sửa ở đây.
// Giai đoạn hiện tại: một ca hành chính cho mọi người.

/** Giờ vào ca chuẩn. */
export const WORK_START = "07:30";
/** Giờ ra ca chuẩn. */
export const WORK_END = "16:30";
/** Nghỉ trưa (không tính giờ làm). */
export const LUNCH_START = "12:00";
export const LUNCH_END = "13:00";
/** Số phút công chuẩn mỗi ngày. */
export const DAILY_WORK_MINUTES = 8 * 60;
/** Trễ/về sớm dưới mức này không trừ công. */
export const PENALTY_GRACE_MINUTES = 15;
/** Từ mức ân hạn trở lên: trừ theo nấc này (làm tròn lên). */
export const PENALTY_STEP_MINUTES = 30;

/**
 * Số phút đi trễ so với giờ vào ca. Chấm trong phút vào ca (07:30:59) vẫn là
 * đúng giờ; từ 07:31:00 tính trễ 1 phút. Giờ không đọc được → 0.
 */
export function lateMinutes(timeIn: string | null | undefined, workStart = WORK_START): number {
  const m = /^(\d{1,2}):(\d{2})/.exec((timeIn ?? "").trim());
  const w = /^(\d{1,2}):(\d{2})/.exec(workStart);
  if (!m || !w) return 0;
  const diff = Number(m[1]) * 60 + Number(m[2]) - (Number(w[1]) * 60 + Number(w[2]));
  return diff > 0 ? diff : 0;
}

/** "HH:MM" hoặc "HH:MM:SS" → số phút trong ngày; sai định dạng → null. */
export function toMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec((value ?? "").trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

const START = toMinutes(WORK_START)!;
const END = toMinutes(WORK_END)!;
const LUNCH_FROM = toMinutes(LUNCH_START)!;
const LUNCH_TO = toMinutes(LUNCH_END)!;

function overlapMinutes(from: number, to: number, rangeFrom: number, rangeTo: number): number {
  return Math.max(0, Math.min(to, rangeTo) - Math.max(from, rangeFrom));
}

/** Số phút trong giờ làm (trừ nghỉ trưa) nằm giữa hai mốc. */
function scheduledMinutesBetween(from: number, to: number): number {
  if (to <= from) return 0;
  return overlapMinutes(from, to, START, LUNCH_FROM) + overlapMinutes(from, to, LUNCH_TO, END);
}

/** Số phút bị trừ công cho một lần trễ/về sớm: < 15 phút → 0, còn lại làm tròn lên nấc 30. */
export function penaltyMinutes(minutes: number): number {
  if (minutes < PENALTY_GRACE_MINUTES) return 0;
  return Math.ceil(minutes / PENALTY_STEP_MINUTES) * PENALTY_STEP_MINUTES;
}

/** Phút công bị trừ vì vào trễ (theo giờ làm, bỏ nghỉ trưa). */
export function latePenaltyMinutes(timeIn: string | null | undefined): number {
  const m = toMinutes(timeIn);
  return m == null ? 0 : penaltyMinutes(scheduledMinutesBetween(START, m));
}

/** Giờ công một ngày: 8 giờ trừ phần trễ/về sớm (đã làm tròn theo quy tắc trên). */
export function calculateDailyWorkHours(timeIn: string | null, timeOut: string | null): number {
  const inMinutes = toMinutes(timeIn);
  const outMinutes = toMinutes(timeOut);
  if (inMinutes == null || outMinutes == null || outMinutes <= inMinutes) return 0;
  const late = scheduledMinutesBetween(START, inMinutes);
  const early = scheduledMinutesBetween(outMinutes, END);
  return Math.max(0, DAILY_WORK_MINUTES - penaltyMinutes(late) - penaltyMinutes(early)) / 60;
}

/** "HH:MM" từ số phút trong ngày (bỏ số 0 đầu giờ: 7:10). */
export function formatMinutes(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Khung giờ nhắc chấm công, tính từ giờ ca: [từ, đến) theo phút trong ngày.
 * - Trước giờ vào 20 phút → giờ vào: chưa chấm vào.
 * - Sau giờ vào 15 phút → +90 phút: vẫn chưa chấm vào.
 * - Sau giờ ra 15 phút → +150 phút: đã vào, chưa chấm ra.
 */
export const REMINDER_WINDOWS = {
  in_before: { from: START - 20, to: START },
  in_late: { from: START + 15, to: START + 90 },
  out: { from: END + 15, to: END + 150 },
} as const;

/** Câu mô tả lịch nhắc cho nhân viên (đồng bộ với khung giờ ở trên). */
export function reminderSummary(): string {
  const w = REMINDER_WINDOWS;
  return `Nhắc lúc ${formatMinutes(w.in_before.from)}–${formatMinutes(w.in_before.to)} nếu chưa chấm vào, sau ${formatMinutes(w.in_late.from)} nếu vẫn chưa chấm, và sau ${formatMinutes(w.out.from)} nếu chưa chấm ra. Không nhắc Chủ nhật và ngày nghỉ phép đã duyệt.`;
}

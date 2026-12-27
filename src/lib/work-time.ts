// Quy tắc giờ làm DÙNG CHUNG cho Worker (tính công, dashboard, nhắc chấm công) và
// giao diện (màn chấm công, nhật ký, xếp ca). Mọi phép tính đều theo CA của lượt chấm:
// ca hành chính mặc định, ca do HR xếp, kể cả ca đêm qua 0h.

/** Giờ vào ca hành chính (ca mặc định khi chưa xếp ca). */
export const WORK_START = "07:30";
/** Giờ ra ca hành chính. */
export const WORK_END = "16:30";
/** Nghỉ trưa ca hành chính (không tính giờ làm). */
export const LUNCH_START = "12:00";
export const LUNCH_END = "13:00";
/** Số phút công chuẩn của ca hành chính. */
export const DAILY_WORK_MINUTES = 8 * 60;
/** Trễ/về sớm dưới mức này không trừ công. */
export const PENALTY_GRACE_MINUTES = 15;
/** Từ mức ân hạn trở lên: trừ theo nấc này (làm tròn lên). */
export const PENALTY_STEP_MINUTES = 30;

/** Một ca làm việc. Ca có giờ ra ≤ giờ vào là ca qua đêm (ra vào sáng hôm sau). */
export interface ShiftTimes {
  code: string;
  name: string;
  start: string; // "HH:MM"
  end: string; // "HH:MM"
  breakStart?: string | null;
  breakEnd?: string | null;
}

export const OFFICE_SHIFT: ShiftTimes = {
  code: "HC", name: "Hành chính", start: WORK_START, end: WORK_END, breakStart: LUNCH_START, breakEnd: LUNCH_END,
};

/** Ca đã "chụp" vào lượt chấm công (cột shift_* của checkins); lượt cũ chưa có ca → ca HC. */
export interface ShiftSnapshotRow {
  shift_code?: string | null; shift_name?: string | null; shift_start?: string | null; shift_end?: string | null;
  shift_break_start?: string | null; shift_break_end?: string | null;
}

export function snapshotShift(row: ShiftSnapshotRow | null | undefined): ShiftTimes {
  if (!row?.shift_start || !row.shift_end) return OFFICE_SHIFT;
  return { code: row.shift_code ?? "", name: row.shift_name ?? "", start: row.shift_start, end: row.shift_end, breakStart: row.shift_break_start ?? null, breakEnd: row.shift_break_end ?? null };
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

/** "H:MM" từ số phút (tính cả quá 24h: 1800 → 6:00). */
export function formatMinutes(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** Ca hợp lệ: giờ đúng định dạng, dài 1–16 giờ, giờ nghỉ (nếu có) nằm trong ca. */
export function shiftError(s: Pick<ShiftTimes, "start" | "end" | "breakStart" | "breakEnd">): string | null {
  const span = shiftSpan(s as ShiftTimes);
  if (!span) return "Giờ vào/ra ca không hợp lệ (định dạng HH:MM).";
  const length = span.end - span.start;
  if (length < 60 || length > 16 * 60) return "Ca phải dài từ 1 đến 16 giờ.";
  if ((s.breakStart && !s.breakEnd) || (!s.breakStart && s.breakEnd)) return "Nhập đủ giờ bắt đầu và kết thúc nghỉ giữa ca.";
  if (s.breakStart && span.breakFrom == null) return "Giờ nghỉ giữa ca không hợp lệ.";
  if (span.breakFrom != null && (span.breakFrom < span.start || span.breakTo! > span.end || span.breakTo! <= span.breakFrom)) {
    return "Giờ nghỉ phải nằm trong ca.";
  }
  if (workMinutes(s as ShiftTimes) < 60) return "Ca phải có ít nhất 1 giờ làm.";
  return null;
}

export function isOvernight(shift: ShiftTimes): boolean {
  const s = toMinutes(shift.start), e = toMinutes(shift.end);
  return s != null && e != null && e <= s;
}

/** Mốc ca trên trục phút tính từ 0h NGÀY BẮT ĐẦU ca (ca đêm: giờ ra > 1440). */
export function shiftSpan(shift: ShiftTimes): { start: number; end: number; breakFrom: number | null; breakTo: number | null } | null {
  const start = toMinutes(shift.start);
  let end = toMinutes(shift.end);
  if (start == null || end == null) return null;
  if (end <= start) end += 1440;
  let breakFrom = toMinutes(shift.breakStart ?? null);
  let breakTo = toMinutes(shift.breakEnd ?? null);
  if (breakFrom != null && breakTo != null) {
    if (breakFrom < start) breakFrom += 1440;
    if (breakTo <= breakFrom) breakTo += 1440;
  } else { breakFrom = null; breakTo = null; }
  return { start, end, breakFrom, breakTo };
}

/** Số phút làm chuẩn của ca (trừ giờ nghỉ). */
export function workMinutes(shift: ShiftTimes): number {
  const span = shiftSpan(shift);
  if (!span) return 0;
  const brk = span.breakFrom != null ? span.breakTo! - span.breakFrom : 0;
  return span.end - span.start - brk;
}

/**
 * Đặt giờ đồng hồ lên trục của ca. Ca đêm: giờ sáng sớm (trước giờ vào hơn 6 tiếng)
 * thuộc ngày hôm sau. `after`: mốc phải đứng sau (giờ ra luôn sau giờ vào).
 */
export function onShiftTimeline(time: string | null | undefined, shift: ShiftTimes, after?: number): number | null {
  const t = toMinutes(time);
  const span = shiftSpan(shift);
  if (t == null || !span) return null;
  let v = t;
  if (span.end > 1440 && v < span.start - 360) v += 1440;
  if (after != null && v <= after) v += 1440;
  return v;
}

function overlap(from: number, to: number, a: number, b: number): number {
  return Math.max(0, Math.min(to, b) - Math.max(from, a));
}

/** Số phút trong giờ làm của ca (bỏ giờ nghỉ) nằm giữa hai mốc trên trục ca. */
function scheduledBetween(from: number, to: number, shift: ShiftTimes): number {
  const span = shiftSpan(shift);
  if (!span || to <= from) return 0;
  const total = overlap(from, to, span.start, span.end);
  const brk = span.breakFrom != null ? overlap(from, to, span.breakFrom, span.breakTo!) : 0;
  return Math.max(0, total - brk);
}

/** Số phút bị trừ công cho một lần trễ/về sớm: < 15 phút → 0, còn lại làm tròn lên nấc 30. */
export function penaltyMinutes(minutes: number): number {
  if (minutes < PENALTY_GRACE_MINUTES) return 0;
  return Math.ceil(minutes / PENALTY_STEP_MINUTES) * PENALTY_STEP_MINUTES;
}

/** Số phút vào trễ so với giờ vào ca (theo đồng hồ, không trừ giờ nghỉ). Giờ không đọc được → 0. */
export function lateMinutes(timeIn: string | null | undefined, shiftOrStart: ShiftTimes | string = OFFICE_SHIFT): number {
  const shift = typeof shiftOrStart === "string" ? { ...OFFICE_SHIFT, start: shiftOrStart } : shiftOrStart;
  const span = shiftSpan(shift);
  const t = onShiftTimeline(timeIn, shift);
  if (!span || t == null) return 0;
  return Math.max(0, t - span.start);
}

/** Phút công bị trừ vì vào trễ (theo giờ làm của ca, bỏ giờ nghỉ). */
export function latePenaltyMinutes(timeIn: string | null | undefined, shift: ShiftTimes = OFFICE_SHIFT): number {
  const span = shiftSpan(shift);
  const t = onShiftTimeline(timeIn, shift);
  return span && t != null ? penaltyMinutes(scheduledBetween(span.start, t, shift)) : 0;
}

/** Tỷ lệ công của một lượt (1 = đủ ca): giờ làm chuẩn trừ phần trễ/về sớm đã làm tròn. */
export function workDayFraction(timeIn: string | null, timeOut: string | null, shift: ShiftTimes = OFFICE_SHIFT): number {
  const span = shiftSpan(shift);
  const total = workMinutes(shift);
  const inAt = onShiftTimeline(timeIn, shift);
  const outAt = inAt == null ? null : onShiftTimeline(timeOut, shift, inAt);
  if (!span || !total || inAt == null || outAt == null || outAt - inAt > 20 * 60) return 0;
  const late = scheduledBetween(span.start, inAt, shift);
  const early = scheduledBetween(outAt, span.end, shift);
  return Math.max(0, total - penaltyMinutes(late) - penaltyMinutes(early)) / total;
}

/** Giờ công một ngày ca hành chính (8 giờ trừ phần trễ/về sớm). Giữ cho các báo cáo cũ. */
export function calculateDailyWorkHours(timeIn: string | null, timeOut: string | null, shift: ShiftTimes = OFFICE_SHIFT): number {
  return (workDayFraction(timeIn, timeOut, shift) * workMinutes(shift)) / 60;
}

/** Nhãn ca: "Ca 2 · 14:00–22:00" (ca đêm thêm "(hôm sau)"). */
export function shiftLabel(shift: ShiftTimes): string {
  return `${shift.name} · ${shift.start}–${shift.end}${isOvernight(shift) ? " (hôm sau)" : ""}`;
}

export type ReminderKind = "in_before" | "in_late" | "out";

/**
 * Khung giờ nhắc chấm công của một ca, trên trục phút tính từ 0h ngày bắt đầu ca:
 * - 20 phút trước giờ vào → giờ vào: chưa chấm vào.
 * - Giờ vào +15 → +90 phút: vẫn chưa chấm vào.
 * - Giờ ra +15 → +150 phút: đã vào, chưa chấm ra.
 */
export function reminderWindows(shift: ShiftTimes = OFFICE_SHIFT): Record<ReminderKind, { from: number; to: number }> {
  const span = shiftSpan(shift) ?? shiftSpan(OFFICE_SHIFT)!;
  return {
    in_before: { from: span.start - 20, to: span.start },
    in_late: { from: span.start + 15, to: span.start + 90 },
    out: { from: span.end + 15, to: span.end + 150 },
  };
}

/** Khung giờ nhắc của ca hành chính (giữ tương thích). */
export const REMINDER_WINDOWS = reminderWindows(OFFICE_SHIFT);

/** Câu mô tả lịch nhắc cho nhân viên. */
export function reminderSummary(): string {
  return "Nhắc theo ca của bạn: 20 phút trước giờ vào nếu chưa chấm vào, 15 phút sau giờ vào nếu vẫn chưa chấm, và 15 phút sau giờ ra nếu chưa chấm ra. Không nhắc ngày nghỉ (Chủ nhật khi chưa xếp ca, ngày nghỉ trong lịch ca, ngày nghỉ phép đã duyệt).";
}

import { describe, expect, it } from "vitest";
import { pickShift, pickWorkDate, snapshotShift, type Shift } from "./shifts";
import { lateMinutes, latePenaltyMinutes, shiftError, workDayFraction, workMinutes, calculateDailyWorkHours } from "../../../src/lib/work-time";

const HC: Shift = { id: 1, code: "HC", name: "Hành chính", start: "07:30", end: "16:30", breakStart: "12:00", breakEnd: "13:00" };
const C2: Shift = { id: 2, code: "C2", name: "Ca 2", start: "14:00", end: "22:00" };
const C3: Shift = { id: 3, code: "C3", name: "Ca 3", start: "22:00", end: "06:00", breakStart: "02:00", breakEnd: "02:30" };
const shifts = new Map<number, Shift>([[1, HC], [2, C2], [3, C3], [-1, HC]]);

describe("which shift applies on a day", () => {
  it("roster beats default, default beats office shift", () => {
    expect(pickShift("2026-12-23", { shift_id: 3, off: 0 }, 2, shifts)).toEqual({ shift: C3, source: "roster" });
    expect(pickShift("2026-12-23", undefined, 2, shifts)).toEqual({ shift: C2, source: "default" });
    expect(pickShift("2026-12-23", undefined, null, shifts)).toEqual({ shift: HC, source: "office" });
  });
  it("Sunday is off unless rostered; a rostered day off is off", () => {
    expect(pickShift("2026-12-27", undefined, 2, shifts).shift).toBeNull();
    expect(pickShift("2026-12-27", { shift_id: 2, off: 0 }, null, shifts).shift).toEqual(C2);
    expect(pickShift("2026-12-23", { shift_id: null, off: 1 }, 2, shifts)).toEqual({ shift: null, source: "roster_off" });
  });
});

describe("work time per shift", () => {
  it("keeps the office-shift results unchanged", () => {
    expect(calculateDailyWorkHours("07:30", "16:30")).toBe(8);
    expect(calculateDailyWorkHours("07:50", "16:30")).toBe(7.5);
    expect(lateMinutes("07:42")).toBe(12);
  });
  it("counts an 8-hour afternoon shift without a break", () => {
    expect(workMinutes(C2)).toBe(480);
    expect(workDayFraction("14:00", "22:00", C2)).toBe(1);
    expect(lateMinutes("14:20", C2)).toBe(20);
    expect(latePenaltyMinutes("14:20", C2)).toBe(30);
    expect(workDayFraction("14:20", "22:00", C2)).toBe(450 / 480);
  });
  it("handles a night shift that ends the next morning", () => {
    expect(workMinutes(C3)).toBe(450);
    expect(workDayFraction("21:55", "06:05", C3)).toBe(1);
    expect(workDayFraction("22:40", "06:00", C3)).toBe((450 - 60) / 450);
    expect(workDayFraction("22:00", "05:00", C3)).toBe((450 - 60) / 450);
    expect(lateMinutes("21:50", C3)).toBe(0);
    expect(lateMinutes("00:10", C3)).toBe(130);
  });
  it("rejects bad shifts", () => {
    expect(shiftError({ start: "7:30", end: "16:30" })).toBeNull();
    expect(shiftError({ start: "25:00", end: "16:30" })).not.toBeNull();
    expect(shiftError({ start: "08:00", end: "08:30" })).not.toBeNull();
    expect(shiftError({ start: "07:30", end: "16:30", breakStart: "17:00", breakEnd: "18:00" })).not.toBeNull();
    expect(shiftError({ start: "22:00", end: "06:00", breakStart: "02:00", breakEnd: "02:30" })).toBeNull();
  });
  it("uses the shift saved on the check-in, else the office shift", () => {
    expect(snapshotShift({ shift_start: "14:00", shift_end: "22:00", shift_code: "C2", shift_name: "Ca 2" })).toMatchObject({ start: "14:00", end: "22:00" });
    expect(snapshotShift({}).start).toBe("07:30");
  });
});

describe("which day a check-in belongs to", () => {
  const today = "2026-12-23";
  it("closes last night's open night shift in the morning", () => {
    const yRow = { time_in: "21:58", time_out: null, shift_start: "22:00", shift_end: "06:00" };
    expect(pickWorkDate({ today, nowMinutes: 6 * 60 + 5, todayRow: null, yesterdayRow: yRow, yesterdayShift: C3 })).toBe("yesterday");
    // Quá 6 giờ sau giờ ra: coi như quên chấm ra, lượt mới thuộc hôm nay.
    expect(pickWorkDate({ today, nowMinutes: 13 * 60, todayRow: null, yesterdayRow: yRow, yesterdayShift: C3 })).toBe("today");
  });
  it("a late check-in after midnight still counts for last night's shift", () => {
    expect(pickWorkDate({ today, nowMinutes: 30, todayRow: null, yesterdayRow: null, yesterdayShift: C3 })).toBe("yesterday");
    expect(pickWorkDate({ today, nowMinutes: 7 * 60, todayRow: null, yesterdayRow: null, yesterdayShift: C3 })).toBe("today");
  });
  it("day shifts always use today", () => {
    expect(pickWorkDate({ today, nowMinutes: 7 * 60, todayRow: null, yesterdayRow: { time_in: "07:30", time_out: null }, yesterdayShift: HC })).toBe("today");
  });
});

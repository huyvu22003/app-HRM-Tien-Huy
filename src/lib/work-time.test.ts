import { describe, expect, it } from "vitest";
import { REMINDER_WINDOWS, reminderWindows, calculateDailyWorkHours, latePenaltyMinutes, lateMinutes, penaltyMinutes, reminderSummary, toMinutes } from "./work-time";
import { FACE_LIVE_THRESHOLD, FACE_MATCH_THRESHOLD, FACE_REAL_THRESHOLD, faceCaptureError, faceMatchError } from "./checkin-rules";

describe("shared work-time rules", () => {
  it("parses clock times", () => {
    expect(toMinutes("07:30")).toBe(450);
    expect(toMinutes("16:30:59")).toBe(990);
    expect(toMinutes("25:00")).toBeNull();
    expect(toMinutes(null)).toBeNull();
  });
  it("counts late minutes and only deducts from 15 minutes, in 30-minute steps", () => {
    expect(lateMinutes("07:40:00")).toBe(10);
    expect(latePenaltyMinutes("07:40:00")).toBe(0);
    expect(latePenaltyMinutes("07:45:00")).toBe(30);
    expect(latePenaltyMinutes("08:01:00")).toBe(60);
    expect(latePenaltyMinutes("07:20:00")).toBe(0);
    expect(penaltyMinutes(14)).toBe(0);
  });
  it("matches the attendance hours used for pay", () => {
    expect(calculateDailyWorkHours("07:45:00", "16:30:00")).toBe(7.5);
    expect(calculateDailyWorkHours("12:30:00", "16:30:00")).toBe(3.5);
  });
  it("derives reminder windows from the shift and describes them", () => {
    expect(REMINDER_WINDOWS.in_before).toEqual({ from: 430, to: 450 });
    expect(REMINDER_WINDOWS.out.from).toBe(1005);
    expect(reminderWindows({ code: "C3", name: "Ca 3", start: "22:00", end: "06:00" }).out).toEqual({ from: 1800 + 15, to: 1800 + 150 });
    expect(reminderSummary()).toContain("theo ca của bạn");
    expect(reminderSummary()).toContain("ngày nghỉ");
  });
});

describe("shared face thresholds", () => {
  it("keeps the agreed thresholds", () => {
    expect(FACE_MATCH_THRESHOLD).toBe(0.5);
    expect(FACE_REAL_THRESHOLD).toBe(0.6);
    expect(FACE_LIVE_THRESHOLD).toBe(0.6);
  });
  it("requires a score at or above the match threshold", () => {
    expect(faceMatchError(undefined)).toMatch(/chưa đối chiếu/);
    expect(faceMatchError(0.4999)).toMatch(/không khớp/);
    expect(faceMatchError(0.5)).toBeNull();
    expect(faceCaptureError(0.8, false, true)).toMatch(/trọn khuôn mặt/);
    expect(faceCaptureError(0.5, true, true)).toBeNull();
    expect(faceCaptureError(0.54, true, true)).toBeNull();
    expect(faceCaptureError(0.99, true, false)).toMatch(/khẩu trang/);
    expect(faceCaptureError(0.99, true, undefined)).toMatch(/tải lại trang/);
  });
});

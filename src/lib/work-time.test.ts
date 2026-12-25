import { describe, expect, it } from "vitest";
import { REMINDER_WINDOWS, calculateDailyWorkHours, latePenaltyMinutes, lateMinutes, penaltyMinutes, reminderSummary, toMinutes } from "./work-time";
import { FACE_MATCH_THRESHOLD, FACE_REAL_THRESHOLD, faceMatchError } from "./checkin-rules";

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
    expect(reminderSummary()).toContain("7:10–7:30");
    expect(reminderSummary()).toContain("16:45");
  });
});

describe("shared face thresholds", () => {
  it("keeps the agreed thresholds", () => {
    expect(FACE_MATCH_THRESHOLD).toBe(0.55);
    expect(FACE_REAL_THRESHOLD).toBe(0.6);
  });
  it("requires a score at or above the match threshold", () => {
    expect(faceMatchError(undefined)).toMatch(/chưa đối chiếu/);
    expect(faceMatchError(0.54)).toMatch(/không khớp/);
    expect(faceMatchError(0.55)).toBeNull();
  });
});

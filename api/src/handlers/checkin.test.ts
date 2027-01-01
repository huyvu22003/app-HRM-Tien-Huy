import { describe, expect, it } from "vitest";
import { checkinFlag, deviceLabel, parseFaceScore, requireFaceCapture, validDeviceId } from "./checkin-validation";

describe("photo check-in validation", () => {
  it("accepts missing face scores (device could not compute) but rejects impossible ones", () => {
    expect(parseFaceScore(undefined)).toBeNull();
    expect(parseFaceScore(null)).toBeNull();
    expect(parseFaceScore(0.72)).toBe(0.72);
    for (const bad of [NaN, Infinity, -0.1, 1.01, "0.8"]) expect(parseFaceScore(bad)).toBe("invalid");
  });

  it("flags by the agreed 0.50 threshold and marks unscored photos for review", () => {
    expect(checkinFlag("k", 0.8)).toBe("match");
    expect(checkinFlag("k", 0.5)).toBe("match");
    expect(checkinFlag("k", 0.4999)).toBe("mismatch");
    expect(checkinFlag("k", null)).toBe("unchecked");
    expect(checkinFlag(null, 0.9)).toBeNull();
  });

  it("flags a matching face with a low anti-spoof score as suspect", () => {
    expect(checkinFlag("k", 0.8, 0.3)).toBe("suspect");
    expect(checkinFlag("k", 0.8, 0.6)).toBe("match");
    expect(checkinFlag("k", 0.54, 0.9, 0.2)).toBe("suspect");
    expect(checkinFlag("k", 0.4, 0.3)).toBe("mismatch");
  });

  it("requires a profile-photo match before a check-in is recorded", () => {
    expect(requireFaceCapture(null, true, true)).toMatch(/chưa đối chiếu/);
    expect(requireFaceCapture(0.4999, true, true)).toMatch(/không khớp/);
    expect(requireFaceCapture(0.5, true, true)).toBeNull();
    expect(requireFaceCapture(0.9, false, true)).toMatch(/trọn khuôn mặt/);
    expect(requireFaceCapture(0.54, true, true)).toBeNull();
    expect(requireFaceCapture(0.79, undefined, true)).toMatch(/bản cũ/);
    expect(requireFaceCapture(0.79, true, true)).toBeNull();
    expect(requireFaceCapture(0.99, true, false)).toMatch(/khẩu trang/);
    expect(requireFaceCapture(0.99, true, undefined)).toMatch(/tải lại trang/);
  });

  it("accepts only app-generated device ids", () => {
    expect(validDeviceId("0f8c2a7e-6d1b-4c33-9a10-5b7e2d9f1c44")).toBe(true);
    for (const bad of [undefined, "", "short", "x".repeat(65), "abc def ghi jkl mno", 42]) expect(validDeviceId(bad)).toBe(false);
  });

  it("keeps a short, clean device label", () => {
    expect(deviceLabel("iPhone · Safari <script>")).toBe("iPhone  Safari script");
    expect(deviceLabel("x".repeat(200))?.length).toBe(80);
    expect(deviceLabel(5)).toBeNull();
  });
});

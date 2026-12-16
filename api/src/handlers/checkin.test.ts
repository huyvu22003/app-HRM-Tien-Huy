import { describe, expect, it } from "vitest";
import { checkinFlag, deviceLabel, parseFaceScore, validDeviceId } from "./checkin-validation";

describe("photo check-in validation", () => {
  it("accepts missing face scores (device could not compute) but rejects impossible ones", () => {
    expect(parseFaceScore(undefined)).toBeNull();
    expect(parseFaceScore(null)).toBeNull();
    expect(parseFaceScore(0.72)).toBe(0.72);
    for (const bad of [NaN, Infinity, -0.1, 1.01, "0.8"]) expect(parseFaceScore(bad)).toBe("invalid");
  });

  it("flags by the unchanged 0.55 threshold and marks unscored photos for review", () => {
    expect(checkinFlag("k", 0.8)).toBe("match");
    expect(checkinFlag("k", 0.55)).toBe("match");
    expect(checkinFlag("k", 0.42)).toBe("mismatch");
    expect(checkinFlag("k", null)).toBe("unchecked");
    expect(checkinFlag(null, 0.9)).toBeNull();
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

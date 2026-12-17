import { describe, expect, it } from "vitest";
import { distanceMeters, getCheckinLocationPolicy, validateCheckinLocation } from "./checkin-location";
import type { Env } from "../middleware/auth";

const policy = {
  latitude: 10.7,
  longitude: 106.6,
  radiusMeters: 100,
  maxAccuracyMeters: 50,
  name: "Xưởng A",
};

describe("check-in geofence", () => {
  it("accepts a precise position inside the workplace radius", () => {
    expect(validateCheckinLocation(policy, 10.7003, 106.6002, 8).ok).toBe(true);
  });

  it("rejects a position outside the workplace radius", () => {
    const result = validateCheckinLocation(policy, 10.71, 106.61, 5);
    expect(result.ok).toBe(false);
    expect(result.distanceMeters).toBeGreaterThan(100);
  });

  it("rejects a low-quality GPS fix even at the workplace center", () => {
    expect(validateCheckinLocation(policy, 10.7, 106.6, 80).ok).toBe(false);
  });

  it("loads complete configuration and refuses incomplete configuration", () => {
    const complete = {
      CHECKIN_SITE_LAT: "10.7",
      CHECKIN_SITE_LNG: "106.6",
      CHECKIN_RADIUS_METERS: "100",
      CHECKIN_MAX_ACCURACY_METERS: "50",
      CHECKIN_SITE_NAME: "Xưởng A",
    } as Env;
    expect(getCheckinLocationPolicy(complete)).toMatchObject(policy);
    expect(getCheckinLocationPolicy({ ...complete, CHECKIN_SITE_LAT: undefined })).toBeNull();
  });

  it("calculates realistic meter distances", () => {
    const distance = distanceMeters(10.7, 106.6, 10.701, 106.6);
    expect(distance).toBeGreaterThan(110);
    expect(distance).toBeLessThan(112);
  });
});

import type { Env } from "../middleware/auth";

export interface CheckinLocationPolicy {
  latitude: number;
  longitude: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  name: string;
}

function finite(value: string | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getCheckinLocationPolicy(env: Env): CheckinLocationPolicy | null {
  const latitude = finite(env.CHECKIN_SITE_LAT);
  const longitude = finite(env.CHECKIN_SITE_LNG);
  const radiusMeters = finite(env.CHECKIN_RADIUS_METERS);
  const maxAccuracyMeters = finite(env.CHECKIN_MAX_ACCURACY_METERS);
  if (latitude == null || longitude == null || radiusMeters == null || maxAccuracyMeters == null) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || radiusMeters <= 0 || maxAccuracyMeters <= 0) return null;
  return {
    latitude,
    longitude,
    radiusMeters,
    maxAccuracyMeters,
    name: env.CHECKIN_SITE_NAME?.trim() || "Xưởng Cơ khí Tiến Huy — Xưởng A",
  };
}

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadius = 6_371_000;
  const dLat = radians(lat2 - lat1);
  const dLng = radians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLng / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateCheckinLocation(
  policy: CheckinLocationPolicy,
  latitude: number,
  longitude: number,
  accuracy: number,
): { ok: true; distanceMeters: number } | { ok: false; message: string; distanceMeters: number } {
  const distance = distanceMeters(latitude, longitude, policy.latitude, policy.longitude);
  if (accuracy > policy.maxAccuracyMeters) {
    return {
      ok: false,
      distanceMeters: distance,
      message: `GPS sai số ${Math.round(accuracy)}m, vượt mức cho phép ${Math.round(policy.maxAccuracyMeters)}m. Hãy bật vị trí chính xác và thử lại ngoài trời.`,
    };
  }
  if (distance > policy.radiusMeters) {
    return {
      ok: false,
      distanceMeters: distance,
      message: `Bạn đang cách vị trí chấm công khoảng ${Math.round(distance)}m. Chỉ được chấm công trong phạm vi ${Math.round(policy.radiusMeters)}m của công ty.`,
    };
  }
  return { ok: true, distanceMeters: distance };
}

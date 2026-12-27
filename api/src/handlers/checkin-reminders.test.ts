import { describe, expect, it, vi, afterEach } from "vitest";
import { dueKind, pickDueReminders, reminderMessage, runCheckinReminders, vietnamNow } from "./checkin-reminders";
import { validSubscription } from "./push";
import type { Shift } from "./shifts";

// Giờ Việt Nam = UTC+7.
const vn = (iso: string) => new Date(`${iso}+07:00`);
const HC: Shift = { id: 1, code: "HC", name: "Hành chính", start: "07:30", end: "16:30", breakStart: "12:00", breakEnd: "13:00" };
const NIGHT: Shift = { id: 3, code: "C3", name: "Ca 3", start: "22:00", end: "06:00" };
const MIDNIGHT: Shift = { id: 4, code: "C0", name: "Ca 0h", start: "00:00", end: "08:00" };
const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe("reminder schedule per shift (Vietnam time)", () => {
  it("converts to Vietnam date and minutes", () => {
    expect(vietnamNow(vn("2026-12-23T00:05:00"))).toEqual({ date: "2026-12-23", minutes: 5, weekday: 3 });
  });
  it("picks the right reminder for each window of the office shift", () => {
    expect(dueKind(HC, m("07:15"))).toBe("in_before");
    expect(dueKind(HC, m("07:35"))).toBeNull();
    expect(dueKind(HC, m("07:50"))).toBe("in_late");
    expect(dueKind(HC, m("12:00"))).toBeNull();
    expect(dueKind(HC, m("16:50"))).toBe("out");
    expect(dueKind(HC, m("19:00"))).toBeNull();
  });
  it("puts the night shift's check-out reminder on the next morning", () => {
    expect(dueKind(NIGHT, m("21:45"))).toBe("in_before");
    expect(dueKind(NIGHT, 1440 + m("06:20"))).toBe("out");
    expect(reminderMessage("out", NIGHT).body).toContain("6:00 (Ca 3)");
    expect(reminderMessage("in_before", HC).title).toBe("Sắp vào ca 7:30");
  });

  const base = {
    today: "2026-12-23",
    candidates: [{ user_id: 7, employee_id: 70 }],
    checkin: () => undefined,
    onLeave: () => false,
    alreadySent: () => false,
  };
  it("reminds by each person's own shift and skips days off", () => {
    expect(pickDueReminders({ ...base, minutes: m("07:15"), shiftOf: () => HC })).toEqual([{ userId: 7, date: "2026-12-23", kind: "in_before", shift: HC }]);
    expect(pickDueReminders({ ...base, minutes: m("07:15"), shiftOf: () => null })).toEqual([]);
    expect(pickDueReminders({ ...base, minutes: m("07:15"), shiftOf: () => HC, onLeave: () => true })).toEqual([]);
    expect(pickDueReminders({ ...base, minutes: m("07:15"), shiftOf: () => HC, alreadySent: () => true })).toEqual([]);
    expect(pickDueReminders({ ...base, minutes: m("07:15"), shiftOf: () => HC, checkin: () => ({ time_in: "07:10", time_out: null }) })).toEqual([]);
  });
  it("reminds a night-shift check-out on yesterday's shift and a 0h shift the evening before", () => {
    const night = pickDueReminders({
      ...base, minutes: m("06:20"),
      shiftOf: (_e, d) => (d === "2026-12-22" ? NIGHT : null),
      checkin: (_e, d) => (d === "2026-12-22" ? { time_in: "21:58", time_out: null } : undefined),
    });
    expect(night).toEqual([{ userId: 7, date: "2026-12-22", kind: "out", shift: NIGHT }]);
    const early = pickDueReminders({ ...base, minutes: m("23:45"), shiftOf: (_e, d) => (d === "2026-12-24" ? MIDNIGHT : null) });
    expect(early).toEqual([{ userId: 7, date: "2026-12-24", kind: "in_before", shift: MIDNIGHT }]);
  });
});

describe("runCheckinReminders", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("does nothing when push is not configured or nobody has reminders on", async () => {
    const prepare = vi.fn(() => ({ all: async () => ({ results: [] }) }));
    const batch = vi.fn();
    expect(await runCheckinReminders({ DB: { prepare, batch } } as never, vn("2026-12-23T07:15:00"))).toBe(0);
    expect(prepare).not.toHaveBeenCalled();
    expect(await runCheckinReminders({ DB: { prepare, batch }, VAPID_PRIVATE_JWK: "{}" } as never, vn("2026-12-23T07:15:00"))).toBe(0);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(batch).not.toHaveBeenCalled();
  });

  it("logs each person before sending, then pushes to their phones and drops expired ones", async () => {
    const jwk = await crypto.subtle.exportKey("jwk", ((await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair).privateKey);
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const p256dh = btoa(String.fromCharCode(...new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const subs = [
      { id: 1, endpoint: "https://fcm.googleapis.com/fcm/send/a", p256dh, auth: "AAAAAAAAAAAAAAAAAAAAAA" },
      { id: 2, endpoint: "https://web.push.apple.com/b", p256dh, auth: "AAAAAAAAAAAAAAAAAAAAAA" },
    ];
    const order: string[] = [];
    const batches: string[][] = [];
    const db = {
      prepare(sql: string) {
        return {
          sql,
          bind: (...args: unknown[]) => ({
            sql, args,
            all: async () => {
              if (sql.includes("FROM push_subscriptions")) return { results: subs };
              if (sql.includes("FROM checkins")) return { results: [{ employee_id: 70, date: "2026-12-23", time_in: "07:28", time_out: null }] };
              if (sql.includes("FROM shifts")) return { results: [{ id: 1, code: "HC", name: "Hành chính", start_time: "07:30", end_time: "16:30", break_start: "12:00", break_end: "13:00", active: 1 }] };
              if (sql.includes("FROM employees")) return { results: [{ id: 70, default_shift_id: null }] };
              return { results: [] };
            },
          }),
          all: async () => {
            if (sql.includes("FROM users u")) { order.push("select"); return { results: [{ user_id: 7, employee_id: 70 }] }; }
            if (sql.includes("FROM shifts")) return { results: [{ id: 1, code: "HC", name: "Hành chính", start_time: "07:30", end_time: "16:30", break_start: "12:00", break_end: "13:00", active: 1 }] };
            if (sql.includes("FROM employees")) return { results: [{ id: 70, default_shift_id: null }] };
            return { results: [] };
          },
        };
      },
      batch: async (stmts: { sql: string }[]) => {
        const isLog = stmts[0].sql.includes("push_reminder_log");
        order.push(isLog ? "log" : "cleanup");
        batches.push(stmts.map((s) => s.sql));
        return stmts.map(() => ({ meta: { changes: 1 } }));
      },
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => { void init; order.push("send"); return new Response(null, { status: url.includes("apple") ? 410 : 201 }); });
    vi.stubGlobal("fetch", fetchMock);
    const sent = await runCheckinReminders({ DB: db, VAPID_PRIVATE_JWK: JSON.stringify(jwk) } as never, vn("2026-12-23T16:50:00"));
    expect(sent).toBe(1);
    expect(order.slice(0, 3)).toEqual(["select", "log", "send"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const init = fetchMock.mock.calls[0][1] as unknown as { headers: Record<string, string> };
    expect(init.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(init.headers.Authorization).toMatch(/^vapid t=.+, k=.+/);
    expect(batches.at(-1)!.some((q) => q.startsWith("DELETE FROM push_subscriptions"))).toBe(true);
  });
});

describe("push subscription validation", () => {
  const keys = { p256dh: "B" + "A".repeat(86), auth: "AAAAAAAAAAAAAAAAAAAAAA" };
  it("accepts browser push services only", () => {
    expect(validSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys })).not.toBeNull();
    expect(validSubscription({ endpoint: "https://web.push.apple.com/x", keys })).not.toBeNull();
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://evil.example.com/x", "https://googleapis.com.evil.io/x", "nope"]) {
      expect(validSubscription({ endpoint, keys })).toBeNull();
    }
  });
  it("rejects malformed keys", () => {
    expect(validSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "AAAA", auth: keys.auth } })).toBeNull();
    expect(validSubscription({ endpoint: "https://fcm.googleapis.com/x" })).toBeNull();
    expect(validSubscription(null)).toBeNull();
  });
});

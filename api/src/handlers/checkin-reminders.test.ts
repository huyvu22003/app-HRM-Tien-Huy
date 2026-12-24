import { describe, expect, it, vi, afterEach } from "vitest";
import { dueReminder, runCheckinReminders, targetSql, vietnamNow } from "./checkin-reminders";
import { validSubscription } from "./push";

// Giờ Việt Nam = UTC+7.
const vn = (iso: string) => new Date(`${iso}+07:00`);

describe("reminder schedule (Vietnam time, office shift 07:30-16:30)", () => {
  it("converts to Vietnam date and minutes", () => {
    expect(vietnamNow(vn("2026-12-23T00:05:00"))).toEqual({ date: "2026-12-23", minutes: 5, weekday: 3 });
  });
  it("picks the right reminder for each window", () => {
    expect(dueReminder(vn("2026-12-23T07:15:00"))?.window.kind).toBe("in_before");
    expect(dueReminder(vn("2026-12-23T07:35:00"))).toBeNull();
    expect(dueReminder(vn("2026-12-23T07:50:00"))?.window.kind).toBe("in_late");
    expect(dueReminder(vn("2026-12-23T12:00:00"))).toBeNull();
    expect(dueReminder(vn("2026-12-23T16:50:00"))?.window.kind).toBe("out");
    expect(dueReminder(vn("2026-12-23T19:00:00"))).toBeNull();
  });
  it("works Saturdays but never reminds on Sunday", () => {
    expect(dueReminder(vn("2026-12-26T07:15:00"))?.window.kind).toBe("in_before");
    expect(dueReminder(vn("2026-12-27T07:15:00"))).toBeNull();
  });
  it("targets only active, subscribed staff not on approved leave and not yet reminded", () => {
    const inSql = targetSql("in_late");
    for (const part of ["u.active = 1", "Đang làm việc", "push_subscriptions", "push_reminder_log", "lr.status = 'approved'", "NOT EXISTS (SELECT 1 FROM checkins"]) expect(inSql).toContain(part);
    expect(targetSql("out")).toContain("c.time_out IS NULL");
  });
});

describe("runCheckinReminders", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("does nothing when push is not configured or nothing is due", async () => {
    const prepare = vi.fn();
    expect(await runCheckinReminders({ DB: { prepare } } as never, vn("2026-12-23T07:15:00"))).toBe(0);
    expect(await runCheckinReminders({ DB: { prepare }, VAPID_PRIVATE_JWK: "{}" } as never, vn("2026-12-23T12:00:00"))).toBe(0);
    expect(prepare).not.toHaveBeenCalled();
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
              if (sql.includes("FROM users u")) { order.push("select"); return { results: [{ id: 7 }] }; }
              return { results: subs };
            },
          }),
        };
      },
      batch: async (stmts: { sql: string }[]) => { order.push(stmts[0].sql.includes("push_reminder_log") ? "log" : "cleanup"); batches.push(stmts.map((s) => s.sql)); return []; },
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

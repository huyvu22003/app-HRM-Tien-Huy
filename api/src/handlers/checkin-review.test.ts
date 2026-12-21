import { describe, expect, it } from "vitest";
import { reviewCheckin } from "./checkin";

function fixture(remainingDays: number[]) {
  const sql: string[] = [];
  const db = {
    prepare(q: string) {
      sql.push(q);
      return {
        bind: () => ({
          run: async () => ({ meta: { changes: 1 } }),
          first: async () => ({ employee_id: 18, date: "2026-12-05" }),
          all: async () => ({ results: remainingDays.map((d) => ({
            employee_id: 18,
            date: `2026-12-${String(d).padStart(2, "0")}`,
            time_in: "07:30:00",
            time_out: "16:30:00",
          })) }),
        }),
      };
    },
  };
  return { env: { DB: db } as never, sql };
}

const req = (body: unknown) => new Request("https://x/api/checkins/7/review", { method: "PUT", body: JSON.stringify(body) });

describe("HR review of a selfie check-in", () => {
  it("re-syncs monthly attendance so a rejected check-in no longer counts", async () => {
    const f = fixture([3]);
    expect((await reviewCheckin(req({ status: "rejected", note: "Người khác chụp" }), f.env, 7, 1)).status).toBe(200);
    const count = f.sql.find((q) => q.includes("SELECT employee_id, date, time_in, time_out"));
    expect(count).toContain("'rejected'");
    expect(f.sql.some((q) => q.includes("INSERT INTO attendance"))).toBe(true);
  });

  it("drops selfie days to 0 when every check-in of the month was rejected", async () => {
    const f = fixture([]);
    expect((await reviewCheckin(req({ status: "rejected", note: "Không đúng người" }), f.env, 7, 1)).status).toBe(200);
    const zero = f.sql.find((q) => q.includes("SET actual_days = 0"));
    expect(zero).toContain("source = 'checkin'");
    expect(zero).toContain("locked = 0");
  });
});

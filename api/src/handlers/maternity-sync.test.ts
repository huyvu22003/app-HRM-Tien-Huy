import { describe, expect, it } from "vitest";
import type { Env } from "../middleware/auth";
import { isTsKind, nextCheckupSeqs, syncCheckupLeaves, validateMaternityLeave } from "./maternity-sync";

describe("validateMaternityLeave", () => {
  it("bỏ qua đơn không phải thai sản", () => {
    expect(validateMaternityLeave({ typeCode: "PN", days: 3 })).toBeNull();
  });

  it("đơn thai sản bắt buộc chọn lý do", () => {
    expect(validateMaternityLeave({ typeCode: "TS", days: 1 })).toMatch(/chọn lý do/);
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "other", days: 1 })).toMatch(/chọn lý do/);
  });

  it("khám thai định kỳ chỉ 1 hoặc 2 ngày", () => {
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "checkup", days: 1 })).toBeNull();
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "checkup", days: 2 })).toBeNull();
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "checkup", days: 3 })).toMatch(/1 ngày mỗi lần/);
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "checkup", days: 0.5 })).toMatch(/1 ngày mỗi lần/);
  });

  it("bệnh lý thai / nghỉ sinh không giới hạn số ngày ở bước này", () => {
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "medical", days: 5 })).toBeNull();
    expect(validateMaternityLeave({ typeCode: "TS", tsKind: "birth", days: 30 })).toBeNull();
  });

  it("isTsKind", () => {
    expect(isTsKind("checkup")).toBe(true);
    expect(isTsKind("CHECKUP")).toBe(false);
    expect(isTsKind(undefined)).toBe(false);
  });
});

describe("nextCheckupSeqs", () => {
  it("lấy các lần trống theo thứ tự", () => {
    expect(nextCheckupSeqs([], 2)).toEqual([1, 2]);
    expect(nextCheckupSeqs([1, 3], 3)).toEqual([2, 4, 5]);
  });

  it("không vượt quá 5 lần", () => {
    expect(nextCheckupSeqs([1, 2, 3, 4], 3)).toEqual([5]);
    expect(nextCheckupSeqs([1, 2, 3, 4, 5], 1)).toEqual([]);
  });
});

/** D1 giả tối thiểu: trả kết quả theo đoạn SQL, ghi lại các lệnh INSERT. */
function fakeEnv(opts: {
  leaves: Array<{ id: number; from_date: string; days: number }>;
  maternityId: number | null;
  seqs: number[];
}) {
  const inserts: unknown[][] = [];
  const DB = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { args = a; return stmt; },
        async all() {
          if (sql.includes("FROM leave_requests lr")) return { results: opts.leaves };
          if (sql.includes("SELECT seq FROM prenatal_checkups")) return { results: opts.seqs.map((seq) => ({ seq })) };
          throw new Error(`unexpected all(): ${sql}`);
        },
        async first() {
          if (sql.includes("FROM maternity_leaves")) return opts.maternityId ? { id: opts.maternityId } : null;
          throw new Error(`unexpected first(): ${sql}`);
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO prenatal_checkups")) {
            inserts.push(args);
            return { meta: { changes: 1 } };
          }
          throw new Error(`unexpected run(): ${sql}`);
        },
      };
      return stmt;
    },
  };
  return { env: { DB } as unknown as Env, inserts };
}

describe("syncCheckupLeaves", () => {
  it("chưa có hồ sơ: không ghi gì, báo số đơn đang chờ", async () => {
    const { env, inserts } = fakeEnv({ leaves: [{ id: 7, from_date: "2026-12-01", days: 1 }], maternityId: null, seqs: [] });
    await expect(syncCheckupLeaves(env, 1)).resolves.toEqual({ state: "no_record", pending: 1 });
    expect(inserts).toHaveLength(0);
  });

  it("ghi đơn vào lần khám trống tiếp theo, đơn 2 ngày là đặc biệt", async () => {
    const { env, inserts } = fakeEnv({
      leaves: [
        { id: 7, from_date: "2026-12-01", days: 1 },
        { id: 9, from_date: "2026-12-20", days: 2 },
      ],
      maternityId: 3,
      seqs: [1, 2],
    });
    await expect(syncCheckupLeaves(env, 1)).resolves.toEqual({ state: "synced", linked: 2, full: 0 });
    // (maternity_id, seq, date, days, special, note, leave_request_id)
    expect(inserts).toEqual([
      [3, 3, "2026-12-01", 1, 0, "Từ đơn nghỉ #7", 7],
      [3, 4, "2026-12-20", 2, 1, "Từ đơn nghỉ #9", 9],
    ]);
  });

  it("hồ sơ đã đủ 5 lần: không ghi, báo số đơn không còn chỗ", async () => {
    const { env, inserts } = fakeEnv({ leaves: [{ id: 7, from_date: "2026-12-01", days: 1 }], maternityId: 3, seqs: [1, 2, 3, 4, 5] });
    await expect(syncCheckupLeaves(env, 1)).resolves.toEqual({ state: "synced", linked: 0, full: 1 });
    expect(inserts).toHaveLength(0);
  });
});

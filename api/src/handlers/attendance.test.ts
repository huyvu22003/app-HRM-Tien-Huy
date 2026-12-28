import { describe, expect, it } from "vitest";
import { calculateDailyWorkHours, listAttendance, syncCheckinsToAttendance } from "./attendance";
import { canAccessEmployee } from "./access-scope";

describe("listAttendance staff scope", () => {
  it("returns only the employee linked to the staff account", async () => {
    let attendanceSql = "";
    let attendanceBindings: unknown[] = [];
    let checkinQuery = 0;
    const db = {
      prepare(sql: string) {
        if (sql.includes("FROM users u")) {
          return {
            bind: (userId: number) => ({
              first: async () => ({ employee_id: userId === 42 ? 187 : null, department_id: 9 }),
            }),
          };
        }
        if (sql.includes("FROM checkins")) {
          checkinQuery += 1;
          return { bind: () => ({ all: async () => ({ results: checkinQuery === 1 ? [] : [
            { employee_id: 187, date: "2026-09-06", time_in: "07:30:00", time_out: "16:30:00" },
          ] }) }) };
        }
        if (sql.includes("FROM overtime_daily")) {
          return { bind: () => ({ all: async () => ({ results: [{ employee_id: 187, day: 6, hours: 2 }] }) }) };
        }
        attendanceSql = sql;
        return {
          bind: (...bindings: unknown[]) => ({
            all: async () => {
              attendanceBindings = bindings;
              return { results: [{ employee_id: 187, employee_name: "Trần Hoài Ân" }] };
            },
          }),
        };
      },
    };

    const response = await listAttendance(
      new Request("http://localhost/api/attendance?period=2026-09"),
      { DB: db } as never,
      42,
      "staff",
    );

    expect(response.status).toBe(200);
    expect(attendanceSql).toContain("a.employee_id = ?");
    expect(attendanceBindings).toEqual(["2026-09", 187]);
    await expect(response.json()).resolves.toMatchObject({
      data: [{ employee_id: 187, daily: [{ day: 6, work_hours: 8, overtime_hours: 2, is_sunday: true }] }],
      period: "2026-09",
    });
  });

  it("rejects a staff account that is not linked to an employee", async () => {
    const db = {
      prepare() {
        return {
          bind: () => ({ first: async () => ({ employee_id: null }) }),
        };
      },
    };

    const response = await listAttendance(
      new Request("http://localhost/api/attendance?period=2026-09"),
      { DB: db } as never,
      99,
      "staff",
    );

    expect(response.status).toBe(404);
  });

  it("returns only attendance rows from the lead department", async () => {
    let attendanceSql = "";
    let attendanceBindings: unknown[] = [];
    const db = {
      prepare(sql: string) {
        if (sql.includes("FROM users u")) {
          return {
            bind: () => ({ first: async () => ({ employee_id: 10, department_id: 7 }) }),
          };
        }
        if (sql.includes("FROM checkins")) {
          return { bind: () => ({ all: async () => ({ results: [] }) }) };
        }
        if (sql.includes("FROM overtime_daily")) {
          return { bind: () => ({ all: async () => ({ results: [] }) }) };
        }
        attendanceSql = sql;
        return {
          bind: (...bindings: unknown[]) => ({
            all: async () => {
              attendanceBindings = bindings;
              return { results: [{ employee_id: 11, employee_name: "Nhân viên cùng bộ phận" }] };
            },
          }),
        };
      },
    };

    const response = await listAttendance(
      new Request("http://localhost/api/attendance?period=2026-09"),
      { DB: db } as never,
      5,
      "lead",
    );

    expect(response.status).toBe(200);
    expect(attendanceSql).toContain("e.department_id = ?");
    expect(attendanceBindings).toEqual(["2026-09", 7]);
  });
});

describe("lead department access", () => {
  it("allows the same department and rejects another department", async () => {
    const db = {
      prepare(sql: string) {
        if (sql.includes("FROM users u")) {
          return { bind: () => ({ first: async () => ({ employee_id: 10, department_id: 7 }) }) };
        }
        return {
          bind: (employeeId: number) => ({
            first: async () => ({ department_id: employeeId === 11 ? 7 : 8 }),
          }),
        };
      },
    };

    await expect(canAccessEmployee({ DB: db } as never, 5, "lead", 11)).resolves.toBe(true);
    await expect(canAccessEmployee({ DB: db } as never, 5, "lead", 12)).resolves.toBe(false);
  });
});

describe("syncCheckinsToAttendance", () => {
  it("calculates work hours with a 15-minute grace threshold and 30-minute steps", () => {
    expect(calculateDailyWorkHours("07:30:00", "16:30:00")).toBe(8);
    expect(calculateDailyWorkHours("07:44:00", "16:30:00")).toBe(8);
    expect(calculateDailyWorkHours("07:45:00", "16:30:00")).toBe(7.5);
    expect(calculateDailyWorkHours("08:01:00", "16:30:00")).toBe(7);
    expect(calculateDailyWorkHours("07:30:00", "16:16:00")).toBe(8);
    expect(calculateDailyWorkHours("07:30:00", "16:15:00")).toBe(7.5);
    expect(calculateDailyWorkHours("07:45:00", "16:15:00")).toBe(7);
    expect(calculateDailyWorkHours("12:30:00", "16:30:00")).toBe(3.5);
    expect(calculateDailyWorkHours("07:00:00", "17:00:00")).toBe(8);
    expect(calculateDailyWorkHours("07:30:00", null)).toBe(0);
  });

  it("creates monthly attendance from completed selfie work hours", async () => {
    let upsertSql = "";
    let countSql = "";
    let upsertBindings: unknown[] = [];
    const db = {
      prepare(sql: string) {
        if (sql.includes("SELECT employee_id, date, time_in, time_out")) {
          countSql = sql;
          return {
            bind: () => ({ all: async () => ({ results: [
              { employee_id: 18, date: "2026-12-01", time_in: "07:30:00", time_out: "16:30:00" },
              { employee_id: 18, date: "2026-12-02", time_in: "07:45:00", time_out: "16:30:00" },
            ] }) }),
          };
        }
        upsertSql = sql;
        return {
          bind: (...bindings: unknown[]) => ({
            run: async () => { upsertBindings = bindings; return { meta: { changes: 1 } }; },
          }),
        };
      },
    };

    await expect(syncCheckinsToAttendance({ DB: db } as never, "2026-12")).resolves.toBe(1);
    expect(upsertSql).toContain("attendance.source = 'checkin'");
    expect(upsertSql).toContain("attendance.locked = 0");
    expect(upsertBindings).toEqual([18, "2026-12", 1.9375]);
    expect(countSql).toContain("review_status");
    expect(countSql).toContain("'rejected'");
  });
});

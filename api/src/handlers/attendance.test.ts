import { describe, expect, it } from "vitest";
import { listAttendance } from "./attendance";
import { canAccessEmployee } from "./access-scope";

describe("listAttendance staff scope", () => {
  it("returns only the employee linked to the staff account", async () => {
    let attendanceSql = "";
    let attendanceBindings: unknown[] = [];
    const db = {
      prepare(sql: string) {
        if (sql.includes("FROM users u")) {
          return {
            bind: (userId: number) => ({
              first: async () => ({ employee_id: userId === 42 ? 187 : null, department_id: 9 }),
            }),
          };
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
      data: [{ employee_id: 187 }],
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

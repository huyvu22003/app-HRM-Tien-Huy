import { describe, expect, it } from "vitest";
import {
  buildLeaveMonthStats,
  buildLeaveSummary,
  getInitialLeaveWorkflow,
  getLeaveApprovalStep,
  getLeaveRejectionStep,
  isValidIsoDate,
  validateLeaveRequestInput,
  updateLeaveRequest,
} from "./leave";

describe("leave approval permissions", () => {
  it("allows only the direct manager to perform level-one approval", () => {
    expect(getLeaveApprovalStep("lead", 10, 10, "pending")).toBe(1);
    expect(getLeaveApprovalStep("lead", 11, 10, "pending")).toBeNull();
    expect(getLeaveApprovalStep("lead", 10, 10, "approved_l1")).toBeNull();
  });

  it("allows the resolved department head to approve or reject level one", () => {
    expect(getLeaveApprovalStep("lead", 40, 40, "pending")).toBe(1);
    expect(getLeaveRejectionStep("lead", 40, 40, "pending")).toBe(1);
  });

  it("enforces team lead, HR, then director approval in order", () => {
    expect(getLeaveApprovalStep("hr", 20, 10, "pending")).toBeNull();
    expect(getLeaveApprovalStep("hr", 20, 10, "approved_l1")).toBe(2);
    expect(getLeaveApprovalStep("director", null, 10, "approved_l1")).toBeNull();
    expect(getLeaveApprovalStep("director", null, 10, "approved_l2")).toBe(3);
    expect(getLeaveApprovalStep("super", null, null, "pending")).toBeNull();
    expect(getLeaveApprovalStep("super", null, null, "approved_l2")).toBe(3);
  });

  it("does not allow staff or already processed requests", () => {
    expect(getLeaveApprovalStep("staff", 30, 30, "pending")).toBeNull();
    expect(getLeaveApprovalStep("hr", 20, 10, "approved")).toBeNull();
    expect(getLeaveApprovalStep("director", 20, 10, "rejected")).toBeNull();
  });

  it("moves a team lead's own request to HR after self-confirming level one", () => {
    expect(getInitialLeaveWorkflow("lead")).toEqual({ status: "approved_l1", currentStep: 2 });
    expect(getInitialLeaveWorkflow("staff")).toEqual({ status: "pending", currentStep: 1 });
    expect(getLeaveApprovalStep("lead", 10, 10, "approved_l1")).toBeNull();
    expect(getLeaveApprovalStep("hr", 20, 10, "approved_l1")).toBe(2);
  });

  it("moves requests from departments without a lead or department head straight to HR", () => {
    expect(getInitialLeaveWorkflow("staff", false, false)).toEqual({ status: "approved_l1", currentStep: 2 });
    expect(getInitialLeaveWorkflow("hr", false, false)).toEqual({ status: "approved_l1", currentStep: 2 });
    expect(getLeaveApprovalStep("hr", 20, null, "approved_l1", 30, false)).toBe(2);
  });

  it("keeps level-one approval when the department has a lead or department head", () => {
    expect(getInitialLeaveWorkflow("staff", false, true)).toEqual({ status: "pending", currentStep: 1 });
  });

  it("allows each management level to reject before final approval without bypassing approval order", () => {
    expect(getLeaveRejectionStep("lead", 10, 10, "pending")).toBe(1);
    expect(getLeaveRejectionStep("hr", 20, 10, "pending")).toBe(2);
    expect(getLeaveRejectionStep("hr", 20, 10, "approved_l1")).toBe(2);
    expect(getLeaveRejectionStep("hr", 20, 10, "approved_l2")).toBeNull();
    expect(getLeaveRejectionStep("director", null, 10, "pending")).toBe(3);
    expect(getLeaveRejectionStep("director", null, 10, "approved_l2")).toBe(3);
    expect(getLeaveRejectionStep("director", null, 10, "approved")).toBeNull();
  });

  it("sends an HR employee's own request straight to the board of directors", () => {
    expect(getInitialLeaveWorkflow("hr", true)).toEqual({ status: "approved_l2", currentStep: 3 });
    // HR nộp hộ cho nhân viên khác vẫn đi đủ 3 cấp.
    expect(getInitialLeaveWorkflow("hr", false)).toEqual({ status: "pending", currentStep: 1 });
    // Tổ trưởng là HR (hiếm) vẫn chuyển BGĐ, không qua HR.
    expect(getInitialLeaveWorkflow("lead", true)).toEqual({ status: "approved_l2", currentStep: 3 });
    expect(getLeaveApprovalStep("director", null, 10, "approved_l2", 20, true)).toBe(3);
  });

  it("never lets HR approve an HR-owned request at level two", () => {
    // Chính HR đó
    expect(getLeaveApprovalStep("hr", 20, 10, "approved_l1", 20, true)).toBeNull();
    // HR khác cũng không duyệt thay; BGĐ duyệt thẳng bước cuối cho đơn HR cũ.
    expect(getLeaveApprovalStep("hr", 21, 10, "approved_l1", 20, true)).toBeNull();
    expect(getLeaveApprovalStep("director", null, 10, "approved_l1", 20, true)).toBe(3);
    expect(getLeaveApprovalStep("director", null, 10, "approved_l1", 30, false)).toBeNull();
  });

  it("lets a manager self-confirm only level one on old or HR-entered requests", () => {
    expect(getLeaveApprovalStep("lead", 10, 10, "pending", 10)).toBe(1);
    expect(getLeaveApprovalStep("lead", 10, 99, "pending", 10)).toBe(1);
    expect(getLeaveApprovalStep("lead", 10, null, "pending", 10)).toBe(1);
    expect(getLeaveApprovalStep("lead", 10, 99, "pending", 11)).toBeNull();
    expect(getLeaveApprovalStep("lead", 10, 10, "pending", 10, true)).toBeNull();
    expect(getLeaveApprovalStep("lead", 10, 10, "approved_l1", 10)).toBeNull();
    expect(getLeaveApprovalStep("lead", 10, 10, "approved_l2", 10)).toBeNull();
  });

  it("lets a department head with a staff account confirm only their own first step", () => {
    expect(getLeaveApprovalStep("staff", 10, 99, "pending", 10, false, true)).toBe(1);
    expect(getLeaveApprovalStep("staff", 10, 10, "pending", 11, false, true)).toBeNull();
    expect(getLeaveApprovalStep("staff", 10, 10, "pending", 10, false, false)).toBeNull();
    expect(getLeaveApprovalStep("staff", null, 10, "pending", 10, false, true)).toBeNull();
    for (const status of ["approved_l1", "approved_l2", "approved", "rejected"]) {
      expect(getLeaveApprovalStep("staff", 10, 10, status, 10, false, true)).toBeNull();
    }
    expect(getLeaveApprovalStep("staff", 10, 10, "pending", 10, true, true)).toBeNull();
  });

  it("still blocks staff, HR and directors from self-approving", () => {
    expect(getLeaveApprovalStep("staff", 10, 10, "pending", 10)).toBeNull();
    expect(getLeaveApprovalStep("hr", 20, 10, "approved_l1", 20)).toBeNull();
    expect(getLeaveApprovalStep("director", 50, 10, "approved_l2", 50)).toBeNull();
    expect(getLeaveApprovalStep("director", 51, 10, "approved_l2", 50)).toBe(3);
  });
});

describe("leave request input validation", () => {
  const ok = { typeCode: "PN", fromDate: "2026-12-14", toDate: "2026-12-15", days: 2 };

  it("accepts a well-formed request, including half days", () => {
    expect(validateLeaveRequestInput(ok)).toBeNull();
    expect(validateLeaveRequestInput({ ...ok, toDate: "2026-12-14", days: 0.5 })).toBeNull();
  });

  it("rejects bad dates, reversed ranges and cross-year requests", () => {
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("14/12/2026")).toBe(false);
    expect(validateLeaveRequestInput({ ...ok, fromDate: "2026-02-30" })).toMatch(/không hợp lệ/);
    expect(validateLeaveRequestInput({ ...ok, fromDate: "2026-12-16" })).toMatch(/sau ngày bắt đầu/);
    expect(validateLeaveRequestInput({ ...ok, toDate: "2027-01-02", days: 3 })).toMatch(/tách/);
  });

  it("rejects bad day counts and unknown leave types", () => {
    expect(validateLeaveRequestInput({ ...ok, days: 0 })).toMatch(/lớn hơn 0/);
    expect(validateLeaveRequestInput({ ...ok, days: -1 })).toMatch(/lớn hơn 0/);
    expect(validateLeaveRequestInput({ ...ok, days: Number.NaN })).toMatch(/lớn hơn 0/);
    expect(validateLeaveRequestInput({ ...ok, days: 1.3 })).toMatch(/0,5/);
    expect(validateLeaveRequestInput({ ...ok, days: 3 })).toMatch(/vượt quá/);
    expect(validateLeaveRequestInput({ ...ok, typeCode: "XX" })).toMatch(/Loại nghỉ/);
  });
});

describe("leave summary", () => {
  it("shows approved leave days in the selected month and year-to-date", () => {
    const summary = buildLeaveSummary([
      { employee_id: 1, employee_name: "Nguyễn A", employee_code: "001", type_code: "PB", from_date: "2026-02-28", to_date: "2026-03-02", days: 3 },
      { employee_id: 1, employee_name: "Nguyễn A", employee_code: "001", type_code: "VR", from_date: "2026-01-10", to_date: "2026-01-10", days: 1 },
      { employee_id: 1, employee_name: "Nguyễn A", employee_code: "001", type_code: "TS", from_date: "2026-03-12", to_date: "2026-03-14", days: 3 },
    ], "2026-03");

    expect(summary).toHaveLength(1);
    expect(summary[0].monthly.PB).toBe(2);
    expect(summary[0].cumulative.PB).toBe(3);
    expect(summary[0].monthly.VR).toBe(0);
    expect(summary[0].cumulative.VR).toBe(1);
    expect(summary[0].monthly.TS).toBe(3);
    expect(summary[0].cumulative.TS).toBe(3);
  });

  it("does not include annual leave in the requested six-column summary", () => {
    const summary = buildLeaveSummary([
      { employee_id: 1, employee_name: "Nguyễn A", employee_code: "001", type_code: "PN", from_date: "2026-03-01", to_date: "2026-03-01", days: 1 },
    ], "2026-03");
    expect(summary).toEqual([]);
  });
});

describe("per-request monthly leave stats for approvers", () => {
  const base = { employee_id: 1, days: 1 };
  const pool = [
    { ...base, id: 1, type_code: "PN", from_date: "2026-12-02", to_date: "2026-12-03", days: 2, status: "approved" },
    { ...base, id: 2, type_code: "VR", from_date: "2026-12-08", to_date: "2026-12-08", status: "approved" },
    { ...base, id: 3, type_code: "PN", from_date: "2026-12-15", to_date: "2026-12-15", status: "approved_l1" },
    { ...base, id: 4, type_code: "PB", from_date: "2026-12-20", to_date: "2026-12-20", status: "pending" },
    { ...base, id: 5, type_code: "PN", from_date: "2026-03-10", to_date: "2026-03-12", days: 3, status: "approved" },
    { ...base, id: 6, type_code: "VR", from_date: "2026-12-22", to_date: "2026-12-22", status: "rejected" },
    // Spans Nov/Dec: 2 of its 4 calendar days fall in December.
    { ...base, id: 7, type_code: "PB", from_date: "2026-11-29", to_date: "2026-12-02", days: 4, status: "approved" },
    // Another employee: never counted.
    { id: 8, employee_id: 2, type_code: "PN", from_date: "2026-12-05", to_date: "2026-12-05", days: 1, status: "approved" },
  ];

  it("totals approved days in the request's month by type, and other pending requests", () => {
    const stats = buildLeaveMonthStats([{ id: 4, employee_id: 1, from_date: "2026-12-20" }], pool).get(4)!;
    expect(stats.period).toBe("2026-12");
    expect(stats.approved_by_type).toEqual({ PN: 2, VR: 1, PB: 2 });
    expect(stats.approved_total).toBe(5);
    // Request 3 is still pending; the request being viewed (4) is excluded; rejected is ignored.
    expect(stats.pending_other).toBe(1);
    // PN used this year: March (3) + December (2).
    expect(stats.year_pn_used).toBe(5);
  });

  it("only uses the employee's own requests and their month", () => {
    const stats = buildLeaveMonthStats([{ id: 8, employee_id: 2, from_date: "2026-12-05" }], pool).get(8)!;
    expect(stats).toMatchObject({ approved_total: 1, pending_other: 0, approved_by_type: { PN: 1 } });
    const march = buildLeaveMonthStats([{ id: 99, employee_id: 1, from_date: "2026-03-01" }], pool).get(99)!;
    expect(march).toMatchObject({ approved_total: 3, approved_by_type: { PN: 3 }, year_pn_used: 3 });
  });
});



describe("department-head self approval API", () => {
  function fixture(head = true, applicant = 10, status = "pending") {
    const updates: unknown[][] = [];
    const env = { DB: { prepare(sql: string) {
      let args: unknown[] = [];
      const query = {
        bind(...values: unknown[]) { args = values; return query; },
        async first() {
          if (sql.includes("SELECT lr.*")) return {
            employee_id: applicant, level_one_approver_id: 99, applicant_is_hr: 0,
            applicant_is_department_head: head ? 1 : 0, status, days: 1,
            type_code: "VR", from_date: "2026-12-27", applied: 0,
          };
          if (sql.includes("SELECT employee_id FROM users")) return { employee_id: 10 };
          throw new Error(sql);
        },
        async run() {
          if (!sql.includes("status = 'approved_l1'")) throw new Error(sql);
          updates.push(args);
          return { meta: { changes: 1 } };
        },
      };
      return query;
    } } } as unknown as Parameters<typeof updateLeaveRequest>[1];
    return { env, updates };
  }
  const request = (action = "approve") => new Request("https://example.test/api/leave/requests/7", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    // Client cannot force a later step; server computes step one from the stored request.
    body: JSON.stringify({ action, step: 3, applicant_is_department_head: true }),
  });

  it("records the real approver and moves an existing own request only to HR", async () => {
    const f = fixture();
    const response = await updateLeaveRequest(request(), f.env, 7, 100, "staff");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, status: "approved_l1" });
    expect(f.updates).toEqual([[100, 7, "pending"]]);
  });

  it("does not allow staff to forge head status, approve another employee or later steps", async () => {
    for (const f of [fixture(false), fixture(true, 11), fixture(true, 10, "approved_l1"), fixture(true, 10, "approved_l2")]) {
      const response = await updateLeaveRequest(request(), f.env, 7, 100, "staff");
      expect(response.status).toBe(403);
      expect(f.updates).toHaveLength(0);
    }
  });

  it("does not grant a staff-account department head new rejection powers", async () => {
    const f = fixture();
    expect((await updateLeaveRequest(request("reject"), f.env, 7, 100, "staff")).status).toBe(403);
    expect(f.updates).toHaveLength(0);
  });
});

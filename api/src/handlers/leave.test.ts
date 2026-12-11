import { describe, expect, it } from "vitest";
import { getInitialLeaveWorkflow, getLeaveApprovalStep, getLeaveRejectionStep } from "./leave";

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

  it("allows each management level to reject before final approval without bypassing approval order", () => {
    expect(getLeaveRejectionStep("lead", 10, 10, "pending")).toBe(1);
    expect(getLeaveRejectionStep("hr", 20, 10, "pending")).toBe(2);
    expect(getLeaveRejectionStep("hr", 20, 10, "approved_l1")).toBe(2);
    expect(getLeaveRejectionStep("hr", 20, 10, "approved_l2")).toBeNull();
    expect(getLeaveRejectionStep("director", null, 10, "pending")).toBe(3);
    expect(getLeaveRejectionStep("director", null, 10, "approved_l2")).toBe(3);
    expect(getLeaveRejectionStep("director", null, 10, "approved")).toBeNull();
  });
});

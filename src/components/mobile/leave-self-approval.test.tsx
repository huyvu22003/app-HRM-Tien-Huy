// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileLeave } from "./leave";

const api = vi.hoisted(() => ({
  fetchLeaveBalance: vi.fn(), fetchLeaveRequests: vi.fn(), updateLeaveRequest: vi.fn(),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { employeeId: 10, role: "staff" } }) }));
vi.mock("@/lib/api", async (original) => ({ ...await original<object>(), ...api }));
const ownRequest = {
  id: 7, employee_id: 10, type_code: "VR", days: 1,
  from_date: "2026-12-27", to_date: "2026-12-27", status: "pending",
  is_own: true, can_approve: true, approval_step: 1,
};
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchLeaveBalance.mockResolvedValue({ data: { year: 2026, entitled: 12, used: 0, pending: 1, remaining: 12 } });
  api.fetchLeaveRequests.mockResolvedValue({ data: [ownRequest] });
  api.updateLeaveRequest.mockResolvedValue({ success: true });
});

describe("personal leave self approval", () => {
  it("lets the head approve from their own mobile page then reloads HR-pending status", async () => {
    render(<MobileLeave go={vi.fn()} />);
    const button = await screen.findByRole("button", { name: "Tự duyệt nấc 1" });
    api.fetchLeaveRequests.mockResolvedValue({ data: [{ ...ownRequest, status: "approved_l1", can_approve: false, approval_step: null }] });
    fireEvent.click(button);
    await waitFor(() => expect(api.updateLeaveRequest).toHaveBeenCalledWith(7, { action: "approve", step: 1 }));
    await screen.findByText("Chờ Nhân sự");
    expect(screen.queryByRole("button", { name: "Tự duyệt nấc 1" })).toBeNull();
  });
  it.each([
    { ...ownRequest, can_approve: false },
    { ...ownRequest, is_own: false },
    { ...ownRequest, approval_step: 2 },
  ])("does not offer self approval outside the server-authorized own first step", async (row) => {
    api.fetchLeaveRequests.mockResolvedValue({ data: [row] });
    render(<MobileLeave go={vi.fn()} />);
    await screen.findByText("27/12/2026 · 1 ngày");
    expect(screen.queryByRole("button", { name: "Tự duyệt nấc 1" })).toBeNull();
  });
  it("shows server errors without claiming approval succeeded", async () => {
    api.updateLeaveRequest.mockRejectedValue(new Error("Đơn đã thay đổi"));
    render(<MobileLeave go={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Tự duyệt nấc 1" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Đơn đã thay đổi");
  });
});

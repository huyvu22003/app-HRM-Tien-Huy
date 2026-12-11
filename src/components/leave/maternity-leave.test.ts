import { describe, expect, it } from "vitest";
import { maternityLeaveError } from "./maternity-leave";

describe("maternityLeaveError (khớp kiểm tra ở API)", () => {
  it("chỉ áp cho đơn thai sản", () => {
    expect(maternityLeaveError("PN", null, 4)).toBeNull();
  });

  it("đơn thai sản phải chọn lý do", () => {
    expect(maternityLeaveError("TS", null, 1)).toMatch(/lý do/);
  });

  it("khám thai định kỳ 1–2 ngày, loại khác không giới hạn", () => {
    expect(maternityLeaveError("TS", "checkup", 1)).toBeNull();
    expect(maternityLeaveError("TS", "checkup", 2)).toBeNull();
    expect(maternityLeaveError("TS", "checkup", 3)).toMatch(/1 ngày mỗi lần/);
    expect(maternityLeaveError("TS", "medical", 3)).toBeNull();
  });
});

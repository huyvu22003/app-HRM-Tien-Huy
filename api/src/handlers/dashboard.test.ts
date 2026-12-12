import { describe, expect, it } from "vitest";
import { absenteeismRate, buildWorkforce, monthEnd, parseDay, periodsBack, type WorkforceEmployee } from "./dashboard";

const emp = (over: Partial<WorkforceEmployee>): WorkforceEmployee => ({
  id: 1, status: "Đang làm việc", gender: null, dob: null, join_date: null, resign_date: null,
  contract_type: null, contract_end: null, resign_request_date: null, department_name: null, ...over,
});

describe("dashboard helpers", () => {
  it("parseDay nhận ISO và DD/MM/YYYY", () => {
    expect(parseDay("2024-3-5")).toBe("2024-03-05");
    expect(parseDay("2024-03-05T10:00:00Z")).toBe("2024-03-05");
    expect(parseDay("05/03/2024")).toBe("2024-03-05");
    expect(parseDay("")).toBeNull();
    expect(parseDay(null)).toBeNull();
  });

  it("periodsBack qua năm", () => {
    expect(periodsBack("2026-02", 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthEnd("2024-02")).toBe("2024-02-29");
  });

  it("absenteeismRate = (ốm + việc riêng + không phép) / công chuẩn", () => {
    expect(absenteeismRate({ std: 200, pb: 2, vr: 1, kp: 1 })).toBe(2);
    expect(absenteeismRate({ std: 0, pb: 2, vr: 0, kp: 0 })).toBe(0);
  });
});

describe("buildWorkforce", () => {
  const employees = [
    emp({ id: 1, gender: "Nam", dob: "1990-06-01", join_date: "2020-01-10", contract_type: "Không xác định thời hạn", department_name: "Cơ khí" }),
    emp({ id: 2, gender: "Nữ", dob: "2002-12-20", join_date: "2026-11-15", status: "Thử việc", department_name: "Cơ khí", contract_end: "2026-12-30" }),
    emp({ id: 3, gender: "Nữ", join_date: "2019-05-01", status: "Nghỉ việc", resign_date: "2026-11-20", department_name: "QC" }),
    emp({ id: 4, join_date: "2026-12-02", status: "Nghỉ thai sản", resign_request_date: "2026-12-05" }),
    emp({ id: 5, status: "Nghỉ việc" }), // nghỉ không có ngày: không tính ở đâu cả
  ];
  const w = buildWorkforce(employees, "2026-12", "2026-12-12");

  it("đếm nhân sự đang làm theo trạng thái", () => {
    expect(w.active).toBe(3);
    expect(w.resigned_total).toBe(2);
    expect(w.by_status).toEqual([
      { label: "Đang làm việc", count: 1 },
      { label: "Thử việc", count: 1 },
      { label: "Nghỉ thai sản", count: 1 },
    ]);
  });

  it("biến động theo tháng: tuyển mới, nghỉ việc, tỷ lệ nghỉ", () => {
    const nov = w.trend.find((t) => t.period === "2026-11")!;
    expect(nov).toMatchObject({ headcount: 2, hires: 1, exits: 1 });
    // bình quân (2 đầu kỳ + 2 cuối kỳ)/2 = 2 → 1/2 = 50%
    expect(nov.turnover).toBe(50);
    expect(w.hires_month).toBe(1);
    expect(w.exits_month).toBe(0);
    expect(w.headcount_change).toBe(1);
    expect(w.trend).toHaveLength(12);
  });

  it("cơ cấu giới tính, tuổi, thâm niên, bộ phận", () => {
    expect(w.gender).toEqual({ male: 1, female: 1, unknown: 1 });
    expect(w.age_bands.find((b) => b.label === "Dưới 25")?.count).toBe(1);
    expect(w.age_bands.find((b) => b.label === "35–44")?.count).toBe(1);
    expect(w.age_unknown).toBe(1);
    expect(w.tenure_bands.find((b) => b.label === "Dưới 3 tháng")?.count).toBe(2);
    expect(w.tenure_bands.find((b) => b.label === "5–10 năm")?.count).toBe(1);
    expect(w.departments[0]).toEqual({ label: "Cơ khí", count: 2 });
  });

  it("cảnh báo: hợp đồng sắp hết hạn, đơn xin nghỉ, sinh nhật", () => {
    expect(w.alerts.contracts_expiring.map((c) => c.id)).toEqual([2]);
    expect(w.alerts.resign_pending.map((c) => c.id)).toEqual([4]);
    expect(w.alerts.birthdays.map((c) => c.id)).toEqual([2]);
  });
});

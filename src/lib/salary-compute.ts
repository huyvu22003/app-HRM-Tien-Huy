// Công thức tính lương dùng chung cho bảng lương (desktop) và phiếu lương (mobile).

/**
 * Các cột bảng lương mà công thức cần. Không phụ thuộc phía trình duyệt để Worker
 * (dashboard) dùng CHUNG đúng công thức này khi tổng hợp quỹ lương.
 */
export interface SalaryInputRow {
  actual_days?: number | null;
  advance?: number | null;
  advance_ck?: number | null;
  advance_tm?: number | null;
  allowance?: number | null;
  attendance_bonus?: number | null;
  base_salary?: number | null;
  bhtn_manual?: number | null;
  bhxh_manual?: number | null;
  bhyt_manual?: number | null;
  bonus?: number | null;
  company_debt?: number | null;
  dependents?: number | null;
  gas_allowance?: number | null;
  gas_days?: number | null;
  ins_salary_base?: number | null;
  kp?: number | null;
  meal_allowance?: number | null;
  night_allowance?: number | null;
  ot_holiday_hours?: number | null;
  ot_night_hours?: number | null;
  ot_sunday_hours?: number | null;
  ot_weekday_hours?: number | null;
  pit_manual?: number | null;
  pn?: number | null;
  responsibility_salary?: number | null;
  vr?: number | null;
}

export const STD_DAYS = 26;
const HOURS_PER_DAY = 8;
const PERSONAL_DEDUCTION = 15_500_000;
const DEPENDENT_DEDUCTION = 6_200_000;

// Tạm ngắt công thức tự tính thuế TNCN và KPI khỏi bảng lương.
// - TNCN do HR nhập trực tiếp vẫn được trừ; chỉ phần tự tính trả 0 tới khi bật lại.
// - KPI không cộng vào thu nhập lương.
// Bật lại thuế: đổi cờ này thành true.
export const SALARY_PIT_ENABLED = false;

const PIT_BRACKETS = [
  { upTo: 10_000_000, rate: 0.05, quick: 0 },
  { upTo: 30_000_000, rate: 0.1, quick: 500_000 },
  { upTo: 60_000_000, rate: 0.2, quick: 3_500_000 },
  { upTo: 100_000_000, rate: 0.3, quick: 9_500_000 },
  { upTo: Infinity, rate: 0.35, quick: 14_500_000 },
];

export function computePIT(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0;
  for (const b of PIT_BRACKETS) {
    if (taxableIncome <= b.upTo) {
      return Math.round(taxableIncome * b.rate - b.quick);
    }
  }
  return 0;
}

export interface SalaryComputed {
  base: number;
  responsibility: number;
  allowance: number;
  gasAllowanceMonth: number;
  attendanceBonus: number;
  totalMonthly: number;
  actualDays: number;
  gasDays: number;
  leaveDays: number;
  otWeekdayHours: number;
  otSundayHours: number;
  otHolidayHours: number;
  otNightHours: number;
  dependents: number;
  workSalary: number;
  dailyBase: number;
  responsibilityActual: number;
  allowanceActual: number;
  attendanceActual: number;
  otWeekday: number;
  otSunday: number;
  otHoliday: number;
  bonus: number;
  mealAllowance: number;
  gasAllowanceActual: number;
  nightAllowance: number;
  leavePay: number;
  totalIncome: number;
  taxableIncome: number;
  bhxh: number;
  bhyt: number;
  bhtn: number;
  insuranceTotal: number;
  unionDues: number;
  advance: number;
  advanceCk: number;
  advanceTm: number;
  companyDebt: number;
  taxableAfterDeductions: number;
  pit: number;
  netPay: number;
}

export function computeSalary(row: SalaryInputRow): SalaryComputed {
  const base = row.base_salary ?? 0;
  const responsibility = row.responsibility_salary ?? 0;
  const allowance = row.allowance ?? 0;
  const gasAllowanceMonth = row.gas_allowance ?? 0;
  const attendanceBonus = row.attendance_bonus ?? 0;
  const totalMonthly = base + responsibility + allowance + gasAllowanceMonth + attendanceBonus;

  const actualDays = row.actual_days ?? 0;
  const personalLeaveDays = row.vr ?? 0;
  const unexcusedLeaveDays = row.kp ?? 0;
  const gasDays = row.gas_days ?? 0;
  const leaveDays = row.pn ?? 0;
  const otWeekdayHours = row.ot_weekday_hours ?? 0;
  const otSundayHours = row.ot_sunday_hours ?? 0;
  const otHolidayHours = row.ot_holiday_hours ?? 0;
  const otNightHours = row.ot_night_hours ?? 0;
  const dependents = row.dependents ?? 0;

  const dailyBase = base / STD_DAYS;
  const hourlyBase = dailyBase / HOURS_PER_DAY;

  const workSalary = Math.round(dailyBase * actualDays);
  const responsibilityActual = Math.round((responsibility / STD_DAYS) * actualDays);
  const allowanceActual = Math.round((allowance / STD_DAYS) * actualDays);
  // Không hưởng chuyên cần nếu nghỉ không phép từ 1 ngày hoặc nghỉ việc riêng từ 2 ngày.
  const attendanceActual = unexcusedLeaveDays >= 1 || personalLeaveDays >= 2
    ? 0
    : attendanceBonus;
  // Tăng ca trả nguyên theo hệ số: thường 150%, chủ nhật 200%, lễ 300%.
  const otWeekday = Math.round(hourlyBase * otWeekdayHours * 1.5);
  const otSunday = Math.round(hourlyBase * otSundayHours * 2.0);
  const otHoliday = Math.round(hourlyBase * otHolidayHours * 3.0);
  const bonus = row.bonus ?? 0;
  const mealAllowance = row.meal_allowance ?? 0;
  const gasAllowanceActual = gasDays > 0 ? Math.round((gasAllowanceMonth / STD_DAYS) * gasDays) : 0;
  const nightAllowance = row.night_allowance ?? 0;
  const leavePay = leaveDays > 0 ? Math.round(dailyBase * leaveDays) : 0;

  // Tổng thu nhập (Gross) — KHÔNG cộng KPI.
  const totalIncome = workSalary + responsibilityActual + allowanceActual + attendanceActual
    + otWeekday + otSunday + otHoliday
    + bonus + mealAllowance + gasAllowanceActual + nightAllowance + leavePay;

  const taxableIncome = totalIncome;

  const insuranceBase = row.ins_salary_base ?? 0;
  const bhxh = row.bhxh_manual ?? Math.round(insuranceBase * 0.08);
  const bhyt = row.bhyt_manual ?? Math.round(insuranceBase * 0.015);
  const bhtn = row.bhtn_manual ?? Math.round(insuranceBase * 0.01);
  const insuranceTotal = bhxh + bhyt + bhtn;
  // Chỉ trừ công đoàn phí khi có từ 13 ngày công thực tế trở lên.
  const unionDues = actualDays >= 13 ? 50_000 : 0;
  // Tạm ứng: ưu tiên tổng CK+TM nếu có; nếu chưa nhập thì dùng cột advance cũ.
  const advanceCk = row.advance_ck ?? 0;
  const advanceTm = row.advance_tm ?? 0;
  const advance = Math.max(row.advance ?? 0, advanceCk + advanceTm);
  const companyDebt = row.company_debt ?? 0;

  const taxableAfterDeductions = taxableIncome - insuranceTotal - PERSONAL_DEDUCTION - dependents * DEPENDENT_DEDUCTION;
  // Ưu tiên số TNCN HR nhập trên bảng lương. Nếu chưa nhập, dùng công thức khi được bật.
  const pit = row.pit_manual ?? (SALARY_PIT_ENABLED ? computePIT(taxableAfterDeductions) : 0);

  // Thực trả = Gross − BHXH − BHYT − BHTN − ĐPCĐ − Tạm ứng − Nợ khác − TNCN.
  const netPay = totalIncome - insuranceTotal - unionDues - advance - companyDebt - pit;

  return {
    base, responsibility, allowance, gasAllowanceMonth, attendanceBonus, totalMonthly,
    actualDays, gasDays, leaveDays, otWeekdayHours, otSundayHours, otHolidayHours, otNightHours, dependents,
    workSalary, dailyBase, responsibilityActual, allowanceActual, attendanceActual,
    otWeekday, otSunday, otHoliday,
    bonus, mealAllowance, gasAllowanceActual, nightAllowance, leavePay,
    totalIncome, taxableIncome,
    bhxh, bhyt, bhtn, insuranceTotal, unionDues, advance, advanceCk, advanceTm, companyDebt,
    taxableAfterDeductions, pit, netPay,
  };
}

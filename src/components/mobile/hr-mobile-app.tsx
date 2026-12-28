"use client";

import { LeaveMonthStats } from "@/components/leave/leave-month-stats";
import { MaternityLeaveInfo } from "@/components/leave/maternity-leave";
import { useMemo, useState } from "react";
import {
  AlarmClock, AlertTriangle, BarChart3, CalendarDays, Cake, FileWarning, LogOut, Bell, Check, CheckCircle2, ChevronRight, ClipboardCheck, Clock3, LayoutDashboard,
  Loader2, Plus, RotateCcw, Search, ShieldCheck, Smartphone, User as UserIcon, UserCog, Users, Wallet, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useQuery } from "@/lib/hooks";
import {
  createAccount, fetchAccounts, fetchAllEmployees, fetchAttendance, fetchDashboard, fetchCheckins, fetchLeaveRequests, fetchNotifications,
  resetAccountPassword, unbindAccountDevice, updateLeaveRequest, type ApiAccount, type ApiLeaveRequest,
} from "@/lib/api";
import { MBody, MBadge, MCard, MHeader, mono } from "./primitives";
import { MobileBellButton, MobileNotifications, MobilePayslip, MobileProfile, type ProfileMenuItem } from "./more";
import { currentPeriod, todayLabel } from "./nav";
import { fmtInt, fmtMoney, fmtNum, shortPeriod } from "@/components/dashboard/charts";
import { DashboardScreen } from "@/components/screens/dashboard-screen";
import { useAppHistory } from "@/lib/use-app-history";

type HrTab = "overview" | "dashboard" | "employees" | "attendance" | "approvals" | "accounts" | "profile";
type SubScreen = null | "notifications" | "salary" | "dashboard";
export type ManagementMobileMode = "hr" | "director";
const today = () => new Date().toISOString().slice(0, 10);

function Overview({ mode, right, onOpenDashboard, onOpenApprovals }: { mode: ManagementMobileMode; right?: React.ReactNode; onOpenDashboard: () => void; onOpenApprovals: () => void }) {
  const { data: dash, isLoading } = useQuery(() => fetchDashboard(currentPeriod()), []);
  const { data: leaves } = useQuery(() => fetchLeaveRequests(), []);
  const { data: accounts } = useQuery(() => mode === "hr" ? fetchAccounts() : Promise.resolve({ accounts: [], employeesWithoutAccount: [] }), [mode]);
  const pending = (leaves?.data ?? []).filter((l) => l.can_approve && l.approval_step).length;
  const noAccount = accounts?.employeesWithoutAccount.length ?? 0;
  const w = dash?.workforce;
  const c = dash?.checkin;
  const payroll = dash?.payroll?.available ? [...dash.payroll.trend].reverse().find((p) => p.people > 0) ?? null : null;
  const stats: Array<{ label: string; value: string; sub?: string; Icon: typeof Users; color: string }> = [
    { label: "Đang làm việc", value: w ? fmtInt(w.active) : "—", sub: w ? `${w.headcount_change >= 0 ? "+" : "−"}${Math.abs(w.headcount_change)} so với tháng trước` : undefined, Icon: Users, color: "var(--color-accent)" },
    { label: "Có mặt hôm nay", value: c?.available ? fmtInt(c.today.checked_in) : "—", sub: c?.available && c.active ? `${fmtNum((c.today.checked_in / c.active) * 100, 0)}% nhân sự` : "Chưa áp dụng chấm công", Icon: Clock3, color: "var(--color-success)" },
    { label: `Đi trễ (sau ${c?.work_start ?? "07:30"})`, value: c?.available ? fmtInt(c.today.late) : "—", sub: c?.available ? `Tháng này ${fmtNum(c.month.late_rate, 1)}% lượt` : undefined, Icon: AlarmClock, color: "var(--color-warning)" },
    { label: "Nghỉ phép hôm nay", value: dash?.leave.available ? fmtInt(dash.leave.on_leave_today) : "—", sub: `${pending} đơn chờ bạn duyệt`, Icon: CalendarDays, color: "var(--color-maternity)" },
  ];
  const alerts: Array<{ tone: "warning" | "danger" | "accent"; Icon: typeof Users; text: string; onClick?: () => void }> = [];
  if (pending > 0) alerts.push({ tone: "warning", Icon: ClipboardCheck, text: `${pending} đơn nghỉ đang chờ bạn duyệt`, onClick: onOpenApprovals });
  if (w && w.alerts.contracts_expiring.length > 0) alerts.push({ tone: "warning", Icon: FileWarning, text: `${w.alerts.contracts_expiring.length} hợp đồng hết hạn trong 30 ngày` });
  if (w && w.alerts.contracts_expired > 0) alerts.push({ tone: "danger", Icon: FileWarning, text: `${w.alerts.contracts_expired} hợp đồng đã quá hạn` });
  if (w && w.alerts.resign_pending.length > 0) alerts.push({ tone: "danger", Icon: LogOut, text: `${w.alerts.resign_pending.length} nhân sự đang chờ nghỉ việc` });
  if (noAccount > 0) alerts.push({ tone: "danger", Icon: AlertTriangle, text: `${noAccount} hồ sơ chưa có tài khoản` });
  if (w && w.alerts.birthdays.length > 0) alerts.push({ tone: "accent", Icon: Cake, text: `Sinh nhật tháng này: ${w.alerts.birthdays.slice(0, 3).map((p) => p.name).join(", ")}${w.alerts.birthdays.length > 3 ? ` +${w.alerts.birthdays.length - 3}` : ""}` });
  const toneBg = { warning: "bg-[var(--color-warning-bg)]", danger: "bg-[var(--color-danger-bg)]", accent: "bg-[#e8f0fb]" } as const;
  const toneFg = { warning: "text-[var(--color-warning)]", danger: "text-[var(--color-danger)]", accent: "text-[var(--color-accent)]" } as const;

  return <div className="flex h-full flex-col"><MHeader title={mode === "director" ? "Giám đốc Mobile" : "HR Mobile"} subtitle={todayLabel()} right={right} /><MBody>
    {isLoading && !dash ? <div className="flex justify-center py-6 text-[var(--color-text-muted)]"><Loader2 size={20} className="animate-spin" /></div> : null}
    <div className="grid grid-cols-2 gap-3">{stats.map(({ label, value, sub, Icon, color }) => <MCard key={label} className="min-w-0 p-4"><Icon size={20} style={{ color }} /><div className={`${mono} mt-2 text-[25px] font-bold`}>{value}</div><div className="truncate text-[11.5px] font-semibold text-[var(--color-text-secondary)]">{label}</div>{sub && <div className="truncate text-[10.5px] text-[var(--color-text-muted)]">{sub}</div>}</MCard>)}</div>
    {w && <MCard className="mt-3 grid grid-cols-3 divide-x divide-[var(--color-border-light)] p-3 text-center">
      <div><div className={`${mono} text-[17px] font-bold text-[var(--color-success)]`}>+{w.hires_month}</div><div className="text-[10.5px] text-[var(--color-text-muted)]">Tuyển mới tháng</div></div>
      <div><div className={`${mono} text-[17px] font-bold text-[#f47230]`}>−{w.exits_month}</div><div className="text-[10.5px] text-[var(--color-text-muted)]">Nghỉ việc tháng</div></div>
      <div><div className={`${mono} text-[17px] font-bold`}>{fmtNum(w.turnover_12m, 1)}%</div><div className="text-[10.5px] text-[var(--color-text-muted)]">Nghỉ việc 12 tháng</div></div>
    </MCard>}
    {payroll && <MCard className="mt-3 flex items-center gap-3 p-4"><Wallet size={20} className="text-[var(--color-accent)]" /><div className="min-w-0 flex-1"><div className="text-[11.5px] text-[var(--color-text-muted)]">Quỹ lương {shortPeriod(payroll.period)} · {payroll.people} người</div><div className={`${mono} text-[18px] font-bold`}>{fmtMoney(payroll.gross)}</div></div></MCard>}
    <button onClick={onOpenDashboard} className="mt-3 flex w-full items-center gap-3 rounded-[16px] bg-[var(--color-accent)] p-4 text-left text-white"><BarChart3 size={22} /><div className="flex-1"><div className="text-[13.5px] font-bold">Xem Dashboard đầy đủ</div><div className="text-[11.5px] opacity-85">Biểu đồ nhân sự, chấm công, nghỉ phép, lương, KPI</div></div><ChevronRight size={18} /></button>
    <MCard className="mt-4 p-4"><div className="text-[13.5px] font-bold">Cần xử lý</div><div className="mt-3 flex flex-col gap-2">
      {alerts.map((a) => <button key={a.text} onClick={a.onClick} disabled={!a.onClick} className={cn("flex items-center gap-2 rounded-[10px] p-3 text-left text-[12px]", toneBg[a.tone])}><a.Icon size={17} className={cn("flex-none", toneFg[a.tone])} /><span className="flex-1">{a.text}</span>{a.onClick && <ChevronRight size={15} className="text-[var(--color-text-lighter)]" />}</button>)}
      {alerts.length === 0 && <div className="flex items-center gap-2 py-2 text-[12px] text-[var(--color-text-muted)]"><CheckCircle2 size={17} className="text-[var(--color-success)]" /> Không có cảnh báo quan trọng.</div>}
    </div></MCard>
    {c?.available && c.late_today.length > 0 && <MCard className="mt-4 p-4"><div className="mb-2 text-[13.5px] font-bold">Đi trễ hôm nay</div><div className="divide-y divide-[var(--color-border-light)]">{c.late_today.slice(0, 8).map((p) => <div key={p.id} className="flex items-center justify-between py-2 text-[12px]"><div className="min-w-0"><div className="truncate font-semibold">{p.name}</div><div className="text-[11px] text-[var(--color-text-muted)]">{p.code} · vào {p.time_in.slice(0, 5)}</div></div><MBadge tone="warning">Trễ {p.minutes} phút</MBadge></div>)}</div>{c.late_today.length > 8 && <div className="mt-1 text-[11px] text-[var(--color-text-muted)]">+{c.late_today.length - 8} người khác — xem Dashboard</div>}</MCard>}
  </MBody></div>;
}

function Employees() {
  const { data } = useQuery(() => fetchAllEmployees(), []);
  const [query, setQuery] = useState("");
  const rows = useMemo(() => (data?.data ?? []).filter((e) => `${e.name} ${e.code} ${e.phone ?? ""}`.toLowerCase().includes(query.toLowerCase())), [data, query]);
  return <div className="flex h-full flex-col"><MHeader title="Nhân sự" subtitle={`${data?.total ?? 0} hồ sơ`} /><MBody>
    <div className="mb-3 flex h-11 items-center gap-2 rounded-[12px] border border-[var(--color-border)] bg-white px-3"><Search size={17} className="text-[var(--color-text-lighter)]" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm tên, mã hoặc SĐT" className="h-full flex-1 bg-transparent text-[13px] outline-none" /></div>
    <MCard className="divide-y divide-[var(--color-border-light)]">{rows.slice(0, 100).map((e) => <div key={e.id} className="flex items-center gap-3 p-3"><div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#e8f0fb] text-[12px] font-bold text-[var(--color-accent)]">{e.code.slice(-3)}</div><div className="min-w-0 flex-1"><div className="truncate text-[13px] font-semibold">{e.name}</div><div className="truncate text-[11.5px] text-[var(--color-text-muted)]">{e.code} · {e.position || "Chưa có chức vụ"}</div></div><MBadge tone={e.status === "Đang làm việc" ? "success" : "muted"}>{e.status}</MBadge></div>)}</MCard>
    {rows.length > 100 && <div className="mt-2 text-center text-[11px] text-[var(--color-text-muted)]">Đang hiển thị 100 kết quả đầu. Hãy tìm kiếm để thu hẹp.</div>}
  </MBody></div>;
}

function Attendance() {
  const date = today();
  const [period, setPeriod] = useState(currentPeriod());
  const { data: employees } = useQuery(() => fetchAllEmployees(), []);
  const { data: checkins } = useQuery(() => fetchCheckins(date), [date]);
  const { data: monthly, isLoading: monthlyLoading } = useQuery(() => fetchAttendance(period), [period]);
  const active = (employees?.data ?? []).filter((e) => e.status === "Đang làm việc");
  const byEmployee = new Map((checkins?.data ?? []).map((c) => [c.employee_id, c]));
  const missing = active.filter((e) => !byEmployee.has(e.id));
  const [year, month] = period.split("-").map(Number);
  const monthDays = Array.from({ length: year && month ? new Date(year, month, 0).getDate() : 0 }, (_, index) => {
    const day = index + 1;
    return { day, sunday: new Date(year, month - 1, day).getDay() === 0 };
  });
  return <div className="flex h-full flex-col"><MHeader title="Bảng chấm công" subtitle={`Kỳ ${period.split("-").reverse().join("/")}`} /><MBody>
    <label className="mb-3 flex items-center justify-between rounded-[12px] border border-[var(--color-border)] bg-white px-3 py-2 text-[12px]"><span className="font-semibold">Chọn tháng</span><input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 rounded-[8px] border border-[var(--color-border)] px-2 text-[12px]" /></label>
    <div className="mb-2 text-[13px] font-bold">Giờ công và tăng ca từng ngày</div>
    {monthlyLoading && <MCard className="mb-3 flex justify-center p-6"><Loader2 size={20} className="animate-spin text-[var(--color-accent)]" /></MCard>}
    <div className="mb-5 flex flex-col gap-3">{(monthly?.data ?? []).map((row) => <MCard key={row.id} className="overflow-hidden p-3">
      <div className="mb-2 flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-[12.5px] font-semibold">{row.employee_name}</div><div className="text-[10.5px] text-[var(--color-text-muted)]">{row.employee_code}</div></div><div className="text-right"><div className={`${mono} text-[12px] font-bold`}>{row.work_hours}h công</div><div className={`${mono} text-[10.5px] text-[var(--color-accent)]`}>{row.overtime_hours || 0}h OT</div></div></div>
      <div className="overflow-x-auto pb-1"><div className="flex w-max gap-1">{monthDays.map(({ day, sunday }) => {
        const detail = row.daily?.find((item) => item.day === day);
        return <div key={day} className={cn("w-[70px] flex-none rounded-[7px] border px-1.5 py-1 text-center", sunday ? "border-rose-200 bg-rose-50" : "border-[var(--color-border-light)] bg-[var(--color-page-bg)]")}><div className={cn("text-[10px] font-bold", sunday ? "text-rose-700" : "text-[var(--color-text-muted)]")}>{String(day).padStart(2, "0")}{sunday ? " · CN" : ""}</div><div className={`${mono} mt-0.5 text-[10.5px]`}>C {detail?.work_hours || 0}h</div><div className={`${mono} text-[10.5px] text-[var(--color-accent)]`}>OT {detail?.overtime_hours || 0}h</div></div>;
      })}</div></div>
    </MCard>)}</div>
    {!monthlyLoading && !(monthly?.data ?? []).length && <MCard className="mb-5 p-5 text-center text-[12px] text-[var(--color-text-muted)]">Chưa có bảng công kỳ này.</MCard>}
    <div className="mb-2 text-[13px] font-bold">Chấm công hôm nay · {date.split("-").reverse().join("/")}</div>
    <div className="mb-3 grid grid-cols-2 gap-3"><MCard className="p-4"><div className={`${mono} text-[24px] font-bold text-[var(--color-success)]`}>{byEmployee.size}</div><div className="text-[11.5px] text-[var(--color-text-muted)]">Đã chấm vào</div></MCard><MCard className="p-4"><div className={`${mono} text-[24px] font-bold text-[var(--color-danger)]`}>{missing.length}</div><div className="text-[11.5px] text-[var(--color-text-muted)]">Chưa ghi nhận</div></MCard></div>
    <div className="mb-2 text-[13px] font-bold">Chưa chấm công</div><MCard className="divide-y divide-[var(--color-border-light)]">{missing.slice(0, 100).map((e) => <div key={e.id} className="flex items-center justify-between p-3"><div><div className="text-[12.5px] font-semibold">{e.name}</div><div className="text-[11px] text-[var(--color-text-muted)]">{e.code} · {e.position || "Nhân viên"}</div></div><MBadge tone="danger">Chưa vào</MBadge></div>)}{missing.length === 0 && <div className="p-5 text-center text-[12px] text-[var(--color-text-muted)]">Tất cả nhân viên đã được ghi nhận.</div>}</MCard>
  </MBody></div>;
}

function Approvals() {
  const { data, refetch } = useQuery(() => fetchLeaveRequests(), []);
  const [busy, setBusy] = useState<number | null>(null);
  const rows = (data?.data ?? []).filter((l) => l.can_approve || l.can_reject);
  async function act(row: ApiLeaveRequest, action: "approve" | "reject") {
    const step = action === "approve" ? row.approval_step : row.rejection_step;
    if (!step) return;
    const rejectionReason = action === "reject"
      ? window.prompt("Nhập lý do không duyệt phép để gửi lại cho người làm đơn:")?.trim()
      : undefined;
    if (action === "reject" && !rejectionReason) return;
    setBusy(row.id);
    try { await updateLeaveRequest(row.id, { action, step, rejectionReason }); refetch(); } finally { setBusy(null); }
  }
  return <div className="flex h-full flex-col"><MHeader title="Duyệt nghỉ phép" subtitle={`${rows.length} đơn chờ xử lý`} /><MBody><div className="flex flex-col gap-3">{rows.map((r) => <MCard key={r.id} className="p-4"><div className="flex items-start justify-between gap-2"><div><div className="text-[13.5px] font-bold">{r.employee_name}</div><div className="mt-1 text-[11.5px] text-[var(--color-text-muted)]">{r.type_code} · {r.days} ngày · {r.from_date} → {r.to_date}</div><LeaveMonthStats stats={r.month_stats} /><MaternityLeaveInfo tsKind={r.ts_kind} info={r.maternity_info} /></div><MBadge tone="warning">{r.approval_step === 1 ? "Chờ Tổ trưởng/Trưởng phòng" : r.approval_step === 2 ? "Chờ Nhân sự" : r.approval_step === 3 ? "Chờ BGĐ" : "Có thể từ chối"}</MBadge></div>{r.reason && <div className="mt-2 rounded-[8px] bg-[var(--color-page-bg)] p-2 text-[11.5px]">{r.reason}</div>}<div className="mt-3 flex gap-2">{r.can_reject && <button disabled={busy === r.id} onClick={() => act(r, "reject")} className="flex h-10 flex-1 items-center justify-center gap-1 rounded-[9px] bg-[var(--color-danger-bg)] text-[12px] font-semibold text-[var(--color-danger)]"><X size={15} /> Từ chối</button>}{!r.can_approve && r.can_reject && <button disabled title="Chờ cấp trước duyệt" className="flex h-10 flex-1 items-center justify-center gap-1 rounded-[9px] bg-[var(--color-success)] text-[12px] font-semibold text-white opacity-40"><Check size={15} /> Duyệt</button>}{r.can_approve && <button disabled={busy === r.id} onClick={() => act(r, "approve")} className="flex h-10 flex-1 items-center justify-center gap-1 rounded-[9px] bg-[var(--color-success)] text-[12px] font-semibold text-white disabled:opacity-40">{busy === r.id ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {r.approval_step === 1 ? "Tổ trưởng/Trưởng phòng duyệt" : r.approval_step === 2 ? "Nhân sự duyệt" : "BGĐ duyệt"}</button>}</div></MCard>)}{rows.length === 0 && <MCard className="p-8 text-center text-[12.5px] text-[var(--color-text-muted)]">Không có đơn chờ xử lý.</MCard>}</div></MBody></div>;
}

function Accounts() {
  const { data, refetch } = useQuery(() => fetchAccounts(), []);
  const [busy, setBusy] = useState<number | null>(null);
  const [credential, setCredential] = useState<{ phone: string; password: string; expiresAt: string } | null>(null);
  async function reset(account: ApiAccount) { if (!window.confirm(`Đặt lại mật khẩu cho ${account.phone}?`)) return; setBusy(account.id); try { const result = await resetAccountPassword(account.id); setCredential({ phone: account.phone, password: result.temporaryPassword, expiresAt: result.expiresAt }); refetch(); } finally { setBusy(null); } }
  async function issue(employee: NonNullable<typeof data>["employeesWithoutAccount"][number]) { if (!employee.phone || !window.confirm(`Cấp tài khoản nhân viên cho ${employee.name}?`)) return; setBusy(employee.id); try { const result = await createAccount({ employeeId: employee.id, phone: employee.phone, role: "staff" }); setCredential({ phone: employee.phone, password: result.temporaryPassword, expiresAt: result.expiresAt }); refetch(); } finally { setBusy(null); } }
  async function unbind(account: ApiAccount) { if (!window.confirm(`Gỡ điện thoại "${account.device_label ?? "đã gắn"}" khỏi ${account.employee_name || account.phone}?`)) return; setBusy(account.id); try { await unbindAccountDevice(account.id); refetch(); } finally { setBusy(null); } }
  const resettable = (data?.accounts ?? []).filter((a) => a.role === "lead" || a.role === "staff");
  const bound = (data?.accounts ?? []).filter((a) => a.device_bound_at);
  return <div className="flex h-full flex-col"><MHeader title="Tài khoản nhân viên" subtitle={`${data?.employeesWithoutAccount.length ?? 0} hồ sơ chưa được cấp`} /><MBody>
    {credential && <MCard className="mb-3 border-[var(--color-warning)] bg-[var(--color-warning-bg)] p-4"><div className="flex items-center gap-2 text-[13px] font-bold"><ShieldCheck size={17} /> Mật khẩu tạm — chỉ hiện một lần</div><div className="mt-2 text-[12px]">Tài khoản: <b>{credential.phone}</b></div><div className={`${mono} mt-1 text-[18px] font-bold`}>{credential.password}</div><div className="mt-1 text-[11px] text-[var(--color-text-muted)]">Hết hạn: {new Date(credential.expiresAt).toLocaleString("vi-VN")}</div><button onClick={() => setCredential(null)} className="mt-2 rounded-[8px] bg-white px-3 py-1.5 text-[11px]">Đã ghi nhận</button></MCard>}
    <div className="mb-2 text-[13px] font-bold">Chưa có tài khoản</div><MCard className="divide-y divide-[var(--color-border-light)]">{(data?.employeesWithoutAccount ?? []).slice(0, 30).map((e) => <div key={e.id} className="flex items-center gap-2 p-3"><div className="min-w-0 flex-1"><div className="truncate text-[12.5px] font-semibold">{e.name}</div><div className="text-[11px] text-[var(--color-text-muted)]">{e.code} · {e.phone || "Thiếu SĐT"}</div></div><button disabled={busy === e.id || !e.phone} onClick={() => issue(e)} className="flex h-9 items-center gap-1 rounded-[8px] border border-[var(--color-accent)] px-2.5 text-[11.5px] font-semibold text-[var(--color-accent)] disabled:opacity-35"><Plus size={14} /> Cấp TK</button></div>)}</MCard>
    <div className="mb-2 mt-4 text-[13px] font-bold">Có thể đặt lại mật khẩu</div><MCard className="divide-y divide-[var(--color-border-light)]">{resettable.map((a) => <div key={a.id} className="flex items-center gap-2 p-3"><div className="min-w-0 flex-1"><div className="truncate text-[12.5px] font-semibold">{a.employee_name || a.phone}</div><div className="text-[11px] text-[var(--color-text-muted)]">{a.phone} · {a.role === "lead" ? "Tổ trưởng" : "Nhân viên"}</div></div><button disabled={busy === a.id} onClick={() => reset(a)} className="flex h-9 items-center gap-1 rounded-[8px] border border-[var(--color-border)] px-2.5 text-[11.5px]"><RotateCcw size={14} /> Reset</button></div>)}</MCard>
    <div className="mb-2 mt-4 text-[13px] font-bold">Điện thoại chấm công đã gắn</div><MCard className="divide-y divide-[var(--color-border-light)]">{bound.map((a) => <div key={a.id} className="flex items-center gap-2 p-3"><div className="min-w-0 flex-1"><div className="truncate text-[12.5px] font-semibold">{a.employee_name || a.phone}</div><div className="truncate text-[11px] text-[var(--color-text-muted)]">{a.device_label || "Điện thoại"} · từ {a.device_bound_at?.slice(0, 10).split("-").reverse().join("/")}</div></div><button disabled={busy === a.id} onClick={() => unbind(a)} className="flex h-9 items-center gap-1 rounded-[8px] border border-[var(--color-border)] px-2.5 text-[11.5px]"><Smartphone size={14} /> Gỡ máy</button></div>)}{bound.length === 0 && <div className="p-4 text-center text-[12px] text-[var(--color-text-muted)]">Chưa có điện thoại nào được gắn.</div>}</MCard>
  </MBody></div>;
}

const TABS: { key: HrTab; label: string; icon: typeof Users }[] = [
  { key: "overview", label: "Tổng quan", icon: LayoutDashboard }, { key: "dashboard", label: "Dashboard", icon: BarChart3 },
  { key: "employees", label: "Nhân sự", icon: Users }, { key: "attendance", label: "Chấm công", icon: Clock3 },
  { key: "approvals", label: "Duyệt", icon: ClipboardCheck }, { key: "accounts", label: "TK NV", icon: UserCog },
  { key: "profile", label: "Cá nhân", icon: UserIcon },
];

/** Tab hiển thị theo vai trò. HR: Dashboard mở từ Tổng quan để giữ thanh tab gọn. */
export function managementTabs(mode: ManagementMobileMode): HrTab[] {
  return mode === "director"
    ? ["overview", "dashboard", "employees", "attendance", "approvals", "profile"]
    : ["overview", "employees", "attendance", "approvals", "accounts", "profile"];
}

/** Dashboard HR/BGĐ đầy đủ (dùng lại màn PC, đã responsive) + chọn kỳ. */
function MobileDashboard({ onBack, right }: { onBack?: () => void; right?: React.ReactNode }) {
  const [period, setPeriod] = useState(currentPeriod);
  const options = useMemo(() => recentPeriods(currentPeriod(), 12), []);
  return <div className="flex h-full flex-col"><MHeader title="Dashboard" subtitle="Biến động nhân sự" onBack={onBack} right={<div className="flex items-center gap-2"><select aria-label="Chọn kỳ" value={period} onChange={(e) => setPeriod(e.target.value)} className={`${mono} h-9 rounded-[10px] border border-[var(--color-border)] bg-white px-2 text-[13px] font-semibold`}>{options.map((p) => <option key={p} value={p}>T{Number(p.slice(5))}/{p.slice(0, 4)}</option>)}</select>{right}</div>} /><MBody><DashboardScreen period={period} /></MBody></div>;
}

/** N kỳ YYYY-MM gần nhất, mới nhất trước. */
export function recentPeriods(from: string, n: number): string[] {
  const [y, m] = from.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(y, m - 1 - i, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; });
}

export function HrMobileApp({ mode = "hr" }: { mode?: ManagementMobileMode }) {
  const { value: route, navigate, back } = useAppHistory<{ tab: HrTab; sub: SubScreen }>(
    `management-mobile-${mode}`,
    { tab: "overview", sub: null },
  );
  const { tab, sub } = route;
  const { data: notificationData } = useQuery(() => fetchNotifications(), [mode, tab, sub]);
  const pendingLeaveCount = notificationData?.pendingLeaveCount ?? 0;
  const unread = notificationData?.unread ?? 0;
  const keys = managementTabs(mode);
  const tabs = TABS.filter((item) => keys.includes(item.key));
  const openTab = (key: HrTab) => navigate({ tab: key, sub: null });
  const openSub = (next: Exclude<SubScreen, null>) => navigate({ tab, sub: next });
  const closeSub = () => back({ tab, sub: null });
  const bell = <MobileBellButton unread={unread} onClick={() => openSub("notifications")} />;

  if (sub === "notifications") {
    return <Screen><MobileNotifications onBack={closeSub} actions={{ leave_pending: () => openTab("approvals") }} /></Screen>;
  }
  if (sub === "salary") return <Screen><MobilePayslip onBack={closeSub} /></Screen>;
  if (sub === "dashboard") return <Screen><MobileDashboard onBack={closeSub} /></Screen>;

  const profileMenu: ProfileMenuItem[] = [
    { icon: Bell, label: "Thông báo", onClick: () => openSub("notifications"), badge: unread },
    { icon: ClipboardCheck, label: "Duyệt nghỉ phép", onClick: () => openTab("approvals"), badge: pendingLeaveCount },
    ...(mode === "hr" ? [
      { icon: BarChart3, label: "Dashboard nhân sự", onClick: () => openSub("dashboard") },
      { icon: Wallet, label: "Phiếu lương của tôi", onClick: () => openSub("salary") },
    ] : []),
  ];
  const content = tab === "overview" ? <Overview mode={mode} right={bell} onOpenDashboard={() => (mode === "director" ? openTab("dashboard") : openSub("dashboard"))} onOpenApprovals={() => openTab("approvals")} />
    : tab === "dashboard" ? <MobileDashboard right={bell} />
    : tab === "employees" ? <Employees /> : tab === "attendance" ? <Attendance /> : tab === "approvals" ? <Approvals />
    : tab === "profile" ? <MobileProfile menu={profileMenu} /> : <Accounts />;
  return <Screen><div key={tab} className="flex min-h-0 flex-1 flex-col">{content}</div><nav className="flex flex-none border-t border-[var(--color-border)] bg-white/95 px-1 pt-2" style={{ paddingBottom: "calc(env(safe-area-inset-bottom,0px) + 8px)" }}>{tabs.map((item) => { const active = item.key === tab; const badge = item.key === "approvals" ? pendingLeaveCount : item.key === "profile" ? unread : 0; return <button key={item.key} onClick={() => openTab(item.key)} className="relative flex min-w-0 flex-1 flex-col items-center gap-1 py-1"><item.icon size={21} className={cn(active ? "text-[var(--color-accent)]" : "text-[var(--color-text-lighter)]")} />{badge > 0 && <span className="absolute left-1/2 top-0 ml-2 flex min-w-4 items-center justify-center rounded-full bg-[var(--color-danger)] px-1 text-[9px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}<span className={cn("truncate text-[9.5px] font-semibold", active ? "text-[var(--color-accent)]" : "text-[var(--color-text-lighter)]")}>{item.label}</span></button>; })}</nav></Screen>;
}

function Screen({ children }: { children: React.ReactNode }) {
  return <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--color-page-bg)]">{children}</div>;
}

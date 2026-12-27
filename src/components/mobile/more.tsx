"use client";

import { LeaveMonthStats } from "@/components/leave/leave-month-stats";
import { MaternityLeaveInfo } from "@/components/leave/maternity-leave";
import { useState } from "react";
import {
  Check, X, Loader2, TrendingUp, TrendingDown, Download, Send, Award, Bell,
  CalendarClock, CheckCircle2, XCircle, LogOut, ChevronRight, FileText,
  User as UserIcon, Shield, Phone, Building2, Baby, KeyRound,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@/lib/hooks";
import {
  fetchLeaveRequests, updateLeaveRequest, fetchMySalary, fetchKpi, fetchRewards,
  fetchDailyReports, createDailyReport, fetchNotifications,
  type ApiLeaveRequest, type ApiNotification,
} from "@/lib/api";
import { formatMoney, formatDate, getInitials } from "@/lib/utils";
import { computeSalary } from "@/lib/salary-compute";
import { MCard, MHeader, MButton, MBadge, MBody, mono } from "./primitives";
import { PushReminderCard } from "./push-reminder";
import { MyShiftsCard } from "./my-shifts";
import { type Go, currentPeriod, todayLabel } from "./nav";

const ROLE_LABEL: Record<string, string> = { director: "Giám đốc", super: "Ban giám đốc", hr: "Nhân sự", lead: "Tổ trưởng", staff: "Nhân viên" };
const LEAVE_LABEL: Record<string, string> = { PN: "Phép năm", PB: "Phép bệnh", VR: "Việc riêng", TS: "Phép thai sản", PC: "Phép cưới", PT: "Phép tang", TNLD: "Tai nạn LĐ" };

/* ---------------- Duyệt đơn ---------------- */
export function MobileApprovals({ go }: { go: Go }) {
  const { data, refetch } = useQuery(() => fetchLeaveRequests(), []);
  const [busy, setBusy] = useState<number | null>(null);
  const pending = (data?.data ?? []).filter((r: ApiLeaveRequest) => r.can_approve || r.can_reject);

  async function act(row: ApiLeaveRequest, action: "approve" | "reject") {
    const step = action === "approve" ? row.approval_step : row.rejection_step;
    if (!step) return;
    const rejectionReason = action === "reject"
      ? window.prompt("Nhập lý do không duyệt phép để gửi lại cho người làm đơn:")?.trim()
      : undefined;
    if (action === "reject" && !rejectionReason) return;
    setBusy(row.id);
    try { await updateLeaveRequest(row.id, { action, step, rejectionReason }); } finally { setBusy(null); refetch(); }
  }

  return (
    <div className="flex h-full flex-col">
      <MHeader title="Duyệt đơn" subtitle={`${pending.length} đơn chờ xử lý`} onBack={() => go("home", { back: true })} />
      <MBody>
        <div className="flex flex-col gap-3.5">
          {pending.length === 0 ? (
            <MCard className="flex flex-col items-center gap-2 p-8 text-center">
              <Check size={28} className="text-[var(--color-success)]" />
              <div className="text-[12.5px] text-[var(--color-text-muted)]">Không có đơn nào chờ duyệt.</div>
            </MCard>
          ) : pending.map((r: ApiLeaveRequest) => (
            <MCard key={r.id} className="p-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-[42px] w-[42px] items-center justify-center rounded-[12px] bg-[var(--color-navy)] text-[14px] font-bold text-white">{getInitials(r.employee_name)}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-bold">{r.employee_name}</div>
                  <div className="truncate text-[11.5px] text-[var(--color-text-muted)]">Mã {r.employee_code}</div>
                  <LeaveMonthStats stats={r.month_stats} /><MaternityLeaveInfo tsKind={r.ts_kind} info={r.maternity_info} />
                </div>
                <MBadge tone="accent">{LEAVE_LABEL[r.type_code] ?? r.type_code}</MBadge>
              </div>
              <div className="mt-3 flex gap-4 rounded-[11px] bg-[var(--color-page-bg)] px-3 py-2.5">
                <div><div className="text-[11px] text-[var(--color-text-lighter)]">Thời gian</div><div className={`${mono} mt-0.5 text-[13px] font-semibold`}>{formatDate(r.from_date)}{r.to_date && r.to_date !== r.from_date ? ` → ${formatDate(r.to_date)}` : ""}</div></div>
                <div><div className="text-[11px] text-[var(--color-text-lighter)]">Số ngày</div><div className={`${mono} mt-0.5 text-[13px] font-semibold`}>{r.days} ngày</div></div>
              </div>
              {r.reason && <div className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--color-text-muted)]">“{r.reason}”</div>}
              <div className="mt-3 flex gap-2.5">
                {r.can_reject && <button onClick={() => act(r, "reject")} disabled={busy !== null} className="flex h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[11px] border border-[#f0c9c4] bg-[#fdf4f3] text-[13px] font-bold text-[var(--color-danger)] disabled:opacity-50">
                  {busy === r.id ? <Loader2 size={16} className="animate-spin" /> : <X size={16} />} Từ chối
                </button>}
                {!r.can_approve && r.can_reject && <button disabled title="Chờ cấp trước duyệt" className="flex h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[11px] bg-[var(--color-success)] text-[13px] font-bold text-white opacity-40">
                  <Check size={16} /> Duyệt
                </button>}
                {r.can_approve && <button onClick={() => act(r, "approve")} disabled={busy !== null} className="flex h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[11px] bg-[var(--color-success)] text-[13px] font-bold text-white disabled:opacity-50">
                  {busy === r.id ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Duyệt
                </button>}
              </div>
            </MCard>
          ))}
        </div>
      </MBody>
    </div>
  );
}

/* ---------------- Phiếu lương ---------------- */
export function MobilePayslip({ onBack }: { onBack?: () => void } = {}) {
  const [period, setPeriod] = useState(currentPeriod);
  const { data } = useQuery(() => fetchMySalary(period), [period]);
  const row = data?.data ?? null;
  const s = row ? computeSalary(row) : null;
  const salaryInfo: [string, number][] = s ? [
    ["Lương cơ bản", s.base], ["Trách nhiệm", s.responsibility], ["Phụ cấp", s.allowance],
    ["Chuyên cần", s.attendanceBonus], ["Hỗ trợ xăng xe", s.gasAllowanceMonth], ["Tổng lương", s.totalMonthly],
  ] : [];
  const workInfo: [string, number][] = s ? [
    ["Ngày làm thực tế", s.actualDays], ["Giờ TC ngày thường", s.otWeekdayHours],
    ["Giờ TC chủ nhật", s.otSundayHours], ["Giờ TC ngày lễ", s.otHolidayHours],
    ["Phép năm (ngày)", s.leaveDays], ["Ngày xăng xe", s.gasDays], ["Số người phụ thuộc", s.dependents],
  ] : [];
  const income: [string, number][] = s ? [
    ["Lương ngày công", s.workSalary], ["Trách nhiệm", s.responsibilityActual], ["Phụ cấp", s.allowanceActual],
    ["Chuyên cần", s.attendanceActual], ["Tăng ca ngày thường", s.otWeekday], ["Tăng ca chủ nhật", s.otSunday],
    ["Tăng ca ngày lễ", s.otHoliday], ["Thưởng", s.bonus], ["Phụ cấp cơm", s.mealAllowance],
    ["Phụ cấp xăng xe", s.gasAllowanceActual], ["Phụ cấp ca đêm", s.nightAllowance], ["Lương phép năm", s.leavePay],
    ["Tổng cộng (1)", s.totalIncome],
  ] : [];
  const deduct: [string, number][] = s ? [
    ["Trừ BHXH (8%)", s.bhxh], ["Trừ BHYT (1,5%)", s.bhyt], ["Trừ BHTN (1%)", s.bhtn],
    ["Tiền ĐPCĐ", s.unionDues], ["Tạm ứng (CK)", s.advanceCk], ["Tạm ứng (TM)", s.advanceTm],
    ["TNCN", s.pit], ["Nợ khác", s.companyDebt],
    ["Tổng cộng (2)", s.insuranceTotal + s.unionDues + s.advance + s.companyDebt + s.pit],
  ] : [];

  const detailRows = (items: [string, number][], raw = false) => items.map(([label, value], index) => {
    const isTotal = index === items.length - 1 && label.startsWith("Tổng");
    return (
      <div key={label} className={`flex justify-between gap-4 py-1.5 ${isTotal ? "mt-1 border-t border-[var(--color-border)] pt-2 font-bold" : ""}`}>
        <span className="text-[13px] text-[var(--color-text-muted)]">{label}</span>
        <span className={`${mono} shrink-0 text-[13px] font-semibold`}>{raw ? value : value.toLocaleString("vi-VN")}</span>
      </div>
    );
  });

  return (
    <div className="flex h-full flex-col">
      <MHeader title="Phiếu lương" onBack={onBack} right={<input aria-label="Chọn kỳ lương" type="month" value={period} max={currentPeriod()} onChange={(e) => setPeriod(e.target.value)} className={`${mono} max-w-[138px] rounded-[10px] border border-[var(--color-border)] bg-white px-2.5 py-1.5 text-[13px] font-semibold`} />} />
      <MBody>
        {!s ? (
          <MCard className="p-8 text-center text-[12.5px] text-[var(--color-text-muted)]">Chưa có phiếu lương kỳ này.</MCard>
        ) : (
          <div className="flex flex-col gap-3.5">
            <div className="px-1 text-[13px] text-[var(--color-text-muted)]">
              <div className="font-semibold text-[var(--color-text-primary)]">Phiếu lương — {row?.name}</div>
              <div>Kỳ {period.slice(5)}/{period.slice(0, 4)} · {row?.department_name ?? ""} · Mã NV: {row?.code}</div>
            </div>
            <div className="rounded-[20px] p-5 text-white shadow-[0_12px_24px_rgba(15,47,90,0.25)]" style={{ background: "linear-gradient(135deg,#0f2f5a,#1e6fd0)" }}>
              <div className="text-[12.5px] text-white/78">Thực nhận kỳ {period.slice(5)}/{period.slice(0, 4)}</div>
              <div className={`${mono} mt-1.5 text-[32px] font-bold`}>{formatMoney(s.netPay)}</div>
              <div className="mt-3.5 flex gap-6 border-t border-white/20 pt-3.5">
                <div><div className="text-[11px] text-white/70">Tổng thu nhập</div><div className={`${mono} mt-0.5 text-[14px] font-semibold`}>{s.totalIncome.toLocaleString("vi-VN")}</div></div>
                <div><div className="text-[11px] text-white/70">Khấu trừ</div><div className={`${mono} mt-0.5 text-[14px] font-semibold`}>{(s.insuranceTotal + s.unionDues + s.advance + s.companyDebt + s.pit).toLocaleString("vi-VN")}</div></div>
              </div>
            </div>
            <div className="grid gap-3.5 md:grid-cols-2">
              <MCard className="p-4">
                <div className="mb-2 text-[12px] font-bold uppercase text-[var(--color-accent)]">I. Thông tin lương</div>
                {detailRows(salaryInfo)}
              </MCard>
              <MCard className="p-4">
                <div className="mb-2 text-[12px] font-bold uppercase text-[var(--color-accent)]">II. Ngày công</div>
                {detailRows(workInfo, true)}
              </MCard>
              <MCard className="p-4">
                <div className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase text-[var(--color-success)]"><TrendingUp size={15} /> III. Thu nhập trong tháng</div>
                {detailRows(income)}
              </MCard>
              <MCard className="p-4">
                <div className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase text-[var(--color-danger)]"><TrendingDown size={15} /> IV. Các khoản trừ</div>
                {detailRows(deduct)}
              </MCard>
            </div>
            <MButton tone="ghost" className="text-[var(--color-accent)]" onClick={() => window.print()}><Download size={18} /> Tải phiếu lương (PDF)</MButton>
          </div>
        )}
      </MBody>
    </div>
  );
}

/* ---------------- Báo cáo ngày ---------------- */
export function MobileReport({ go }: { go: Go }) {
  const { user } = useAuth();
  const empId = user?.employeeId ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const { data, refetch } = useQuery(() => fetchDailyReports(today), [today]);
  const mine = (data?.data ?? []).filter((r) => r.employee_id === empId);
  const [content, setContent] = useState("");
  const [qty, setQty] = useState(0);
  const [ng, setNg] = useState(0);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setErr(null);
    if (!content.trim()) { setErr("Nhập nội dung công việc."); return; }
    setSaving(true);
    try {
      await createDailyReport({ date: today, content: content.trim(), quantity: qty, ng_count: ng, note: note.trim() || undefined });
      setContent(""); setQty(0); setNg(0); setNote(""); refetch();
    } catch (e) { setErr((e as Error).message || "Gửi báo cáo thất bại."); } finally { setSaving(false); }
  }

  return (
    <div className="flex h-full flex-col bg-white">
      <MHeader title="Báo cáo ngày" subtitle={todayLabel()} plain onBack={() => go("home", { back: true })} />
      <MBody>
        <div className="flex flex-col gap-4">
          <div className="flex gap-2.5">
            <div className="flex-1 rounded-[14px] bg-[#e8f0fb] p-3"><div className={`${mono} text-[20px] font-bold text-[var(--color-accent)]`}>{mine.length}</div><div className="text-[11px] text-[var(--color-text-muted)]">Báo cáo hôm nay</div></div>
            <div className="flex-1 rounded-[14px] bg-[var(--color-success-bg)] p-3"><div className={`${mono} text-[20px] font-bold text-[var(--color-success)]`}>{mine.reduce((a, r) => a + (r.quantity || 0), 0)}</div><div className="text-[11px] text-[var(--color-text-muted)]">Sản lượng</div></div>
          </div>
          <div>
            <div className="mb-2 text-[12.5px] font-bold text-[var(--color-text-secondary)]">Công việc hôm nay</div>
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} placeholder="Mô tả công việc đã làm…" className="w-full rounded-[12px] border border-[var(--color-border)] p-3 text-[13.5px] outline-none focus:border-[var(--color-accent)]" />
          </div>
          <div className="flex gap-3">
            <div className="flex-1"><div className="mb-2 text-[12.5px] font-bold text-[var(--color-text-secondary)]">Sản lượng</div><input type="number" min={0} value={qty} onChange={(e) => setQty(Number(e.target.value))} className={`${mono} h-11 w-full rounded-[12px] border border-[var(--color-border)] px-3 text-[15px] font-semibold outline-none focus:border-[var(--color-accent)]`} /></div>
            <div className="flex-1"><div className="mb-2 text-[12.5px] font-bold text-[var(--color-text-secondary)]">Hàng lỗi (NG)</div><input type="number" min={0} value={ng} onChange={(e) => setNg(Number(e.target.value))} className={`${mono} h-11 w-full rounded-[12px] border border-[var(--color-border)] px-3 text-[15px] font-semibold outline-none focus:border-[var(--color-accent)]`} /></div>
          </div>
          <div>
            <div className="mb-2 text-[12.5px] font-bold text-[var(--color-text-secondary)]">Vướng mắc <span className="font-medium text-[var(--color-text-lighter)]">(nếu có)</span></div>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="VD: thiếu phôi thép…" className="w-full rounded-[12px] border border-[var(--color-border)] p-3 text-[13.5px] outline-none focus:border-[var(--color-accent)]" />
          </div>
          {err && <div className="rounded-[10px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{err}</div>}
          <MButton onClick={submit} disabled={saving}>{saving ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />} Gửi báo cáo</MButton>

          {mine.length > 0 && (
            <div>
              <div className="mb-2 text-[12.5px] font-bold text-[var(--color-text-secondary)]">Báo cáo hôm nay</div>
              <div className="flex flex-col gap-2">
                {mine.map((r) => (
                  <div key={r.id} className="flex items-center gap-2.5 border-b border-[var(--color-border-light)] pb-2 last:border-0">
                    <div className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-[var(--color-success-bg)]"><Check size={16} className="text-[var(--color-success)]" /></div>
                    <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-semibold">{r.content}</div><div className="text-[11.5px] text-[var(--color-text-muted)]">SL {r.quantity} · NG {r.ng_count}</div></div>
                    <MBadge tone={r.status === "verified" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{r.status === "verified" ? "Đã duyệt" : r.status === "rejected" ? "Từ chối" : "Chờ"}</MBadge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </MBody>
    </div>
  );
}

/* ---------------- KPI ---------------- */
export function MobileKpi() {
  const { user } = useAuth();
  const empId = user?.employeeId ?? null;
  const period = currentPeriod();
  const { data } = useQuery(empId ? () => fetchKpi(period) : null, [empId, period]);
  const { data: rw } = useQuery(empId ? () => fetchRewards(period) : null, [empId, period]);
  const k = data?.data?.find((x) => x.employee_id === empId);
  const reward = (rw?.data ?? []).find((x) => x.employee_id === empId);
  const parts: [string, number][] = k ? [["Năng suất", k.ns], ["Chất lượng", k.cl], ["Chuyên cần", k.bc], ["Đánh giá", k.dg]] : [];
  const pct = k ? Math.min(100, (k.score / 10) * 100) : 0;
  const circ = 2 * Math.PI * 48;

  return (
    <div className="flex h-full flex-col">
      <MHeader title="KPI cá nhân" right={<MBadge tone="accent">Kỳ {period.slice(5)}/{period.slice(0, 4)}</MBadge>} />
      <MBody>
        {!k ? (
          <MCard className="p-8 text-center text-[12.5px] text-[var(--color-text-muted)]">Chưa có điểm KPI kỳ này.</MCard>
        ) : (
          <div className="flex flex-col gap-3.5">
            <MCard className="flex items-center gap-4 p-5">
              <div className="relative h-28 w-28 flex-none">
                <svg width="112" height="112" viewBox="0 0 112 112">
                  <circle cx="56" cy="56" r="48" fill="none" stroke="var(--color-page-bg)" strokeWidth="12" />
                  <circle cx="56" cy="56" r="48" fill="none" stroke="var(--color-success)" strokeWidth="12" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - pct / 100)} transform="rotate(-90 56 56)" />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center"><div className={`${mono} text-[28px] font-bold`}>{k.score.toFixed(1)}</div><div className="text-[10px] text-[var(--color-text-lighter)]">/ 10</div></div>
              </div>
              <div className="flex-1">
                {k.rank && <MBadge tone="success">Xếp hạng {k.rank}</MBadge>}
                <div className="mt-2.5 text-[13px] text-[var(--color-text-muted)]">Kỳ đánh giá</div>
                <div className={`${mono} text-[20px] font-bold text-[var(--color-accent)]`}>{period.slice(5)}/{period.slice(0, 4)}</div>
              </div>
            </MCard>
            <MCard className="p-4">
              <div className="mb-3.5 text-[13.5px] font-bold">Điểm thành phần</div>
              {parts.map(([l, v]) => (
                <div key={l} className="mb-3 last:mb-0">
                  <div className="mb-1.5 flex justify-between"><span className="text-[12.5px] text-[var(--color-text-muted)]">{l}</span><span className={`${mono} text-[12.5px] font-bold`}>{v?.toFixed(1) ?? "—"}</span></div>
                  <div className="h-[7px] overflow-hidden rounded-[6px] bg-[var(--color-page-bg)]"><div className="h-full bg-[var(--color-accent)]" style={{ width: `${Math.min(100, ((v ?? 0) / 10) * 100)}%` }} /></div>
                </div>
              ))}
            </MCard>
            {reward && (
              <div className="flex items-center gap-2.5 rounded-[14px] border border-[#f0dcc0] p-3.5" style={{ background: "linear-gradient(135deg,#faf0e6,#fdf7ee)" }}>
                <div className="flex h-[38px] w-[38px] items-center justify-center rounded-[11px] bg-[var(--color-warning)]"><Award size={20} className="text-white" /></div>
                <div className="flex-1"><div className="text-[13px] font-bold text-[#8a5a12]">{reward.reason || "Được ghi nhận khen thưởng"}</div>{reward.amount ? <div className="text-[11.5px] text-[#a2792f]">Thưởng {formatMoney(reward.amount)}</div> : null}</div>
              </div>
            )}
          </div>
        )}
      </MBody>
    </div>
  );
}

/* ---------------- Thông báo ---------------- */
const NOTIF_BG: Record<string, string> = { warning: "var(--color-warning-bg)", danger: "var(--color-danger-bg)", accent: "#e8f0fb", success: "var(--color-success-bg)" };
const NOTIF_FG: Record<string, string> = { warning: "var(--color-warning)", danger: "var(--color-danger)", accent: "var(--color-accent)", success: "var(--color-success)" };
const NOTIF_ICON = { leave_pending: CalendarClock, leave_approved: CheckCircle2, leave_rejected: XCircle, report: FileText, maternity_checkup: Baby };

function groupNotifs(items: ApiNotification[]) {
  const dayMs = 24 * 3600 * 1000;
  const now = Date.now();
  const ts = (at: string) => new Date(at.replace(" ", "T") + "Z").getTime();
  return [
    { group: "Hôm nay", items: items.filter((n) => now - ts(n.at) < dayMs) },
    { group: "Trước đó", items: items.filter((n) => now - ts(n.at) >= dayMs) },
  ].filter((g) => g.items.length > 0);
}

function relTime(at: string): string {
  const t = new Date(at.includes("T") ? at : at.replace(" ", "T") + "Z").getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Date.now() - t;
  const m = Math.round(diff / 60000);
  if (m < 1) return "Vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const d = Math.round(h / 24);
  return d === 1 ? "Hôm qua" : `${d} ngày trước`;
}

export type NotifActions = Partial<Record<ApiNotification["kind"], () => void>>;

export function MobileNotifications({ onBack, actions = {} }: { onBack: () => void; actions?: NotifActions }) {
  const { data, isLoading } = useQuery(() => fetchNotifications(), []);
  const items = data?.data ?? [];
  const groups = groupNotifs(items);
  const unread = items.filter((n) => n.unread).length;

  return (
    <div className="flex h-full flex-col">
      <MHeader title="Thông báo" subtitle={unread > 0 ? `${unread} thông báo mới` : undefined} plain onBack={onBack} />
      <MBody>
        {isLoading && !data ? (
          <div className="flex justify-center py-10 text-[var(--color-text-muted)]"><Loader2 size={20} className="animate-spin" /></div>
        ) : items.length === 0 ? (
          <MCard className="flex flex-col items-center gap-2 p-8 text-center">
            <Bell size={26} className="text-[var(--color-text-lighter)]" />
            <div className="text-[12.5px] text-[var(--color-text-muted)]">Chưa có thông báo nào.</div>
          </MCard>
        ) : (
          <div className="flex flex-col gap-2">
            {groups.map((sec) => (
              <div key={sec.group}>
                <div className="px-0.5 py-2 text-[11px] font-bold uppercase tracking-wide text-[var(--color-text-lighter)]">{sec.group}</div>
                <div className="flex flex-col gap-2">
                  {sec.items.map((n) => {
                    const Icon = NOTIF_ICON[n.kind] ?? Bell;
                    const action = actions[n.kind];
                    return (
                      <MCard key={n.id} className="flex cursor-default gap-2.5 p-3.5" style={n.unread ? { borderLeft: `3px solid ${NOTIF_FG[n.tone]}` } : undefined}>
                        <div className="flex h-9 w-9 flex-none items-center justify-center rounded-[10px]" style={{ background: NOTIF_BG[n.tone] }}><Icon size={18} style={{ color: NOTIF_FG[n.tone] }} /></div>
                        <button onClick={action} disabled={!action} className="flex-1 text-left disabled:cursor-default">
                          <div className="text-[13px] font-bold text-[var(--color-text-primary)]">{n.title}</div>
                          <div className="mt-0.5 text-[12px] leading-snug text-[var(--color-text-muted)]">{n.body}</div>
                          <div className="mt-1 text-[11px] text-[var(--color-text-lighter)]">{relTime(n.at)}</div>
                        </button>
                        {action ? <ChevronRight size={16} className="mt-2.5 flex-none text-[var(--color-text-lighter)]" /> : n.unread && <span className="mt-1 h-2 w-2 flex-none rounded-full bg-[var(--color-accent)]" />}
                      </MCard>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="pt-2 text-center text-[11px] text-[var(--color-text-lighter)]"><Bell size={13} className="mb-1 inline" /> Thông báo đẩy (push) sẽ bổ sung sau</div>
          </div>
        )}
      </MBody>
    </div>
  );
}

/** Nút chuông có chấm/badge số thông báo mới — đặt ở góc phải header. */
export function MobileBellButton({ onClick, unread }: { onClick: () => void; unread: number }) {
  return (
    <button onClick={onClick} aria-label="Thông báo" className="relative flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--color-page-bg)] text-[var(--color-text-secondary)]">
      <Bell size={19} />
      {unread > 0 && <span className="absolute -right-1 -top-1 flex min-w-[17px] items-center justify-center rounded-full bg-[var(--color-danger)] px-1 text-[9.5px] font-bold leading-[17px] text-white">{unread > 99 ? "99+" : unread}</span>}
    </button>
  );
}

/* ---------------- Cá nhân ---------------- */
export type ProfileMenuItem = { icon: typeof UserIcon; label: string; onClick: () => void; badge?: number };

/**
 * Màn "Cá nhân" dùng chung cho mọi vai trò trên mobile: thông tin tài khoản,
 * menu tắt, đổi mật khẩu (thật, gọi /auth/change-password) và đăng xuất.
 */
export function MobileProfile({ menu }: { menu: ProfileMenuItem[] }) {
  const { user, roleMeta, logout } = useAuth();
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <MHeader title="Cá nhân" subtitle="Tài khoản & cài đặt" />
      <MBody>
        <div className="flex flex-col gap-3.5">
          <MCard className="flex items-center gap-3.5 p-4">
            <div className="flex h-16 w-16 flex-none items-center justify-center rounded-[18px] bg-[var(--color-navy)] text-[22px] font-bold text-white">{getInitials(user?.name ?? "")}</div>
            <div className="min-w-0">
              <div className="truncate text-[17px] font-extrabold">{user?.name ?? "Nhân viên"}</div>
              <div className="mt-0.5"><MBadge tone="accent">{roleMeta?.label ?? ROLE_LABEL[user?.role ?? "staff"] ?? user?.role}</MBadge></div>
            </div>
          </MCard>

          <MCard className="px-4">
            <InfoRow icon={<Phone size={17} className="text-[var(--color-text-lighter)]" />} label="Số điện thoại" value={user?.phone || "—"} />
            <InfoRow icon={<Building2 size={17} className="text-[var(--color-text-lighter)]" />} label="Bộ phận" value={user?.department || "—"} />
            <InfoRow icon={<UserIcon size={17} className="text-[var(--color-text-lighter)]" />} label="Mã nhân viên" value={user?.code || (user?.employeeId ? `#${user.employeeId}` : "—")} last />
          </MCard>

          {menu.length > 0 && (
            <MCard className="px-4">
              {menu.map((r, i) => (
                <button key={r.label} onClick={r.onClick} className={`flex w-full items-center gap-3 py-3.5 text-left ${i < menu.length - 1 ? "border-b border-[var(--color-border-light)]" : ""}`}>
                  <r.icon size={18} className="text-[var(--color-text-secondary)]" />
                  <span className="flex-1 text-[13.5px] font-medium text-[var(--color-text-secondary)]">{r.label}</span>
                  {r.badge ? <span className="flex min-w-5 items-center justify-center rounded-full bg-[var(--color-danger)] px-1.5 text-[10px] font-bold leading-5 text-white">{r.badge > 99 ? "99+" : r.badge}</span> : null}
                  <ChevronRight size={16} className="text-[var(--color-text-lighter)]" />
                </button>
              ))}
            </MCard>
          )}

          {user?.employeeId ? <MyShiftsCard /> : null}
          {user?.employeeId ? <PushReminderCard /> : null}

          <MCard className="px-4">
            <div className="flex items-center gap-2 pb-1 pt-3.5 text-[12px] font-bold uppercase tracking-wide text-[var(--color-text-lighter)]"><KeyRound size={14} /> Bảo mật</div>
            <button onClick={() => setShowPassword((v) => !v)} className="flex w-full items-center gap-3 py-3.5 text-left">
              <Shield size={18} className="text-[var(--color-text-secondary)]" />
              <span className="flex-1 text-[13.5px] font-medium text-[var(--color-text-secondary)]">Đổi mật khẩu</span>
              <ChevronRight size={16} className={`text-[var(--color-text-lighter)] transition-transform ${showPassword ? "rotate-90" : ""}`} />
            </button>
            {showPassword && <ChangePasswordForm onDone={() => setShowPassword(false)} />}
          </MCard>

          <MButton tone="ghost" className="text-[var(--color-danger)]" onClick={() => { if (window.confirm("Đăng xuất khỏi ứng dụng?")) logout(); }}><LogOut size={18} /> Đăng xuất</MButton>
          <div className="pt-1 text-center text-[11px] text-[var(--color-text-lighter)]">© 2026 Cơ khí Tiến Huy · Nội bộ</div>
        </div>
      </MBody>
    </div>
  );
}

/** Kiểm tra mật khẩu mới trước khi gửi — trả về thông báo lỗi hoặc null. */
export function passwordFormError(current: string, next: string, confirm: string): string | null {
  if (!current) return "Nhập mật khẩu hiện tại.";
  if (next.length < 8) return "Mật khẩu mới phải có ít nhất 8 ký tự.";
  if (next === current) return "Mật khẩu mới phải khác mật khẩu hiện tại.";
  if (next !== confirm) return "Xác nhận mật khẩu chưa khớp.";
  return null;
}

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const err = passwordFormError(current, next, confirm);
    if (err) { setMessage({ ok: false, text: err }); return; }
    setSaving(true); setMessage(null);
    const result = await changePassword(current, next);
    setSaving(false);
    if (!result.success) { setMessage({ ok: false, text: result.message ?? "Không đổi được mật khẩu." }); return; }
    setCurrent(""); setNext(""); setConfirm("");
    setMessage({ ok: true, text: "Đã đổi mật khẩu thành công." });
    window.setTimeout(onDone, 1500);
  }

  const input = "h-11 w-full rounded-[10px] border border-[var(--color-border)] bg-white px-3 text-[14px] outline-none focus:border-[var(--color-accent)]";
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-t border-[var(--color-border-light)] pb-4 pt-3">
      <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Mật khẩu hiện tại" className={input} />
      <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="Mật khẩu mới (tối thiểu 8 ký tự)" className={input} />
      <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Nhập lại mật khẩu mới" className={input} />
      {message && <div className={`text-[12px] ${message.ok ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}`}>{message.text}</div>}
      <button disabled={saving} className="flex h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--color-accent)] text-[13.5px] font-semibold text-white disabled:opacity-50">
        {saving && <Loader2 size={16} className="animate-spin" />} Lưu mật khẩu mới
      </button>
    </form>
  );
}

function InfoRow({ icon, label, value, last }: { icon: React.ReactNode; label: string; value: string; last?: boolean }) {
  return (
    <div className={`flex items-center gap-3 py-3 ${last ? "" : "border-b border-[var(--color-border-light)]"}`}>
      {icon}
      <span className="flex-1 text-[12.5px] text-[var(--color-text-muted)]">{label}</span>
      <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">{value}</span>
    </div>
  );
}

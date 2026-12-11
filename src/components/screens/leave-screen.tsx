"use client";

import { LeaveMonthStats } from "@/components/leave/leave-month-stats";
import { MaternityLeaveInfo, TsKindPicker, maternityLeaveError } from "@/components/leave/maternity-leave";
import { useState } from "react";
import { Plus, X, CheckCircle2, Clock, XCircle, Loader2 } from "lucide-react";
import { fetchLeaveRequests, createLeaveRequest, fetchLeaveBalance, updateLeaveRequest, type ApiLeaveRequest, type LeaveSummaryCode, type TsKind } from "@/lib/api";
import { useQuery } from "@/lib/hooks";
import { useAuth } from "@/lib/auth-context";
import { cn, formatDate } from "@/lib/utils";
import { DateField } from "@/components/ui/date-field";
import { MaternityPanel } from "./maternity-panel";

// Các loại nghỉ có thể tạo đơn (gồm cả thai sản).
const CREATE_TYPES: { code: string; label: string }[] = [
  { code: "PN", label: "Phép năm" },
  { code: "PB", label: "Phép bệnh" },
  { code: "VR", label: "Việc riêng" },
  { code: "TS", label: "Phép thai sản" },
  { code: "PC", label: "Phép cưới" },
  { code: "PT", label: "Phép tang" },
  { code: "TNLD", label: "Tai nạn LĐ" },
];
const TYPE_LABEL: Record<string, string> = Object.fromEntries(CREATE_TYPES.map((t) => [t.code, t.label]));
const SUMMARY_TYPES: { code: LeaveSummaryCode; label: string }[] = [
  { code: "VR", label: "Việc riêng" },
  { code: "PB", label: "Phép bệnh" },
  { code: "TS", label: "Phép thai sản" },
  { code: "PC", label: "Phép cưới" },
  { code: "PT", label: "Phép tang" },
  { code: "TNLD", label: "Tai nạn lao động" },
];

type Tab = "requests" | "maternity";
type StatusFilter = "all" | "pending" | "approved" | "rejected";

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "pending", label: "Chờ duyệt" },
  { key: "approved", label: "Đã duyệt" },
  { key: "rejected", label: "Từ chối" },
];

function getStatusDisplay(status: string) {
  switch (status) {
    case "approved": return { label: "Đã duyệt", color: "approved" as const };
    case "approved_l1": return { label: "Chờ Nhân sự", color: "pending" as const };
    case "approved_l2": return { label: "Chờ Ban giám đốc", color: "pending" as const };
    case "rejected": return { label: "Từ chối", color: "rejected" as const };
    default: return { label: "Chờ duyệt", color: "pending" as const };
  }
}
const isLeadApproved = (s: string) => s === "approved_l1" || s === "approved_l2" || s === "approved";
const isHrApproved = (s: string) => s === "approved_l2" || s === "approved";
const isDirectorApproved = (s: string) => s === "approved";

function ApprovalCell({
  approved,
  rejected,
  rejectionReason,
  approveActive,
  rejectActive,
  busy,
  onDecision,
}: {
  approved: boolean;
  rejected?: boolean;
  rejectionReason?: string | null;
  approveActive: boolean;
  rejectActive: boolean;
  busy: boolean;
  onDecision: (action: "approve" | "reject") => void;
}) {
  if (approved) return <CheckCircle2 size={16} className="text-[var(--color-success)]" />;
  if (rejected) return <XCircle size={16} className="text-[var(--color-danger)]" aria-label={rejectionReason || "Đã từ chối"} />;
  if (!approveActive && !rejectActive) return <Clock size={16} className="text-[var(--color-text-lighter)]" />;
  return (
    <div className="flex min-w-[82px] flex-col gap-1">
      {approveActive && (
        <button onClick={() => onDecision("approve")} disabled={busy} className="rounded-[7px] bg-[var(--color-success)] px-2 py-1 text-[10.5px] font-semibold text-white disabled:opacity-60">
          {busy ? "Đang xử lý…" : "Duyệt"}
        </button>
      )}
      {!approveActive && rejectActive && (
        <button disabled title="Chờ cấp trước duyệt" className="rounded-[7px] bg-[var(--color-success)] px-2 py-1 text-[10.5px] font-semibold text-white opacity-40">
          Duyệt
        </button>
      )}
      {rejectActive && (
        <button onClick={() => onDecision("reject")} disabled={busy} className="rounded-[7px] border border-[var(--color-danger)] px-2 py-1 text-[10.5px] font-semibold text-[var(--color-danger)] disabled:opacity-60">
          Từ chối
        </button>
      )}
    </div>
  );
}
function matchesFilter(status: string, filter: StatusFilter) {
  if (filter === "all") return true;
  if (filter === "pending") return status === "pending" || status === "approved_l1" || status === "approved_l2";
  if (filter === "approved") return status === "approved";
  if (filter === "rejected") return status === "rejected";
  return true;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
function inclusiveDays(from: string, to: string): number {
  if (!from || !to || to < from) return 0;
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}
function periodOf(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export function LeaveScreen({ period }: { period: string }) {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("requests");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<string>("PN");
  const [tsKind, setTsKind] = useState<TsKind | null>(null);
  const [days, setDays] = useState(1);
  const [fromDate, setFromDate] = useState<string>(todayISO());
  const [toDate, setToDate] = useState<string>(todayISO());
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<number | null>(null);

  // Thai sản chứa dữ liệu sức khỏe/BHXH — chỉ HR/super xem (đồng bộ với chặn ở API).
  const canSeeMaternity = user?.role === "super" || user?.role === "hr";
  const TABS: [Tab, string][] = canSeeMaternity
    ? [["requests", "Đơn nghỉ phép"], ["maternity", "Nghỉ thai sản"]]
    : [["requests", "Đơn nghỉ phép"]];

  const { data, isLoading, refetch } = useQuery(() => fetchLeaveRequests({ period }), [period]);
  const requests: ApiLeaveRequest[] = data?.data ?? [];
  const summary = data?.summary ?? [];

  // Số dư phép năm của chính người đăng nhập (tính thật từ thâm niên + đơn đã duyệt).
  const { data: balanceData } = useQuery(
    user?.employeeId ? () => fetchLeaveBalance(user.employeeId as number) : null,
    [user?.employeeId],
  );
  const balance = balanceData?.data ?? null;
  const filtered = requests.filter((r) => matchesFilter(r.status, statusFilter));


  function openCreate() {
    setLeaveType("PN");
    setTsKind(null);
    setDays(1);
    setFromDate(todayISO());
    setToDate(todayISO());
    setReason("");
    setErr(null);
    setModalOpen(true);
  }

  async function submit() {
    setErr(null);
    if (!user?.employeeId) { setErr("Tài khoản chưa gắn nhân viên nên không tạo đơn được."); return; }
    if (!fromDate) { setErr("Chọn ngày bắt đầu nghỉ."); return; }
    if (!toDate) { setErr("Chọn ngày kết thúc nghỉ."); return; }
    if (toDate < fromDate) { setErr("Đến ngày không được trước Từ ngày."); return; }
    if (!days || days < 1) { setErr("Số ngày nghỉ phải ≥ 1."); return; }
    const maternityErr = maternityLeaveError(leaveType, tsKind, days);
    if (maternityErr) { setErr(maternityErr); return; }
    setSubmitting(true);
    try {
      await createLeaveRequest({
        employeeId: user.employeeId,
        typeCode: leaveType,
        fromDate,
        toDate,
        days,
        reason: reason.trim() || undefined,
        tsKind: leaveType === "TS" && tsKind ? tsKind : undefined,
      });
      setModalOpen(false);
      refetch();
    } catch (e) {
      setErr((e as Error).message || "Gửi đơn thất bại.");
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(request: ApiLeaveRequest, action: "approve" | "reject") {
    const step = action === "approve" ? request.approval_step : request.rejection_step;
    if (!step || (action === "approve" ? !request.can_approve : !request.can_reject)) return;
    const rejectionReason = action === "reject"
      ? window.prompt("Nhập lý do không duyệt phép để gửi lại cho người làm đơn:")?.trim()
      : undefined;
    if (action === "reject" && !rejectionReason) return;
    setErr(null);
    setProcessingId(request.id);
    try {
      await updateLeaveRequest(request.id, { action, step, rejectionReason });
      await refetch();
    } catch (e) {
      setErr((e as Error).message || "Không xử lý được đơn nghỉ phép.");
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Tabs */}
      <div className="flex gap-1 border-b border-[var(--color-border)]">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-[13px] font-medium",
              tab === key
                ? "border-[var(--color-accent)] text-[var(--color-accent)]"
                : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "requests" && (
        <>
          <div className="rounded-[14px] border border-[var(--color-border)] bg-white p-[18px]">
            <div className="mb-2 text-[13px] font-semibold text-[var(--color-text-primary)]">Quy tắc phép năm</div>
            <ul className="list-inside list-disc text-[12.5px] text-[var(--color-text-muted)]">
              <li>Cơ bản 12 ngày phép/năm cho nhân viên chính thức.</li>
              <li>Cộng thêm 1 ngày phép cho mỗi 5 năm thâm niên.</li>
              <li>Tối đa 2 ngày phép năm (PN) được dùng mỗi tháng.</li>
            </ul>
          </div>

          <div className="rounded-[14px] border border-[var(--color-border)] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-light)] px-4 py-3">
              <div className="text-[13px] font-semibold text-[var(--color-text-primary)]">Tổng hợp ngày nghỉ theo nhân viên — {period.slice(5, 7)}/{period.slice(0, 4)}</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">Số lớn: trong tháng · Lũy kế: từ đầu năm đến hết tháng</div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-lighter)]">
                    <th className="px-4 py-3 font-medium">Nhân viên</th>
                    {SUMMARY_TYPES.map((type) => <th key={type.code} className="px-3 py-3 text-center font-medium">{type.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {summary.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-[var(--color-text-muted)]">Chưa có ngày nghỉ đã duyệt trong kỳ này.</td></tr>
                  ) : summary.map((row) => (
                    <tr key={row.employee_id} className="border-t border-[var(--color-border-light)]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--color-text-primary)]">{row.employee_name}</div>
                        <div className="text-[11px] text-[var(--color-text-lighter)]">{row.employee_code}</div>
                      </td>
                      {SUMMARY_TYPES.map((type) => (
                        <td key={type.code} className="px-3 py-3 text-center">
                          <div className="font-[family-name:var(--font-mono)] text-[15px] font-semibold text-[var(--color-text-primary)]">{row.monthly[type.code] ?? 0}</div>
                          <div className="text-[10.5px] text-[var(--color-text-muted)]">Lũy kế: {row.cumulative[type.code] ?? 0}</div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div className="text-[13px] font-semibold text-[var(--color-text-primary)]">Đơn nghỉ phép</div>
            <button onClick={() => openCreate()} className="flex items-center gap-1.5 rounded-[8px] bg-[var(--color-accent)] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[var(--color-accent-hover)]">
              <Plus size={14} /> Tạo đơn nghỉ phép
            </button>
          </div>

          <div className="flex gap-2">
            {STATUS_FILTERS.map((f) => (
              <button key={f.key} onClick={() => setStatusFilter(f.key)} className={cn("rounded-[20px] border px-3 py-1 text-[12px] font-medium", statusFilter === f.key ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white" : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-page-bg)]")}>
                {f.label}
              </button>
            ))}
          </div>

          {err && !modalOpen && <div className="rounded-[8px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{err}</div>}

          <div className="overflow-x-auto rounded-[14px] border border-[var(--color-border)] bg-white">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--color-text-muted)]"><Loader2 size={16} className="animate-spin" /> Đang tải dữ liệu...</div>
            ) : (
              <table className="w-full min-w-[1150px] text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-lighter)]">
                    <th className="px-4 py-3 font-medium">Nhân viên</th>
                    <th className="px-4 py-3 font-medium">Loại</th>
                    <th className="px-4 py-3 font-medium">Số ngày</th>
                    <th className="px-4 py-3 font-medium">Từ ngày</th>
                    <th className="px-4 py-3 font-medium">Đến ngày</th>
                    <th className="px-4 py-3 font-medium">Lý do nghỉ</th>
                    <th className="px-4 py-3 font-medium">Duyệt Tổ trưởng/Trưởng phòng</th>
                    <th className="px-4 py-3 font-medium">Duyệt Nhân sự</th>
                    <th className="px-4 py-3 font-medium">Duyệt BGĐ</th>
                    <th className="px-4 py-3 font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr><td colSpan={10} className="px-4 py-8 text-center text-[var(--color-text-muted)]">Không có đơn nghỉ phép nào.</td></tr>
                  ) : (
                    filtered.map((r) => {
                      const display = getStatusDisplay(r.status);
                      return (
                        <tr key={r.id} className="border-t border-[var(--color-border-light)]">
                          <td className="px-4 py-2.5 font-medium text-[var(--color-text-primary)]">{r.employee_name}<LeaveMonthStats stats={r.month_stats} /><MaternityLeaveInfo tsKind={r.ts_kind} info={r.maternity_info} /></td>
                          <td className="px-4 py-2.5 text-[var(--color-text-muted)]">{TYPE_LABEL[r.type_code] ?? r.type_code}</td>
                          <td className="px-4 py-2.5 font-[family-name:var(--font-mono)]">{r.days}</td>
                          <td className="px-4 py-2.5 font-[family-name:var(--font-mono)] text-[var(--color-text-muted)]">{formatDate(r.from_date)}</td>
                          <td className="px-4 py-2.5 font-[family-name:var(--font-mono)] text-[var(--color-text-muted)]">{formatDate(r.to_date)}</td>
                          <td className="max-w-[220px] px-4 py-2.5 text-[var(--color-text-muted)]"><span className="line-clamp-2" title={r.reason || ""}>{r.reason?.trim() || "—"}</span></td>
                          <td className="px-4 py-2.5"><ApprovalCell approved={isLeadApproved(r.status)} rejected={r.status === "rejected" && r.rejected_step === 1} rejectionReason={r.rejection_reason} approveActive={r.can_approve === true && r.approval_step === 1} rejectActive={r.can_reject === true && r.rejection_step === 1} busy={processingId === r.id} onDecision={(action) => decide(r, action)} /></td>
                          <td className="px-4 py-2.5"><ApprovalCell approved={isHrApproved(r.status)} rejected={r.status === "rejected" && r.rejected_step === 2} rejectionReason={r.rejection_reason} approveActive={r.can_approve === true && r.approval_step === 2} rejectActive={r.can_reject === true && r.rejection_step === 2} busy={processingId === r.id} onDecision={(action) => decide(r, action)} /></td>
                          <td className="px-4 py-2.5"><ApprovalCell approved={isDirectorApproved(r.status)} rejected={r.status === "rejected" && r.rejected_step === 3} rejectionReason={r.rejection_reason} approveActive={r.can_approve === true && r.approval_step === 3} rejectActive={r.can_reject === true && r.rejection_step === 3} busy={processingId === r.id} onDecision={(action) => decide(r, action)} /></td>
                          <td className="px-4 py-2.5">
                            <span className={cn("flex w-fit items-center gap-1 rounded-[20px] px-2 py-0.5 text-[11px] font-medium", display.color === "approved" && "bg-[var(--color-success-bg)] text-[var(--color-success)]", display.color === "pending" && "bg-[var(--color-warning-bg)] text-[var(--color-warning)]", display.color === "rejected" && "bg-[var(--color-danger-bg)] text-[var(--color-danger)]")}>
                              {display.color === "approved" && <CheckCircle2 size={11} />}
                              {display.color === "pending" && <Clock size={11} />}
                              {display.color === "rejected" && <XCircle size={11} />}
                              {display.label}
                            </span>
                            {r.status === "rejected" && r.rejection_reason && (
                              <div className="mt-1 max-w-[220px] text-[11px] leading-snug text-[var(--color-danger)]" title={r.rejection_reason}>
                                Lý do: {r.rejection_reason}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>

          <div className="rounded-[14px] border border-[var(--color-border)] bg-white p-[18px]">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-[13px] font-semibold text-[var(--color-text-primary)]">Số dư phép năm {balance ? `(${balance.year})` : ""}</div>
              {balance && balance.pending > 0 && (
                <div className="text-[11px] text-[var(--color-warning)]">Đang chờ duyệt: {balance.pending} ngày</div>
              )}
            </div>
            {!user?.employeeId ? (
              <p className="text-[12.5px] text-[var(--color-text-muted)]">Tài khoản chưa gắn nhân viên nên chưa có số dư phép.</p>
            ) : !balance ? (
              <p className="text-[12.5px] text-[var(--color-text-muted)]">Đang tải số dư phép…</p>
            ) : (
              <div className="grid grid-cols-4 gap-3 text-center">
                {[["Được cấp", balance.entitled], ["Chuyển kỳ", balance.carried], ["Đã dùng", balance.used], ["Còn lại", balance.remaining]].map(([label, val]) => (
                  <div key={label as string}>
                    <div className="font-[family-name:var(--font-mono)] text-[18px] font-semibold text-[var(--color-text-primary)]">{val}</div>
                    <div className="text-[11px] text-[var(--color-text-light)]">{label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {tab === "maternity" && <MaternityPanel />}

      {modalOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-[14px] bg-white p-[20px]">
            <div className="mb-4 flex items-center justify-between">
              <div className="text-[15px] font-semibold text-[var(--color-text-primary)]">Tạo đơn nghỉ phép</div>
              <button onClick={() => setModalOpen(false)}><X size={18} className="text-[var(--color-text-lighter)]" /></button>
            </div>

            <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-text-secondary)]">Loại nghỉ</label>
            <div className="mb-4 flex flex-wrap gap-2">
              {CREATE_TYPES.map((t) => (
                <button
                  key={t.code}
                  onClick={() => setLeaveType(t.code)}
                  className={cn("rounded-[20px] border px-3 py-1.5 text-[12.5px] font-medium", leaveType === t.code ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white" : "border-[var(--color-border)] text-[var(--color-text-muted)]")}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {leaveType === "TS" && <TsKindPicker value={tsKind} onChange={setTsKind} />}

            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-text-secondary)]">Từ ngày</label>
                <DateField value={fromDate} onChange={(value) => { setFromDate(value); const nextTo = !toDate || toDate < value ? value : toDate; setToDate(nextTo); setDays(inclusiveDays(value, nextTo)); }} className="h-10 w-full rounded-[8px] border border-[var(--color-border)] px-3 text-[13px] outline-none focus:border-[var(--color-accent)]" />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-text-secondary)]">Đến ngày</label>
                <DateField value={toDate} min={fromDate} onChange={(value) => { setToDate(value); setDays(inclusiveDays(fromDate, value)); }} className="h-10 w-full rounded-[8px] border border-[var(--color-border)] px-3 text-[13px] outline-none focus:border-[var(--color-accent)]" />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-text-secondary)]">Số ngày nghỉ</label>
                <input type="number" min={1} value={days} readOnly className="h-10 w-full rounded-[8px] border border-[var(--color-border)] bg-[var(--color-page-bg)] px-3 text-[13px] outline-none" />
              </div>
            </div>

            <label className="mb-1.5 block text-[12px] font-medium text-[var(--color-text-secondary)]">Lý do (không bắt buộc)</label>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: về quê, khám bệnh…" className="mb-4 h-10 w-full rounded-[8px] border border-[var(--color-border)] px-3 text-[13px] outline-none focus:border-[var(--color-accent)]" />

            <div className="mb-4 rounded-[10px] bg-[var(--color-page-bg)] p-3 text-[12.5px] text-[var(--color-text-muted)]">
              Ghi nhận <b className="text-[var(--color-text-primary)]">{days}</b> ngày nghỉ loại <b className="text-[var(--color-text-primary)]">{TYPE_LABEL[leaveType]}</b> vào kỳ {periodOf(fromDate)}.
            </div>

            {err && <div className="mb-3 rounded-[8px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{err}</div>}

            <div className="flex gap-2">
              <button onClick={submit} disabled={submitting} className="flex flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--color-accent)] py-2 text-[13px] font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60">
                {submitting && <Loader2 size={14} className="animate-spin" />} Gửi đơn
              </button>
              <button onClick={() => setModalOpen(false)} className="flex-1 rounded-[8px] border border-[var(--color-border)] py-2 text-[13px] text-[var(--color-text-secondary)]">Huỷ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

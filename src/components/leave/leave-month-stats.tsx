import type { ApiLeaveMonthStats } from "@/lib/api";
import { LEAVE_TYPES } from "@/lib/data/config";
import { cn } from "@/lib/utils";

const SHORT_LABEL: Record<string, string> = Object.fromEntries(LEAVE_TYPES.map((t) => [t.code, t.code]));
const FULL_LABEL: Record<string, string> = Object.fromEntries(LEAVE_TYPES.map((t) => [t.code, t.label]));
/** Từ mức này (đã nghỉ + đang chờ khác) trở lên thì tô màu cảnh báo cho người duyệt. */
const NOTICE_DAYS = 3;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));

/**
 * Dòng tóm tắt cho người duyệt: trong tháng của đơn, nhân viên đã nghỉ bao
 * nhiêu ngày (đã duyệt, theo loại) và còn bao nhiêu ngày ở đơn khác đang chờ.
 */
export function LeaveMonthStats({ stats, className }: { stats?: ApiLeaveMonthStats | null; className?: string }) {
  if (!stats) return null;
  const [year, month] = stats.period.split("-");
  const types = Object.entries(stats.approved_by_type).filter(([, days]) => days > 0);
  const heavy = stats.approved_total + stats.pending_other >= NOTICE_DAYS;
  const title = [
    `Tháng ${month}/${year}: đã nghỉ ${fmt(stats.approved_total)} ngày (đơn đã duyệt)`,
    ...types.map(([code, days]) => `• ${FULL_LABEL[code] ?? code}: ${fmt(days)} ngày`),
    `Đơn khác đang chờ duyệt: ${fmt(stats.pending_other)} ngày`,
    `Phép năm đã dùng từ đầu năm: ${fmt(stats.year_pn_used)} ngày`,
  ].join("\n");
  return (
    <div
      title={title}
      className={cn(
        "mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] font-normal leading-snug",
        heavy ? "text-[var(--color-warning)]" : "text-[var(--color-text-muted)]",
        className,
      )}
    >
      <span>
        T{Number(month)}: đã nghỉ <b className="font-semibold">{fmt(stats.approved_total)}</b> ngày
        {types.length > 0 && ` (${types.map(([code, days]) => `${SHORT_LABEL[code] ?? code} ${fmt(days)}`).join(" · ")})`}
      </span>
      {stats.pending_other > 0 && <span>· chờ duyệt thêm {fmt(stats.pending_other)}</span>}
      <span>· PN cả năm {fmt(stats.year_pn_used)}</span>
    </div>
  );
}

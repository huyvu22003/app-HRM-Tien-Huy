import type { ApiLeaveMaternityInfo, TsKind } from "@/lib/api";
import { cn } from "@/lib/utils";

export const TS_KIND_OPTIONS: { kind: TsKind; label: string; hint: string }[] = [
  { kind: "checkup", label: "Khám thai định kỳ", hint: "1 ngày/lần (2 ngày nếu thai bệnh lý hoặc ở xa). Tự ghi vào 5 lần khám của hồ sơ." },
  { kind: "medical", label: "Bệnh lý thai / y tế khác", hint: "Nghỉ đột xuất do thai. Ghi riêng, không tính vào 5 lần khám." },
  { kind: "birth", label: "Nghỉ sinh", hint: "Nghỉ sinh con theo chế độ thai sản." },
];

export const TS_KIND_LABEL: Record<TsKind, string> = Object.fromEntries(
  TS_KIND_OPTIONS.map((o) => [o.kind, o.label]),
) as Record<TsKind, string>;

/** Kiểm tra phía giao diện, khớp với validateMaternityLeave ở API. */
export function maternityLeaveError(typeCode: string, tsKind: TsKind | null, days: number): string | null {
  if (typeCode !== "TS") return null;
  if (!tsKind) return "Chọn lý do nghỉ thai sản.";
  if (tsKind === "checkup" && days !== 1 && days !== 2) {
    return "Khám thai định kỳ nghỉ 1 ngày mỗi lần (2 ngày nếu thai bệnh lý hoặc ở xa cơ sở y tế).";
  }
  return null;
}

/** Chọn lý do cho đơn thai sản. */
export function TsKindPicker({
  value,
  onChange,
  className = "mb-4",
}: {
  value: TsKind | null;
  onChange: (kind: TsKind) => void;
  className?: string;
}) {
  const hint = TS_KIND_OPTIONS.find((o) => o.kind === value)?.hint;
  return (
    <div className={className}>
      <div className="mb-1.5 text-[12px] font-medium text-[var(--color-text-secondary)]">Lý do thai sản</div>
      <div className="flex flex-wrap gap-2">
        {TS_KIND_OPTIONS.map((o) => (
          <button
            key={o.kind}
            type="button"
            onClick={() => onChange(o.kind)}
            className={cn(
              "rounded-[20px] border px-3 py-1.5 text-[12.5px] font-medium",
              value === o.kind
                ? "border-[var(--color-maternity)] bg-[var(--color-maternity)] text-white"
                : "border-[var(--color-border)] text-[var(--color-text-muted)]",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint && <div className="mt-1.5 text-[11.5px] text-[var(--color-text-muted)]">{hint}</div>}
    </div>
  );
}

/**
 * Dòng phụ cho người duyệt đơn thai sản: lý do và hồ sơ thai kỳ đã khám mấy lần.
 * Chỉ hiện SỐ LẦN, không lộ chi tiết y tế.
 */
export function MaternityLeaveInfo({
  tsKind,
  info,
  className,
}: {
  tsKind?: TsKind | null;
  info?: ApiLeaveMaternityInfo | null;
  className?: string;
}) {
  if (!tsKind && !info) return null;
  let detail: string | null = null;
  let warn = false;
  if (tsKind === "checkup" && info) {
    if (info.linked_seq) detail = `đã ghi vào lần khám ${info.linked_seq}/${info.max}`;
    else if (!info.has_record) { detail = "chưa có hồ sơ thai sản — HR cần tạo"; warn = true; }
    else if (info.used >= info.max) { detail = `hồ sơ đã đủ ${info.max} lần khám`; warn = true; }
    else detail = `sẽ là lần khám ${info.used + 1}/${info.max}`;
  } else if (tsKind === "medical") {
    detail = "không tính vào 5 lần khám";
  }
  return (
    <div
      className={cn(
        "mt-0.5 text-[11px] font-normal leading-snug",
        warn ? "text-[var(--color-warning)]" : "text-[var(--color-maternity)]",
        className,
      )}
    >
      {tsKind ? TS_KIND_LABEL[tsKind] : "Thai sản (chưa ghi lý do)"}
      {detail && ` · ${detail}`}
    </div>
  );
}

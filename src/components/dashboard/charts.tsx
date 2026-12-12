"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Table2, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Bộ biểu đồ nhỏ cho Dashboard (SVG/HTML thuần, không thư viện):
 * nét mảnh, đầu cột bo 4px, lưới mờ, nhãn chỉ ở điểm quan trọng, di chuột
 * để xem số, và mỗi thẻ có nút chuyển sang dạng bảng.
 */

export const VIZ = {
  accent: "#1e6fd0", // chuỗi chính
  accentWash: "rgba(30,111,208,0.10)",
  muted: "#c3cdd9", // kỳ trước / phần phụ
  orange: "#f47230", // chiều âm (nghỉ việc) — luôn kèm nhãn số
  neutral: "#b8c2ce", // chưa rõ
  grid: "#eef1f4",
  axis: "#93a0b0",
  text: "#22303f",
  textMuted: "#5c6a7a",
};

const nf = new Intl.NumberFormat("vi-VN");
export const fmtInt = (n: number) => nf.format(Math.round(n));
export const fmtNum = (n: number, digits = 1) =>
  Number.isInteger(n) ? nf.format(n) : n.toLocaleString("vi-VN", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
/** Tiền rút gọn: 1,2 tỷ · 845 tr · 12 N. */
export function fmtMoney(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tỷ`;
  if (a >= 1e6) return `${(n / 1e6).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} tr`;
  if (a >= 1e3) return `${(n / 1e3).toLocaleString("vi-VN", { maximumFractionDigits: 0 })} N`;
  return nf.format(Math.round(n));
}
/** "2026-03" → "T3/26". */
export const shortPeriod = (p: string) => `T${Number(p.slice(5, 7))}/${p.slice(2, 4)}`;

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Bước trục tròn (1, 2, 5 × 10^n). */
function niceMax(max: number, ticks = 4): { top: number; step: number } {
  if (max <= 0) return { top: ticks, step: 1 };
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  return { top: Math.ceil(max / step) * step, step };
}

/**
 * Chọn nhãn trục X không chồng nhau: ước độ rộng chữ (~5,8px/ký tự ở cỡ 10),
 * cách đều, luôn giữ nhãn cuối và bỏ nhãn liền trước nếu quá sát.
 */
function axisLabels(labels: string[], slotPx: number): Set<number> {
  const n = labels.length;
  const out = new Set<number>();
  if (!n || slotPx <= 0) return out;
  const need = Math.max(...labels.map((l) => l.length)) * 5.8 + 8;
  const every = Math.max(1, Math.ceil(need / slotPx));
  for (let i = 0; i < n; i += every) out.add(i);
  const last = n - 1;
  if (!out.has(last)) {
    for (const i of [...out]) if (last - i < every) out.delete(i);
    out.add(last);
  }
  return out;
}

/** Đường dẫn cột: bo 4px ở đầu dữ liệu, vuông ở gốc. */
function barPath(x: number, y: number, w: number, h: number, down = false): string {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  if (!down) {
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  return `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`;
}

function Tooltip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[8px] border border-[var(--color-border)] bg-white px-2.5 py-1.5 text-[11.5px] leading-snug text-[var(--color-text-secondary)] shadow-md"
      style={{ left: x, top: y - 8 }}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Khung thẻ + chuyển bảng                                             */
/* ------------------------------------------------------------------ */

export interface TableSpec {
  columns: string[];
  rows: Array<Array<string | number>>;
}

export function ChartCard({
  title,
  subtitle,
  table,
  note,
  action,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  table?: TableSpec;
  note?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={cn("flex min-w-0 flex-col rounded-[14px] border border-[var(--color-border)] bg-white p-[18px]", className)}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-[var(--color-text-primary)]">{title}</h3>
          {subtitle && <div className="mt-0.5 text-[11.5px] text-[var(--color-text-light)]">{subtitle}</div>}
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          {action}
          {table && (
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              title={showTable ? "Xem biểu đồ" : "Xem dạng bảng"}
              aria-label={showTable ? "Xem biểu đồ" : "Xem dạng bảng"}
              className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[var(--color-border)] text-[var(--color-text-light)] hover:bg-[var(--color-page-bg)]"
            >
              {showTable ? <BarChart3 size={14} /> : <Table2 size={14} />}
            </button>
          )}
        </div>
      </div>
      <div className="min-w-0 flex-1">{showTable && table ? <DataTable spec={table} /> : children}</div>
      {note && <div className="mt-3 text-[11px] leading-relaxed text-[var(--color-text-light)]">{note}</div>}
    </section>
  );
}

function DataTable({ spec }: { spec: TableSpec }) {
  return (
    <div className="max-h-[260px] overflow-auto">
      <table className="w-full text-[12px]">
        <thead>
          <tr className="text-left text-[10.5px] uppercase tracking-wide text-[var(--color-text-lighter)]">
            {spec.columns.map((c, i) => <th key={c} className={cn("py-1.5 pr-3 font-medium", i > 0 && "text-right")}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((r, ri) => (
            <tr key={ri} className="border-t border-[var(--color-border-light)]">
              {r.map((v, i) => (
                <td key={i} className={cn("py-1.5 pr-3 text-[var(--color-text-secondary)]", i > 0 && "text-right tabular-nums")}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Ô trống khi phân hệ chưa áp dụng. */
export function NotYet({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-[140px] flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--color-border)] bg-[var(--color-page-bg)] px-4 py-6 text-center text-[12px] leading-relaxed text-[var(--color-text-light)]">
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ô số liệu                                                           */
/* ------------------------------------------------------------------ */

export function StatTile({
  label,
  value,
  unit,
  delta,
  sub,
  spark,
  icon,
}: {
  label: string;
  value: string;
  unit?: string;
  /** good: true = tốt (xanh), false = xấu (đỏ), null = trung tính. */
  delta?: { text: string; good: boolean | null };
  sub?: string;
  spark?: number[];
  icon?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-[14px] border border-[var(--color-border)] bg-white p-[16px]">
      <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--color-text-light)]">
        <span className="truncate">{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="text-[24px] font-semibold leading-none text-[var(--color-text-primary)]">{value}</span>
        {unit && <span className="text-[12px] text-[var(--color-text-light)]">{unit}</span>}
      </div>
      <div className="mt-1.5 flex min-h-[18px] items-center justify-between gap-2">
        <div className="min-w-0 truncate text-[11px] text-[var(--color-text-light)]">
          {delta && (
            <span
              className={cn(
                "mr-1 font-semibold",
                delta.good === true && "text-[var(--color-success)]",
                delta.good === false && "text-[var(--color-danger)]",
                delta.good === null && "text-[var(--color-text-muted)]",
              )}
            >
              {delta.text}
            </span>
          )}
          {sub}
        </div>
        {spark && spark.length > 1 && <Sparkline values={spark} />}
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const w = 64, h = 20;
  const max = Math.max(...values), min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / span) * (h - 6)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={w} height={h} className="flex-shrink-0" aria-hidden>
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={VIZ.muted} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill={VIZ.accent} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Cột dọc                                                             */
/* ------------------------------------------------------------------ */

export interface ColumnDatum {
  label: string;
  value: number | null;
  tip?: ReactNode;
}

export function ColumnChart({
  data,
  format = fmtInt,
  height = 180,
  highlight = "last",
  reference,
  ariaLabel,
}: {
  data: ColumnDatum[];
  format?: (n: number) => string;
  height?: number;
  /** Cột tô màu chính; các cột còn lại màu nhạt. "all" = tô tất cả. */
  highlight?: "last" | "all" | number;
  reference?: { value: number; label: string };
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 34, padR = 8, padT = 18, padB = 22;
  const vals = data.map((d) => d.value ?? 0);
  const { top, step } = niceMax(Math.max(...vals, reference?.value ?? 0));
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const band = data.length ? plotW / data.length : 0;
  const barW = Math.min(24, band * 0.62);
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  // "last" = cột cuối CÓ số liệu (kỳ hiện tại có thể chưa có).
  const lastWithValue = data.reduce((acc, d, i) => (d.value != null ? i : acc), -1);
  const hiIdx = highlight === "last" ? lastWithValue : highlight === "all" ? -1 : highlight;
  const maxIdx = vals.indexOf(Math.max(...vals));
  const showLabel = (i: number) => data.length <= 8 || i === lastWithValue || i === maxIdx;
  const shownLabels = axisLabels(data.map((d) => d.label), band);

  return (
    <div ref={ref} className="relative" role="img" aria-label={ariaLabel}>
      {width > 0 && (
        <svg width={width} height={height} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={VIZ.grid} />
              <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill={VIZ.axis} className="tabular-nums">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const v = d.value ?? 0;
            const x = padL + i * band + (band - barW) / 2;
            const color = hiIdx === -1 || i === hiIdx ? VIZ.accent : VIZ.muted;
            return (
              <g key={d.label}>
                {d.value != null && <path d={barPath(x, y(v), barW, y(0) - y(v))} fill={color} opacity={hover == null || hover === i ? 1 : 0.55} />}
                {d.value != null && showLabel(i) && v > 0 && (
                  <text x={x + barW / 2} y={y(v) - 5} textAnchor="middle" fontSize={10.5} fill={VIZ.text} fontWeight={600}>{format(v)}</text>
                )}
                {shownLabels.has(i) ? (
                  <text x={x + barW / 2} y={height - 6} textAnchor="middle" fontSize={10} fill={VIZ.axis}>{d.label}</text>
                ) : null}
                <rect x={padL + i * band} y={padT} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
          {reference && reference.value > 0 && (
            <g>
              <line x1={padL} x2={width - padR} y1={y(reference.value)} y2={y(reference.value)} stroke={VIZ.textMuted} strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={width - padR} y={y(reference.value) - 4} textAnchor="end" fontSize={10} fill={VIZ.textMuted}>{reference.label} {format(reference.value)}</text>
            </g>
          )}
          <line x1={padL} x2={width - padR} y1={y(0)} y2={y(0)} stroke={VIZ.axis} strokeOpacity={0.5} />
        </svg>
      )}
      {hover != null && width > 0 && (
        <Tooltip x={padL + hover * band + band / 2} y={y(data[hover].value ?? 0)}>
          <div className="font-semibold text-[var(--color-text-primary)]">{data[hover].label}</div>
          {data[hover].tip ?? (data[hover].value == null ? "Chưa có số liệu" : format(data[hover].value as number))}
        </Tooltip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Đường (một chuỗi)                                                   */
/* ------------------------------------------------------------------ */

export function LineChart({
  data,
  format = fmtInt,
  height = 180,
  ariaLabel,
  tip,
}: {
  data: Array<{ label: string; value: number }>;
  format?: (n: number) => string;
  height?: number;
  ariaLabel: string;
  tip?: (i: number) => ReactNode;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 34, padR = 30, padT = 18, padB = 22;
  const vals = data.map((d) => d.value);
  const rawMin = Math.min(...vals), rawMax = Math.max(...vals);
  // Trục không bắt đầu từ 0 để thấy biến động nhỏ của số người; giữ biên đệm.
  const pad = Math.max(1, Math.ceil((rawMax - rawMin) * 0.25));
  const lo = Math.max(0, rawMin - pad);
  const { top: span, step } = niceMax(rawMax + pad - lo, 4);
  const base = Math.floor(lo / step) * step;
  const topV = base + span;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const x = (i: number) => padL + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => padT + plotH - ((v - base) / (topV - base || 1)) * plotH;
  const ticks: number[] = [];
  for (let t = base; t <= topV + 1e-9; t += step) ticks.push(t);
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.value)}`).join("");
  const area = data.length ? `${path}L${x(data.length - 1)},${y(base)}L${x(0)},${y(base)}Z` : "";
  const shownLabels = axisLabels(data.map((d) => d.label), data.length > 1 ? plotW / (data.length - 1) : plotW);
  const last = data.length - 1;

  return (
    <div ref={ref} className="relative" role="img" aria-label={ariaLabel}>
      {width > 0 && data.length > 0 && (
        <svg
          width={width}
          height={height}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = e.clientX - rect.left;
            const i = Math.round(((px - padL) / (plotW || 1)) * (data.length - 1));
            setHover(Math.max(0, Math.min(data.length - 1, i)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={VIZ.grid} />
              <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill={VIZ.axis}>{format(t)}</text>
            </g>
          ))}
          <path d={area} fill={VIZ.accentWash} />
          <path d={path} fill="none" stroke={VIZ.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {data.map((d, i) => (shownLabels.has(i) ? (
            <text key={d.label} x={x(i)} y={height - 6} textAnchor="middle" fontSize={10} fill={VIZ.axis}>{d.label}</text>
          ) : null))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} stroke={VIZ.axis} strokeOpacity={0.6} />}
          <circle cx={x(last)} cy={y(data[last].value)} r={4} fill={VIZ.accent} stroke="#fff" strokeWidth={2} />
          <text x={x(last) + 7} y={y(data[last].value) + 4} fontSize={11} fontWeight={600} fill={VIZ.text}>{format(data[last].value)}</text>
          {hover != null && hover !== last && <circle cx={x(hover)} cy={y(data[hover].value)} r={4} fill={VIZ.accent} stroke="#fff" strokeWidth={2} />}
        </svg>
      )}
      {hover != null && width > 0 && (
        <Tooltip x={x(hover)} y={y(data[hover].value)}>
          <div className="font-semibold text-[var(--color-text-primary)]">{data[hover].label}</div>
          {tip ? tip(hover) : format(data[hover].value)}
        </Tooltip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cột hai chiều: vào (trên) / ra (dưới)                               */
/* ------------------------------------------------------------------ */

export function InOutChart({
  data,
  inLabel,
  outLabel,
  height = 170,
  ariaLabel,
}: {
  data: Array<{ label: string; in: number; out: number }>;
  inLabel: string;
  outLabel: string;
  height?: number;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 26, padR = 8, padT = 16, padB = 34;
  const max = Math.max(1, ...data.map((d) => Math.max(d.in, d.out)));
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const mid = padT + plotH / 2;
  const half = plotH / 2 - 2;
  const band = data.length ? plotW / data.length : 0;
  const barW = Math.min(18, band * 0.55);
  const h = (v: number) => (v / max) * half;
  const shownLabels = axisLabels(data.map((d) => d.label), band);

  return (
    <div ref={ref} className="relative" role="img" aria-label={ariaLabel}>
      <div className="mb-1 flex gap-3 text-[11px] text-[var(--color-text-muted)]">
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: VIZ.accent }} /> {inLabel}</span>
        <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: VIZ.orange }} /> {outLabel}</span>
      </div>
      {width > 0 && (
        <svg width={width} height={height} onMouseLeave={() => setHover(null)}>
          <line x1={padL} x2={width - padR} y1={mid} y2={mid} stroke={VIZ.axis} strokeOpacity={0.5} />
          {data.map((d, i) => {
            const cx = padL + i * band + band / 2;
            return (
              <g key={d.label}>
                {d.in > 0 && <path d={barPath(cx - barW / 2, mid - 1 - h(d.in), barW, h(d.in))} fill={VIZ.accent} />}
                {d.out > 0 && <path d={barPath(cx - barW / 2, mid + 1, barW, h(d.out), true)} fill={VIZ.orange} />}
                {d.in > 0 && <text x={cx} y={mid - 4 - h(d.in)} textAnchor="middle" fontSize={10} fontWeight={600} fill={VIZ.text}>{d.in}</text>}
                {d.out > 0 && <text x={cx} y={mid + 12 + h(d.out)} textAnchor="middle" fontSize={10} fontWeight={600} fill={VIZ.text}>{d.out}</text>}
                {shownLabels.has(i) && (
                  <text x={cx} y={height - 6} textAnchor="middle" fontSize={10} fill={VIZ.axis}>{d.label}</text>
                )}
                <rect x={padL + i * band} y={padT} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover != null && width > 0 && (
        <Tooltip x={padL + hover * band + band / 2} y={mid - h(data[hover].in) + 18}>
          <div className="font-semibold text-[var(--color-text-primary)]">{data[hover].label}</div>
          <div>{inLabel}: <b>{data[hover].in}</b> · {outLabel}: <b>{data[hover].out}</b></div>
        </Tooltip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Thanh ngang (danh mục có tên)                                       */
/* ------------------------------------------------------------------ */

export function HBarList({
  data,
  format = fmtInt,
  max,
  emptyText = "Chưa có số liệu.",
  limit,
}: {
  data: Array<{ label: string; value: number; tip?: string }>;
  format?: (n: number) => string;
  max?: number;
  emptyText?: string;
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = limit && !expanded ? data.slice(0, limit) : data;
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  if (!data.length || data.every((d) => d.value === 0)) {
    return <div className="py-6 text-center text-[12px] text-[var(--color-text-light)]">{emptyText}</div>;
  }
  return (
    <div className="flex flex-col gap-2">
      {shown.map((d) => (
        <div key={d.label} className="group flex items-center gap-2" title={d.tip ?? `${d.label}: ${format(d.value)}`}>
          <div className="w-[38%] min-w-0 truncate text-[11.5px] text-[var(--color-text-muted)]">{d.label}</div>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div className="h-[10px] min-w-[2px] rounded-r-[4px] transition-opacity group-hover:opacity-80" style={{ width: `${(d.value / top) * 100}%`, background: d.value ? VIZ.accent : "transparent" }} />
            <span className="flex-shrink-0 text-[11.5px] font-semibold tabular-nums text-[var(--color-text-secondary)]">{format(d.value)}</span>
          </div>
        </div>
      ))}
      {limit && data.length > limit && (
        <button type="button" onClick={() => setExpanded((v) => !v)} className="self-start text-[11.5px] font-medium text-[var(--color-accent)]">
          {expanded ? "Thu gọn" : `Xem thêm ${data.length - limit}`}
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Thanh chia phần (một tổng thể)                                      */
/* ------------------------------------------------------------------ */

export function SegmentedBar({ parts }: { parts: Array<{ label: string; value: number; color: string; dark?: boolean }> }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  if (!total) return <div className="py-3 text-[12px] text-[var(--color-text-light)]">Chưa có số liệu.</div>;
  return (
    <div>
      <div className="relative flex h-[28px] gap-[2px]" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        {parts.filter((p) => p.value > 0).map((p, i) => {
          const pct = (p.value / total) * 100;
          return (
            <div
              key={p.label}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="flex items-center overflow-hidden rounded-[4px] px-2 text-[11px] font-semibold"
              style={{ width: `${pct}%`, background: p.color, color: p.dark ? "#171c22" : "#fff", opacity: hover == null || hover === i ? 1 : 0.7 }}
              title={`${p.label}: ${p.value} (${pct.toFixed(0)}%)`}
            >
              {pct >= 12 && `${pct.toFixed(0)}%`}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-[var(--color-text-muted)]">
        {parts.map((p) => (
          <span key={p.label} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />
            {p.label} <b className="text-[var(--color-text-secondary)]">{p.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

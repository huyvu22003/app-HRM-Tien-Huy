"use client";

import { CalendarClock, Loader2 } from "lucide-react";
import { fetchMyShifts } from "@/lib/api";
import { useQuery } from "@/lib/hooks";
import { vietnamToday } from "@/components/ui/date-field";
import { isOvernight } from "@/lib/work-time";
import { MCard } from "./primitives";

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Lịch ca 7 ngày tới của chính nhân viên (HR/Tổ trưởng xếp trên máy tính). */
export function MyShiftsCard() {
  const today = vietnamToday();
  const { data, isLoading, error } = useQuery(() => fetchMyShifts(today, 7), [today]);
  const days = data?.data ?? [];
  return (
    <MCard className="p-4">
      <div className="flex items-center gap-2 text-[14px] font-bold"><CalendarClock size={18} className="text-[var(--color-accent)]" /> Lịch ca 7 ngày tới</div>
      {isLoading && !data ? (
        <div className="mt-3 flex items-center gap-2 text-[12.5px] text-[var(--color-text-muted)]"><Loader2 size={14} className="animate-spin" /> Đang tải…</div>
      ) : error ? (
        <div className="mt-3 text-[12.5px] text-[var(--color-danger)]">{error}</div>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--color-border-light)]">
          {days.map((d) => {
            const wd = new Date(`${d.date}T00:00:00Z`).getUTCDay();
            return (
              <li key={d.date} className={`flex items-center justify-between py-2 text-[12.5px] ${d.date === today ? "font-bold" : ""}`}>
                <span className="text-[var(--color-text-secondary)]">{WEEKDAYS[wd]} {d.date.slice(8)}/{d.date.slice(5, 7)}{d.date === today ? " · hôm nay" : ""}</span>
                {d.shift ? (
                  <span><span className="text-[var(--color-text-muted)]">{d.shift.name}</span> <b className="text-[var(--color-accent)]">{d.shift.start}–{d.shift.end}</b>{isOvernight(d.shift) ? <span className="text-[11px] text-[var(--color-text-muted)]"> (hôm sau)</span> : null}</span>
                ) : (
                  <span className="text-[var(--color-text-lighter)]">Nghỉ</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-2 text-[11px] text-[var(--color-text-muted)]">Ca do Nhân sự/Tổ trưởng xếp. Sai ca thì báo Tổ trưởng để sửa trước giờ vào ca.</div>
    </MCard>
  );
}

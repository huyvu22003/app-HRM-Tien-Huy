"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn, formatDate } from "@/lib/utils";

export function vietnamToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (name: string) => parts.find(p => p.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
const isoDay = (year: number, month: number, day: number) => `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** Lịch của app, không phụ thuộc showPicker hoặc vùng bấm ẩn của trình duyệt. */
export function DateField({ value, onChange, className, placeholder = "dd/mm/yyyy", disabled = false, min }: {
  value: string; onChange: (iso: string) => void; className?: string; placeholder?: string; disabled?: boolean; min?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => (value || vietnamToday()).slice(0, 7));
  const [position, setPosition] = useState({ left: 8, top: 8 });
  const [year, monthNumber] = view.split('-').map(Number);
  const month = monthNumber - 1;
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => { if (!trigger.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    const reposition = () => setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', reposition);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', key); window.removeEventListener('resize', reposition); };
  }, [open]);
  function toggle() {
    if (open) { setOpen(false); return; }
    setView((value || vietnamToday()).slice(0, 7));
    const rect = trigger.current!.getBoundingClientRect();
    setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 296)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 390)) });
    setOpen(true);
  }
  function select(date: string) { onChange(date); setOpen(false); trigger.current?.focus(); }
  function move(amount: number) { const date = new Date(year, month + amount, 1); setView(isoDay(date.getFullYear(), date.getMonth(), 1).slice(0, 7)); }
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  return <>
    <button ref={trigger} type="button" disabled={disabled} aria-label={placeholder} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={toggle} className={cn('relative flex items-center justify-between gap-2 bg-white text-left disabled:cursor-not-allowed disabled:opacity-50', className)}>
      <span>{value ? formatDate(value) : placeholder}</span><Calendar size={14} className="shrink-0 text-[var(--color-text-lighter)]" />
    </button>
    {open && !disabled && createPortal(<div ref={panel} id={id} role="dialog" aria-label="Chọn ngày" className="fixed z-[100] w-72 max-w-[calc(100vw-16px)] rounded-xl border border-slate-200 bg-white p-3 text-[13px] text-slate-800 shadow-xl" style={position}>
      <div className="mb-3 flex items-center gap-1">
        <button type="button" aria-label="Tháng trước" onClick={() => move(-1)} className="rounded p-1.5 hover:bg-slate-100"><ChevronLeft size={16} /></button>
        <select aria-label="Tháng trong lịch" value={monthNumber} onChange={e => setView(`${year}-${e.target.value.padStart(2, '0')}`)} className="min-w-0 flex-1 rounded border p-1.5">{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select>
        <select aria-label="Năm trong lịch" value={year} onChange={e => setView(`${e.target.value}-${String(monthNumber).padStart(2, '0')}`)} className="rounded border p-1.5">{Array.from({ length: Math.max(2100, year) - Math.min(1900, year) + 1 }, (_, i) => i + Math.min(1900, year)).map(y => <option key={y}>{y}</option>)}</select>
        <button type="button" aria-label="Tháng sau" onClick={() => move(1)} className="rounded p-1.5 hover:bg-slate-100"><ChevronRight size={16} /></button>
      </div>
      <div className="grid grid-cols-7 text-center">
        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(d => <span key={d} className="py-1 text-[11px] text-slate-500">{d}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`blank-${i}`} />)}
        {Array.from({ length: count }, (_, i) => { const date = isoDay(year, month, i + 1); return <button type="button" key={date} aria-label={formatDate(date)} aria-pressed={date === value} disabled={!!min && date < min} onClick={() => select(date)} className={`h-9 rounded-lg disabled:opacity-25 ${date === value ? 'bg-sky-700 font-bold text-white' : 'hover:bg-sky-100'}`}>{i + 1}</button>; })}
      </div>
      <div className="mt-2 flex justify-between border-t pt-2"><button type="button" onClick={() => select('')} className="px-2 py-1 text-slate-500">Xóa ngày</button><button type="button" disabled={!!min && vietnamToday() < min} onClick={() => select(vietnamToday())} className="px-2 py-1 font-semibold text-sky-700 disabled:opacity-25">Hôm nay</button></div>
    </div>, document.body)}
  </>;
}

"use client";

/** Hai danh sách chọn rõ ràng, dùng được cả khi trình duyệt không hỗ trợ lịch tháng. */
export function MonthField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [year, month] = value.split('-');
  const yearNumber = Number(year);
  const first = Math.min(2000, yearNumber);
  const last = Math.max(new Date().getFullYear() + 10, yearNumber);
  return <div className="flex items-center gap-1 font-medium text-[var(--color-text-secondary)]">
    <select aria-label="Chọn tháng cần xem" value={month} onChange={e => onChange(`${year}-${e.target.value}`)} className="rounded bg-transparent py-1 outline-none focus:ring-2 focus:ring-sky-500">{Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map(m => <option key={m} value={m}>Tháng {Number(m)}</option>)}</select>
    <select aria-label="Chọn năm cần xem" value={year} onChange={e => onChange(`${e.target.value}-${month}`)} className="rounded bg-transparent py-1 outline-none focus:ring-2 focus:ring-sky-500">{Array.from({ length: last - first + 1 }, (_, i) => String(first + i)).map(y => <option key={y}>{y}</option>)}</select>
  </div>;
}

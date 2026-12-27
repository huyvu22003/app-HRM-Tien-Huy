"use client";

import { useMemo, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Copy, Loader2, Pencil, Plus, Save, X } from "lucide-react";
import {
  createShift, fetchDepartments, fetchRoster, saveRoster, setDefaultShift, updateShift,
  type ApiRoster, type ApiShift, type RosterValue, type ShiftInput,
} from "@/lib/api";
import { useQuery } from "@/lib/hooks";
import { vietnamToday } from "@/components/ui/date-field";
import { useAuth } from "@/lib/auth-context";
import { shiftError, shiftSpan, workMinutes, type ShiftTimes } from "@/lib/work-time";

const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const PALETTE = ["#2563eb", "#7c3aed", "#0891b2", "#ea580c", "#16a34a", "#db2777", "#4f46e5", "#ca8a04"];

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Thứ Hai của tuần chứa ngày. */
export function mondayOf(date: string): string {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

function toTimes(s: ApiShift): ShiftTimes {
  return { code: s.code, name: s.name, start: s.start_time, end: s.end_time, breakStart: s.break_start, breakEnd: s.break_end };
}

/** 450 phút → "7,5". */
function hoursNumber(minutes: number): string {
  return String(Math.round((minutes / 60) * 100) / 100).replace(".", ",");
}

function hoursText(s: ApiShift): string {
  const t = toTimes(s);
  const span = shiftSpan(t);
  const night = span && span.end > 1440 ? " (hôm sau)" : "";
  return `${s.start_time}–${s.end_time}${night} · ${hoursNumber(workMinutes(t))} giờ công`;
}

const cellKey = (employeeId: number, date: string) => `${employeeId}|${date}`;

export function ShiftRosterScreen() {
  const { user } = useAuth();
  const wholeCompany = user?.role === "super" || user?.role === "hr" || user?.role === "director";
  const [from, setFrom] = useState(() => mondayOf(vietnamToday()));
  const [department, setDepartment] = useState<number | null>(null);
  const [pending, setPending] = useState<Record<string, RosterValue>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCatalog, setShowCatalog] = useState(false);
  const { data, isLoading, error, refetch } = useQuery(() => fetchRoster(from, 7, department), [from, department]);
  const { data: depts } = useQuery(() => fetchDepartments(), []);
  const roster = data as ApiRoster | null;

  const shifts = useMemo(() => roster?.shifts ?? [], [roster]);
  const activeShifts = shifts.filter((s) => s.active);
  const shiftById = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
  const colorOf = (id: number) => (shiftById.get(id)?.code === "HC" ? "#64748b" : PALETTE[(id - 1) % PALETTE.length]);
  const pendingCount = Object.keys(pending).length;

  const goToWeek = (monday: string) => {
    if (monday === from) return;
    if (pendingCount && !window.confirm("Bỏ các thay đổi chưa lưu?")) return;
    setPending({});
    setMessage(null);
    setFrom(monday);
  };

  const setCell = (employeeId: number, date: string, value: RosterValue) => {
    if (!roster) return;
    const cell = roster.cells[employeeId]?.[date];
    // Trở lại đúng trạng thái đang lưu → bỏ khỏi danh sách thay đổi.
    const current: RosterValue = !cell || cell.source === "default" || cell.source === "office" || cell.source === "sunday"
      ? "default" : cell.off ? "off" : (cell.shift_id as number);
    setPending((p) => {
      const next = { ...p };
      if (value === current) delete next[cellKey(employeeId, date)];
      else next[cellKey(employeeId, date)] = value;
      return next;
    });
  };

  const valueOf = (employeeId: number, date: string): RosterValue => {
    const p = pending[cellKey(employeeId, date)];
    if (p !== undefined) return p;
    const cell = roster?.cells[employeeId]?.[date];
    if (!cell || cell.source === "default" || cell.source === "office" || cell.source === "sunday") return "default";
    return cell.off ? "off" : (cell.shift_id as number);
  };

  /** Chép lịch tuần trước (chỉ các ô đã xếp tay) sang tuần đang xem. */
  const copyPrevWeek = async () => {
    if (!roster) return;
    try {
      const prev = await fetchRoster(addDays(from, -7), 7, department);
      const next: Record<string, RosterValue> = { ...pending };
      let n = 0;
      for (const e of roster.employees) {
        prev.dates.forEach((d, i) => {
          const c = prev.cells[e.id]?.[d];
          if (!c || (c.source !== "roster" && c.source !== "roster_off")) return;
          next[cellKey(e.id, roster.dates[i])] = c.off ? "off" : (c.shift_id as number);
          n++;
        });
      }
      setPending(next);
      setMessage({ ok: true, text: n ? `Đã chép ${n} ô từ tuần trước — kiểm tra rồi bấm Lưu.` : "Tuần trước chưa xếp ca riêng cho ai." });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const items = Object.entries(pending).map(([k, value]) => {
        const [id, date] = k.split("|");
        return { employee_id: Number(id), date, value };
      });
      const res = await saveRoster(items);
      setPending({});
      setMessage({ ok: true, text: `Đã lưu ${res.saved} ô xếp ca.` });
      refetch();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const changeDefault = async (employeeId: number, shiftId: number | null) => {
    try {
      await setDefaultShift(employeeId, shiftId);
      refetch();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  const dates = roster?.dates ?? [];
  const today = vietnamToday();
  const canEdit = !!roster?.canEdit;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[16px] font-semibold text-[var(--color-text-primary)]"><CalendarClock size={18} className="text-[var(--color-accent)]" /> Xếp ca làm việc</div>
          <div className="max-w-[720px] text-[12.5px] text-[var(--color-text-muted)]">
            Ô <b>Mặc định</b> dùng ca mặc định của nhân viên (trống = Hành chính; Chủ nhật nghỉ). Chọn ca khác hoặc <b>Nghỉ</b> để ghi đè ngày đó.
            Giờ trễ, công và nhắc chấm công đều tính theo ca đã xếp.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {roster?.canSetDefault && (
            <button type="button" onClick={() => setShowCatalog(true)} className="flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--color-border)] px-3 text-[12.5px] font-medium text-[var(--color-text-secondary)] hover:border-[var(--color-accent)]">
              <Pencil size={14} /> Danh mục ca
            </button>
          )}
          {wholeCompany ? (
            <select aria-label="Bộ phận" value={department ?? ""} onChange={(e) => { if (pendingCount && !window.confirm("Bỏ các thay đổi chưa lưu?")) return; setPending({}); setDepartment(e.target.value ? Number(e.target.value) : null); }} className="h-9 rounded-[8px] border border-[var(--color-border)] bg-white px-2 text-[12.5px]">
              <option value="">Tất cả bộ phận</option>
              {(depts?.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          ) : null}
          <div className="flex items-center rounded-[8px] border border-[var(--color-border)] bg-white">
            <button type="button" aria-label="Tuần trước" onClick={() => goToWeek(addDays(from, -7))} className="flex h-9 w-9 items-center justify-center hover:text-[var(--color-accent)]"><ChevronLeft size={16} /></button>
            <span className="min-w-[150px] text-center text-[12.5px] font-medium">{dates.length ? `${dates[0].slice(8)}/${dates[0].slice(5, 7)} – ${dates[6].slice(8)}/${dates[6].slice(5, 7)}/${dates[6].slice(0, 4)}` : "…"}</span>
            <button type="button" aria-label="Tuần sau" onClick={() => goToWeek(addDays(from, 7))} className="flex h-9 w-9 items-center justify-center hover:text-[var(--color-accent)]"><ChevronRight size={16} /></button>
          </div>
          <button type="button" onClick={() => goToWeek(mondayOf(today))} className="h-9 rounded-[8px] border border-[var(--color-border)] px-3 text-[12.5px] text-[var(--color-text-secondary)]">Tuần này</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
        {activeShifts.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-2.5 py-1">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(s.id) }} />
            <b>{s.code}</b> {s.name} · {hoursText(s)}
          </span>
        ))}
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={copyPrevWeek} className="flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--color-border)] bg-white px-3 text-[12.5px] text-[var(--color-text-secondary)] hover:border-[var(--color-accent)]"><Copy size={14} /> Chép lịch tuần trước</button>
          <button type="button" disabled={!pendingCount || saving} onClick={save} className="flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--color-accent)] px-4 text-[12.5px] font-semibold text-white disabled:opacity-40">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Lưu{pendingCount ? ` (${pendingCount} thay đổi)` : ""}
          </button>
          {pendingCount > 0 && <button type="button" onClick={() => setPending({})} className="h-9 px-2 text-[12.5px] text-[var(--color-text-muted)] hover:underline">Bỏ thay đổi</button>}
          {message && <span className={`text-[12.5px] ${message.ok ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}`}>{message.text}</span>}
        </div>
      )}

      <div className="overflow-x-auto rounded-[14px] border border-[var(--color-border)] bg-white">
        {isLoading && !roster ? (
          <div className="flex items-center justify-center gap-2 py-14 text-[13px] text-[var(--color-text-muted)]"><Loader2 size={16} className="animate-spin" /> Đang tải…</div>
        ) : error ? (
          <div className="py-14 text-center text-[13px] text-[var(--color-danger)]">{error}</div>
        ) : !roster?.employees.length ? (
          <div className="py-14 text-center text-[13px] text-[var(--color-text-muted)]">Không có nhân viên nào.</div>
        ) : (
          <table className="w-full min-w-[980px] text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-lighter)]">
                <th className="sticky left-0 z-10 bg-white px-3 py-3 font-medium">Nhân viên</th>
                <th className="px-2 py-3 font-medium">Ca mặc định</th>
                {dates.map((d) => {
                  const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                  return (
                    <th key={d} className={`px-1.5 py-3 text-center font-medium ${d === today ? "text-[var(--color-accent)]" : ""} ${wd === 0 ? "text-[var(--color-danger)]" : ""}`}>
                      {WEEKDAYS[wd]} <span className="font-normal normal-case">{d.slice(8)}/{d.slice(5, 7)}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {roster.employees.map((e) => (
                <tr key={e.id} className="border-t border-[var(--color-border-light)]">
                  <td className="sticky left-0 z-10 bg-white px-3 py-2">
                    <div className="font-medium text-[var(--color-text-primary)]">{e.name}</div>
                    <div className="text-[11px] text-[var(--color-text-muted)]">{e.code}{e.department_name ? ` · ${e.department_name}` : ""}</div>
                  </td>
                  <td className="px-2 py-2">
                    {roster.canSetDefault ? (
                      <select aria-label={`Ca mặc định của ${e.name}`} value={e.default_shift_id ?? ""} onChange={(ev) => changeDefault(e.id, ev.target.value ? Number(ev.target.value) : null)} className="h-8 w-[118px] rounded-[6px] border border-[var(--color-border)] bg-white px-1.5 text-[12px]">
                        <option value="">Hành chính</option>
                        {activeShifts.filter((s) => s.code !== "HC").map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                      </select>
                    ) : (
                      <span className="text-[12px] text-[var(--color-text-secondary)]">{e.default_shift_id ? shiftById.get(e.default_shift_id)?.name ?? "—" : "Hành chính"}</span>
                    )}
                  </td>
                  {dates.map((d) => {
                    const cell = roster.cells[e.id]?.[d];
                    const value = valueOf(e.id, d);
                    const changed = pending[cellKey(e.id, d)] !== undefined;
                    // Ca hiển thị: ô đang sửa → theo lựa chọn; "Mặc định" → ca mặc định (CN nghỉ).
                    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                    const effective = value === "off" ? null
                      : value === "default" ? (wd === 0 ? null : (e.default_shift_id ?? shifts.find((s) => s.code === "HC")?.id ?? null))
                      : value;
                    const shown = effective != null ? shiftById.get(effective) : undefined;
                    const isOverride = value !== "default";
                    return (
                      <td key={d} className="px-1 py-1.5 text-center">
                        <div className={`relative rounded-[8px] border ${changed ? "border-[var(--color-warning)] ring-1 ring-[var(--color-warning)]" : isOverride ? "border-transparent" : "border-dashed border-[var(--color-border)]"}`}
                          style={shown && isOverride ? { background: `${colorOf(shown.id)}1a` } : undefined}
                          title={cell?.source === "sunday" && value === "default" ? "Chủ nhật — nghỉ (chưa xếp ca)" : shown ? `${shown.name} ${hoursText(shown)}` : "Nghỉ"}>
                          {canEdit ? (
                            <select aria-label={`Ca của ${e.name} ngày ${d}`} value={String(value)} onChange={(ev) => setCell(e.id, d, ev.target.value === "default" || ev.target.value === "off" ? ev.target.value : Number(ev.target.value))}
                              className="h-9 w-full min-w-[84px] cursor-pointer appearance-none bg-transparent px-1 text-center text-[12px] font-semibold outline-none"
                              style={{ color: shown ? colorOf(shown.id) : "var(--color-text-lighter)" }}>
                              <option value="default">{wd === 0 ? "Nghỉ (CN)" : `${e.default_shift_id ? shiftById.get(e.default_shift_id)?.code : "HC"} (mặc định)`}</option>
                              {activeShifts.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.start_time}–{s.end_time}</option>)}
                              {value !== "default" && typeof value === "number" && !activeShifts.some((s) => s.id === value) && <option value={value}>{shiftById.get(value)?.code ?? "?"} (đã tắt)</option>}
                              <option value="off">Nghỉ</option>
                            </select>
                          ) : (
                            <div className="flex h-9 items-center justify-center text-[12px] font-semibold" style={{ color: shown ? colorOf(shown.id) : "var(--color-text-lighter)" }}>{shown ? shown.code : "Nghỉ"}</div>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showCatalog && <ShiftCatalog shifts={shifts} onClose={() => setShowCatalog(false)} onChanged={refetch} />}
    </div>
  );
}

const EMPTY: ShiftInput = { code: "", name: "", start: "", end: "", breakStart: "", breakEnd: "" };

function ShiftCatalog({ shifts, onClose, onChanged }: { shifts: ApiShift[]; onClose: () => void; onChanged: () => void }) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<ShiftInput>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const open = (s: ApiShift | null) => {
    setErr(null);
    if (!s) { setEditing("new"); setForm(EMPTY); return; }
    setEditing(s.id);
    setForm({ code: s.code, name: s.name, start: s.start_time, end: s.end_time, breakStart: s.break_start ?? "", breakEnd: s.break_end ?? "", active: !!s.active });
  };

  const preview = form.start && form.end ? shiftError({ start: form.start, end: form.end, breakStart: form.breakStart || null, breakEnd: form.breakEnd || null }) : null;
  const previewHours = form.start && form.end && !preview
    ? workMinutes({ code: "", name: "", start: form.start, end: form.end, breakStart: form.breakStart || null, breakEnd: form.breakEnd || null }) : null;

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const input = { ...form, breakStart: form.breakStart || null, breakEnd: form.breakEnd || null };
      if (editing === "new") await createShift(input);
      else if (typeof editing === "number") await updateShift(editing, input);
      setEditing(null);
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = "h-9 w-full rounded-[8px] border border-[var(--color-border)] px-2 text-[13px] outline-none focus:border-[var(--color-accent)]";

  return (
    <div role="dialog" aria-label="Danh mục ca" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-[640px] rounded-[14px] bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <div className="text-[15px] font-semibold">Danh mục ca</div>
          <button type="button" aria-label="Đóng" onClick={onClose} className="rounded p-1 hover:bg-[var(--color-page-bg)]"><X size={16} /></button>
        </div>
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-left text-[11px] uppercase text-[var(--color-text-lighter)]"><th className="py-2">Mã</th><th>Tên</th><th>Giờ</th><th>Nghỉ giữa ca</th><th /></tr></thead>
          <tbody>
            {shifts.map((s) => (
              <tr key={s.id} className={`border-t border-[var(--color-border-light)] ${s.active ? "" : "opacity-50"}`}>
                <td className="py-2 font-semibold">{s.code}</td>
                <td>{s.name}{!s.active && " (đã tắt)"}</td>
                <td>{hoursText(s)}</td>
                <td>{s.break_start ? `${s.break_start}–${s.break_end}` : "—"}</td>
                <td className="text-right"><button type="button" onClick={() => open(s)} className="text-[12px] font-medium text-[var(--color-accent)] hover:underline">Sửa</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {editing == null ? (
          <button type="button" onClick={() => open(null)} className="mt-3 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-accent)]"><Plus size={14} /> Thêm ca</button>
        ) : (
          <div className="mt-4 rounded-[10px] border border-[var(--color-border)] p-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label className="text-[11.5px] text-[var(--color-text-muted)]">Mã ca
                <input className={field} value={form.code} disabled={editing !== "new"} maxLength={10} placeholder="VD: C2" onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
              </label>
              <label className="col-span-1 text-[11.5px] text-[var(--color-text-muted)] sm:col-span-2">Tên ca
                <input className={field} value={form.name} maxLength={60} placeholder="VD: Ca chiều" onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="text-[11.5px] text-[var(--color-text-muted)]">Giờ vào<input type="time" className={field} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
              <label className="text-[11.5px] text-[var(--color-text-muted)]">Giờ ra<input type="time" className={field} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
              <div />
              <label className="text-[11.5px] text-[var(--color-text-muted)]">Nghỉ từ (không bắt buộc)<input type="time" className={field} value={form.breakStart ?? ""} onChange={(e) => setForm({ ...form, breakStart: e.target.value })} /></label>
              <label className="text-[11.5px] text-[var(--color-text-muted)]">Nghỉ đến<input type="time" className={field} value={form.breakEnd ?? ""} onChange={(e) => setForm({ ...form, breakEnd: e.target.value })} /></label>
              {typeof editing === "number" && form.code !== "HC" && (
                <label className="flex items-end gap-2 pb-2 text-[12.5px]"><input type="checkbox" checked={form.active !== false} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Đang dùng</label>
              )}
            </div>
            <div className="mt-2 text-[12px] text-[var(--color-text-muted)]">
              {preview ? <span className="text-[var(--color-danger)]">{preview}</span>
                : previewHours != null ? <>Giờ công chuẩn: <b>{hoursNumber(previewHours)} giờ</b>{form.end <= form.start ? " · ca qua đêm (ra sáng hôm sau)" : ""}</> : "Nhập giờ vào/ra để xem giờ công."}
            </div>
            <div className="mt-1 text-[11.5px] text-[var(--color-text-lighter)]">Sửa giờ ca chỉ áp dụng cho lượt chấm sau khi lưu; lượt đã chấm giữ ca cũ.</div>
            {err && <div className="mt-2 text-[12.5px] text-[var(--color-danger)]">{err}</div>}
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="h-9 px-3 text-[12.5px] text-[var(--color-text-muted)]">Huỷ</button>
              <button type="button" disabled={busy || !!preview} onClick={submit} className="flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--color-accent)] px-4 text-[12.5px] font-semibold text-white disabled:opacity-40">{busy && <Loader2 size={14} className="animate-spin" />} Lưu ca</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { lateMinutes, shiftLabel, snapshotShift } from "@/lib/work-time";
import { Loader2, MapPin, Clock, X, ImageOff, ScanFace, ExternalLink, CheckCircle2, AlertTriangle, HelpCircle, XCircle } from "lucide-react";
import { fetchCheckins, loadCheckinPhoto, reviewCheckin, type ApiCheckinRecord, type CheckinFlag } from "@/lib/api";
import { useQuery } from "@/lib/hooks";
import { formatDate } from "@/lib/utils";
import { DateField, vietnamToday } from "@/components/ui/date-field";
import { useAuth } from '@/lib/auth-context';
import { MobileCheckIn } from '@/components/mobile/attendance';

const todayISO = () => vietnamToday();

function mapsUrl(lat: number, lng: number) {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

/** Ảnh chấm công: tải blob kèm token rồi hiển thị thumbnail; bấm để phóng to. */
function PhotoThumb({ photoKey, onOpen }: { photoKey: string | null; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!photoKey);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!photoKey) return;
    let alive = true;
    let created: string | null = null;
    loadCheckinPhoto(photoKey).then((u) => {
      if (!alive) { if (u) URL.revokeObjectURL(u); return; }
      created = u;
      setUrl(u);
      setFailed(!u);
      setLoading(false);
    });
    return () => { alive = false; if (created) URL.revokeObjectURL(created); };
  }, [photoKey]);

  if (!photoKey) return <span className="text-[var(--color-text-lighter)]">—</span>;
  if (loading) return <div className="flex h-12 w-12 items-center justify-center rounded-[8px] bg-[var(--color-page-bg)]"><Loader2 size={14} className="animate-spin text-[var(--color-text-lighter)]" /></div>;
  if (failed || !url) return <div className="flex h-12 w-12 items-center justify-center rounded-[8px] bg-[var(--color-page-bg)]" title="Không tải được ảnh (R2 chưa bật?)"><ImageOff size={16} className="text-[var(--color-text-lighter)]" /></div>;
  return <img src={url} alt="Ảnh chấm công" onClick={() => onOpen(url)} className="h-12 w-12 cursor-pointer rounded-[8px] object-cover ring-1 ring-[var(--color-border)] hover:ring-[var(--color-accent)]" />;
}

/** Lượt cần HR xem: có ảnh bị gắn cờ và chưa được xác nhận. */
export function needsReview(r: Pick<ApiCheckinRecord, "flag_in" | "flag_out" | "review_status">): boolean {
  if (r.review_status) return false;
  return [r.flag_in, r.flag_out].some((f) => f === "mismatch" || f === "unchecked" || f === "suspect");
}

function FlagBadge({ flag, score, label }: { flag: CheckinFlag | null; score: number | null | undefined; label: string }) {
  if (!flag) return null;
  const pct = score != null ? ` ${Math.round(score * 100)}%` : "";
  const map = {
    match: { cls: "text-[var(--color-success)]", Icon: CheckCircle2, text: `Giống${pct}` },
    mismatch: { cls: "text-[var(--color-danger)]", Icon: AlertTriangle, text: `Khác ảnh hồ sơ${pct}` },
    unchecked: { cls: "text-[var(--color-warning)]", Icon: HelpCircle, text: "Máy chưa đối chiếu" },
    suspect: { cls: "text-[var(--color-warning)]", Icon: AlertTriangle, text: `Nghi ảnh chụp lại${pct}` },
  } as const;
  const m = map[flag];
  return <span className={`inline-flex items-center gap-1 text-[11.5px] font-semibold ${m.cls}`}><m.Icon size={13} /> {label}: {m.text}</span>;
}

function ReviewState({ r }: { r: ApiCheckinRecord }) {
  if (r.review_status === "ok") return <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--color-success)]"><CheckCircle2 size={13} /> HR xác nhận đúng người</span>;
  if (r.review_status === "rejected") return <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--color-danger)]" title={r.review_note ?? ""}><XCircle size={13} /> HR: không đúng người{r.review_note ? ` — ${r.review_note}` : ""}</span>;
  if (needsReview(r)) return <span className="rounded-[6px] bg-[var(--color-warning-bg)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--color-warning)]">Cần xem</span>;
  return null;
}

/** Hộp so ảnh chấm công với ảnh hồ sơ + nút xác nhận của HR. */
function ReviewDialog({ r, canReview, onClose, onDone }: { r: ApiCheckinRecord; canReview: boolean; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  async function act(status: "ok" | "rejected" | null) {
    let note: string | undefined;
    if (status === "rejected") {
      note = window.prompt("Lý do không đúng người (ví dụ: người khác chụp hộ, ảnh chụp màn hình…):")?.trim();
      if (!note) return;
    }
    setBusy(true); setErr(null);
    try { await reviewCheckin(r.id, status, note); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div role="dialog" aria-label="Đối chiếu ảnh chấm công" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-[760px] rounded-[16px] bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[15px] font-semibold">{r.employee_name} <span className="text-[12px] font-normal text-[var(--color-text-muted)]">· {r.employee_code} · {formatDate(r.date)}</span></div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1"><FlagBadge flag={r.flag_in} score={r.face_similarity} label="Vào" /><FlagBadge flag={r.flag_out} score={r.face_similarity_out} label="Ra" /></div>
          </div>
          <button onClick={onClose} aria-label="Đóng" className="rounded-[8px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-page-bg)]"><X size={18} /></button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3">
          <Figure label="Ảnh hồ sơ">{r.employee_photo_url ? <img src={r.employee_photo_url} alt="Ảnh hồ sơ" className="h-full w-full object-cover" /> : <ImageOff size={20} className="text-[var(--color-text-lighter)]" />}</Figure>
          <Figure label={`Ảnh vào ${r.time_in ?? ""}`}><BigPhoto photoKey={r.photo_key} onOpen={setZoom} /></Figure>
          <Figure label={`Ảnh ra ${r.time_out ?? ""}`}><BigPhoto photoKey={r.photo_out_key} onOpen={setZoom} /></Figure>
        </div>
        <div className="mt-3"><ReviewState r={r} />{r.reviewed_at && <span className="ml-2 text-[11px] text-[var(--color-text-lighter)]">bởi {r.reviewed_by_name || r.reviewed_by_phone || "HR"} · {r.reviewed_at}</span>}</div>
        {err && <div className="mt-2 rounded-[8px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{err}</div>}
        {canReview ? (
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {r.review_status && <button disabled={busy} onClick={() => act(null)} className="h-9 rounded-[8px] border border-[var(--color-border)] px-3 text-[12.5px] disabled:opacity-50">Bỏ xác nhận</button>}
            <button disabled={busy} onClick={() => act("rejected")} className="h-9 rounded-[8px] bg-[var(--color-danger-bg)] px-3 text-[12.5px] font-semibold text-[var(--color-danger)] disabled:opacity-50">Không đúng người</button>
            <button disabled={busy} onClick={() => act("ok")} className="flex h-9 items-center gap-1 rounded-[8px] bg-[var(--color-success)] px-4 text-[12.5px] font-semibold text-white disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />} Đúng người</button>
          </div>
        ) : <div className="mt-4 text-right text-[11.5px] text-[var(--color-text-muted)]">Chỉ Nhân sự xác nhận đối chiếu.</div>}
        <div className="mt-3 text-[11px] text-[var(--color-text-lighter)]">Xác nhận chỉ ghi kết quả đối chiếu ảnh, không tự sửa bảng công.</div>
      </div>
      {zoom && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-6" onClick={(e) => { e.stopPropagation(); setZoom(null); }}><img src={zoom} alt="Ảnh chấm công" className="max-h-[85vh] rounded-[12px]" /></div>}
    </div>
  );
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-[10px] bg-[var(--color-page-bg)] ring-1 ring-[var(--color-border)]">{children}</div><div className="mt-1 text-center text-[11.5px] text-[var(--color-text-muted)]">{label}</div></div>;
}

function BigPhoto({ photoKey, onOpen }: { photoKey: string | null; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photoKey) return;
    let alive = true; let created: string | null = null;
    loadCheckinPhoto(photoKey).then((u) => { if (!alive) { if (u) URL.revokeObjectURL(u); return; } created = u; setUrl(u); });
    return () => { alive = false; if (created) URL.revokeObjectURL(created); };
  }, [photoKey]);
  if (!photoKey) return <span className="text-[12px] text-[var(--color-text-lighter)]">Chưa có</span>;
  if (!url) return <Loader2 size={16} className="animate-spin text-[var(--color-text-lighter)]" />;
  return <img src={url} alt="Ảnh chấm công" onClick={() => onOpen(url)} className="h-full w-full cursor-zoom-in object-cover" />;
}

export function CheckinLogScreen() {
  const { user } = useAuth();
  const [testOpen, setTestOpen] = useState(false);
  const canTest = user?.role === 'super' && user.phone === '0937454099';
  const [date, setDate] = useState(todayISO());
  const [zoom, setZoom] = useState<string | null>(null);
  const { data, isLoading, refetch } = useQuery(() => fetchCheckins(date), [date]);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const canReview = user?.role === "super" || user?.role === "hr";
  const allRows: ApiCheckinRecord[] = data?.data ?? [];
  const flaggedCount = allRows.filter(needsReview).length;
  const rows = onlyFlagged ? allRows.filter(needsReview) : allRows;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const firstRow = (currentPage - 1) * pageSize;
  const pageRows = rows.slice(firstRow, firstRow + pageSize);
  const pageNumbers = Array.from({ length: totalPages }, (_, index) => index + 1)
    .filter((number) => number === 1 || number === totalPages || Math.abs(number - currentPage) <= 1);
  const reviewRow = allRows.find((r) => r.id === reviewing) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[16px] font-semibold text-[var(--color-text-primary)]"><ScanFace size={18} className="text-[var(--color-accent)]" /> Nhật ký chấm công selfie</div>
          <div className="text-[12.5px] text-[var(--color-text-muted)]">Ảnh chụp + GPS + giờ máy chủ. Lượt ảnh khác ảnh hồ sơ hoặc máy chưa đối chiếu được gắn cờ <b>Cần xem</b>.</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { setOnlyFlagged((v) => !v); setPage(1); }} className={`flex h-9 items-center gap-1.5 rounded-[8px] border px-3 text-[12.5px] font-medium ${onlyFlagged ? "border-[var(--color-warning)] bg-[var(--color-warning-bg)] text-[var(--color-warning)]" : "border-[var(--color-border)] text-[var(--color-text-secondary)]"}`}><AlertTriangle size={14} /> Cần xem ({flaggedCount})</button>
          <label className="text-[12.5px] text-[var(--color-text-muted)]">Ngày:</label>
          <DateField value={date} onChange={(day) => { if (day) { setDate(day); setPage(1); } }} placeholder="Chọn ngày chấm công" className="h-9 w-40 rounded-[8px] border border-[var(--color-border)] px-3 text-[13px] outline-none focus:border-[var(--color-accent)]" />
        </div>
      </div>

      {canTest && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-950"><div><b>Chấm thử riêng cho IT</b><div className="mt-1 text-[12px]">Có lịch sử thử riêng; không vào bảng công, lương hoặc số người có mặt.</div></div><button type="button" onClick={() => setTestOpen(true)} className="rounded-lg bg-amber-900 px-4 py-2 font-semibold text-white">Mở chấm thử / Lịch sử thử</button></div>}

      <div className="overflow-x-auto rounded-[14px] border border-[var(--color-border)] bg-white">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-[13px] text-[var(--color-text-muted)]"><Loader2 size={16} className="animate-spin" /> Đang tải…</div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center text-[13px] text-[var(--color-text-muted)]">{onlyFlagged && allRows.length > 0 ? "Không còn lượt nào cần xem." : `Chưa có lượt chấm công selfie nào ngày ${formatDate(date)}.`}</div>
        ) : (
          <table className="w-full min-w-[820px] text-[13px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--color-text-lighter)]">
                <th className="px-4 py-3 font-medium">Nhân viên</th>
                <th className="px-4 py-3 font-medium">Giờ vào</th>
                <th className="px-4 py-3 font-medium">Giờ ra</th>
                <th className="px-4 py-3 font-medium">Vị trí vào</th>
                <th className="px-4 py-3 font-medium">Vị trí ra</th>
                <th className="px-4 py-3 font-medium">Đối chiếu ảnh hồ sơ</th>
                <th className="px-4 py-3 font-medium">Ảnh vào</th>
                <th className="px-4 py-3 font-medium">Ảnh ra</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => (
                <tr key={r.id} className="border-t border-[var(--color-border-light)]">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-[var(--color-text-primary)]">{r.employee_name}</div>
                    <div className="text-[11.5px] text-[var(--color-text-muted)]">Mã {r.employee_code}{r.department_name ? ` · ${r.department_name}` : ""}</div>
                  </td>
                  <td className="px-4 py-2.5 font-[family-name:var(--font-mono)]">{r.time_in ? (() => { const shift = snapshotShift(r); const late = lateMinutes(r.time_in, shift); return <span className="inline-flex flex-col"><span className="inline-flex items-center gap-1"><Clock size={12} className={late ? "text-[var(--color-warning)]" : "text-[var(--color-success)]"} />{r.time_in}{late > 0 && <span className="ml-1 rounded-[6px] bg-[var(--color-warning-bg)] px-1.5 py-0.5 font-[family-name:var(--font-sans)] text-[10.5px] font-semibold text-[var(--color-warning)]" title={`Vào ca ${shift.start}`}>Trễ {late} phút</span>}</span>{r.shift_start && <span className="font-[family-name:var(--font-sans)] text-[11px] text-[var(--color-text-muted)]">{shiftLabel(shift)}</span>}</span>; })() : "—"}</td>
                  <td className="px-4 py-2.5 font-[family-name:var(--font-mono)]">{r.time_out ? <span className="inline-flex items-center gap-1"><Clock size={12} className="text-[var(--color-accent)]" />{r.time_out}</span> : "—"}</td>
                  <td className="px-4 py-2.5">
                    {r.lat != null && r.lng != null ? (
                      <a href={mapsUrl(r.lat, r.lng)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-[var(--color-accent)] hover:underline">
                        <MapPin size={12} /> {r.lat.toFixed(4)}, {r.lng.toFixed(4)} <ExternalLink size={11} />
                      </a>
                    ) : <span className="text-[var(--color-text-lighter)]">—</span>}
                    {r.workplace && <div className="text-[11px] text-[var(--color-text-muted)]">{r.workplace}{r.accuracy != null ? ` · ~${Math.round(r.accuracy)}m` : ""}</div>}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.lat_out != null && r.lng_out != null ? (
                      <a href={mapsUrl(r.lat_out, r.lng_out)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-[var(--color-accent)] hover:underline">
                        <MapPin size={12} /> {r.lat_out.toFixed(4)}, {r.lng_out.toFixed(4)} <ExternalLink size={11} />
                      </a>
                    ) : <span className="text-[var(--color-text-lighter)]">—</span>}
                    {r.workplace_out && <div className="text-[11px] text-[var(--color-text-muted)]">{r.workplace_out}{r.accuracy_out != null ? ` · ~${Math.round(r.accuracy_out)}m` : ""}</div>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-col items-start gap-0.5">
                      <FlagBadge flag={r.flag_in} score={r.face_similarity} label="Vào" />
                      <FlagBadge flag={r.flag_out} score={r.face_similarity_out} label="Ra" />
                      <ReviewState r={r} />
                      <button type="button" onClick={() => setReviewing(r.id)} className="mt-0.5 text-[11.5px] font-medium text-[var(--color-accent)] hover:underline">So với ảnh hồ sơ</button>
                    </div>
                  </td>
                  <td className="px-4 py-2.5"><PhotoThumb photoKey={r.photo_key} onOpen={setZoom} /></td>
                  <td className="px-4 py-2.5"><PhotoThumb photoKey={r.photo_out_key} onOpen={setZoom} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {!isLoading && rows.length > 0 && (
        <nav aria-label="Phân trang nhật ký chấm công" className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--color-border)] bg-white p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.04)]">
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--color-text-muted)]">
            <span aria-live="polite">Hiển thị {firstRow + 1}–{Math.min(firstRow + pageSize, rows.length)} / {rows.length} lượt · Trang {currentPage}/{totalPages}</span>
            <label className="flex items-center gap-1.5">Số dòng/trang
              <select aria-label="Số dòng mỗi trang" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="h-9 rounded-[8px] border border-[var(--color-border)] bg-white px-2">
                {[10, 20, 50].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" aria-label="Trang trước" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} className="h-9 rounded-[8px] border border-[var(--color-border)] px-2 text-[12px] disabled:opacity-40">Trang trước</button>
            {pageNumbers.map((number, index) => (
              <span key={number} className="flex items-center gap-1">
                {index > 0 && number - pageNumbers[index - 1] > 1 && <span aria-hidden="true" className="px-1 text-[var(--color-text-muted)]">…</span>}
                <button type="button" aria-label={`Trang ${number}`} aria-current={number === currentPage ? "page" : undefined} onClick={() => setPage(number)} className={`h-9 min-w-9 rounded-[8px] px-2 text-[12px] ${number === currentPage ? "bg-[var(--color-accent)] font-semibold text-white" : "border border-[var(--color-border)]"}`}>{number}</button>
              </span>
            ))}
            <button type="button" aria-label="Trang sau" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)} className="h-9 rounded-[8px] border border-[var(--color-border)] px-2 text-[12px] disabled:opacity-40">Trang sau</button>
          </div>
        </nav>
      )}

      {reviewRow && <ReviewDialog r={reviewRow} canReview={canReview} onClose={() => setReviewing(null)} onDone={() => { refetch(); setReviewing(null); }} />}
      {testOpen && <div role="dialog" aria-label="Chấm thử khuôn mặt riêng cho IT" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-5"><div className="relative flex h-[90dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-2xl bg-white pt-10"><button type="button" aria-label="Đóng chấm thử" onClick={() => setTestOpen(false)} className="absolute right-3 top-2 z-10 rounded bg-slate-100 px-3 py-1 text-[12px]">Đóng</button><div className="min-h-0 flex-1"><MobileCheckIn go={() => setTestOpen(false)} /></div></div></div>}
      {zoom && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-6" onClick={() => setZoom(null)}>
          <div className="relative max-h-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setZoom(null)} className="absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[var(--color-text-secondary)] shadow"><X size={16} /></button>
            <img src={zoom} alt="Ảnh chấm công" className="max-h-[80vh] rounded-[12px]" />
          </div>
        </div>
      )}
    </div>
  );
}

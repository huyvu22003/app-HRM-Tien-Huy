"use client";

import { useState, type ReactNode, type ChangeEvent } from 'react';
import { Loader2, Camera, History, Trash2, ImagePlus, ArrowLeft } from 'lucide-react';
import { deleteItSelfieTests, fetchItSelfieTests, loadCheckinPhoto, uploadItSelfieTestReference } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { MBody, MButton, MCard } from './primitives';
import type { Go } from './nav';
import { DateField } from '@/components/ui/date-field';
import { ReferenceCamera } from './reference-camera';

async function resizeReference(file: File): Promise<string> {
  if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) throw new Error('Chọn ảnh dưới 10 MB, nhìn rõ một khuôn mặt.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Không đọc được ảnh. Hãy chọn JPEG hoặc PNG.')); img.src = url; });
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Thiết bị chưa hỗ trợ xử lý ảnh.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

export function ItSelfieTest({ referencePhotoUrl, refetchToday, go, children }: {
  referencePhotoUrl: string | null; refetchToday: () => void; go: Go;
  children: (reference: string) => ReactNode;
}) {
  const [tab, setTab] = useState<'camera' | 'history' | 'reference'>(referencePhotoUrl ? 'camera' : 'reference');
  const [candidate, setCandidate] = useState<string | null>(null);
  const [referenceCameraOpen, setReferenceCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [historyDate, setHistoryDate] = useState('');
  const [zoom, setZoom] = useState<string | null>(null);
  const { data, isLoading, error, refetch } = useQuery(tab === 'history' ? () => fetchItSelfieTests(historyDate || undefined) : null, [tab, historyDate]);

  const historyRows = data?.data.filter(row => !historyDate || row.date === historyDate) ?? [];

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true); setMessage(null);
    try { setCandidate(await resizeReference(file)); } catch (e) { setMessage(e instanceof Error ? e.message : 'Không đọc được ảnh.'); } finally { setBusy(false); }
  }
  async function saveReference() {
    if (!candidate) return;
    setBusy(true); setMessage(null);
    try {
      await uploadItSelfieTestReference(candidate); setCandidate(null); setMessage('Đã lưu ảnh mẫu thử. Chọn Chấm thử để bắt đầu.'); refetchToday();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Chưa lưu được ảnh.'); } finally { setBusy(false); }
  }
  async function removeTests() {
    if (!window.confirm('Xóa toàn bộ lịch sử thử và ảnh mẫu thử của tài khoản IT này? Không xóa công hoặc hồ sơ nhân viên.')) return;
    setBusy(true); setMessage(null);
    try {
      const result = await deleteItSelfieTests(); setMessage(`Đã xóa ${result.deleted} ngày thử cùng ảnh mẫu thử.`); setCandidate(null); refetch(); refetchToday();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Chưa xóa được dữ liệu thử.'); } finally { setBusy(false); }
  }
  async function showPhoto(key: string | null) {
    if (!key) return;
    const url = await loadCheckinPhoto(key);
    if (url) setZoom(url); else setMessage('Chưa tải được ảnh thử.');
  }

  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex-none border-b border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-950">
      <div className="flex items-center gap-2 font-bold"><button type="button" aria-label="Về trang chủ" onClick={() => go('home')}><ArrowLeft size={16} /></button> CHẾ ĐỘ THỬ RIÊNG CHO IT</div>
      <div className="mt-1">Có lịch sử thử, không tính hiện diện, công hoặc lương.</div>
    </div>
    <div className="flex flex-none gap-1 border-b bg-white px-2 py-2">
      {([{ key: 'camera', label: 'Chấm thử', icon: Camera }, { key: 'history', label: 'Lịch sử thử', icon: History }, { key: 'reference', label: 'Ảnh mẫu', icon: ImagePlus }] as const).map(item => <button type="button" key={item.key} onClick={() => { setTab(item.key); setReferenceCameraOpen(false); setMessage(null); }} className={`flex flex-1 items-center justify-center gap-1 rounded-lg px-1 py-2 text-[12px] font-semibold ${tab === item.key ? 'bg-sky-100 text-sky-900' : 'text-slate-500'}`}><item.icon size={15} />{item.label}</button>)}
    </div>
    {message && <div role="status" className="flex-none bg-slate-100 px-4 py-2 text-[12px]">{message}</div>}
    <div className="flex min-h-0 flex-1 flex-col">
      {tab === 'camera' && (referencePhotoUrl ? children(referencePhotoUrl) : <MBody><MCard className="p-5 text-[13px]">Chọn <b>Ảnh mẫu</b> và thêm ảnh chính diện của Huy trước khi chấm thử.</MCard></MBody>)}
      {tab === 'reference' && <MBody><MCard className="space-y-4 p-4">
        <div className="text-[15px] font-bold">Ảnh mẫu để so khuôn mặt</div>
        <p className="text-[12px] text-slate-600">Chụp hoặc chọn ảnh rõ một khuôn mặt, nhìn chính diện. Ảnh này chỉ dùng thử, không thay ảnh hồ sơ nhân viên.</p>
        {referenceCameraOpen ? <ReferenceCamera onCapture={(photo) => { setCandidate(photo); setReferenceCameraOpen(false); setMessage('Đã chụp ảnh. Kiểm tra ảnh rồi bấm Lưu ảnh mẫu thử.'); }} onCancel={() => setReferenceCameraOpen(false)} /> : <>
          {(candidate || referencePhotoUrl) && <img alt="Ảnh mẫu thử của IT" src={candidate || referencePhotoUrl || ''} className="mx-auto max-h-56 rounded-xl object-contain" />}
          <MButton tone="ghost" onClick={() => { setMessage(null); setReferenceCameraOpen(true); }} disabled={busy} className="w-full"><Camera size={17} />{candidate ? 'Chụp lại ảnh mẫu' : 'Chụp ảnh mẫu bằng camera'}</MButton>
          <div className="text-[12px] text-slate-500">Hoặc chọn ảnh có sẵn:</div>
          <input type="file" accept="image/*" onChange={choose} disabled={busy} className="w-full text-[12px]" aria-label="Chọn ảnh mẫu khuôn mặt" />
        </>}
        <MButton onClick={saveReference} disabled={busy || !candidate || referenceCameraOpen} className="w-full">{busy && <Loader2 size={16} className="animate-spin" />}Lưu ảnh mẫu thử</MButton>
      </MCard></MBody>}
      {tab === 'history' && <MBody>
        <div className="mb-3 text-[13px] font-bold">Lịch sử thử của tôi</div>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]"><span>Ngày xem:</span><DateField value={historyDate} onChange={setHistoryDate} placeholder="Chọn ngày chấm thử" className="h-9 min-w-40 rounded-lg border border-slate-300 px-3" /><button type="button" onClick={() => setHistoryDate('')} className="rounded-lg border px-3 py-2">Tất cả ngày</button></div>
        {isLoading && <div className="p-4 text-[12px]">Đang tải lịch sử…</div>}
        {error && <div role="alert" className="p-3 text-[12px] text-red-600">{error}</div>}
        {!isLoading && !error && !historyRows.length && <MCard className="p-5 text-[12px] text-slate-500">{historyDate ? `Không có lượt chấm thử ngày ${historyDate.split('-').reverse().join('/')}. Chọn ngày khác hoặc Tất cả ngày.` : 'Chưa có lượt thử. Sau khi chấm thành công, lịch sử sẽ xuất hiện tại đây.'}</MCard>}
        <div className="space-y-3">{historyRows.map(row => <MCard key={row.id} className="space-y-2 p-4">
          <div className="flex justify-between text-[13px] font-bold"><span>{row.date.split('-').reverse().join('/')}</span><span className="text-amber-700">Bản thử</span></div>
          <div className="text-[12px]">Vào: {row.time_in || '—'} · Ra: {row.time_out || '—'}</div>
          <div className="text-[12px]">Khớp khuôn mặt: {Math.round((row.face_similarity || 0) * 100)}% · Có vị trí GPS</div>
          <div className="flex gap-4 text-[12px] text-sky-700">{row.photo_key && <button type="button" onClick={() => showPhoto(row.photo_key)}>Xem ảnh vào</button>}{row.photo_out_key && <button type="button" onClick={() => showPhoto(row.photo_out_key)}>Xem ảnh ra</button>}</div>
        </MCard>)}</div>
        <MButton tone="ghost" onClick={removeTests} disabled={busy} className="mt-5 w-full text-red-700"><Trash2 size={16} />Xóa toàn bộ dữ liệu thử</MButton>
        <p className="mt-2 text-[11px] text-slate-500">Chỉ xóa lịch sử và ảnh thử của tài khoản này. Xóa xong có thể thêm ảnh mẫu và thử lại.</p>
      </MBody>}
    </div>
    {zoom && <div role="dialog" aria-label="Ảnh chấm thử" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => { URL.revokeObjectURL(zoom); setZoom(null); }}><img src={zoom} alt="Ảnh chấm thử" className="max-h-full max-w-full rounded-xl" /><button type="button" className="absolute right-4 top-4 rounded bg-white px-3 py-2 text-sm">Đóng</button></div>}
  </div>;
}

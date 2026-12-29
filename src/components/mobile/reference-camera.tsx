"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RotateCcw, X } from 'lucide-react';
import { MButton } from './primitives';
import { FACE_CAPTURE_GUIDANCE } from './face-guide';

export function ReferenceCamera({ onCapture, onCancel }: { onCapture: (photo: string) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function open() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Trình duyệt chưa hỗ trợ camera. Hãy mở app bằng Chrome hoặc Safari.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch {
        if (!cancelled) {
          stop();
          setError('Chưa mở được camera. Bấm biểu tượng cạnh địa chỉ trang, cho phép Máy ảnh rồi bấm Thử mở lại.');
        }
      }
    }
    void open();
    return () => { cancelled = true; stop(); };
  }, [attempt, stop]);

  function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) { setError('Camera chưa sẵn sàng. Hãy chờ hình hiện rõ rồi chụp lại.'); return; }
    const scale = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) { setError('Chưa chụp được ảnh trên thiết bị này. Hãy thử lại.'); return; }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const photo = canvas.toDataURL('image/jpeg', 0.85);
    stop();
    onCapture(photo);
  }

  return <div className="space-y-3">
    <p className="text-[12px] text-slate-600">{FACE_CAPTURE_GUIDANCE}</p>
    <div className="relative overflow-hidden rounded-xl bg-slate-950">
      <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={() => setReady(true)} className="aspect-[3/4] max-h-[45dvh] w-full -scale-x-100 object-contain" aria-label="Camera chụp ảnh mẫu" />
      {!ready && !error && <div className="absolute inset-0 flex items-center justify-center gap-2 text-[12px] text-white"><Loader2 size={18} className="animate-spin" />Đang mở camera…</div>}
    </div>
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-[12px] text-red-700">{error}</div>}
    {error && <MButton tone="ghost" className="w-full" onClick={() => { setError(null); setReady(false); setAttempt(value => value + 1); }}><RotateCcw size={16} />Thử mở lại</MButton>}
    <div className="flex gap-2">
      <MButton tone="ghost" className="flex-1" onClick={onCancel}><X size={16} />Hủy</MButton>
      <MButton className="flex-[2]" onClick={capture} disabled={!ready || !!error}><Camera size={16} />Chụp ảnh mẫu</MButton>
    </div>
  </div>;
}

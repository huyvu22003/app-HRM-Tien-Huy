"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   Màn chấm công tích hợp camera (getUserMedia) và định vị (geolocation.watchPosition):
   cập nhật state từ callback của API nền tảng chính là mục đích của effect. */

/*
 * Chấm công "chụp – lưu – đối chiếu sau":
 * 1. Bắt buộc bật GPS; camera mở NGAY TRONG APP (không chọn ảnh từ thư viện).
 * 2. Bấm chụp → xem lại → ghi nhận. Giờ chấm công lấy theo máy chủ.
 * 3. Sau khi chụp, máy thử chấm điểm giống ảnh hồ sơ ở chế độ nền (tối đa vài
 *    giây). Không tính được hay điểm thấp vẫn ghi nhận — HR xem lượt bị gắn cờ.
 * 4. Mỗi tài khoản chỉ chấm công trên 1 điện thoại (mã thiết bị, HR gỡ khi đổi máy).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MapPin, LocateFixed, Camera, Info, RotateCcw, Check, ScanFace, Clock, Loader2, CameraOff, LogOut, Smartphone, AlertTriangle,
} from "lucide-react";
import { useQuery } from "@/lib/hooks";
import { fetchTodayCheckin, saveCheckin, type ApiCheckin, type CheckinFlag, type CheckinLocationPolicy } from "@/lib/api";
import { describeDevice, getDeviceId } from "@/lib/device-id";
import { lateMinutes } from "@/lib/work-time";
import { MCard, MHeader, MButton, MBadge, MBody, mono } from "./primitives";
import { type Go, todayLabel } from "./nav";
import { ItSelfieTest } from './it-selfie-test';
import { FaceGuide } from './face-guide';

/** Ngưỡng giống ảnh hồ sơ để không gắn cờ (giữ như máy chủ). */
const MATCH_THRESHOLD = 0.55;
/** Thời gian tối đa chờ đối chiếu nền trước khi gửi (máy yếu thì gửi không điểm). */
const MATCH_BUDGET_MS = 12000;

const WORKPLACE = "Xưởng Cơ khí Tiến Huy — Xưởng A";
type Geo = { lat: number; lng: number; acc: number } | null;
type Step = "capture" | "confirm" | "done";
/** Đối chiếu ảnh hồ sơ chạy nền sau khi chụp — không bao giờ chặn chấm công. */
type Match = { status: "pending" | "done" | "failed"; similarity: number | null };

function fmtCoord(lat: number, lng: number) {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)}° ${ns} · ${Math.abs(lng).toFixed(4)}° ${ew}`;
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLng = radians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function MobileCheckIn({ go }: { go: Go }) {
  const { data: todayData, isLoading, error, refetch } = useQuery(() => fetchTodayCheckin(), []);

  if (isLoading && !todayData) {
    return (
      <div className="flex h-full flex-col">
        <MHeader title="Chấm công" subtitle={todayLabel()} />
        <MBody><MCard className="flex items-center justify-center gap-2 p-8 text-[13px] text-[var(--color-text-muted)]"><Loader2 size={18} className="animate-spin" /> Đang kiểm tra quyền chấm công…</MCard></MBody>
      </div>
    );
  }

  if (!todayData?.enabled) {
    return (
      <div className="flex h-full flex-col">
        <MHeader title="Chấm công" subtitle={todayLabel()} right={<MBadge tone="warning">Chưa kích hoạt</MBadge>} />
        <MBody>
          <MCard className="flex flex-col items-center px-6 py-10 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--color-warning-bg)]">
              <ScanFace size={40} className="text-[var(--color-warning)]" />
            </div>
            <div className="mt-5 text-[18px] font-extrabold text-[var(--color-text-primary)]">Tài khoản chưa được kích hoạt</div>
            <div className="mt-2 max-w-[290px] text-[13px] leading-relaxed text-[var(--color-text-muted)]">
              Chấm công bằng selfie đang được mở theo từng nhân viên. Vui lòng liên hệ Nhân sự nếu cần sử dụng.
            </div>
            <div className="mt-5 flex items-start gap-2 rounded-[12px] bg-[var(--color-page-bg)] p-3 text-left text-[12px] leading-relaxed text-[var(--color-text-muted)]">
              <Info size={17} className="mt-0.5 flex-none text-[var(--color-accent)]" />
              {error || "Camera và GPS chỉ được mở sau khi tài khoản được Nhân sự kích hoạt."}
            </div>
            <MButton className="mt-6 w-full" onClick={() => go("home")}>Về trang chủ</MButton>
          </MCard>
        </MBody>
      </div>
    );
  }
  if (todayData.testMode) {
    return <ItSelfieTest go={go} referencePhotoUrl={todayData.referencePhotoUrl} refetchToday={refetch}>
      {(reference) => <MobileCheckInEnabled go={go} today={todayData.data} refetchToday={refetch} referencePhotoUrl={reference} testMode />}
    </ItSelfieTest>;
  }
  if (!todayData.referencePhotoUrl) {
    return (
      <div className="flex h-full flex-col">
        <MHeader title="Chấm công" subtitle={todayLabel()} right={<MBadge tone="warning">Thiếu ảnh hồ sơ</MBadge>} />
        <MBody>
          <MCard className="flex flex-col items-center px-6 py-10 text-center">
            <CameraOff size={42} className="text-[var(--color-warning)]" />
            <div className="mt-4 text-[18px] font-extrabold text-[var(--color-text-primary)]">Chưa có ảnh khuôn mặt chuẩn</div>
            <div className="mt-2 max-w-[310px] text-[13px] leading-relaxed text-[var(--color-text-muted)]">
              Nhân sự cần tải ảnh chính diện của nhân viên lên hồ sơ trước khi chấm công selfie.
            </div>
            <MButton className="mt-6 w-full" onClick={() => go("home")}>Về trang chủ</MButton>
          </MCard>
        </MBody>
      </div>
    );
  }
  return <MobileCheckInEnabled go={go} today={todayData.data} refetchToday={refetch} referencePhotoUrl={todayData.referencePhotoUrl} locationPolicy={todayData.locationPolicy} />;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}

/** Chấm điểm giống ảnh hồ sơ cho ảnh vừa chụp; null nếu máy không tính được. */
async function scoreAgainstProfile(canvas: HTMLCanvasElement, referencePhotoUrl: string): Promise<number | null> {
  const { analyzeLiveFace, loadReferenceDescriptor } = await import("@/lib/face-verification");
  const reference = await loadReferenceDescriptor(referencePhotoUrl);
  const result = await analyzeLiveFace(canvas, reference, true);
  if (!result.face || !Number.isFinite(result.similarity) || result.similarity < 0 || result.similarity > 1) return null;
  return result.similarity;
}

function MobileCheckInEnabled({ go, today, refetchToday, referencePhotoUrl, locationPolicy, testMode = false }: { go: Go; today: ApiCheckin | null; refetchToday: () => void; referencePhotoUrl: string; locationPolicy?: CheckinLocationPolicy | null; testMode?: boolean }) {
  const workplace = testMode ? 'Chấm thử IT — không tính công' : locationPolicy?.name || WORKPLACE;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraGenerationRef = useRef(0);
  const [step, setStep] = useState<Step>("capture");
  const [geo, setGeo] = useState<Geo>(null);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [camReady, setCamReady] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [stamp, setStamp] = useState<{ time: string; date: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [savedMode, setSavedMode] = useState<'in' | 'out' | null>(null);
  const [savedFlag, setSavedFlag] = useState<CheckinFlag | null>(null);
  const [match, setMatch] = useState<Match>({ status: "pending", similarity: null });
  const matchPromiseRef = useRef<Promise<number | null> | null>(null);
  const geoWatchRef = useRef<number | null>(null);
  const [deviceLabel] = useState(() => describeDevice());

  // Đã có giờ vào mà chưa có giờ ra → lần chấm này là CHẤM RA. Đủ cả hai → xong.
  const mode: "in" | "out" = today?.time_in && !today?.time_out ? "out" : "in";
  const bothDone = !!(today?.time_in && today?.time_out);
  const distance = geo && locationPolicy
    ? distanceMeters(geo.lat, geo.lng, locationPolicy.latitude, locationPolicy.longitude)
    : null;
  const locationValid = testMode || (!!geo && !!locationPolicy
    && geo.acc <= locationPolicy.maxAccuracyMeters
    && distance != null && distance <= locationPolicy.radiusMeters);
  const locationMessage = testMode
    ? "Vị trí chấm thử đã ghi nhận"
    : !locationPolicy
      ? "Vị trí công ty chưa được cấu hình. Liên hệ Nhân sự."
      : !geo
        ? geoErr || "Vui lòng chờ…"
        : geo.acc > locationPolicy.maxAccuracyMeters
          ? `GPS sai số ~${geo.acc}m, cần ≤ ${Math.round(locationPolicy.maxAccuracyMeters)}m`
          : distance != null && distance > locationPolicy.radiusMeters
            ? `Ngoài phạm vi công ty khoảng ${Math.round(distance)}m`
            : `Trong phạm vi công ty · cách tâm ${Math.round(distance ?? 0)}m`;

  const acceptPosition = useCallback((p: GeolocationPosition) => {
    setGeo({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) });
    setGeoErr(null);
  }, []);

  const rejectPosition = useCallback((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setGeoErr("Chưa được cấp quyền vị trí. Bấm Bật định vị và chọn Cho phép.");
    } else if (err.code === err.TIMEOUT) {
      setGeoErr("Chưa lấy được vị trí. Hãy ra nơi thoáng và thử lại.");
    } else {
      setGeoErr("Không xác định được vị trí trên thiết bị này.");
    }
  }, []);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) { setGeoErr("Thiết bị không hỗ trợ định vị."); return; }
    setGeoErr("Đang yêu cầu quyền vị trí…");
    const options: PositionOptions = { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 };
    navigator.geolocation.getCurrentPosition(acceptPosition, rejectPosition, options);
    if (geoWatchRef.current === null) {
      geoWatchRef.current = navigator.geolocation.watchPosition(acceptPosition, rejectPosition, options);
    }
  }, [acceptPosition, rejectPosition]);

  // Thử lấy vị trí khi mở màn hình; nút Bật định vị cho phép yêu cầu lại bằng
  // thao tác trực tiếp của người dùng (cần thiết trong trình duyệt Zalo).
  useEffect(() => {
    requestLocation();
    return () => {
      if (geoWatchRef.current !== null) navigator.geolocation.clearWatch(geoWatchRef.current);
      geoWatchRef.current = null;
    };
  }, [requestLocation]);

  const stopCam = useCallback(() => {
    cameraGenerationRef.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamReady(false);
  }, []);

  const startCam = useCallback(async () => {
    const generation = ++cameraGenerationRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamErr("Trình duyệt này không mở được camera. Hãy mở app bằng Chrome (Android) hoặc Safari (iPhone).");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false });
      if (generation !== cameraGenerationRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      setCamErr(null);
      setCamReady(true);
    } catch {
      if (generation !== cameraGenerationRef.current) return;
      setCamErr("Không mở được camera. Kiểm tra quyền truy cập camera của trình duyệt rồi bấm Thử lại.");
    }
  }, []);

  useEffect(() => {
    if (step === "capture") void startCam();
    return () => stopCam();
  }, [step, startCam, stopCam]);
  useEffect(() => () => stopCam(), [stopCam]);

  function capture() {
    const v = videoRef.current;
    if (!geo) { setGeoErr("Phải bật định vị GPS trước khi chụp."); return; }
    if (!v || !v.videoWidth) { setCamErr("Camera chưa sẵn sàng."); return; }
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    const raw = document.createElement("canvas");
    raw.width = Math.round(v.videoWidth * scale);
    raw.height = Math.round(v.videoHeight * scale);
    const rawCtx = raw.getContext("2d");
    if (!rawCtx) return;
    rawCtx.drawImage(v, 0, 0, raw.width, raw.height);

    // Bản lưu: đóng dấu nơi làm việc + toạ độ + giờ máy lên ảnh.
    const out = document.createElement("canvas");
    out.width = raw.width; out.height = raw.height;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(raw, 0, 0);
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const date = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}`;
    const pad = Math.round(out.width * 0.03);
    ctx.fillStyle = "rgba(10,16,24,0.6)";
    ctx.fillRect(pad, out.height - pad - 70, out.width - pad * 2, 62);
    ctx.fillStyle = "#fff";
    ctx.font = `600 ${Math.round(out.width * 0.028)}px 'Be Vietnam Pro', sans-serif`;
    ctx.fillText(workplace, pad + 12, out.height - pad - 44);
    ctx.font = `500 ${Math.round(out.width * 0.024)}px 'IBM Plex Mono', monospace`;
    ctx.fillText(`${fmtCoord(geo.lat, geo.lng)} · ${date} ${time}`, pad + 12, out.height - pad - 20);
    setPhoto(out.toDataURL("image/jpeg", 0.82));
    setStamp({ time, date });
    setSaveErr(null);
    stopCam();
    setStep("confirm");

    // Đối chiếu nền trên ảnh gốc (chưa đóng dấu). Lỗi/máy yếu → null.
    setMatch({ status: "pending", similarity: null });
    const promise = withTimeout(scoreAgainstProfile(raw, referencePhotoUrl), MATCH_BUDGET_MS, null);
    matchPromiseRef.current = promise;
    void promise.then((similarity) => {
      if (matchPromiseRef.current !== promise) return;
      setMatch({ status: similarity == null ? "failed" : "done", similarity });
    });
  }

  function retake() {
    matchPromiseRef.current = null;
    setPhoto(null);
    setStep("capture");
  }

  async function record() {
    if (!geo || !photo) return;
    setSaving(true);
    setSaveErr(null);
    try {
      // Chờ đối chiếu nền nếu còn đang chạy (đã có giới hạn thời gian).
      const similarity = matchPromiseRef.current ? await matchPromiseRef.current : null;
      const result = await saveCheckin({
        type: mode,
        lat: geo.lat,
        lng: geo.lng,
        accuracy: geo.acc,
        workplace,
        photo,
        faceSimilarity: similarity,
        deviceId: getDeviceId(),
        deviceLabel,
      });
      setSavedMode(mode);
      setSavedFlag(result.flag ?? null);
      if (result.data) {
        const savedTime = mode === 'out' ? result.data.time_out : result.data.time_in;
        if (savedTime) setStamp({ time: savedTime, date: result.data.date.split('-').reverse().join('/') });
      }
      refetchToday();
      setStep("done");
      stopCam();
    } catch (e) {
      setSaveErr((e as Error).message || "Ghi nhận thất bại. Thử lại.");
    } finally {
      setSaving(false);
    }
  }

  const late = stamp && (savedMode ?? mode) === "in" ? lateMinutes(stamp.time) > 0 : false;

  if (step === "done") {
    return (
      <div className="flex h-full flex-col bg-white">
        <MHeader title="Chấm công" plain onBack={() => go("home", { back: true })} />
        <MBody>
          <div className="flex flex-col items-center pt-10 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--color-success-bg)]"><Check size={40} className="text-[var(--color-success)]" /></div>
            <div className="mt-5 text-[19px] font-extrabold text-[var(--color-text-primary)]">{testMode ? 'Chấm thử thành công' : 'Chấm công hoàn thành'}</div>
            {testMode && <div className="mt-2 text-[12px] text-amber-800">Đã lưu vào Lịch sử thử, không tính công hoặc lương.</div>}
            <div className="mt-1 text-[13px] font-semibold text-[var(--color-success)]">Đã lưu ảnh và vị trí GPS</div>
            <div className={`${mono} mt-1 text-[15px] text-[var(--color-text-muted)]`}>Giờ {(savedMode ?? mode) === "out" ? "ra" : "vào"} {stamp?.time} · {todayLabel()}</div>
            <div className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">{workplace}</div>
            {savedFlag && savedFlag !== "match" && (
              <div className="mt-3 flex items-start gap-2 rounded-[12px] bg-[var(--color-warning-bg)] p-3 text-left text-[12px] text-[var(--color-text-secondary)]">
                <Info size={16} className="mt-0.5 flex-none text-[var(--color-warning)]" />
                Ảnh đã được ghi nhận. Nhân sự sẽ đối chiếu lại với ảnh hồ sơ{savedFlag === "mismatch" ? " vì ảnh chưa giống ảnh hồ sơ" : ""}.
              </div>
            )}
            {photo && <img src={photo} alt="Ảnh chấm công" className="mt-6 w-full rounded-[16px]" />}
            <div className="mt-6 w-full"><MButton onClick={() => go("home")}>Về trang chủ</MButton></div>
          </div>
        </MBody>
      </div>
    );
  }

  if (step === "confirm") {
    const matchText = match.status === "pending" ? "Đang đối chiếu…"
      : match.status === "failed" ? "HR sẽ đối chiếu"
      : `${Math.round((match.similarity ?? 0) * 100)}%`;
    const matchOk = match.status === "done" && (match.similarity ?? 0) >= MATCH_THRESHOLD;
    return (
      <div className="flex h-full flex-col bg-white">
        <MHeader title="Xác nhận chấm công" plain onBack={retake} />
        <MBody>
          <div className="flex flex-col gap-4">
            <div className="relative overflow-hidden rounded-[18px]">
              {photo && <img src={photo} alt="Ảnh chấm công" className="w-full" />}
            </div>
            <MCard className="px-4">
              <Row icon={match.status === "pending" ? <Loader2 size={18} className="animate-spin text-[var(--color-text-lighter)]" /> : <ScanFace size={18} className={matchOk ? "text-[var(--color-success)]" : "text-[var(--color-warning)]"} />} label={testMode ? 'Giống ảnh mẫu thử' : 'Giống ảnh hồ sơ'} value={matchText} ok={matchOk} />
              <Row icon={<LocateFixed size={18} className={locationValid ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"} />} label="Vị trí GPS" value={locationMessage} ok={locationValid} />
              <Row icon={<Smartphone size={18} className="text-[var(--color-accent)]" />} label="Điện thoại" value={deviceLabel} />
              <Row icon={<Clock size={18} className="text-[var(--color-accent)]" />} label={testMode ? 'Giờ thử' : mode === "out" ? 'Giờ ra' : 'Giờ vào'} value={testMode || mode === "out" ? stamp?.time || '—' : `${stamp?.time} · ${late ? "Trễ" : "Đúng giờ"}`} last />
            </MCard>
            {match.status !== "pending" && !matchOk && (
              <div className="flex items-start gap-2 rounded-[10px] bg-[var(--color-warning-bg)] px-3 py-2 text-[12px] text-[var(--color-text-secondary)]">
                <AlertTriangle size={15} className="mt-0.5 flex-none text-[var(--color-warning)]" />
                {match.status === "failed" ? "Máy chưa đối chiếu được ảnh." : "Ảnh chưa giống ảnh hồ sơ."} Bạn vẫn có thể ghi nhận — Nhân sự sẽ xem lại. Nếu ảnh tối/mờ, nên bấm Chụp lại.
              </div>
            )}
            {saveErr && <div className="rounded-[10px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{saveErr}</div>}
            <div className="flex gap-2.5">
              <MButton tone="ghost" className="flex-1" onClick={retake} disabled={saving}><RotateCcw size={16} /> Chụp lại</MButton>
              <MButton tone="success" className="flex-[2]" onClick={record} disabled={saving || !locationValid || !photo}>{saving ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} {saving && match.status === "pending" ? "Đang hoàn tất…" : `Ghi nhận chấm công ${mode === "out" ? "ra" : "vào"}`}</MButton>
            </div>
          </div>
        </MBody>
      </div>
    );
  }

  if (bothDone) {
    return (
      <div className="flex h-full flex-col">
        <MHeader title="Chấm công" subtitle={todayLabel()} right={<MBadge tone="success">Hoàn tất</MBadge>} />
        <MBody>
          <MCard className="flex flex-col items-center gap-2 p-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--color-success-bg)]"><Check size={32} className="text-[var(--color-success)]" /></div>
            <div className="mt-2 text-[15px] font-bold">{testMode ? 'Đã thử đủ vào/ra hôm nay' : 'Đã chấm công đủ hôm nay'}</div>
            <div className={`${mono} text-[13px] text-[var(--color-text-muted)]`}>Vào {today?.time_in} · Ra {today?.time_out}</div>
          </MCard>
        </MBody>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <MHeader
        title={testMode ? 'Chấm thử' : 'Chấm công'}
        subtitle={mode === "out" ? `Đã vào lúc ${today?.time_in} · ${todayLabel()}` : todayLabel()}
        right={<MBadge tone={locationValid ? "success" : "warning"}><MapPin size={13} /> {locationValid ? "Đúng vị trí" : "Kiểm tra vị trí"}</MBadge>}
      />
      <MBody>
        <div className="flex flex-col gap-3.5">
          <div className={`flex items-center gap-2.5 rounded-[13px] border p-3 ${locationValid ? "border-[#cbe6d6] bg-[var(--color-success-bg)]" : "border-[#eadfc4] bg-[var(--color-warning-bg)]"}`}>
            <div className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-white">
              {locationValid ? <LocateFixed size={18} className="text-[var(--color-success)]" /> : geo ? <MapPin size={18} className="text-[var(--color-danger)]" /> : <Loader2 size={18} className="animate-spin text-[var(--color-warning)]" />}
            </div>
            <div className="flex-1">
              <div className="text-[12.5px] font-bold text-[var(--color-text-secondary)]">{locationValid ? "Vị trí hợp lệ" : geo ? "Vị trí chưa hợp lệ" : "Đang xác định vị trí"}</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">{geo ? `${locationMessage} · sai số ~${geo.acc}m` : locationMessage}</div>
            </div>
            {geo && <MBadge tone={locationValid ? "success" : "danger"}>{locationValid ? "Hợp lệ" : "Bị chặn"}</MBadge>}
            {!geo && <button type="button" onClick={requestLocation} className="rounded-[9px] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[var(--color-accent)] shadow-sm">Bật định vị</button>}
          </div>

          <div className="relative h-[360px] overflow-hidden rounded-[20px] bg-[#26303a]">
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" style={{ transform: "scaleX(-1)" }} />
            {camErr ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white/80">
                <CameraOff size={32} />
                <div className="text-[12.5px]">{camErr}</div>
                <button onClick={startCam} className="mt-1 rounded-[8px] bg-white/15 px-3 py-1.5 text-[12px] font-semibold">Thử lại</button>
              </div>
            ) : (
              <>
                <FaceGuide />
                {!camReady && <div className="absolute inset-0 flex items-center justify-center text-white/80"><Loader2 size={26} className="animate-spin" /></div>}
                <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/65 p-2.5 text-center text-[12.5px] font-semibold text-white">Nhìn thẳng camera, mặt nằm trong khung, đủ sáng</div>
                <div className="absolute left-3.5 top-3.5 flex items-center gap-1.5 rounded-[20px] bg-black/40 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-[#e5484d]" /> Camera trước
                </div>
              </>
            )}
          </div>

          <MButton onClick={capture} disabled={!locationValid || !camReady || !!camErr} tone={mode === "out" ? "success" : "accent"} className="h-[54px]">
            {mode === "out" ? <LogOut size={22} /> : <Camera size={22} />} {`Chụp & chấm công ${mode === "out" ? "ra" : "vào"}`}
          </MButton>

          <div className="flex items-start gap-2 text-[12px] leading-snug text-[var(--color-text-muted)]">
            <Info size={16} className="mt-0.5 flex-none text-[var(--color-text-lighter)]" />
            <span>Ảnh được lưu cùng giờ máy chủ và vị trí GPS, sau đó đối chiếu với {testMode ? 'ảnh mẫu thử' : 'ảnh hồ sơ'}. Tài khoản chỉ chấm công được trên <b>một điện thoại</b> — đổi máy hoặc xoá dữ liệu trình duyệt thì nhờ Nhân sự gỡ gắn máy.</span>
          </div>
        </div>
      </MBody>
    </div>
  );
}

function Row({ icon, label, value, ok, last }: { icon: React.ReactNode; label: string; value: string; ok?: boolean; last?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 py-3 ${last ? "" : "border-b border-[var(--color-border-light)]"}`}>
      {icon}
      <div className="flex-1 text-[13px] text-[var(--color-text-secondary)]">{label}</div>
      <span className={`${mono} text-[13px] font-bold ${ok ? "text-[var(--color-success)]" : "text-[var(--color-text-primary)]"}`}>{value}</span>
    </div>
  );
}

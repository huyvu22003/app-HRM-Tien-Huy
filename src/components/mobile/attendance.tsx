"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   Màn chấm công tích hợp camera (getUserMedia) và định vị (geolocation.watchPosition):
   cập nhật state từ callback của API nền tảng chính là mục đích của effect. */

/*
 * Chấm công "chụp – lưu – đối chiếu sau":
 * 1. Bắt buộc bật GPS; camera mở NGAY TRONG APP (không chọn ảnh từ thư viện).
 * 2. Bấm chụp → xem lại → ghi nhận. Giờ chấm công lấy theo máy chủ.
 * 3. Sau khi chụp, bắt buộc trọn mặt và khớp ảnh hồ sơ từ 50%. Điểm ảnh thật/
 *    khuôn mặt sống chỉ để Nhân sự xem lại, không chặn riêng.
 * 4. Mỗi tài khoản chỉ chấm công trên 1 điện thoại (mã thiết bị, HR gỡ khi đổi máy).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MapPin, LocateFixed, Camera, Info, RotateCcw, Check, ScanFace, Clock, Loader2, CameraOff, LogOut, Smartphone, AlertTriangle,
} from "lucide-react";
import { useQuery } from "@/lib/hooks";
import { fetchTodayCheckin, saveCheckin, type ApiCheckin, type ApiShiftTimes, type CheckinFlag, type CheckinLocationPolicy } from "@/lib/api";
import { describeDevice, getDeviceId } from "@/lib/device-id";
import { OFFICE_SHIFT, lateMinutes, latePenaltyMinutes, shiftLabel } from "@/lib/work-time";
import { FACE_LIVE_THRESHOLD, FACE_MATCH_THRESHOLD as MATCH_THRESHOLD, FACE_REAL_THRESHOLD, faceCaptureError } from "@/lib/checkin-rules";
import { MCard, MHeader, MButton, MBadge, MBody, mono } from "./primitives";
import { type Go, todayLabel } from "./nav";
import { ItSelfieTest } from './it-selfie-test';
import { FaceGuide, FACE_CAPTURE_GUIDANCE } from './face-guide';
import { vietnamToday } from "@/components/ui/date-field";

/** Thời gian tối đa cho một lần đối chiếu ảnh vừa chụp (mô hình đã tải sẵn). */
const MATCH_BUDGET_MS = 30000;

const WORKPLACE = "Xưởng Cơ khí Tiến Huy — Xưởng A";
type Geo = { lat: number; lng: number; acc: number } | null;
type Step = "capture" | "confirm" | "done";
/**
 * Kết quả đối chiếu ảnh vừa chụp với ảnh hồ sơ — BẮT BUỘC khớp mới được ghi nhận.
 * noface: không thấy đúng một khuôn mặt rõ; error: máy không chạy được bộ đối chiếu.
 */
type Match =
  | { status: "pending" }
  | { status: "done"; similarity: number; real: number; live: number; fullyVisible: boolean; framingMessage: string | null; unobstructed: boolean; occlusionMessage: string | null }
  | { status: "noface" | "error"; message: string };
type Engine = { status: "loading" } | { status: "ready"; reference: number[] } | { status: "error"; message: string };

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
  return <MobileCheckInEnabled go={go} today={todayData.data} refetchToday={refetch} referencePhotoUrl={todayData.referencePhotoUrl} locationPolicy={todayData.locationPolicy} shift={todayData.shift} workDate={todayData.workDate} />;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}

/** Tải mô hình + đặc trưng ảnh hồ sơ (gọi ngay khi mở màn để lúc chụp không phải chờ). */
async function prepareProfile(referencePhotoUrl: string): Promise<number[]> {
  const { loadReferenceDescriptor } = await import("@/lib/face-verification");
  try {
    return await loadReferenceDescriptor(referencePhotoUrl);
  } catch (e) {
    // Lỗi phân tích ảnh hồ sơ (không thấy mặt) là việc của Nhân sự, không phải người chụp.
    if (e instanceof Error && e.message.startsWith("Ảnh mẫu")) {
      throw new Error("Ảnh hồ sơ của bạn chưa nhận ra khuôn mặt. Nhờ Nhân sự cập nhật ảnh hồ sơ rõ mặt, nhìn thẳng.");
    }
    throw e;
  }
}

/** Đối chiếu ảnh vừa chụp (chưa đóng dấu) với đặc trưng ảnh hồ sơ. */
async function matchSnapshot(canvas: HTMLCanvasElement, reference: number[]): Promise<Match> {
  const { analyzeLiveFace, FACE_FRAMING_MESSAGES, FACE_OCCLUSION_MESSAGES } = await import("@/lib/face-verification");
  const result = await analyzeLiveFace(canvas, reference, true);
  const sane = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
  if (!result.face || !sane(result.similarity)) {
    return { status: "noface", message: "Không thấy rõ đúng một khuôn mặt. Nhìn thẳng camera, đủ sáng, chỉ một người trong khung rồi chụp lại." };
  }
  return {
    status: "done",
    similarity: result.similarity,
    real: sane(result.real) ? result.real : 0,
    live: sane(result.live) ? result.live : 0,
    fullyVisible: result.fullyVisible,
    framingMessage: result.framingIssue ? FACE_FRAMING_MESSAGES[result.framingIssue] : null,
    unobstructed: result.unobstructed,
    occlusionMessage: result.occlusionIssue ? FACE_OCCLUSION_MESSAGES[result.occlusionIssue] : null,
  };
}

/** Dòng mô tả ca đang chấm: "Ca 2 · 14:00–22:00", ca đêm của hôm trước ghi rõ ngày. */
export function shiftLine(shift: ApiShiftTimes | null | undefined, workDate: string | undefined, todayDate: string): string | null {
  if (shift === undefined) return null;
  if (!shift) return "Hôm nay là ngày nghỉ · chấm công sẽ tính theo ca Hành chính";
  const day = workDate && workDate !== todayDate ? ` · ca ngày ${workDate.slice(8)}/${workDate.slice(5, 7)}` : "";
  return `${shiftLabel(shift)}${day}`;
}

function MobileCheckInEnabled({ go, today, refetchToday, referencePhotoUrl, locationPolicy, shift, workDate, testMode = false }: { go: Go; today: ApiCheckin | null; refetchToday: () => void; referencePhotoUrl: string; locationPolicy?: CheckinLocationPolicy | null; shift?: ApiShiftTimes | null; workDate?: string; testMode?: boolean }) {
  const activeShift = shift ?? OFFICE_SHIFT;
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
  const [match, setMatch] = useState<Match>({ status: "pending" });
  const matchTokenRef = useRef(0);
  const [engine, setEngine] = useState<Engine>({ status: "loading" });
  const [engineAttempt, setEngineAttempt] = useState(0);

  // Tải sẵn bộ đối chiếu khuôn mặt song song với GPS/camera.
  useEffect(() => {
    let alive = true;
    setEngine({ status: "loading" });
    withTimeout(prepareProfile(referencePhotoUrl).then((reference) => ({ status: "ready", reference }) as Engine, (e: unknown) => ({ status: "error", message: e instanceof Error ? e.message : "Không tải được bộ đối chiếu khuôn mặt." }) as Engine), 60000,
      { status: "error", message: "Tải bộ đối chiếu khuôn mặt quá lâu. Kiểm tra mạng rồi bấm Thử lại." } as Engine)
      .then((next) => { if (alive) setEngine(next); });
    return () => { alive = false; };
  }, [referencePhotoUrl, engineAttempt]);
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

    // Đối chiếu ngay trên ảnh gốc (chưa đóng dấu). Phải khớp mới được ghi nhận.
    setMatch({ status: "pending" });
    const token = ++matchTokenRef.current;
    if (engine.status !== "ready") { setMatch({ status: "error", message: "Bộ đối chiếu khuôn mặt chưa sẵn sàng." }); return; }
    void withTimeout(matchSnapshot(raw, engine.reference).catch(() => ({ status: "error", message: "Máy không đối chiếu được ảnh này. Bấm Chụp lại." }) as Match), MATCH_BUDGET_MS,
      { status: "error", message: "Đối chiếu quá lâu. Bấm Chụp lại." } as Match)
      .then((result) => { if (matchTokenRef.current === token) setMatch(result); });
  }

  function retake() {
    matchTokenRef.current += 1;
    setPhoto(null);
    setStep("capture");
  }

  async function record() {
    if (!geo || !photo || !matched || match.status !== "done") return;
    setSaving(true);
    setSaveErr(null);
    try {
      const result = await saveCheckin({
        type: mode,
        lat: geo.lat,
        lng: geo.lng,
        accuracy: geo.acc,
        workplace,
        photo,
        faceSimilarity: match.similarity,
        faceReal: match.real,
        faceLive: match.live,
        faceFullyVisible: match.fullyVisible,
        faceUnobstructed: match.unobstructed,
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

  const faceFramed = match.status === "done" && match.fullyVisible;
  const photoReviewNeeded = match.status === "done" && (match.real < FACE_REAL_THRESHOLD || match.live < FACE_LIVE_THRESHOLD);
  const identityMatched = match.status === "done" && match.similarity >= MATCH_THRESHOLD;
  const matched = match.status === "done" && faceCaptureError(match.similarity, match.fullyVisible, match.unobstructed) === null;
  // Cùng quy tắc với bảng công: trễ dưới 15 phút chưa trừ công, từ 15 phút trừ theo nấc 30 phút.
  const lateBy = stamp && (savedMode ?? mode) === "in" ? lateMinutes(stamp.time, activeShift) : 0;
  const latePenalty = stamp && (savedMode ?? mode) === "in" ? latePenaltyMinutes(stamp.time, activeShift) : 0;
  const lateText = lateBy <= 0 ? "Đúng giờ" : latePenalty > 0 ? `Trễ ${lateBy} phút · trừ ${latePenalty} phút công` : `Trễ ${lateBy} phút · chưa trừ công`;

  if (step === "done") {
    return (
      <div className="flex h-full flex-col bg-white">
        <MHeader title="Chấm công" plain onBack={() => go("home", { back: true })} />
        <MBody>
          <div className="flex flex-col items-center pt-10 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--color-success-bg)]"><Check size={40} className="text-[var(--color-success)]" /></div>
            <div className="mt-5 text-[19px] font-extrabold text-[var(--color-text-primary)]">{testMode ? 'Chấm thử thành công' : 'Chấm công hoàn thành'}</div>
            {testMode && <div className="mt-2 text-[12px] text-amber-800">Đã lưu vào Lịch sử thử, không tính công hoặc lương.</div>}
            <div className="mt-1 text-[13px] font-semibold text-[var(--color-success)]">Khớp ảnh hồ sơ · đúng vị trí công ty</div>
            <div className={`${mono} mt-1 text-[15px] text-[var(--color-text-muted)]`}>Giờ {(savedMode ?? mode) === "out" ? "ra" : "vào"} {stamp?.time} · {todayLabel()}</div>
            <div className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">{workplace}</div>
            {savedFlag === "suspect" && (
              <div className="mt-3 flex items-start gap-2 rounded-[12px] bg-[var(--color-warning-bg)] p-3 text-left text-[12px] text-[var(--color-text-secondary)]">
                <Info size={16} className="mt-0.5 flex-none text-[var(--color-warning)]" />
                Ảnh đã được ghi nhận. Nhân sự sẽ xem lại ảnh này.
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
      : match.status === "done" ? `${Math.round(match.similarity * 100)}%${identityMatched ? " · đạt" : " · chưa khớp"}`
      : "Chưa đối chiếu được";
    const matchOk = identityMatched;
    const matchProblem = match.status === "done" && !faceFramed
      ? match.framingMessage || "Máy chưa xác định rõ toàn bộ khuôn mặt. Giữ máy ngang tầm mắt, đủ sáng rồi chụp lại."
      : match.status === "done" && !match.unobstructed
        ? match.occlusionMessage || "Vui lòng tháo khẩu trang, để rõ mũi và miệng rồi chụp lại."
      : match.status === "done" && match.similarity < MATCH_THRESHOLD
          ? `Khuôn mặt chưa khớp ảnh hồ sơ nhân viên (cần ≥ ${Math.round(MATCH_THRESHOLD * 100)}%). Nhìn thẳng camera, bỏ khẩu trang/mũ, đủ sáng rồi chụp lại.`
      : match.status === "noface" || match.status === "error" ? match.message : null;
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
              <Row icon={<ScanFace size={18} className={faceFramed ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"} />} label="Trọn khuôn mặt" value={faceFramed ? "Đạt" : "Chưa đạt"} ok={faceFramed} />
              <Row icon={<ScanFace size={18} className={match.status === "done" && match.unobstructed ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"} />} label="Mặt không bị che" value={match.status === "done" && match.unobstructed ? "Đạt" : "Chưa đạt"} ok={match.status === "done" && match.unobstructed} />
              <Row icon={<Camera size={18} className="text-[var(--color-success)]" />} label="Nguồn ảnh" value="Chụp từ camera trong app" ok />
              <Row icon={<LocateFixed size={18} className={locationValid ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"} />} label="Vị trí GPS" value={locationMessage} ok={locationValid} />
              <Row icon={<Smartphone size={18} className="text-[var(--color-accent)]" />} label="Điện thoại" value={deviceLabel} />
              <Row icon={<Clock size={18} className="text-[var(--color-accent)]" />} label={testMode ? 'Giờ thử' : mode === "out" ? 'Giờ ra' : 'Giờ vào'} value={testMode || mode === "out" ? stamp?.time || '—' : `${stamp?.time} · ${lateText}`} last />
            </MCard>
            {matchProblem && (
              <div className="flex items-start gap-2 rounded-[10px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-text-secondary)]">
                <AlertTriangle size={15} className="mt-0.5 flex-none text-[var(--color-danger)]" />
                <span>{matchProblem} Chỉ ghi nhận khi trọn mặt và đạt ngưỡng khớp ảnh hồ sơ.</span>
              </div>
            )}
            {matched && photoReviewNeeded && <div className="rounded-[10px] bg-[var(--color-warning-bg)] px-3 py-2 text-[12px] text-[var(--color-text-secondary)]">Có thể ghi nhận chấm công. Ảnh được đánh dấu để Nhân sự đối chiếu thêm.</div>}
            {saveErr && <div className="rounded-[10px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{saveErr}</div>}
            <div className="flex gap-2.5">
              <MButton tone="ghost" className="flex-1" onClick={retake} disabled={saving}><RotateCcw size={16} /> Chụp lại</MButton>
              <MButton tone="success" className="flex-[2]" onClick={record} disabled={saving || !locationValid || !photo || !matched}>{saving || match.status === "pending" ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} {match.status === "pending" ? "Đang đối chiếu…" : `Ghi nhận chấm công ${mode === "out" ? "ra" : "vào"}`}</MButton>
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
          {!testMode && shiftLine(shift, workDate, vietnamToday()) && (
            <div className="flex items-center gap-2 rounded-[13px] border border-[var(--color-border)] bg-white px-3 py-2.5 text-[12.5px]">
              <Clock size={16} className="shrink-0 text-[var(--color-accent)]" />
              <span className="font-semibold text-[var(--color-text-secondary)]">{shiftLine(shift, workDate, vietnamToday())}</span>
            </div>
          )}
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
            <video ref={videoRef} playsInline muted className="h-full w-full object-contain" style={{ transform: "scaleX(-1)" }} />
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
                <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/65 p-2.5 text-center text-[12.5px] font-semibold text-white">{FACE_CAPTURE_GUIDANCE}</div>
                <div className="absolute left-3.5 top-3.5 flex items-center gap-1.5 rounded-[20px] bg-black/40 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-[#e5484d]" /> Camera trước
                </div>
              </>
            )}
          </div>

          <div className={`flex items-center gap-2.5 rounded-[13px] border p-3 ${engine.status === "ready" ? "border-[#cbe6d6] bg-[var(--color-success-bg)]" : engine.status === "error" ? "border-[#f0c9c4] bg-[var(--color-danger-bg)]" : "border-[#eadfc4] bg-[var(--color-warning-bg)]"}`}>
            <div className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-white">
              {engine.status === "loading" ? <Loader2 size={18} className="animate-spin text-[var(--color-warning)]" /> : <ScanFace size={18} className={engine.status === "ready" ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"} />}
            </div>
            <div className="flex-1">
              <div className="text-[12.5px] font-bold text-[var(--color-text-secondary)]">{engine.status === "ready" ? "Sẵn sàng đối chiếu khuôn mặt" : engine.status === "loading" ? "Đang chuẩn bị đối chiếu khuôn mặt…" : "Chưa đối chiếu được khuôn mặt"}</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">{engine.status === "error" ? engine.message : engine.status === "loading" ? "Lần đầu có thể mất 10–30 giây." : `So với ${testMode ? "ảnh mẫu thử" : "ảnh hồ sơ"}, cần khớp ≥ ${Math.round(MATCH_THRESHOLD * 100)}%.`}</div>
            </div>
            {engine.status === "error" && <button type="button" onClick={() => setEngineAttempt((n) => n + 1)} className="rounded-[9px] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[var(--color-accent)] shadow-sm">Thử lại</button>}
          </div>

          <MButton onClick={capture} disabled={!locationValid || !camReady || !!camErr || engine.status !== "ready"} tone={mode === "out" ? "success" : "accent"} className="h-[54px]">
            {mode === "out" ? <LogOut size={22} /> : <Camera size={22} />} {`Chụp & chấm công ${mode === "out" ? "ra" : "vào"}`}
          </MButton>

          <div className="flex items-start gap-2 text-[12px] leading-snug text-[var(--color-text-muted)]">
            <Info size={16} className="mt-0.5 flex-none text-[var(--color-text-lighter)]" />
            <span>Chỉ chấm công được khi <b>ở trong phạm vi công ty</b> và ảnh <b>khớp {testMode ? 'ảnh mẫu thử' : 'ảnh hồ sơ'}</b>. Ảnh được lưu cùng giờ máy chủ và vị trí GPS. Tài khoản chỉ chấm công được trên <b>một điện thoại</b> — đổi máy hoặc xoá dữ liệu trình duyệt thì nhờ Nhân sự gỡ gắn máy.</span>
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

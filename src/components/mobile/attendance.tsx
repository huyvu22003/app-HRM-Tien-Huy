"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   Màn chấm công tích hợp camera (getUserMedia) và định vị (geolocation.watchPosition):
   cập nhật state từ callback của API nền tảng chính là mục đích của effect. */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MapPin, LocateFixed, Camera, Info, RotateCcw, Check, ScanFace, Clock, Loader2, CameraOff, LogOut,
} from "lucide-react";
import { useQuery } from "@/lib/hooks";
import { fetchTodayCheckin, saveCheckin, type ApiCheckin, type CheckinLocationPolicy } from "@/lib/api";
import { MCard, MHeader, MButton, MBadge, MBody, mono } from "./primitives";
import { type Go, todayLabel } from "./nav";
import { ItSelfieTest } from './it-selfie-test';
import { FaceGuide } from './face-guide';
import { FACE_THRESHOLDS, FaceSession } from '@/lib/face-session';

const WORKPLACE = "Xưởng Cơ khí Tiến Huy — Xưởng A";
type Geo = { lat: number; lng: number; acc: number } | null;
type Step = "capture" | "confirm" | "done";
type FaceProof = { similarity: number; real: number; live: number; blinkVerified: boolean; livenessVerified?: boolean; livenessChallenge?: "blink" | "turn" };
type FaceCheck = FaceProof & { verified: boolean; message: string };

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
        <MHeader title="Chấm công khuôn mặt" subtitle={todayLabel()} />
        <MBody><MCard className="flex items-center justify-center gap-2 p-8 text-[13px] text-[var(--color-text-muted)]"><Loader2 size={18} className="animate-spin" /> Đang kiểm tra quyền chấm công…</MCard></MBody>
      </div>
    );
  }

  if (!todayData?.enabled) {
    return (
      <div className="flex h-full flex-col">
        <MHeader title="Chấm công khuôn mặt" subtitle={todayLabel()} right={<MBadge tone="warning">Chưa kích hoạt</MBadge>} />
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
        <MHeader title="Chấm công khuôn mặt" subtitle={todayLabel()} right={<MBadge tone="warning">Thiếu ảnh hồ sơ</MBadge>} />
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

function MobileCheckInEnabled({ go, today, refetchToday, referencePhotoUrl, locationPolicy, testMode = false }: { go: Go; today: ApiCheckin | null; refetchToday: () => void; referencePhotoUrl: string; locationPolicy?: CheckinLocationPolicy | null; testMode?: boolean }) {
  const workplace = testMode ? 'Chấm thử IT — không tính công' : locationPolicy?.name || WORKPLACE;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastFaceSampleAtRef = useRef(0);
  const cameraGenerationRef = useRef(0);
  const [step, setStep] = useState<Step>("capture");
  const [geo, setGeo] = useState<Geo>(null);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [camErr, setCamErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [stamp, setStamp] = useState<{ time: string; date: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const captureBusyRef = useRef(false);
  const referenceDescriptorRef = useRef<number[] | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [savedMode, setSavedMode] = useState<'in' | 'out' | null>(null);
  const [faceCheck, setFaceCheck] = useState<FaceCheck>({ similarity: 0, real: 0, live: 0, blinkVerified: false, verified: false, message: "Đang tải bộ nhận diện khuôn mặt…" });
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const faceProofRef = useRef<FaceProof | null>(null);
  const faceVerifiedAtRef = useRef(0);
  const geoWatchRef = useRef<number | null>(null);
  // Giá trị mới nhất cho vòng nhận diện (chạy ngoài chu kỳ render).
  const geoRef = useRef<Geo>(null);
  const takeSnapshotRef = useRef<() => Promise<"ok" | "failed" | "skipped">>(async () => "skipped");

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
    const next = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) };
    geoRef.current = next;
    setGeo(next);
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

  // Thử lấy vị trí khi mở màn hình; nút Bật định vị bên dưới cho phép yêu cầu lại
  // bằng thao tác trực tiếp của người dùng (cần thiết trong trình duyệt Zalo).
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
  }, []);

  const startCam = useCallback(async () => {
    const generation = ++cameraGenerationRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false });
      if (generation !== cameraGenerationRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      setCamErr(null); // sau await → không phải setState đồng bộ trong effect
    } catch {
      if (generation !== cameraGenerationRef.current) return;
      setCamErr("Không mở được camera. Kiểm tra quyền truy cập camera của trình duyệt.");
    }
  }, []);

  useEffect(() => {
    if (step === "capture") void startCam();
    return () => stopCam();
  }, [step, startCam, stopCam]);
  useEffect(() => () => stopCam(), [stopCam]);

  useEffect(() => {
    if (step !== "capture") return;
    let cancelled = false;
    faceProofRef.current = null;
    faceVerifiedAtRef.current = 0;
    const session = new FaceSession(crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? "blink" : "turn");
    let waitingSince = Date.now();
    let snapshotFailures = 0;
    let lastVideoTime = -1;
    const invalidate = () => {
      session.reset();
      faceProofRef.current = null;
      faceVerifiedAtRef.current = 0;
      lastFaceSampleAtRef.current = 0;
    };
    const onVisibility = () => {
      invalidate();
      setFaceCheck((current) => ({ ...current, verified: false, message: 'Nhìn camera và thực hiện lại thử thách sau khi quay lại ứng dụng.' }));
    };
    document.addEventListener('visibilitychange', onVisibility);

    async function verifyLoop() {
      try {
        setFaceCheck({ similarity: 0, real: 0, live: 0, blinkVerified: false, verified: false, message: "Đang tải bộ nhận diện khuôn mặt…" });
        const { analyzeLiveFace, loadReferenceDescriptor } = await import("@/lib/face-verification");
        const reference = await loadReferenceDescriptor(referencePhotoUrl);
        if (cancelled) return;
        referenceDescriptorRef.current = reference;
        while (!cancelled) {
          const video = videoRef.current;
          if (!video || !video.videoWidth) {
            await new Promise((resolve) => setTimeout(resolve, 350));
            continue;
          }
          if (document.hidden || video.paused || video.ended || video.currentTime === lastVideoTime || video.readyState < 2) {
            invalidate();
            setFaceCheck((current) => ({ ...current, verified: false, message: 'Camera đang tạm dừng. Nhìn camera và thực hiện lại thử thách.' }));
            await new Promise((resolve) => setTimeout(resolve, 120));
            continue;
          }
          if (captureBusyRef.current) {
            await new Promise((resolve) => setTimeout(resolve, 120));
            continue;
          }
          lastVideoTime = video.currentTime;
          const result = await analyzeLiveFace(video, reference);
          if (cancelled) return;
          if (captureBusyRef.current) continue;
          if (document.hidden) { invalidate(); continue; }
          lastFaceSampleAtRef.current = Date.now();
          const leftClosed = result.gestures.includes("blink left eye");
          const rightClosed = result.gestures.includes("blink right eye");
          const status = session.update({
            present: !!result.face,
            similarity: result.similarity, real: result.real, live: result.live,
            blinking: leftClosed && rightClosed,
            leftClosed,
            rightClosed,
            eyesOpen: !leftClosed && !rightClosed,
            facing: result.gestures.includes("facing center") ? "center" : result.gestures.some((gesture) => gesture === "facing left" || gesture === "facing right") ? "side" : undefined,
          }, Date.now());
          const proof = { similarity: result.similarity, real: result.real, live: result.live, blinkVerified: status.blinkVerified, livenessVerified: status.livenessVerified, livenessChallenge: status.livenessChallenge };
          if (status.verified) {
            if (!faceProofRef.current) faceVerifiedAtRef.current = Date.now();
            faceProofRef.current = proof;
            waitingSince = Date.now();
            if (!geoRef.current) {
              setFaceCheck({ ...proof, ...status, message: "Đã xác minh khuôn mặt. Đang chờ định vị GPS để chụp…" });
              await new Promise((resolve) => setTimeout(resolve, 120));
              continue;
            }
            setFaceCheck({ ...proof, ...status });
            // Tự động chụp ngay khung hình vừa đạt — người dùng không phải giữ
            // máy yên để bấm nút. Ảnh vẫn được kiểm tra lại đủ ngưỡng.
            const outcome = await takeSnapshotRef.current();
            if (cancelled || outcome === "ok") return;
            if (outcome === "failed") {
              snapshotFailures += 1;
              if (snapshotFailures >= 3) {
                snapshotFailures = 0;
                invalidate();
                setFaceCheck((current) => ({ ...current, verified: false, message: "Ảnh chụp chưa rõ. Giữ mặt trong khung, đủ sáng và làm lại thử thách." }));
              }
            }
            await new Promise((resolve) => setTimeout(resolve, 120));
            continue;
          }
          const message = status.message + (Date.now() - waitingSince > 15000
            ? " Nếu chờ lâu: làm theo thao tác đang hiển thị và kiểm tra ánh sáng."
            : "");
          faceProofRef.current = null;
          faceVerifiedAtRef.current = 0;
          setFaceCheck({ ...proof, verified: false, message });
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
      } catch (error) {
        if (!cancelled) {
          faceProofRef.current = null;
          setFaceCheck({ similarity: 0, real: 0, live: 0, blinkVerified: false, verified: false, message: error instanceof Error ? error.message : "Không khởi tạo được nhận diện khuôn mặt" });
        }
      }
    }

    void verifyLoop();
    return () => { cancelled = true; document.removeEventListener("visibilitychange", onVisibility); referenceDescriptorRef.current = null; };
  }, [referencePhotoUrl, step, verificationAttempt]);

  // Chụp + kiểm tra lại đúng khung hình được đóng băng. Gọi tự động từ vòng
  // nhận diện ngay khi xác minh xong; nút bấm chỉ là đường dự phòng.
  // "failed": ảnh trượt ngưỡng, vòng nhận diện thử khung kế tiếp mà KHÔNG bắt
  // người dùng làm lại thử thách.
  async function takeSnapshot(): Promise<"ok" | "failed" | "skipped"> {
    if (captureBusyRef.current) return "skipped";
    const geoNow = geoRef.current;
    if (!faceProofRef.current || !geoNow || Date.now() - faceVerifiedAtRef.current > 5000 || Date.now() - lastFaceSampleAtRef.current > 1500 || document.hidden) {
      return "skipped";
    }
    const v = videoRef.current;
    if (!v || !v.videoWidth) { setCamErr("Camera chưa sẵn sàng."); return "skipped"; }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return "skipped";
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    // Verify the exact frozen frame, not just the preceding video frame.
    const proof = faceProofRef.current;
    const reference = referenceDescriptorRef.current;
    if (!reference) return "skipped";
    captureBusyRef.current = true;
    setCapturing(true);
    try {
      const { analyzeLiveFace } = await import('@/lib/face-verification');
      const snapshot = await analyzeLiveFace(canvas, reference, true);
      if (!streamRef.current || referenceDescriptorRef.current !== reference || document.hidden) return "skipped";
      if (!snapshot.face || [snapshot.similarity, snapshot.real, snapshot.live].some((score) => !Number.isFinite(score) || score > 1) || snapshot.similarity < FACE_THRESHOLDS.similarity || snapshot.real < FACE_THRESHOLDS.real || snapshot.live < FACE_THRESHOLDS.live || !proof) {
        setFaceCheck((current) => ({ ...current, message: 'Ảnh vừa chụp hơi mờ, đang chụp lại tự động…' }));
        return "failed";
      }
      faceProofRef.current = { ...proof, similarity: snapshot.similarity, real: snapshot.real, live: snapshot.live };
    } catch {
      setFaceCheck((current) => ({ ...current, message: 'Chưa kiểm tra được ảnh chụp, đang thử lại…' }));
      return "failed";
    } finally {
      captureBusyRef.current = false;
      setCapturing(false);
    }
    // Đóng dấu geotag lên ảnh.
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const date = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}`;
    const pad = Math.round(canvas.width * 0.03);
    ctx.fillStyle = "rgba(10,16,24,0.6)";
    ctx.fillRect(pad, canvas.height - pad - 70, canvas.width - pad * 2, 62);
    ctx.fillStyle = "#fff";
    ctx.font = `600 ${Math.round(canvas.width * 0.028)}px 'Be Vietnam Pro', sans-serif`;
    ctx.fillText(workplace, pad + 12, canvas.height - pad - 44);
    ctx.font = `500 ${Math.round(canvas.width * 0.024)}px 'IBM Plex Mono', monospace`;
    ctx.fillText(`${fmtCoord(geoNow.lat, geoNow.lng)} · ${date} ${time}`, pad + 12, canvas.height - pad - 20);
    setPhoto(canvas.toDataURL("image/jpeg", 0.82));
    setStamp({ time, date });
    setFaceCheck((current) => ({ ...current, ...faceProofRef.current, verified: true }));
    stopCam();
    setStep("confirm");
    return "ok";
  }
  // Vòng nhận diện gọi bản takeSnapshot mới nhất (có state hiện tại).
  useEffect(() => { takeSnapshotRef.current = takeSnapshot; });

  async function capture() {
    const outcome = await takeSnapshot();
    if (outcome === "skipped" && !captureBusyRef.current) {
      setFaceCheck((current) => ({ ...current, verified: false, message: "Vui lòng nhìn camera và làm theo thử thách đang hiển thị." }));
    } else if (outcome === "failed") {
      setFaceCheck((current) => ({ ...current, message: "Ảnh chụp chưa rõ. Giữ mặt trong khung, hệ thống sẽ tự chụp lại." }));
    }
  }

  async function record() {
    const proof = faceProofRef.current;
    if (!stamp || !geo || !photo || !proof) return;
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
        faceSimilarity: proof.similarity,
        faceReal: proof.real,
        faceLive: proof.live,
        blinkVerified: proof.blinkVerified,
        livenessVerified: proof.livenessVerified,
        livenessChallenge: proof.livenessChallenge,
      });
      setSavedMode(mode);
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

  const late = stamp ? Number(stamp.time.slice(0, 2)) >= 8 : false;

  if (step === "done") {
    return (
      <div className="flex h-full flex-col bg-white">
        <MHeader title="Chấm công" plain onBack={() => go("home")} />
        <MBody>
          <div className="flex flex-col items-center pt-10 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--color-success-bg)]"><Check size={40} className="text-[var(--color-success)]" /></div>
            <div className="mt-5 text-[19px] font-extrabold text-[var(--color-text-primary)]">{testMode ? 'Chấm thử thành công' : 'Chấm công hoàn thành'}</div>
            {testMode && <div className="mt-2 text-[12px] text-amber-800">Đã lưu vào Lịch sử thử, không tính công hoặc lương.</div>}
            <div className="mt-1 text-[13px] font-semibold text-[var(--color-success)]">Đã xác thực đúng khuôn mặt và vị trí GPS</div>
            <div className={`${mono} mt-1 text-[15px] text-[var(--color-text-muted)]`}>Giờ {(savedMode ?? mode) === "out" ? "ra" : "vào"} {stamp?.time} · {todayLabel()}</div>
            <div className="mt-1 text-[12.5px] text-[var(--color-text-muted)]">{workplace}</div>
            {photo && <img src={photo} alt="Ảnh chấm công" className="mt-6 w-full rounded-[16px]" />}
            <div className="mt-6 w-full"><MButton onClick={() => go("home")}>Về trang chủ</MButton></div>
          </div>
        </MBody>
      </div>
    );
  }

  if (step === "confirm") {
    return (
      <div className="flex h-full flex-col bg-white">
        <MHeader title="Xác nhận chấm công" plain onBack={() => setStep("capture")} />
        <MBody>
          <div className="flex flex-col gap-4">
            <div className="relative overflow-hidden rounded-[18px]">
              {photo && <img src={photo} alt="Ảnh chấm công" className="w-full" />}
              <div className="absolute right-3 top-3"><MBadge tone="success"><Check size={13} /> Khớp {Math.round(faceCheck.similarity * 100)}%</MBadge></div>
            </div>
            <MCard className="px-4">
              <Row icon={<ScanFace size={18} className="text-[var(--color-success)]" />} label={testMode ? 'Đối chiếu ảnh mẫu thử' : 'Đối chiếu ảnh hồ sơ'} value={`${Math.round(faceCheck.similarity * 100)}%`} ok />
              <Row icon={<Camera size={18} className="text-[var(--color-success)]" />} label="Khuôn mặt trực tiếp" value="Đã xác nhận" ok />
              <Row icon={<Check size={18} className="text-[var(--color-success)]" />} label={faceCheck.livenessChallenge === "turn" ? "Quay đầu" : "Chớp mắt"} value="Đã xác nhận" ok />
              <Row icon={<LocateFixed size={18} className={locationValid ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"} />} label="Vị trí GPS" value={locationMessage} ok={locationValid} />
              <Row icon={<Clock size={18} className="text-[var(--color-accent)]" />} label={testMode ? 'Giờ thử' : 'Giờ vào'} value={testMode ? stamp?.time || '—' : `${stamp?.time} · ${late ? "Trễ" : "Đúng giờ"}`} last />
            </MCard>
            {saveErr && <div className="rounded-[10px] bg-[var(--color-danger-bg)] px-3 py-2 text-[12px] text-[var(--color-danger)]">{saveErr}</div>}
            <div className="flex gap-2.5">
              <MButton tone="ghost" className="flex-1" onClick={() => { setPhoto(null); faceProofRef.current = null; setStep("capture"); }} disabled={saving}><RotateCcw size={16} /> Chụp lại</MButton>
              <MButton tone="success" className="flex-[2]" onClick={record} disabled={saving || !locationValid || !photo || !faceCheck.verified}>{saving ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Ghi nhận chấm công {mode === "out" ? "ra" : "vào"}</MButton>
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
        title={testMode ? 'Chấm thử khuôn mặt' : 'Chấm công'}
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

          <div className={`flex items-center gap-2.5 rounded-[13px] border p-3 ${faceCheck.verified ? "border-[#cbe6d6] bg-[var(--color-success-bg)]" : "border-[#eadfc4] bg-[var(--color-warning-bg)]"}`}>
            <div className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-white">
              {faceCheck.verified ? <ScanFace size={18} className="text-[var(--color-success)]" /> : <Loader2 size={18} className="animate-spin text-[var(--color-warning)]" />}
            </div>
            <div className="flex-1">
              <div className="text-[12.5px] font-bold text-[var(--color-text-secondary)]">{faceCheck.verified ? "Khuôn mặt đã xác thực" : "Đang xác thực khuôn mặt"}</div>
              <div className="text-[11px] text-[var(--color-text-muted)]">{faceCheck.message}</div>
            </div>
            {faceCheck.verified && <MBadge tone="success">Khớp {Math.round(faceCheck.similarity * 100)}%</MBadge>}
            <button type="button" onClick={() => { faceProofRef.current = null; faceVerifiedAtRef.current = 0; setFaceCheck((current) => ({ ...current, verified: false, message: "Đang bắt đầu xác minh lại…" })); setVerificationAttempt((value) => value + 1); }} className="rounded-lg bg-white px-2.5 py-2 text-[11px] font-bold text-[var(--color-accent)]">Xác minh lại</button>
          </div>

          <div className="relative h-[340px] overflow-hidden rounded-[20px] bg-[#26303a]">
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
            {camErr ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white/80">
                <CameraOff size={32} />
                <div className="text-[12.5px]">{camErr}</div>
                <button onClick={startCam} className="mt-1 rounded-[8px] bg-white/15 px-3 py-1.5 text-[12px] font-semibold">Thử lại</button>
              </div>
            ) : (
              <>
                <FaceGuide />
                <div role="status" aria-live="polite" className="absolute inset-x-3 bottom-3 rounded-xl bg-black/75 p-3 text-center text-[13px] font-semibold leading-relaxed text-white">
                  {faceCheck.message}
                  <FaceScores similarity={faceCheck.similarity} real={faceCheck.real} live={faceCheck.live} />
                </div>
                <div className="absolute left-3.5 top-3.5 flex items-center gap-1.5 rounded-[20px] bg-black/40 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <span className="h-2 w-2 rounded-full bg-[#e5484d]" /> Camera trước
                </div>
              </>
            )}
          </div>

          {geo && (
            <div className="rounded-[11px] bg-[var(--color-surface)] p-2.5 text-[var(--color-text-secondary)]">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold"><MapPin size={13} /> {workplace}</div>
              <div className={`${mono} mt-1 text-[10.5px]`}>{fmtCoord(geo.lat, geo.lng)}</div>
            </div>
          )}

          <div className="flex items-start gap-2 text-[12px] leading-snug text-[var(--color-text-muted)]">
            <Info size={16} className="mt-0.5 flex-none text-[var(--color-text-lighter)]" />
            Nhìn thẳng camera và làm theo thử thách đang hiển thị (chớp mắt hoặc quay đầu). <b>Xác minh xong hệ thống tự chụp</b> — không cần bấm nút. Rung tay hay lệch khung một chút không làm mất tiến trình. Vòng nét đứt chỉ để hướng dẫn; khuôn mặt vẫn được đối chiếu với {testMode ? 'ảnh mẫu thử' : 'ảnh hồ sơ'}.
          </div>

          <MButton onClick={capture} disabled={capturing || !locationValid || !!camErr || !faceCheck.verified} tone={mode === "out" ? "success" : "accent"} className="h-[54px]">
            {capturing ? <Loader2 size={22} className="animate-spin" /> : mode === "out" ? <LogOut size={22} /> : <Camera size={22} />} {capturing ? "Đang chụp…" : `Chụp & Chấm công ${mode === "out" ? "ra" : "vào"}`}
          </MButton>
        </div>
      </MBody>
    </div>
  );
}

/** Điểm của khung hình gần nhất so với ngưỡng — giúp HR/IT biết vì sao chưa đạt. */
function FaceScores({ similarity, real, live }: { similarity: number; real: number; live: number }) {
  if (!similarity && !real && !live) return null;
  const items = [
    { label: "Khớp", value: similarity, min: FACE_THRESHOLDS.similarity },
    { label: "Thật", value: real, min: FACE_THRESHOLDS.real },
    { label: "Sống", value: live, min: FACE_THRESHOLDS.live },
  ];
  return (
    <div className={`${mono} mt-1.5 flex justify-center gap-3 text-[11px] font-medium`}>
      {items.map((item) => (
        <span key={item.label} className={item.value >= item.min ? "text-[#7ee2a8]" : "text-[#ffb4a8]"}>
          {item.label} {Math.round((Number.isFinite(item.value) ? item.value : 0) * 100)}/{Math.round(item.min * 100)}
        </span>
      ))}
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

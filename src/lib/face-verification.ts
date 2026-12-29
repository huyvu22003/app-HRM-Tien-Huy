"use client";

import Human, { type Config, type FaceResult } from "@/vendor/human.esm.js";
import { checkFaceUncovered, prepareMaskDetector } from "./face-mask-verification";

const config: Partial<Config> = {
  modelBasePath: "/human-models",
  cacheSensitivity: 0.01,
  filter: { enabled: true, equalization: true },
  face: {
    enabled: true,
    detector: { rotation: true, return: false, maxDetected: 2 },
    mesh: { enabled: true },
    description: { enabled: true },
    iris: { enabled: false },
    emotion: { enabled: false },
    antispoof: { enabled: true },
    liveness: { enabled: true },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: true },
};

/** Width the live camera frames are analysed at (the saved photo keeps full size). */
const LIVE_WIDTH = 640;

let enginePromise: Promise<Human> | null = null;

async function getEngine(): Promise<Human> {
  if (!enginePromise) {
    enginePromise = (async () => {
      try {
        const human = new Human(config);
        await human.load();
        return human;
      } catch (error) {
        enginePromise = null; // A transient model/network failure must allow Retry.
        throw error;
      }
    })();
  }
  return enginePromise;
}

// Human keeps mutable inference state; reference/video/snapshot calls must not overlap.
let detectionQueue: Promise<unknown> = Promise.resolve();
function detect(human: Human, input: Parameters<Human['detect']>[0], fresh = false) {
  const pending = detectionQueue.then(async () => {
    // Live video: analyse a 640px-wide copy so weak phones keep up.
    if (!fresh) return human.detect(input, { filter: { width: LIVE_WIDTH } });
    const previous = human.config;
    try {
      return await human.detect(input, {
        // Reference photo and final snapshot: full resolution.
        filter: { width: 0 },
        cacheSensitivity: 0,
        face: {
          detector: { skipFrames: 0, skipTime: 0 },
          description: { skipFrames: 0, skipTime: 0 },
          antispoof: { skipFrames: 0, skipTime: 0 },
          liveness: { skipFrames: 0, skipTime: 0 },
        },
      });
    } finally {
      human.config = previous;
    }
  });
  detectionQueue = pending.catch(() => undefined);
  return pending;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Không tải được ảnh hồ sơ nhân viên."));
    image.src = url;
  });
}

export async function loadReferenceDescriptor(photoUrl: string): Promise<number[]> {
  const [human, image] = await Promise.all([getEngine(), loadImage(photoUrl), prepareMaskDetector().catch(() => { throw new Error("Chưa tải được bộ kiểm tra khẩu trang. Kiểm tra mạng rồi bấm Thử lại."); })]);
  const result = await detect(human, image, true);
  if (result.face.length !== 1 || !result.face[0].embedding?.length) {
    throw new Error("Ảnh hồ sơ phải có đúng một khuôn mặt nhìn rõ chính diện.");
  }
  if (result.face[0].faceScore < 0.8 || result.face[0].box[2] < 100 || result.face[0].box[3] < 100) {
    throw new Error("Ảnh mẫu chưa rõ hoặc mặt quá nhỏ. Chụp lại ở chỗ đủ sáng, nhìn thẳng và đưa máy gần hơn.");
  }
  const coverage = await checkFaceUncovered(image, result.face[0]);
  if (coverage.status !== "clear") throw new Error("Ảnh hồ sơ cần nhìn rõ mũi và miệng, không đeo khẩu trang. Nhờ Nhân sự cập nhật ảnh rõ mặt.");
  return [...result.face[0].embedding];
}

export interface LiveFaceResult {
  face: FaceResult | null;
  gestures: string[];
  similarity: number;
  real: number;
  live: number;
  fullyVisible: boolean;
  framingIssue: FaceFramingIssue | null;
  unobstructed: boolean;
  occlusionIssue: FaceOcclusionIssue | null;
}

export type FaceOcclusionIssue = "masked" | "uncertain" | "unavailable";
export const FACE_OCCLUSION_MESSAGES: Record<FaceOcclusionIssue, string> = {
  masked: "Phát hiện khẩu trang hoặc vùng mũi, miệng bị che. Vui lòng tháo khẩu trang, để rõ mũi và miệng rồi chụp lại.",
  uncertain: "Chưa xác nhận rõ vùng mũi và miệng. Bỏ vật che mặt, giữ máy ngang tầm mắt, đủ sáng rồi chụp lại.",
  unavailable: "Chưa chạy được kiểm tra khẩu trang nên chưa thể ghi nhận. Kiểm tra mạng, tải lại trang rồi chụp lại.",
};

export type FaceFramingIssue = "unclear" | "edge" | "too-small" | "pose";

export const FACE_FRAMING_MESSAGES: Record<FaceFramingIssue, string> = {
  unclear: "Máy chưa xác định rõ đường nét khuôn mặt. Chọn chỗ đủ sáng, tránh đèn chiếu phía sau và giữ máy ổn định.",
  edge: "Khuôn mặt đang sát mép ảnh. Đưa mặt vào giữa khung để thấy đủ trán, hai bên mặt và cằm.",
  "too-small": "Ảnh chưa đủ chi tiết khuôn mặt. Giữ điện thoại khoảng 40–50 cm, ngang tầm mắt, đủ sáng; không cần đưa mặt sát camera.",
  pose: "Nhìn thẳng camera và giữ máy ngang tầm mắt, không nghiêng hoặc cúi mặt.",
};

/** Human's boxRaw is an expanded square inference crop, NOT the visible face outline.
 * Use the 468 face mesh landmarks; iris points are not needed for framing. */
export function faceFramingIssue(face: FaceResult, width: number, height: number): FaceFramingIssue | null {
  if (![width, height].every(n => Number.isFinite(n) && n > 0)) return "unclear";
  const points = face.meshRaw?.slice(0, 468);
  if (!points || points.length !== 468 || points.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return "unclear";
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const right = Math.max(...xs), bottom = Math.max(...ys);
  const w = right - x, h = bottom - y;
  if (x < 0.03 || y < 0.03 || right > 0.97 || bottom > 0.97) return "edge";
  // Check actual image detail, not an arbitrary fraction of the frame. A clear
  // face need not fill the guide at a normal hand-held camera distance.
  if (w * width < 100 || h * height < 100) return "too-small";
  if (!Number.isFinite(face.faceScore) || face.faceScore < 0.85) return "unclear";
  const angle = face.rotation?.angle;
  // Human reports Euler angles in radians, not degrees.
  const maxAngle = 20 * Math.PI / 180;
  if (!angle || [angle.roll, angle.yaw, angle.pitch].some(a => !Number.isFinite(a) || Math.abs(a) > maxAngle)) return "pose";
  return null;
}

export function isFaceFullyVisible(face: FaceResult, width: number, height: number): boolean {
  return faceFramingIssue(face, width, height) === null;
}

export async function analyzeLiveFace(video: HTMLVideoElement | HTMLCanvasElement, reference: number[], fresh = false): Promise<LiveFaceResult> {
  const human = await getEngine();
  const result = await detect(human, video, fresh);
  if (result.face.length !== 1 || !result.face[0].embedding?.length) {
    return { face: null, gestures: [], similarity: 0, real: 0, live: 0, fullyVisible: false, framingIssue: "unclear", unobstructed: false, occlusionIssue: "uncertain" };
  }
  const face = result.face[0];
  const embedding = face.embedding;
  if (!embedding) return { face: null, gestures: [], similarity: 0, real: 0, live: 0, fullyVisible: false, framingIssue: "unclear", unobstructed: false, occlusionIssue: "uncertain" };
  const width = result.width || ("videoWidth" in video ? video.videoWidth : video.width);
  const height = result.height || ("videoHeight" in video ? video.videoHeight : video.height);
  const framingIssue = faceFramingIssue(face, width, height);
  let unobstructed = false;
  let occlusionIssue: FaceOcclusionIssue | null = "uncertain";
  if (framingIssue === null) {
    try {
      const coverage = await checkFaceUncovered(video, face);
      unobstructed = coverage.status === "clear";
      occlusionIssue = coverage.status === "clear" ? null : coverage.status;
    } catch {
      occlusionIssue = "unavailable";
    }
  }
  const gestures = result.gesture.map((item) => item.gesture);
  const similarity = human.match.similarity(embedding, reference, {
    order: 2,
    multiplier: 25,
    min: 0.2,
    max: 0.8,
  });
  return {
    face,
    gestures,
    similarity,
    real: face.real ?? 0,
    live: face.live ?? 0,
    fullyVisible: framingIssue === null,
    framingIssue,
    unobstructed,
    occlusionIssue,
  };
}

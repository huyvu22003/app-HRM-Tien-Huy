"use client";

import type { FaceResult } from "@/vendor/human.esm.js";

type MaskRuntime = typeof import("onnxruntime-web/wasm");
type MaskDetector = { runtime: MaskRuntime; session: import("onnxruntime-web/wasm").InferenceSession };
export type MaskStatus = "clear" | "masked" | "uncertain";
export interface MaskResult { status: MaskStatus; maskScore: number; clearScore: number }
export interface FaceCrop { x: number; y: number; width: number; height: number }

let detectorPromise: Promise<MaskDetector> | null = null;
async function getMaskDetector(): Promise<MaskDetector> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const runtime = await import("onnxruntime-web/wasm");
      // Single-thread WASM works without cross-origin isolation on mobile Safari.
      runtime.env.wasm.numThreads = 1;
      runtime.env.wasm.proxy = false;
      runtime.env.wasm.wasmPaths = "/mask-models/";
      const session = await runtime.InferenceSession.create("/mask-models/mask-detector.onnx", { executionProviders: ["wasm"] });
      return { runtime, session };
    })().catch(error => { detectorPromise = null; throw error; });
  }
  return detectorPromise;
}

export async function prepareMaskDetector(): Promise<void> {
  await getMaskDetector();
}

/** Face-outline crop, not the enlarged square detector crop. */
export function faceMaskCrop(face: FaceResult, width: number, height: number): FaceCrop | null {
  if (![width, height].every(n => Number.isFinite(n) && n > 0)) return null;
  const points = face.meshRaw?.slice(0, 468);
  if (!points || points.length !== 468 || points.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return null;
  const xs = points.map(p => p[0] * width), ys = points.map(p => p[1] * height);
  const left = Math.min(...xs), top = Math.min(...ys), right = Math.max(...xs), bottom = Math.max(...ys);
  const padX = (right - left) * 0.12, padY = (bottom - top) * 0.12;
  const x = Math.max(0, Math.floor(left - padX)), y = Math.max(0, Math.floor(top - padY));
  const cropWidth = Math.min(width, Math.ceil(right + padX)) - x;
  const cropHeight = Math.min(height, Math.ceil(bottom + padY)) - y;
  return cropWidth > 0 && cropHeight > 0 ? { x, y, width: cropWidth, height: cropHeight } : null;
}

/** Pinned model: output[0] = mask, output[1] = no mask. Ambiguity never passes. */
export function classifyMaskScores(scores: ArrayLike<number>): MaskResult {
  const maskScore = Number(scores[0]), clearScore = Number(scores[1]);
  if (scores.length !== 2 || ![maskScore, clearScore].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || Math.abs(maskScore + clearScore - 1) > 0.01) {
    throw new Error("Kết quả kiểm tra khẩu trang không hợp lệ.");
  }
  const status = maskScore >= 0.5 ? "masked" : clearScore >= 0.8 ? "clear" : "uncertain";
  return { status, maskScore, clearScore };
}

let maskQueue: Promise<unknown> = Promise.resolve();
export function checkFaceUncovered(input: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement, face: FaceResult): Promise<MaskResult> {
  const pending = maskQueue.then(async () => {
    const width = "videoWidth" in input ? input.videoWidth : "naturalWidth" in input ? input.naturalWidth : input.width;
    const height = "videoHeight" in input ? input.videoHeight : "naturalHeight" in input ? input.naturalHeight : input.height;
    const crop = faceMaskCrop(face, width, height);
    if (!crop) throw new Error("Chưa xác định rõ vùng mũi và miệng.");
    const canvas = document.createElement("canvas");
    canvas.width = 224; canvas.height = 224;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Thiết bị chưa kiểm tra được khẩu trang.");
    context.drawImage(input, crop.x, crop.y, crop.width, crop.height, 0, 0, 224, 224);
    const pixels = context.getImageData(0, 0, 224, 224).data;
    const floats = new Float32Array(224 * 224 * 3);
    for (let pixel = 0; pixel < 224 * 224; pixel++) {
      for (let channel = 0; channel < 3; channel++) floats[pixel * 3 + channel] = pixels[pixel * 4 + channel] / 127.5 - 1;
    }
    const { runtime, session } = await getMaskDetector();
    const tensor = new runtime.Tensor("float32", floats, [1, 224, 224, 3]);
    let outputs: Awaited<ReturnType<typeof session.run>> | undefined;
    try {
      outputs = await session.run({ input_1: tensor });
      const scores = outputs.dense_1?.data;
      if (!(scores instanceof Float32Array)) throw new Error("Thiếu kết quả kiểm tra khẩu trang.");
      return classifyMaskScores(scores);
    } finally {
      tensor.dispose();
      if (outputs) for (const output of Object.values(outputs)) output.dispose();
    }
  });
  maskQueue = pending.catch(() => undefined);
  return pending;
}

"use client";

import { useEffect, useState } from "react";

export type FaceReferenceState =
  | { status: "loading" }
  | { status: "ready"; reference: number[] }
  | { status: "error"; message: string };

const SLOW_AFTER_MS = 60_000;
export const FACE_REFERENCE_SLOW_MESSAGE = "Bộ đối chiếu đang tải hoặc xử lý lâu hơn dự kiến. App vẫn tiếp tục chuẩn bị và tự mở nút chụp khi xong. Giữ trang mở, mạng ổn định; nếu chờ lâu, đóng rồi mở lại trang.";

// Retrying must re-observe the existing operation, not queue another inference
// behind a slow one. Settled failures are evicted so a genuine retry can run.
const inFlight = new Map<string, Promise<number[]>>();
function prepareReference(photoUrl: string): Promise<number[]> {
  const existing = inFlight.get(photoUrl);
  if (existing) return existing;
  const task = import("./face-verification").then(({ loadReferenceDescriptor }) => loadReferenceDescriptor(photoUrl));
  inFlight.set(photoUrl, task);
  const release = () => { if (inFlight.get(photoUrl) === task) inFlight.delete(photoUrl); };
  void task.then(release, release);
  return task;
}

/** A slow-load notice is NOT cancellation: late success must still reach the UI. */
export function useFaceReference(photoUrl: string) {
  const [prepared, setPrepared] = useState<{ photoUrl: string; value: FaceReferenceState }>({ photoUrl, value: { status: "loading" } });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts an asynchronous preparation
    setPrepared({ photoUrl, value: { status: "loading" } });
    const timer = setTimeout(() => {
      if (active) setPrepared({ photoUrl, value: { status: "error", message: FACE_REFERENCE_SLOW_MESSAGE } });
    }, SLOW_AFTER_MS);
    void prepareReference(photoUrl).then(
      (reference) => {
        clearTimeout(timer);
        if (active) setPrepared({ photoUrl, value: { status: "ready", reference } });
      },
      (error: unknown) => {
        clearTimeout(timer);
        if (active) setPrepared({ photoUrl, value: { status: "error", message: error instanceof Error ? error.message : "Không chuẩn bị được bộ đối chiếu. Bấm Thử lại." } });
      },
    );
    return () => { active = false; clearTimeout(timer); };
  }, [photoUrl, attempt]);
  const state: FaceReferenceState = prepared.photoUrl === photoUrl ? prepared.value : { status: "loading" };
  return { state, retry: () => setAttempt((value) => value + 1) };
}

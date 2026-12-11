// Proof is valid only while the same, matched live face remains in view.
//
// Progress (look → action → return → ready) only advances on frames that pass
// BOTH the face match and the anti-spoof/liveness thresholds. A short run of
// bad frames (motion blur while the phone moves, a lighting flicker, the face
// briefly leaving the frame) does not wipe progress: those frames are ignored
// and report `verified: false`, and progress is reset only once no good frame
// has been seen for GRACE_MS. Thresholds are unchanged by the grace period.
export type LivenessChallenge = 'blink' | 'turn';
export type FaceSample = {
  present: boolean;
  similarity: number;
  real: number;
  live: number;
  /** Both eyes closed in this single frame. */
  blinking: boolean;
  /** Per-eye closed flags; a blink may be split across nearby frames. */
  leftClosed?: boolean;
  rightClosed?: boolean;
  eyesOpen?: boolean;
  facing?: 'center' | 'side';
};

export const FACE_THRESHOLDS = { similarity: 0.55, real: 0.6, live: 0.6 } as const;
/** Bad frames tolerated (ms since the last good frame) before progress resets. */
export const GRACE_MS = 1200;
/** Both eyes must be seen closed within this window to count as one blink. */
export const BLINK_WINDOW_MS = 600;
/** Time allowed to finish the challenge once started. */
export const CHALLENGE_TIMEOUT_MS = 20000;
/** How long a completed challenge stays usable for the capture. */
export const READY_TTL_MS = 5000;

export class FaceSession {
  private phase: 'look' | 'action' | 'return' | 'ready' = 'look';
  private started = 0;
  private readyAt = 0;
  private lastGoodAt = 0;
  private leftClosedAt = -Infinity;
  private rightClosedAt = -Infinity;
  constructor(readonly challenge: LivenessChallenge = 'blink') {}
  reset() {
    this.phase = 'look';
    this.started = 0;
    this.readyAt = 0;
    this.lastGoodAt = 0;
    this.leftClosedAt = -Infinity;
    this.rightClosedAt = -Infinity;
  }
  /** 0 = not started, 1 = challenge shown, 2 = returning to neutral, 3 = ready. */
  get progress(): 0 | 1 | 2 | 3 {
    return this.phase === 'look' ? 0 : this.phase === 'action' ? 1 : this.phase === 'return' ? 2 : 3;
  }
  update(sample: FaceSample, now: number) {
    const score = (n: number, min: number) => Number.isFinite(n) && n >= min && n <= 1;
    const matched = sample.present && score(sample.similarity, FACE_THRESHOLDS.similarity);
    const genuine = score(sample.real, FACE_THRESHOLDS.real) && score(sample.live, FACE_THRESHOLDS.live);
    let message = '';
    if (!matched || !genuine) {
      // Ignore this frame; only drop progress after a sustained loss.
      if (this.phase !== 'look' && now - this.lastGoodAt > GRACE_MS) this.reset();
      if (!matched) {
        message = sample.present
          ? 'Chưa khớp ảnh mẫu. Nhìn thẳng, tránh ngược sáng; nếu vẫn chưa được, liên hệ Nhân sự kiểm tra ảnh hồ sơ.'
          : 'Cần đúng một khuôn mặt rõ trong camera. Giữ điện thoại ngang tầm mắt.';
      } else {
        message = 'Chưa thấy rõ người trước camera. Đến chỗ đủ sáng, không dùng ảnh chụp lại.';
      }
      if (this.phase !== 'look') message = `${message} Đang giữ tiến trình…`;
      return this.result(false, message);
    }

    this.lastGoodAt = now;
    if (this.phase === 'ready' && now - this.readyAt > READY_TTL_MS) this.reset();
    if ((this.phase === 'action' || this.phase === 'return') && now - this.started > CHALLENGE_TIMEOUT_MS) this.reset();

    if (sample.leftClosed || sample.blinking) this.leftClosedAt = now;
    if (sample.rightClosed || sample.blinking) this.rightClosedAt = now;
    const eyesOpen = sample.eyesOpen ?? !(sample.blinking || sample.leftClosed || sample.rightClosed);
    const neutral = eyesOpen && (this.challenge === 'blink' || sample.facing === 'center');

    if (this.phase === 'look') {
      if (neutral) {
        this.phase = 'action';
        this.started = now;
        // A blink only counts if it happens after the challenge is shown.
        this.leftClosedAt = -Infinity;
        this.rightClosedAt = -Infinity;
      }
      message = this.challenge === 'blink'
        ? 'Bước 1/3: Nhìn thẳng camera, mở mắt.'
        : 'Bước 1/3: Nhìn thẳng camera.';
    }
    if (this.phase === 'action') {
      const blinked = this.leftClosedAt >= this.started && this.rightClosedAt >= this.started
        && Math.abs(this.leftClosedAt - this.rightClosedAt) <= BLINK_WINDOW_MS;
      const action = this.challenge === 'blink' ? blinked : sample.facing === 'side';
      if (action) this.phase = 'return';
      else message = this.challenge === 'blink'
        ? 'Bước 2/3: Chớp mắt một cái (nhắm cả hai mắt rồi mở ra).'
        : 'Bước 2/3: Quay đầu nhẹ sang một bên.';
    }
    if (this.phase === 'return') {
      if (neutral) { this.phase = 'ready'; this.readyAt = now; }
      else message = this.challenge === 'blink'
        ? 'Bước 3/3: Mở mắt, nhìn thẳng lại camera.'
        : 'Bước 3/3: Quay mặt nhìn thẳng lại camera.';
    }
    if (this.phase === 'ready') message = 'Đã xác minh. Đang tự động chụp ảnh…';
    return this.result(this.phase === 'ready', message);
  }
  private result(verified: boolean, message: string) {
    return {
      verified,
      blinkVerified: verified && this.challenge === 'blink',
      livenessVerified: verified,
      livenessChallenge: this.challenge,
      progress: this.progress,
      message,
    };
  }
}

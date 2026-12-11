// Proof is valid only while the same, matched live face remains in view.
export type LivenessChallenge = 'blink' | 'turn';
export type FaceSample = { present: boolean; similarity: number; real: number; live: number; blinking: boolean; eyesOpen?: boolean; facing?: 'center' | 'side' };
export class FaceSession {
  private phase: 'look' | 'action' | 'return' | 'ready' = 'look';
  private started = 0;
  private readyAt = 0;
  constructor(readonly challenge: LivenessChallenge = 'blink') {}
  reset() { this.phase = 'look'; this.started = 0; this.readyAt = 0; }
  update(sample: FaceSample, now: number) {
    const score = (n: number, min: number) => Number.isFinite(n) && n >= min && n <= 1;
    const matched = sample.present && score(sample.similarity, 0.55);
    const genuine = score(sample.real, 0.6) && score(sample.live, 0.6);
    const neutral = (sample.eyesOpen ?? !sample.blinking) && (this.challenge === 'blink' || sample.facing === 'center');
    const action = this.challenge === 'blink' ? sample.blinking : sample.facing === 'side';
    let message = '';
    if (!matched) {
      this.reset();
      message = sample.present ? 'Chưa khớp ảnh mẫu. Nhìn thẳng, tránh ngược sáng; nếu vẫn chưa được, liên hệ Nhân sự kiểm tra ảnh hồ sơ.' : 'Cần đúng một khuôn mặt rõ trong camera. Giữ điện thoại ngang tầm mắt.';
    } else if (!genuine) {
      this.reset();
      message = 'Chưa thấy rõ người trước camera. Đến chỗ đủ sáng, không dùng ảnh chụp lại.';
    } else {
      if ((this.phase === 'ready' && now - this.readyAt > 5000) || (this.phase !== 'look' && this.phase !== 'ready' && now - this.started > 12000)) this.reset();
      if (this.phase === 'look') {
        if (neutral) { this.phase = 'action'; this.started = now; }
        message = 'Bước 1/3: Nhìn thẳng, mở mắt và giữ điện thoại yên.';
      } else if (this.phase === 'action') {
        if (action) this.phase = 'return';
        message = this.challenge === 'blink'
          ? 'Bước 2/3: Nhắm cả hai mắt một nhịp rồi mở ra.'
          : 'Bước 2/3: Quay đầu nhẹ sang một bên, giữ khuôn mặt trong camera.';
      } else if (this.phase === 'return') {
        if (neutral) { this.phase = 'ready'; this.readyAt = now; }
        message = 'Bước 3/3: Mở mắt, nhìn thẳng lại camera.';
      }
      if (this.phase === 'ready') message = 'Đã xác minh. Tiếp tục nhìn camera và bấm chụp trong 5 giây.';
    }
    const verified = this.phase === 'ready';
    return { verified, blinkVerified: verified && this.challenge === 'blink', livenessVerified: verified, livenessChallenge: this.challenge, message };
  }
}

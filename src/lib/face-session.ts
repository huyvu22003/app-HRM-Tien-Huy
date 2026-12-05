// A blink belongs only to one continuous matched-face session.
export type FaceSample = { present: boolean; similarity: number; real: number; live: number; blinking: boolean };
export class FaceSession {
  private phase: 'look' | 'blink' | 'open' | 'ready' = 'look';
  private started = 0;
  private readyAt = 0;
  reset() { this.phase = 'look'; this.started = 0; this.readyAt = 0; }
  update(sample: FaceSample, now: number) {
    const matched = sample.present && sample.similarity >= 0.55;
    const genuine = sample.real >= 0.6 && sample.live >= 0.6;
    let message = '';
    if (!matched) {
      this.reset();
      message = sample.present ? 'Chưa khớp ảnh mẫu. Nhìn thẳng, tránh ngược sáng; nếu vẫn chưa được, chụp lại ảnh mẫu rõ hơn.' : 'Đưa toàn bộ khuôn mặt vào camera, giữ điện thoại ngang tầm mắt.';
    } else if (!genuine) {
      this.reset();
      message = 'Chưa thấy rõ người trước camera. Đến chỗ đủ sáng, không dùng ảnh chụp lại.';
    } else {
      if ((this.phase === 'ready' && now - this.readyAt > 5000) || (this.phase !== 'look' && this.phase !== 'ready' && now - this.started > 12000)) this.reset();
      if (this.phase === 'look') {
        if (!sample.blinking) { this.phase = 'blink'; this.started = now; }
        message = 'Bước 1/3: Nhìn thẳng, mở mắt và giữ điện thoại yên.';
      } else if (this.phase === 'blink') {
        if (sample.blinking) this.phase = 'open';
        message = 'Bước 2/3: Nhắm cả hai mắt một nhịp rồi mở ra (không cần chớp liên tục).';
      } else if (this.phase === 'open') {
        if (!sample.blinking) { this.phase = 'ready'; this.readyAt = now; }
        message = 'Bước 3/3: Mở mắt, tiếp tục nhìn thẳng camera.';
      }
      if (this.phase === 'ready') message = 'Đã xác minh. Bấm nút chụp bên dưới trong 5 giây.';
    }
    return { verified: this.phase === 'ready', blinkVerified: this.phase === 'ready', message };
  }
}

import { describe, expect, it } from 'vitest';
import { FaceSession, type FaceSample } from './face-session';
const face: FaceSample = { present: true, similarity: .8, real: .9, live: .9, blinking: false };
function pass(s: FaceSession, t = 0) { s.update(face, t); s.update({ ...face, blinking: true }, t + 200); return s.update(face, t + 400); }
describe('continuous face verification', () => {
  it('requires open, closed, open rather than a stale blink', () => {
    const s = new FaceSession();
    expect(s.update({ ...face, blinking: true }, 0).verified).toBe(false);
    expect(s.update(face, 100).verified).toBe(false);
    expect(s.update({ ...face, blinking: true }, 200).verified).toBe(false);
    expect(s.update(face, 300).verified).toBe(true);
  });
  it.each([
    { present: false }, { similarity: .54 }, { real: .59 }, { live: .59 },
  ])('invalidates proof immediately when conditions fail: %j', (change) => {
    const s = new FaceSession(); expect(pass(s).verified).toBe(true);
    expect(s.update({ ...face, ...change }, 500).verified).toBe(false);
    expect(s.update(face, 600).verified).toBe(false);
  });
  it('does not carry a blink across a missing/different face', () => {
    const s = new FaceSession(); s.update(face, 0); s.update({ ...face, blinking: true }, 100);
    s.update({ ...face, present: false }, 200); expect(s.update(face, 300).verified).toBe(false);
  });
  it('expires readiness, requiring a new blink', () => {
    const s = new FaceSession(); pass(s); expect(s.update(face, 5000).verified).toBe(true);
    expect(s.update(face, 5401).verified).toBe(false);
  });
  it('expires incomplete attempts', () => {
    const s = new FaceSession(); s.update(face, 0); s.update({ ...face, blinking: true }, 100);
    expect(s.update(face, 12001).verified).toBe(false);
    expect(pass(s, 13000).verified).toBe(true);
  });
});

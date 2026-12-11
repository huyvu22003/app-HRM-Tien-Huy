import { describe, expect, it } from 'vitest';
import { FaceSession, GRACE_MS, READY_TTL_MS, CHALLENGE_TIMEOUT_MS, type FaceSample } from './face-session';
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
    { present: false }, { similarity: .54 },
  ])('never reports verified on a frame without a matched face: %j', (change) => {
    const s = new FaceSession(); expect(pass(s).verified).toBe(true);
    expect(s.update({ ...face, ...change }, 500).verified).toBe(false);
  });
  it('judges anti-spoof/liveness on the recent median: one noisy frame is tolerated', () => {
    const s = new FaceSession(); expect(pass(s).verified).toBe(true);
    expect(s.update({ ...face, real: .59 }, 500).verified).toBe(true);
    expect(s.update({ ...face, live: .4 }, 600).verified).toBe(true);
  });
  it('fails once anti-spoof/liveness stay low (e.g. a photo held up)', () => {
    const s = new FaceSession();
    const photo = { ...face, real: .3 };
    let t = 0;
    for (; t < 3000; t += 100) {
      s.update(photo, t); s.update({ ...photo, blinking: true }, t + 50);
    }
    expect(s.update(photo, t).verified).toBe(false);
  });
  it('stops verifying when anti-spoof drops for most recent frames', () => {
    const s = new FaceSession(); pass(s);
    s.update({ ...face, real: .2 }, 500); s.update({ ...face, real: .2 }, 600);
    expect(s.update({ ...face, real: .2 }, 700).verified).toBe(false);
  });
  it('keeps progress through a brief bad patch (phone moving, blur)', () => {
    const s = new FaceSession(); expect(pass(s).verified).toBe(true);
    expect(s.update({ ...face, present: false }, 600).verified).toBe(false);
    expect(s.update({ ...face, similarity: .3 }, 900).verified).toBe(false);
    expect(s.update(face, 1200).verified).toBe(true);
  });
  it('keeps a half-done challenge through a brief bad patch', () => {
    const s = new FaceSession();
    s.update(face, 0);
    s.update({ ...face, present: false }, 300);
    s.update({ ...face, blinking: true }, 600);
    expect(s.update(face, 800).verified).toBe(true);
  });
  it('resets progress after a sustained loss of the matched face', () => {
    const s = new FaceSession(); pass(s);
    s.update({ ...face, present: false }, 400 + GRACE_MS + 1);
    expect(s.update(face, 400 + GRACE_MS + 100).verified).toBe(false);
  });
  it('counts a blink whose closed-eye frame dips below the match/anti-spoof thresholds', () => {
    const s = new FaceSession(); s.update(face, 0);
    s.update({ ...face, similarity: .45, real: .4, blinking: true, eyesOpen: false }, 150);
    expect(s.update(face, 300).verified).toBe(true);
  });
  it('counts a head turn even though the turned face matches less well', () => {
    const s = new FaceSession('turn');
    s.update({ ...face, facing: 'center' }, 0);
    s.update({ ...face, facing: 'side', similarity: .4 }, 200);
    expect(s.update({ ...face, facing: 'center' }, 400).verified).toBe(true);
  });
  it('does not count an action long after the last good frame', () => {
    const s = new FaceSession(); s.update(face, 0);
    s.update({ ...face, similarity: .45, blinking: true }, GRACE_MS + 100);
    expect(s.update(face, GRACE_MS + 200).verified).toBe(false);
  });
  it('does not count a blink made by an unmatched face', () => {
    const s = new FaceSession(); s.update(face, 0);
    s.update({ ...face, similarity: .2, blinking: true }, 100);
    expect(s.update(face, 200).verified).toBe(false);
  });
  it('accepts a blink whose two eyes close in neighbouring frames', () => {
    const s = new FaceSession(); s.update(face, 0);
    s.update({ ...face, leftClosed: true, eyesOpen: false }, 150);
    s.update({ ...face, rightClosed: true, eyesOpen: false }, 400);
    expect(s.update(face, 600).verified).toBe(true);
  });
  it('rejects single-eye closures too far apart (a wink then another wink)', () => {
    const s = new FaceSession(); s.update(face, 0);
    s.update({ ...face, leftClosed: true, eyesOpen: false }, 100);
    s.update(face, 500);
    s.update({ ...face, rightClosed: true, eyesOpen: false }, 1200);
    expect(s.update(face, 1400).verified).toBe(false);
  });
  it('ignores eye closures before the challenge started', () => {
    const s = new FaceSession();
    s.update({ ...face, blinking: true }, 0);
    expect(s.update(face, 100).verified).toBe(false);
    expect(s.update(face, 200).verified).toBe(false);
  });
  it('expires readiness, requiring a new blink', () => {
    const s = new FaceSession(); pass(s); expect(s.update(face, 400 + READY_TTL_MS).verified).toBe(true);
    expect(s.update(face, 400 + READY_TTL_MS + 1).verified).toBe(false);
  });
  it('expires incomplete attempts', () => {
    const s = new FaceSession(); s.update(face, 0);
    expect(s.update(face, CHALLENGE_TIMEOUT_MS + 1).verified).toBe(false);
    expect(pass(s, CHALLENGE_TIMEOUT_MS + 1000).verified).toBe(true);
  });
});

describe('random liveness challenges', () => {
  const center = { ...face, facing: 'center' as const };
  const side = { ...face, facing: 'side' as const };
  it('requires center, turn, center and reports the actual challenge', () => {
    const s = new FaceSession('turn');
    expect(s.update(side, 0).verified).toBe(false);
    expect(s.update(center, 100).verified).toBe(false);
    expect(s.update(side, 200).verified).toBe(false);
    expect(s.update(center, 400)).toMatchObject({ verified: true, blinkVerified: false, livenessVerified: true, livenessChallenge: 'turn' });
  });
  it('does not accept a blink instead of the assigned head turn', () => {
    const s = new FaceSession('turn');
    s.update(center, 0); s.update({ ...center, blinking: true }, 200);
    expect(s.update(center, 400).verified).toBe(false);
  });
  it('does not accept one closed eye as the final open-eyes frame', () => {
    const s = new FaceSession('blink');
    s.update({ ...face, eyesOpen: true }, 0);
    s.update({ ...face, blinking: true, eyesOpen: false }, 200);
    expect(s.update({ ...face, eyesOpen: false }, 300).verified).toBe(false);
    expect(s.update({ ...face, eyesOpen: true }, 400).verified).toBe(true);
  });
  it('rejects NaN, infinity and impossible scores', () => {
    for (const change of [{ similarity: NaN }, { similarity: 1.01 }, { real: Infinity }, { live: NaN }]) {
      const s = new FaceSession(); pass(s);
      expect(s.update({ ...face, ...change }, 500).verified).toBe(false);
    }
  });
  it('resets a head turn when the matched face is gone for longer than the grace period', () => {
    const s = new FaceSession('turn');
    s.update(center, 0); s.update(side, 100); s.update({ ...face, present: false }, 100 + GRACE_MS + 1);
    expect(s.update(center, 100 + GRACE_MS + 50).verified).toBe(false);
  });
});

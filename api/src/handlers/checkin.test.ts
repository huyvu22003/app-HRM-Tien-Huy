import { describe, expect, it } from "vitest";
import { validateFaceProof } from "./checkin";

describe("selfie face proof", () => {
  it("accepts only matching live faces with a blink", () => {
    expect(validateFaceProof({ faceSimilarity: 0.72, faceReal: 0.81, faceLive: 0.76, blinkVerified: true })).toBeNull();
  });

  it("rejects a different face and photo replay", () => {
    expect(validateFaceProof({ faceSimilarity: 0.42, faceReal: 0.9, faceLive: 0.9, blinkVerified: true })).toContain("không khớp");
    expect(validateFaceProof({ faceSimilarity: 0.72, faceReal: 0.2, faceLive: 0.2, blinkVerified: false })).toContain("khuôn mặt trực tiếp");
  });
});

describe('liveness proof validation', () => {
  const proof = { faceSimilarity: .8, faceReal: .9, faceLive: .9, blinkVerified: true };
  it('accepts a completed head-turn without falsely claiming a blink', () => {
    expect(validateFaceProof({ ...proof, blinkVerified: false, livenessVerified: true, livenessChallenge: 'turn' })).toBeNull();
  });
  it('rejects incomplete and unknown challenges', () => {
    expect(validateFaceProof({ ...proof, livenessChallenge: 'turn', livenessVerified: false })).not.toBeNull();
    expect(validateFaceProof({ ...proof, livenessChallenge: 'blink', livenessVerified: true, blinkVerified: false })).not.toBeNull();
    expect(validateFaceProof({ ...proof, livenessChallenge: 'anything' as 'turn', livenessVerified: true })).not.toBeNull();
  });
  it('rejects non-finite and out-of-range scores', () => {
    for (const field of ['faceSimilarity', 'faceReal', 'faceLive']) {
      for (const value of [NaN, Infinity, -1, 1.01]) expect(validateFaceProof({ ...proof, [field]: value })).not.toBeNull();
    }
  });
});

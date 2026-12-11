/** Client-reported inference scores are input checks, not server-side biometric verification. */
export interface FaceProofInput {
  faceSimilarity?: number;
  faceReal?: number;
  faceLive?: number;
  blinkVerified?: boolean;
  livenessVerified?: boolean;
  livenessChallenge?: 'blink' | 'turn';
}
export function validateFaceProof(body: FaceProofInput): string | null {
  const score = (value: unknown, min: number) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= 1;
  if (!score(body.faceSimilarity, 0.55)) return 'Khuôn mặt không khớp ảnh hồ sơ';
  const challengePassed = body.livenessChallenge === undefined
    ? body.blinkVerified === true // Compatibility with already-open app versions.
    : body.livenessVerified === true && (body.livenessChallenge === 'turn' || (body.livenessChallenge === 'blink' && body.blinkVerified === true));
  if (!score(body.faceReal, 0.6) || !score(body.faceLive, 0.6) || !challengePassed) {
    return 'Không xác nhận được khuôn mặt trực tiếp. Vui lòng thực hiện lại thử thách';
  }
  return null;
}

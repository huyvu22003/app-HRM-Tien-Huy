import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ engine: {
  config: { cacheSensitivity: .01, face: { detector: { skipFrames: 99, skipTime: 2500 } } },
  mask: vi.fn(), load: vi.fn(), detect: vi.fn(), match: { similarity: vi.fn() },
} }));
vi.mock('./face-mask-verification', () => ({ prepareMaskDetector: vi.fn().mockResolvedValue(undefined), checkFaceUncovered: mock.engine.mask }));
vi.mock('@/vendor/human.esm.js', () => ({ default: vi.fn(function () { return mock.engine; }) }));
const mesh = (x: number, y: number, w: number, h: number) => Array.from({ length: 468 }, (_, i) => [x + (i % 2) * w, y + (Math.floor(i / 2) % 2) * h, 0]);
const result = { face: [{ embedding: [1, 2], faceScore: .99, meshRaw: mesh(.25, .125, .5, .5), rotation: { angle: { pitch: 0, yaw: 0, roll: 0 } }, box: [160, 90, 320, 360], boxRaw: [.25, .125, .5, .5], real: .9, live: .9 }], gesture: [] };
beforeEach(() => {
  vi.resetModules();
  mock.engine.config = { cacheSensitivity: .01, face: { detector: { skipFrames: 99, skipTime: 2500 } } };
  mock.engine.load.mockReset().mockResolvedValue(undefined);
  mock.engine.mask.mockReset().mockResolvedValue({ status: "clear", maskScore: .01, clearScore: .99 });
  mock.engine.match.similarity.mockReset().mockReturnValue(.8);
  mock.engine.detect.mockReset().mockImplementation(async (_input, config) => {
    if (config) mock.engine.config = { ...mock.engine.config, ...config };
    return result;
  });
});
describe('fresh snapshot inference', () => {
  it('forces all face models to run for the snapshot even after a passing video result', async () => {
    const { analyzeLiveFace } = await import('./face-verification');
    await analyzeLiveFace(document.createElement('video'), [1, 2]);
    const original = mock.engine.config;
    mock.engine.detect.mockImplementationOnce(async (_input, config) => {
      expect(config.cacheSensitivity).toBe(0);
      expect(config.filter).toEqual({ width: 0 }); // full resolution for the snapshot
      for (const model of ['detector', 'description', 'antispoof', 'liveness']) {
        expect(config.face[model]).toMatchObject({ skipFrames: 0, skipTime: 0 });
      }
      mock.engine.config = { ...original, ...config };
      // New frame no longer contains a face: never accept the preceding video proof.
      return { face: [], gesture: [] };
    });
    expect((await analyzeLiveFace(document.createElement('canvas'), [1, 2], true)).face).toBeNull();
    expect(mock.engine.config).toBe(original);
    await analyzeLiveFace(document.createElement('video'), [1, 2]);
    // Live frames only downscale for speed; they never disable caching/skips.
    expect(mock.engine.detect.mock.calls[2][1]).toEqual({ filter: { width: 640 } });
  });
  it('restores live configuration after a failed snapshot and does not poison the queue', async () => {
    const { analyzeLiveFace } = await import('./face-verification');
    const original = mock.engine.config;
    mock.engine.detect.mockImplementationOnce(async (_input, config) => {
      mock.engine.config = { ...original, ...config };
      throw new Error('snapshot failed');
    });
    await expect(analyzeLiveFace(document.createElement('canvas'), [1, 2], true)).rejects.toThrow('snapshot failed');
    expect(mock.engine.config).toBe(original);
    expect((await analyzeLiveFace(document.createElement('video'), [1, 2])).similarity).toBe(.8);
  });
  it('never runs concurrent inference when live frames and a snapshot arrive together', async () => {
    const { analyzeLiveFace } = await import('./face-verification');
    let active = 0;
    mock.engine.detect.mockImplementation(async () => {
      active += 1; expect(active).toBe(1);
      await Promise.resolve(); active -= 1; return result;
    });
    await Promise.all([
      analyzeLiveFace(document.createElement('video'), [1, 2]),
      analyzeLiveFace(document.createElement('canvas'), [1, 2], true),
      analyzeLiveFace(document.createElement('video'), [1, 2]),
    ]);
    expect(mock.engine.detect).toHaveBeenCalledTimes(3);
  });
  it('rejects a face cut by an image edge or too small in the frame', async () => {
    const { isFaceFullyVisible } = await import('./face-verification');
    const base = result.face[0] as never;
    expect(isFaceFullyVisible(base, 640, 720)).toBe(true);
    expect(isFaceFullyVisible({ ...result.face[0], meshRaw: mesh(.25, .7, .5, .4) } as never, 640, 720)).toBe(false);
    expect(isFaceFullyVisible({ ...result.face[0], meshRaw: mesh(.45, .4, .1, .15) } as never, 640, 720)).toBe(false);
  });
  it('uses actual face landmarks rather than the expanded inference crop (reported portrait regression)', async () => {
    const { isFaceFullyVisible, faceFramingIssue } = await import('./face-verification');
    const face = { ...result.face[0], boxRaw: [.0167, .255, .9154, .5133],
      meshRaw: mesh(.2657, .3562, .4174, .3108),
      rotation: { angle: { pitch: .0574, yaw: .0053, roll: -.0497 } } } as never;
    expect(isFaceFullyVisible(face, 508, 904)).toBe(true);
    expect(faceFramingIssue(face, 640, 720)).toBeNull();
  });
  it('checks real outline edges even when the padded box is inside the frame', async () => {
    const { faceFramingIssue } = await import('./face-verification');
    for (const bounds of [[.01, .3, .5, .4], [.3, .01, .4, .5], [.5, .3, .49, .4], [.3, .5, .4, .49]]) {
      expect(faceFramingIssue({ ...result.face[0], meshRaw: mesh(...bounds as [number, number, number, number]) } as never, 640, 720)).toBe('edge');
    }
  });
  it('requires detail and clarity without requiring the face to fill the frame', async () => {
    const { faceFramingIssue } = await import('./face-verification');
    expect(faceFramingIssue({ ...result.face[0], meshRaw: mesh(.45, .4, .1, .15) } as never, 640, 720)).toBe('too-small');
    expect(faceFramingIssue({ ...result.face[0], meshRaw: mesh(.05, .05, .9, .9) } as never, 640, 720)).toBeNull();
    expect(faceFramingIssue({ ...result.face[0], faceScore: .6 } as never, 640, 720)).toBe('unclear');
    expect(faceFramingIssue({ ...result.face[0], meshRaw: [] } as never, 640, 720)).toBe('unclear');
    expect(faceFramingIssue({ ...result.face[0], meshRaw: mesh(NaN, .3, .4, .4) } as never, 640, 720)).toBe('unclear');
  });
  it('checks pose in radians and rejects invalid/missing pose', async () => {
    const { faceFramingIssue } = await import('./face-verification');
    for (const axis of ['pitch', 'yaw', 'roll']) {
      for (const value of [21 * Math.PI / 180, -21 * Math.PI / 180, NaN]) {
        const face = { ...result.face[0], rotation: { angle: { pitch: 0, yaw: 0, roll: 0, [axis]: value } } } as never;
        expect(faceFramingIssue(face, 640, 720)).toBe('pose');
      }
    }
    expect(faceFramingIssue({ ...result.face[0], rotation: undefined } as never, 640, 720)).toBe('pose');
  });

  it('accepts a clear complete face with space around it in portrait, landscape and tablet frames', async () => {
    const { isFaceFullyVisible } = await import('./face-verification');
    for (const [width, height] of [[960, 1280], [1280, 720], [1536, 2048]]) {
      const face = { ...result.face[0], meshRaw: mesh(.42, .4, .16, .2) } as never;
      expect(isFaceFullyVisible(face, width, height)).toBe(true);
    }
  });
  it('measures minimum detail in processed pixels instead of a fixed frame percentage', async () => {
    const { faceFramingIssue } = await import('./face-verification');
    const face = { ...result.face[0], meshRaw: mesh(.4, .4, .16, .2) } as never;
    expect(faceFramingIssue(face, 960, 1280)).toBeNull();
    expect(faceFramingIssue(face, 320, 240)).toBe('too-small');
    for (const size of [[0, 720], [640, 0], [NaN, 720], [640, Infinity]]) {
      expect(faceFramingIssue(face, ...size as [number, number])).toBe('unclear');
    }
  });
  it('uses the processed inference dimensions when deciding whether face detail is sufficient', async () => {
    const { analyzeLiveFace } = await import('./face-verification');
    const face = { ...result.face[0], meshRaw: mesh(.4, .4, .16, .2) };
    mock.engine.detect.mockResolvedValueOnce({ ...result, face: [face], width: 960, height: 1280 });
    expect((await analyzeLiveFace(document.createElement('canvas'), [1, 2], true)).fullyVisible).toBe(true);
    mock.engine.detect.mockResolvedValueOnce({ ...result, face: [face], width: 320, height: 240 });
    expect((await analyzeLiveFace(document.createElement('canvas'), [1, 2], true)).framingIssue).toBe('too-small');
  });

  it('blocks a masked face even when it is fully framed and has a high similarity score', async () => {
    const { analyzeLiveFace } = await import('./face-verification');
    mock.engine.detect.mockResolvedValueOnce({ ...result, width: 960, height: 1280 });
    mock.engine.mask.mockResolvedValueOnce({ status: 'masked', maskScore: .99, clearScore: .01 });
    const analysis = await analyzeLiveFace(document.createElement('canvas'), [1, 2], true);
    expect(analysis.fullyVisible).toBe(true);
    expect(analysis.similarity).toBe(.8);
    expect(analysis.unobstructed).toBe(false);
    expect(analysis.occlusionIssue).toBe('masked');
  });
  it('never treats an uncertain or failed mask check as a clear face', async () => {
    const { analyzeLiveFace } = await import('./face-verification');
    for (const status of ['uncertain', 'unavailable']) {
      mock.engine.detect.mockResolvedValueOnce({ ...result, width: 960, height: 1280 });
      if (status === 'uncertain') mock.engine.mask.mockResolvedValueOnce({ status, maskScore: .3, clearScore: .7 });
      else mock.engine.mask.mockRejectedValueOnce(new Error('model unavailable'));
      const analysis = await analyzeLiveFace(document.createElement('canvas'), [1, 2], true);
      expect(analysis.unobstructed).toBe(false);
      expect(analysis.occlusionIssue).toBe(status);
    }
  });

});

import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ engine: {
  config: { cacheSensitivity: .01, face: { detector: { skipFrames: 99, skipTime: 2500 } } },
  load: vi.fn(), detect: vi.fn(), match: { similarity: vi.fn() },
} }));
vi.mock('@/vendor/human.esm.js', () => ({ default: vi.fn(function () { return mock.engine; }) }));
const result = { face: [{ embedding: [1, 2], faceScore: .99, box: [0, 0, 200, 200], real: .9, live: .9 }], gesture: [] };
beforeEach(() => {
  vi.resetModules();
  mock.engine.config = { cacheSensitivity: .01, face: { detector: { skipFrames: 99, skipTime: 2500 } } };
  mock.engine.load.mockReset().mockResolvedValue(undefined);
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
});

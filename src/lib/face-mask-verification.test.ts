import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  create: vi.fn(), run: vi.fn(), release: vi.fn(),
  tensor: vi.fn(function (_type, data, dims) { return { data, dims, dispose: vi.fn() }; }),
  env: { wasm: { numThreads: 0, proxy: true, wasmPaths: '' } },
}));
vi.mock('onnxruntime-web/wasm', () => ({
  env: mock.env, Tensor: mock.tensor, InferenceSession: { create: mock.create },
}));
const points = (x: number, y: number, w: number, h: number) => Array.from({ length: 468 }, (_, i) => [x + i % 2 * w, y + Math.floor(i / 2) % 2 * h, 0]);
const face = { meshRaw: points(.25, .25, .5, .5) } as never;
const scores = (mask: number, clear: number) => ({ dense_1: { data: new Float32Array([mask, clear]), dispose: vi.fn() } });
beforeEach(() => {
  vi.resetModules();
  mock.run.mockReset().mockResolvedValue(scores(.99, .01));
  mock.create.mockReset().mockResolvedValue({ run: mock.run, release: mock.release });
  mock.tensor.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe('mask classification and face crops', () => {
  it('blocks mask predictions and uncertainty, and permits only confident uncovered faces', async () => {
    const { classifyMaskScores } = await import('./face-mask-verification');
    expect(classifyMaskScores([.99983, .00017]).status).toBe('masked');
    expect(classifyMaskScores([.00028, .99972]).status).toBe('clear');
    expect(classifyMaskScores([.5, .5]).status).toBe('masked');
    expect(classifyMaskScores([.3, .7]).status).toBe('uncertain');
    for (const invalid of [[NaN, 1], [1.1, -.1], [0, 0], [.1], [.1, .9, 0]]) {
      expect(() => classifyMaskScores(invalid)).toThrow();
    }
  });
  it('crops the real outline with padding and clamps it to the actual image', async () => {
    const { faceMaskCrop } = await import('./face-mask-verification');
    expect(faceMaskCrop(face, 100, 200)).toEqual({ x: 19, y: 38, width: 62, height: 124 });
    const nearEdge = { meshRaw: points(0, 0, .5, .5) } as never;
    expect(faceMaskCrop(nearEdge, 100, 100)).toEqual({ x: 0, y: 0, width: 56, height: 56 });
    expect(faceMaskCrop({ meshRaw: [] } as never, 100, 100)).toBeNull();
    expect(faceMaskCrop(face, 0, 100)).toBeNull();
  });
  it('uses a local single-thread runtime and retries after failed model loading', async () => {
    const { prepareMaskDetector } = await import('./face-mask-verification');
    mock.create.mockRejectedValueOnce(new Error('download failed'));
    await expect(prepareMaskDetector()).rejects.toThrow('download failed');
    await prepareMaskDetector();
    expect(mock.create).toHaveBeenCalledTimes(2);
    expect(mock.env.wasm).toMatchObject({ numThreads: 1, proxy: false, wasmPaths: '/mask-models/' });
  });
});

describe('mask inference preprocessing', () => {
  function canvasFixture() {
    const input = document.createElement('canvas'); input.width = 224; input.height = 224;
    const rgba = new Uint8ClampedArray(224 * 224 * 4);
    for (let i = 0; i < rgba.length; i += 4) rgba.set([255, 127, 0, 255], i);
    const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data: rgba })) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    return { input, context };
  }
  it('runs RGB MobileNet normalization in NHWC order and disposes tensors', async () => {
    const { checkFaceUncovered } = await import('./face-mask-verification');
    const { input, context } = canvasFixture();
    const output = scores(.99, .01); mock.run.mockResolvedValueOnce(output);
    expect((await checkFaceUncovered(input, face)).status).toBe('masked');
    expect(context.drawImage).toHaveBeenCalled();
    const [, data, dims] = mock.tensor.mock.calls[0];
    expect(dims).toEqual([1, 224, 224, 3]);
    expect(data[0]).toBe(1); expect(data[1]).toBeCloseTo(127 / 127.5 - 1); expect(data[2]).toBe(-1);
    expect(mock.tensor.mock.results[0].value.dispose).toHaveBeenCalled();
    expect(output.dense_1.dispose).toHaveBeenCalled();
  });
  it('does not accept invalid inference or poison the queue after an error', async () => {
    const { checkFaceUncovered } = await import('./face-mask-verification');
    const { input } = canvasFixture();
    mock.run.mockResolvedValueOnce(scores(NaN, NaN));
    await expect(checkFaceUncovered(input, face)).rejects.toThrow();
    mock.run.mockResolvedValueOnce(scores(.01, .99));
    expect((await checkFaceUncovered(input, face)).status).toBe('clear');
  });
});

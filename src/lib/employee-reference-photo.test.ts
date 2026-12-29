import { beforeEach, describe, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ upload: vi.fn(), update: vi.fn(), cache: vi.fn() }));
vi.mock('./api', () => ({ uploadEmployeeAvatar: api.upload, updateEmployee: api.update }));
vi.mock('./photo-store', () => ({ setEmployeePhoto: api.cache }));
import { encodeEmployeeReferencePhoto, saveEmployeeReferencePhoto } from './employee-reference-photo';

beforeEach(() => vi.resetAllMocks());

describe('employee reference photo detail', () => {
  it.each([[900, 1200, 900, 1200], [3000, 4000, 960, 1280], [240, 320, 240, 320], [4000, 3000, 1280, 960]])(
    'preserves detail and aspect ratio for %ix%i without upscaling', (w, h, expectedW, expectedH) => {
      const canvas = document.createElement('canvas');
      const image = new Image(w, h);
      const draw = vi.fn();
      vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D);
      vi.spyOn(canvas, 'toDataURL').mockReturnValue('data:image/jpeg;base64,prepared');
      const create = document.createElement.bind(document);
      const spy = vi.spyOn(document, 'createElement').mockImplementation((tag: string) => tag === 'canvas' ? canvas : create(tag));
      try {
        expect(encodeEmployeeReferencePhoto(image)).toBe('data:image/jpeg;base64,prepared');
        expect([canvas.width, canvas.height]).toEqual([expectedW, expectedH]);
        expect(draw).toHaveBeenCalledWith(image, 0, 0, expectedW, expectedH);
      } finally { spy.mockRestore(); }
    });
});

describe('server-confirmed photo save', () => {
  it('caches only the uploaded server URL after persistence finishes', async () => {
    let finish!: (value: { url: string }) => void;
    api.upload.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = saveEmployeeReferencePhoto(25, 'new-photo');
    expect(api.cache).not.toHaveBeenCalled();
    finish({ url: 'https://example.test/new-avatar.jpg' });
    await expect(pending).resolves.toBe('https://example.test/new-avatar.jpg');
    expect(api.upload).toHaveBeenCalledWith(25, 'new-photo');
    expect(api.cache).toHaveBeenCalledWith(25, 'https://example.test/new-avatar.jpg');
    expect(api.update).not.toHaveBeenCalled();
  });
  it('uses the database fallback when object storage is unavailable', async () => {
    api.upload.mockRejectedValue(new Error('storage unavailable'));
    api.update.mockResolvedValue({ success: true });
    await expect(saveEmployeeReferencePhoto(25, 'new-photo')).resolves.toBe('new-photo');
    expect(api.update).toHaveBeenCalledWith(25, { photoUrl: 'new-photo' });
    expect(api.cache).toHaveBeenCalledWith(25, 'new-photo');
  });
  it('does not replace the old local photo or report success if both writes fail', async () => {
    api.upload.mockRejectedValue(new Error('storage unavailable'));
    api.update.mockRejectedValue(new Error('offline'));
    await expect(saveEmployeeReferencePhoto(25, 'new-photo')).rejects.toThrow('offline');
    expect(api.cache).not.toHaveBeenCalled();
  });
});

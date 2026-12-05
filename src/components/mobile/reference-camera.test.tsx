import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReferenceCamera } from './reference-camera';
import { ItSelfieTest } from './it-selfie-test';
import { uploadItSelfieTestReference } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  uploadItSelfieTestReference: vi.fn().mockResolvedValue({ success: true }),
  deleteItSelfieTests: vi.fn(), fetchItSelfieTests: vi.fn(), loadCheckinPhoto: vi.fn(),
}));

const stop = vi.fn();
const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
const getUserMedia = vi.fn();
const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

beforeEach(() => {
  stop.mockClear(); getUserMedia.mockReset().mockResolvedValue(stream);
  vi.mocked(uploadItSelfieTestReference).mockClear();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(960);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(photo);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function readyCamera() {
  const video = screen.getByLabelText('Camera chụp ảnh mẫu') as HTMLVideoElement;
  await waitFor(() => expect(video.srcObject).toBe(stream));
  fireEvent.loadedMetadata(video);
}

describe('reference camera', () => {
  it('opens the front-facing camera without depending on the file picker', async () => {
    render(<ReferenceCamera onCapture={vi.fn()} onCancel={vi.fn()} />);
    await readyCamera();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: expect.objectContaining({ facingMode: 'user' }) }));
    expect(screen.getByRole('button', { name: 'Chụp ảnh mẫu' })).toBeEnabled();
  });
  it('captures a JPEG preview and immediately stops camera tracks', async () => {
    const capture = vi.fn();
    render(<ReferenceCamera onCapture={capture} onCancel={vi.fn()} />);
    await readyCamera();
    fireEvent.click(screen.getByRole('button', { name: 'Chụp ảnh mẫu' }));
    expect(capture).toHaveBeenCalledWith(photo); expect(stop).toHaveBeenCalledTimes(1);
  });
  it('shows an actionable permission error and supports retry', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    render(<ReferenceCamera onCapture={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('cho phép Máy ảnh');
    expect(screen.getByRole('button', { name: 'Chụp ảnh mẫu' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Thử mở lại' }));
    await readyCamera(); expect(getUserMedia).toHaveBeenCalledTimes(2);
  });
  it('stops the stream when the screen is closed or cancelled', async () => {
    const cancel = vi.fn();
    const { unmount } = render(<ReferenceCamera onCapture={vi.fn()} onCancel={cancel} />);
    await readyCamera(); fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(cancel).toHaveBeenCalledOnce(); unmount(); expect(stop).toHaveBeenCalledOnce();
  });
  it('releases a stream if permission resolves after leaving the screen', async () => {
    let release!: (value: MediaStream) => void;
    getUserMedia.mockReturnValueOnce(new Promise<MediaStream>(resolve => { release = resolve; }));
    const { unmount } = render(<ReferenceCamera onCapture={vi.fn()} onCancel={vi.fn()} />);
    unmount(); await act(async () => { release(stream); });
    expect(stop).toHaveBeenCalledOnce();
  });
  it('gives a clear message if camera access is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    render(<ReferenceCamera onCapture={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Chrome hoặc Safari');
  });
  it('lets the user capture and save a reference from the actual IT photo tab', async () => {
    const refetch = vi.fn();
    render(<ItSelfieTest go={vi.fn()} referencePhotoUrl={null} refetchToday={refetch}>{() => <div>Chấm thử</div>}</ItSelfieTest>);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Lưu ảnh mẫu thử' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Chụp ảnh mẫu bằng camera' }));
    await readyCamera(); fireEvent.click(screen.getByRole('button', { name: 'Chụp ảnh mẫu' }));
    expect(screen.getByAltText('Ảnh mẫu thử của IT')).toHaveAttribute('src', photo);
    expect(screen.getByRole('button', { name: 'Chụp lại ảnh mẫu' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ảnh mẫu thử' }));
    await waitFor(() => expect(uploadItSelfieTestReference).toHaveBeenCalledWith(photo));
    await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
  });
});

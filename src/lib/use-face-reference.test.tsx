// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadReferenceDescriptor } from "./face-verification";
import { FACE_REFERENCE_SLOW_MESSAGE, useFaceReference } from "./use-face-reference";

vi.mock("./face-verification", () => ({ loadReferenceDescriptor: vi.fn() }));
function deferred() {
  let resolve!: (value: number[]) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<number[]>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = () => act(async () => { await Promise.resolve(); });
beforeEach(() => { vi.useFakeTimers(); vi.mocked(loadReferenceDescriptor).mockReset(); });
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

describe("face reference preparation recovery", () => {
  it("accepts successful preparation after the old 60-second deadline", async () => {
    const task = deferred();
    vi.mocked(loadReferenceDescriptor).mockReturnValueOnce(task.promise);
    const { result } = renderHook(() => useFaceReference("/slow-reference.jpg"));
    await flush();
    expect(result.current.state.status).toBe("loading");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(result.current.state).toEqual({ status: "error", message: FACE_REFERENCE_SLOW_MESSAGE });
    await act(async () => { task.resolve([1, 2, 3]); });
    expect(result.current.state).toEqual({ status: "ready", reference: [1, 2, 3] });
  });

  it("does not queue repeated inference when Retry is pressed on a slow operation", async () => {
    const task = deferred();
    vi.mocked(loadReferenceDescriptor).mockReturnValue(task.promise);
    const { result } = renderHook(() => useFaceReference("/retry-reference.jpg"));
    await flush();
    for (let index = 0; index < 3; index++) {
      await act(async () => { vi.advanceTimersByTime(60_000); });
      act(() => result.current.retry());
      await flush();
    }
    expect(loadReferenceDescriptor).toHaveBeenCalledTimes(1);
    await act(async () => { task.resolve([4, 5]); });
    expect(result.current.state).toEqual({ status: "ready", reference: [4, 5] });
  });

  it("retries a settled failure and preserves the real error message", async () => {
    vi.mocked(loadReferenceDescriptor).mockRejectedValueOnce(new Error("Không tải được ảnh hồ sơ nhân viên."))
      .mockResolvedValueOnce([6, 7]);
    const { result } = renderHook(() => useFaceReference("/failed-reference.jpg"));
    await flush();
    expect(result.current.state).toEqual({ status: "error", message: "Không tải được ảnh hồ sơ nhân viên." });
    act(() => result.current.retry());
    await flush();
    expect(loadReferenceDescriptor).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: "ready", reference: [6, 7] });
  });

  it("ignores the previous profile's late result after a profile change", async () => {
    const oldTask = deferred(), newTask = deferred();
    vi.mocked(loadReferenceDescriptor).mockReturnValueOnce(oldTask.promise).mockReturnValueOnce(newTask.promise);
    const { result, rerender } = renderHook(({ url }) => useFaceReference(url), { initialProps: { url: "/old-profile.jpg" } });
    await flush();
    rerender({ url: "/new-profile.jpg" });
    await flush();
    await act(async () => { oldTask.resolve([10]); });
    expect(result.current.state.status).toBe("loading");
    await act(async () => { newTask.resolve([20]); });
    expect(result.current.state).toEqual({ status: "ready", reference: [20] });
  });

  it("cleans up timers on exit and safely shares one active load across mounts", async () => {
    const task = deferred();
    vi.mocked(loadReferenceDescriptor).mockReturnValue(task.promise);
    const first = renderHook(() => useFaceReference("/shared-reference.jpg"));
    const second = renderHook(() => useFaceReference("/shared-reference.jpg"));
    await flush();
    expect(loadReferenceDescriptor).toHaveBeenCalledTimes(1);
    first.unmount(); second.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { task.resolve([30]); });
  });
});

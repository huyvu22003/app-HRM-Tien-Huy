import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor, act } from "@testing-library/react";
import { CHECKIN_CLIENT_VERSION, useCheckinVersion } from "./use-checkin-version";
import manifest from "../../public/checkin-version.json";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("attendance version synchronization", () => {
  it("publishes the same version as the client", () => {
    expect(manifest.version).toBe(CHECKIN_CLIENT_VERSION);
  });
  it("keeps current clients usable and never clears device storage", async () => {
    localStorage.setItem("device-test", "bound-device");
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => manifest });
    vi.stubGlobal("fetch", fetcher);
    const { result } = renderHook(useCheckinVersion);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(result.current).toBe(false);
    expect(fetcher.mock.calls[0][1].cache).toBe("no-store");
    expect(localStorage.getItem("device-test")).toBe("bound-device");
  });
  it("detects a newer deployment when a Safari tab resumes", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => manifest });
    vi.stubGlobal("fetch", fetcher);
    const { result } = renderHook(useCheckinVersion);
    await act(async () => {});
    expect(result.current).toBe(false);
    fetcher.mockResolvedValue({ ok: true, json: async () => ({ version: "new-deployment" }) });
    act(() => { window.dispatchEvent(new Event("pageshow")); });
    await waitFor(() => expect(result.current).toBe(true));
  });
  it("does not confuse a network failure with an outdated app", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetcher);
    const { result } = renderHook(useCheckinVersion);
    await act(async () => {});
    expect(result.current).toBe(false);
  });
});

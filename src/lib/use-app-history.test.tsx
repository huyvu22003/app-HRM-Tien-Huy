// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useAppHistory } from "./use-app-history";

describe("useAppHistory", () => {
  beforeEach(() => window.history.replaceState({}, "", "/"));

  it("ghi màn hình mới và khôi phục màn hình cũ khi trình duyệt Back", () => {
    const { result } = renderHook(() => useAppHistory("test-app", "danh-sach"));
    const listState = window.history.state;

    act(() => result.current.navigate("ho-so-0189"));
    expect(result.current.value).toBe("ho-so-0189");
    expect(window.history.state.__tienHuyAppHistory.depth).toBe(1);

    act(() => window.dispatchEvent(new PopStateEvent("popstate", { state: listState })));
    expect(result.current.value).toBe("danh-sach");
  });

  it("dùng màn hình dự phòng khi chưa có lịch sử nội bộ", () => {
    const { result } = renderHook(() => useAppHistory("test-app", "trang-chu"));
    act(() => result.current.back("danh-sach"));
    expect(result.current.value).toBe("danh-sach");
    expect(window.history.state.__tienHuyAppHistory.depth).toBe(0);
  });
});

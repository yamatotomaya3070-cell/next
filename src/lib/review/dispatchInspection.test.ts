import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchInspection } from "./dispatchInspection";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("dispatchInspection", () => {
  it("token が無ければ何もしない", async () => {
    vi.stubEnv("GITHUB_INSPECT_DISPATCH_TOKEN", "");
    vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchMock = vi.fn();
    expect(await dispatchInspection(fetchMock as unknown as typeof fetch)).toBe("skipped_no_token");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("検品のワークフローを main で起動する", async () => {
    vi.stubEnv("GITHUB_INSPECT_DISPATCH_TOKEN", "t");
    vi.stubEnv("GITHUB_INSPECT_REPO", "o/r");
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    expect(await dispatchInspection(fetchMock as unknown as typeof fetch)).toBe("dispatched");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/o/r/actions/workflows/inspect-submissions.yml/dispatches");
    expect(JSON.parse(init.body)).toEqual({ ref: "main" });
  });

  it("失敗しても例外にしない（提出は止めない）", async () => {
    vi.stubEnv("GITHUB_INSPECT_DISPATCH_TOKEN", "t");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("network"));
    expect(await dispatchInspection(fetchMock as unknown as typeof fetch)).toBe("failed");
  });
});

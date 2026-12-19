import { fireEvent, render, screen } from "@testing-library/react-native";
import { ApiError, createClient } from "@sceneseen/api-client";
import { ErrorState } from "../src/components/Async";
import { retryable, withRetry } from "../src/lib/cache";
import { mediaUrl, resolveApiUrl } from "../src/config";

describe("api error states", () => {
  it("offline (status 0) shows the offline card and retries on press", async () => {
    const retry = jest.fn();
    await render(<ErrorState error={new ApiError(0, "network", "No connection.")} onRetry={retry} />);
    expect(screen.getByText("No connection")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });
  it("404 shows the server's message and no retry button", async () => {
    await render(<ErrorState error={new ApiError(404, "qr_inactive", "This code is not active.")} onRetry={jest.fn()} />);
    expect(screen.getByText("This code is not active.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("other errors show the message with retry", async () => {
    await render(<ErrorState error={new ApiError(500, "error", "Boom")} onRetry={jest.fn()} />);
    expect(screen.getByText("Boom")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
  it("retries only what can change: network, 5xx, 429", async () => {
    expect([0, 500, 503, 429].map((s) => retryable(new ApiError(s, "x", "x")))).toEqual([true, true, true, true]);
    expect([400, 401, 404, 422].map((s) => retryable(new ApiError(s, "x", "x")))).toEqual([false, false, false, false]);
  });
  it("withRetry stops at the first success and does not retry 404", async () => {
    const ok = jest.fn().mockRejectedValueOnce(new ApiError(503, "x", "x")).mockResolvedValue("done");
    await expect(withRetry(ok, 2, 1)).resolves.toBe("done");
    expect(ok).toHaveBeenCalledTimes(2);
    const nf = jest.fn().mockRejectedValue(new ApiError(404, "x", "x"));
    await expect(withRetry(nf, 2, 1)).rejects.toMatchObject({ status: 404 });
    expect(nf).toHaveBeenCalledTimes(1);
  });
  it("the typed client turns a failed fetch into a status 0 ApiError and API errors into codes", async () => {
    const down = createClient({ baseUrl: "http://x/api/v1", fetch: (async () => { throw new TypeError("Network request failed"); }) as unknown as typeof fetch });
    await expect(down.discover.home()).rejects.toMatchObject({ status: 0, code: "network" });
    const nf = createClient({ baseUrl: "http://x/api/v1", fetch: (async () => new Response(JSON.stringify({ error: { code: "qr_inactive", message: "This code is not active." } }), { status: 404 })) as unknown as typeof fetch });
    await expect(nf.discover.qr("ABC")).rejects.toMatchObject({ status: 404, code: "qr_inactive", message: "This code is not active." });
  });
  it("points localhost at the dev machine on a device, and rewrites media URLs", async () => {
    expect(resolveApiUrl(undefined, "192.168.1.20:8081", "ios")).toBe("http://192.168.1.20:8000");
    expect(resolveApiUrl(undefined, "192.168.1.20:8081", "web")).toBe("http://localhost:8000");
    expect(resolveApiUrl("https://api.example.com", "192.168.1.20:8081", "ios")).toBe("https://api.example.com");
    expect(mediaUrl("http://localhost:8000/media/a.jpg", "http://192.168.1.20:8000")).toBe("http://192.168.1.20:8000/media/a.jpg");
    expect(mediaUrl("https://cdn.example.com/a.jpg", "http://x")).toBe("https://cdn.example.com/a.jpg");
  });
});

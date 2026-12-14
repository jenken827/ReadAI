import { afterEach, describe, expect, it, vi } from "vitest";
import type { AIEndpoint } from "../../types";
import {
  buildOpenAICompatibleUrl,
  buildProviderModelsUrl,
  detectProviderFromUrl,
  normalizeOpencodeApiBase,
  resolveOpencodeChatBaseUrl,
  resolveOpencodeModelsUrl,
} from "../../utils/api";
import { getEndpointFetch } from "../llm-provider";
import {
  buildOpencodeSessionId,
  getOpencodeSessionHeaders,
  isOpencodeEndpointUrl,
} from "../opencode-headers";
import { testAIEndpoint } from "../test-endpoint";

const originalFetch = globalThis.fetch;

function makeEndpoint(overrides: Partial<AIEndpoint> = {}): AIEndpoint {
  return {
    id: "endpoint-1",
    name: "OpenCode Go",
    provider: "custom",
    apiKey: "oc_sk_test",
    baseUrl: "https://opencode.ai/inference/go/openai/v1/chat/completions",
    useExactRequestUrl: true,
    models: ["glm-5.3"],
    modelsFetched: true,
    ...overrides,
  };
}

function captureHeaders(): { headers: () => Record<string, string> } {
  let captured = new Headers();

  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    captured = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    return new Response("{}", {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  return { headers: () => Object.fromEntries(captured.entries()) };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("isOpencodeEndpointUrl", () => {
  it("matches the Console hosts used by OpenCode Go and Zen", () => {
    expect(isOpencodeEndpointUrl("https://opencode.ai/inference/go/openai/v1")).toBe(true);
    expect(isOpencodeEndpointUrl("opencode.ai/zen/go/v1")).toBe(true);
    expect(isOpencodeEndpointUrl("https://api.opencode.ai/inference")).toBe(true);
  });

  it("ignores every other provider host", () => {
    expect(isOpencodeEndpointUrl("https://api.openai.com/v1")).toBe(false);
    expect(isOpencodeEndpointUrl("https://api.deepseek.com")).toBe(false);
    expect(isOpencodeEndpointUrl("https://opencode.ai.example.com/v1")).toBe(false);
    expect(isOpencodeEndpointUrl("")).toBe(false);
    expect(isOpencodeEndpointUrl(undefined)).toBe(false);
  });
});

describe("getOpencodeSessionHeaders", () => {
  it("returns a stable session id for an OpenCode endpoint", () => {
    const endpoint = makeEndpoint();
    const first = getOpencodeSessionHeaders(endpoint);
    const second = getOpencodeSessionHeaders(endpoint);

    expect(first).toEqual(second);
    expect(first["x-opencode-session"]).toMatch(/^ses_readai_[0-9a-f]{8}$/);
  });

  it("differs between endpoints and returns nothing for other providers", () => {
    const a = getOpencodeSessionHeaders(makeEndpoint({ id: "a" }));
    const b = getOpencodeSessionHeaders(makeEndpoint({ id: "b" }));
    expect(a["x-opencode-session"]).not.toBe(b["x-opencode-session"]);
    expect(getOpencodeSessionHeaders(makeEndpoint({ baseUrl: "https://api.openai.com" }))).toEqual(
      {},
    );
  });

  it("builds the same id from the same seed", () => {
    expect(buildOpencodeSessionId("endpoint-1")).toBe(buildOpencodeSessionId("endpoint-1"));
    expect(buildOpencodeSessionId("endpoint-1")).not.toBe(buildOpencodeSessionId("endpoint-2"));
  });
});

describe("getEndpointFetch OpenCode session header", () => {
  it("sends x-opencode-session for the custom (OpenAI-compatible) provider", async () => {
    const endpoint = makeEndpoint();
    const capture = captureHeaders();

    await getEndpointFetch(endpoint, "glm-5.3")(endpoint.baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "x-dropped-by-sanitizer": "1" },
      body: "{}",
    });

    const headers = capture.headers();
    expect(headers["x-opencode-session"]).toBe(
      getOpencodeSessionHeaders(endpoint)["x-opencode-session"],
    );
    // Custom endpoints still drop headers they were not asked to forward.
    expect(headers["x-dropped-by-sanitizer"]).toBeUndefined();
    expect(headers["content-type"]).toBe("application/json");
  });

  it("keeps the header when the request is passed as a Request object", async () => {
    const endpoint = makeEndpoint();
    const capture = captureHeaders();

    await getEndpointFetch(
      endpoint,
      "glm-5.3",
    )(
      new Request(endpoint.baseUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );

    expect(capture.headers()["x-opencode-session"]).toBe(
      getOpencodeSessionHeaders(endpoint)["x-opencode-session"],
    );
  });

  it("leaves requests to other providers untouched", async () => {
    const endpoint = makeEndpoint({ baseUrl: "https://api.openai.com/v1/chat/completions" });
    const capture = captureHeaders();

    await getEndpointFetch(endpoint, "gpt-4o-mini")(endpoint.baseUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });

    expect(capture.headers()["x-opencode-session"]).toBeUndefined();
  });
});

describe("testAIEndpoint OpenCode session header", () => {
  it("sends the session header from the settings 'Test' button", async () => {
    let captured = new Headers();
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      captured = new Headers(init?.headers);
      return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const endpoint = makeEndpoint();
    const result = await testAIEndpoint(endpoint, { model: "glm-5.3" });

    expect(captured.get("x-opencode-session")).toBe(
      getOpencodeSessionHeaders(endpoint)["x-opencode-session"],
    );
    expect(result.testedModel).toBe("glm-5.3");
  });
});

describe("OpenCode provider URLs", () => {
  it("routes chat under /openai/v1 and models under /v1 for Console bases", () => {
    const base = "https://opencode.ai/inference/go";

    expect(resolveOpencodeChatBaseUrl(base)).toBe("https://opencode.ai/inference/go/openai/v1");
    expect(resolveOpencodeModelsUrl(base)).toBe("https://opencode.ai/inference/go/v1/models");
    expect(buildOpenAICompatibleUrl(base, "chat/completions")).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions",
    );
    expect(buildProviderModelsUrl("opencode", base)).toBe(
      "https://opencode.ai/inference/go/v1/models",
    );
  });

  it("keeps the legacy /zen base on plain /v1", () => {
    const base = "https://opencode.ai/zen/go";

    expect(buildOpenAICompatibleUrl(base, "chat/completions")).toBe(
      "https://opencode.ai/zen/go/v1/chat/completions",
    );
    expect(buildProviderModelsUrl("opencode", base)).toBe("https://opencode.ai/zen/go/v1/models");
  });

  it("normalizes pasted bases that already carry /openai or /v1", () => {
    expect(normalizeOpencodeApiBase("https://opencode.ai/inference/go/openai/v1/")).toBe(
      "https://opencode.ai/inference/go",
    );
    expect(normalizeOpencodeApiBase("https://opencode.ai/inference/go/v1")).toBe(
      "https://opencode.ai/inference/go",
    );
    expect(resolveOpencodeChatBaseUrl("https://opencode.ai/inference/go/openai")).toBe(
      "https://opencode.ai/inference/go/openai/v1",
    );
  });

  it("recognizes OpenCode URLs when picking a provider", () => {
    expect(detectProviderFromUrl("https://opencode.ai/inference/go")).toBe("opencode");
    expect(detectProviderFromUrl("https://api.openai.com/v1")).toBe("openai");
  });
});

describe("OpenCode provider end to end", () => {
  it("tests an opencode endpoint through /v1/models with the session header", async () => {
    let capturedUrl = "";
    let capturedMethod = "";
    let captured = new Headers();
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      capturedMethod = init?.method ?? (input instanceof Request ? input.method : "GET");
      captured = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      return new Response(JSON.stringify({ object: "list", data: [{ id: "glm-5.3" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const endpoint = makeEndpoint({
      provider: "opencode",
      baseUrl: "https://opencode.ai/inference/go",
      useExactRequestUrl: false,
      models: ["beam-contributor", "glm-5.3"],
    });

    const result = await testAIEndpoint(endpoint, { model: "glm-5.3" });

    // The probe is a read-only model-list GET: no chat request, no token spend,
    // and the first model in the list no longer decides whether the test passes.
    expect(result.requestUrl).toBe("https://opencode.ai/inference/go/v1/models");
    expect(capturedUrl).toBe(result.requestUrl);
    expect(capturedMethod).toBe("GET");
    expect(result.modelCount).toBe(1);
    expect(result.testedModel).toBeUndefined();
    expect(captured.get("x-opencode-session")).toMatch(/^ses_readai_/);
  });

  it("falls back to one chat probe when the gateway has no model-list route", async () => {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/models")) {
        return new Response("not found", { status: 404 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const endpoint = makeEndpoint({
      provider: "openai",
      baseUrl: "https://gateway.example.com/v1",
      useExactRequestUrl: false,
      apiKey: "sk-test",
      models: ["gpt-test"],
    });

    const result = await testAIEndpoint(endpoint);

    expect(calls[0]).toMatch(/^GET .*\/models$/);
    expect(calls[1]).toMatch(/^POST .*\/chat\/completions$/);
    expect(result.testedModel).toBe("gpt-test");
  });
});

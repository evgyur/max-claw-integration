import type { MaxAccountConfig, MaxSendMessageRequest } from "./types.ts";

const MAX_TEXT_LIMIT = 4000;

function normalizeUrl(baseUrl: string, path: string): string {
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${base}${p}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function authHeader(account: MaxAccountConfig): string {
  const mode = account.authMode ?? "raw";
  return mode === "bearer" ? `Bearer ${account.apiToken}` : account.apiToken;
}

function splitText(text: string, maxLen = MAX_TEXT_LIMIT): string[] {
  if (text.length <= maxLen) return [text];

  const out: string[] = [];
  let rest = text;
  while (rest.length > maxLen) {
    const slice = rest.slice(0, maxLen);
    const cut = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
    const idx = cut > maxLen * 0.6 ? cut : maxLen;
    out.push(rest.slice(0, idx).trimEnd());
    rest = rest.slice(idx).trimStart();
  }
  if (rest.length) out.push(rest);
  return out;
}

type MaxRequestParams = {
  url: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: string;
};

async function maxApiRequest(account: MaxAccountConfig, req: MaxRequestParams): Promise<Response> {
  const timeoutMs = account.requestTimeoutMs ?? 15000;
  const maxAttempts = Math.max(1, account.retryMaxAttempts ?? 4);
  const baseDelay = Math.max(100, account.retryBaseDelayMs ?? 400);

  let attempt = 0;
  let lastError: unknown;

  while (attempt < maxAttempts) {
    attempt += 1;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(req.url, {
        method: req.method,
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader(account),
        },
        body: req.body,
        signal: controller.signal,
      });

      if (res.ok) {
        clearTimeout(t);
        return res;
      }

      const shouldRetry = res.status === 429 || res.status === 503 || (res.status >= 500 && res.status <= 599);
      if (!shouldRetry || attempt >= maxAttempts) {
        const body = await res.text().catch(() => "");
        clearTimeout(t);
        throw new Error(`MAX API ${req.method} ${req.url} failed: ${res.status} ${body}`);
      }

      const retryAfterRaw = res.headers.get("retry-after");
      const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
      const backoff = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : baseDelay * Math.pow(2, attempt - 1);

      clearTimeout(t);
      await sleep(backoff + Math.floor(Math.random() * 200));
      continue;
    } catch (error: any) {
      clearTimeout(t);
      lastError = error;

      const transient =
        error?.name === "AbortError" ||
        /ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|fetch failed/i.test(String(error?.message ?? error));

      if (!transient || attempt >= maxAttempts) {
        throw error;
      }

      const backoff = baseDelay * Math.pow(2, attempt - 1);
      await sleep(backoff + Math.floor(Math.random() * 200));
    }
  }

  throw new Error(`MAX API request exhausted retries: ${String(lastError)}`);
}

function buildSendUrl(account: MaxAccountConfig, payload: MaxSendMessageRequest): string {
  const sendPath = account.sendPath ?? "/messages";
  const url = new URL(normalizeUrl(account.apiBaseUrl, sendPath));

  if (payload.target.kind === "chat") {
    url.searchParams.set("chat_id", payload.target.id);
  } else {
    url.searchParams.set("user_id", payload.target.id);
  }

  return url.toString();
}

async function sendSingleMessage(account: MaxAccountConfig, payload: MaxSendMessageRequest): Promise<void> {
  const body: Record<string, unknown> = {
    text: payload.text,
    notify: payload.notify ?? true,
  };

  const fmt = payload.format ?? account.defaultFormat;
  if (fmt) body.format = fmt;

  await maxApiRequest(account, {
    url: buildSendUrl(account, payload),
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function maxSendMessage(account: MaxAccountConfig, payload: MaxSendMessageRequest): Promise<void> {
  const chunks = splitText(payload.text, MAX_TEXT_LIMIT);
  for (const chunk of chunks) {
    await sendSingleMessage(account, { ...payload, text: chunk });
  }
}

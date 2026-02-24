#!/usr/bin/env node
import http from "node:http";
import { timingSafeEqual } from "node:crypto";

const PORT = Number(process.env.MAX_WEBHOOK_PORT || 18991);
const WEBHOOK_PATH = process.env.MAX_WEBHOOK_PATH || "/max/webhook";
const SECRET = process.env.MAX_WEBHOOK_SECRET || "";
const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL || "http://127.0.0.1:18789/rpc";
const GATEWAY_TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN || "";
const ACCOUNT_ID = process.env.MAX_ACCOUNT_ID || "default";

function sendJson(res, code, data) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(data));
}

function safeEq(a, b) {
  const aa = Buffer.from(String(a ?? ""));
  const bb = Buffer.from(String(b ?? ""));
  if (aa.length !== bb.length) return false;
  return timingSafeEqual(aa, bb);
}

async function callGateway(update) {
  const body = {
    jsonrpc: "2.0",
    id: Date.now(),
    method: "max.ingest",
    params: { accountId: ACCOUNT_ID, update },
  };

  const headers = { "content-type": "application/json" };
  if (GATEWAY_TOKEN) headers.authorization = `Bearer ${GATEWAY_TOKEN}`;

  const res = await fetch(GATEWAY_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) throw new Error(`Gateway RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`Gateway RPC error: ${JSON.stringify(json.error)}`);
  return json.result;
}

http
  .createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== WEBHOOK_PATH) {
      return sendJson(res, 404, { ok: false, error: "not found" });
    }

    if (SECRET) {
      const got =
        req.headers["x-max-bot-api-secret"] ||
        req.headers["x-max-secret"] ||
        req.headers["x-webhook-secret"];

      if (!safeEq(got, SECRET)) {
        return sendJson(res, 401, { ok: false, error: "invalid webhook secret" });
      }
    }

    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        req.destroy();
      }
    });

    req.on("end", async () => {
      try {
        const payload = JSON.parse(raw || "{}");
        const result = await callGateway(payload);
        sendJson(res, 200, { ok: true, result });
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String(error) });
      }
    });
  })
  .listen(PORT, "0.0.0.0", () => {
    console.log(`MAX webhook relay listening on :${PORT}${WEBHOOK_PATH}`);
  });

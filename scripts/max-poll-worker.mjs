#!/usr/bin/env node
/**
 * MAX Long-Polling Worker
 * Polls /updates endpoint and forwards messages to OpenClaw Gateway
 */

const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL || "http://127.0.0.1:18789/rpc";
const GATEWAY_TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN || "";
const MAX_TOKEN = process.env.MAX_API_TOKEN;
const MAX_BASE_URL = process.env.MAX_API_BASE_URL || "https://platform-api.max.ru";
const ACCOUNT_ID = process.env.MAX_ACCOUNT_ID || "default";
const POLL_INTERVAL_MS = Number(process.env.MAX_POLL_INTERVAL_MS || 1000);

if (!MAX_TOKEN) {
  console.error("MAX_API_TOKEN is required");
  process.exit(1);
}

let lastTimestamp = 0;
let isRunning = true;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGateway(method, params) {
  const body = {
    jsonrpc: "2.0",
    id: Date.now(),
    method,
    params,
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

async function fetchUpdates() {
  const url = new URL(`${MAX_BASE_URL}/updates`);
  if (lastTimestamp) url.searchParams.set("offset", String(lastTimestamp));

  const res = await fetch(url.toString(), {
    headers: { Authorization: MAX_TOKEN },
  });

  if (!res.ok) {
    throw new Error(`MAX API error: ${res.status}`);
  }

  const data = await res.json();
  return data.updates || [];
}

async function processUpdate(update) {
  const msg = update.message;
  if (!msg?.body?.text) return;

  const payload = {
    accountId: ACCOUNT_ID,
    update: {
      update_type: "message_created",
      update_id: msg.body.mid || String(update.timestamp),
      timestamp: update.timestamp,
      message: {
        message_id: msg.body.mid,
        recipient: msg.recipient,
        sender: msg.sender,
        body: msg.body,
      },
    },
  };

  await callGateway("max.ingest", payload);
}

async function pollLoop() {
  while (isRunning) {
    try {
      const updates = await fetchUpdates();
      
      for (const update of updates) {
        await processUpdate(update);
        if (update.timestamp > lastTimestamp) {
          lastTimestamp = update.timestamp;
        }
      }
    } catch (error) {
      console.error("Poll error:", error.message);
    }
    
    await sleep(POLL_INTERVAL_MS);
  }
}

function shutdown() {
  console.log("Shutting down...");
  isRunning = false;
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log("MAX polling worker started");
console.log(`Gateway: ${GATEWAY_URL}`);
console.log(`Account: ${ACCOUNT_ID}`);
console.log(`Interval: ${POLL_INTERVAL_MS}ms`);

pollLoop().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

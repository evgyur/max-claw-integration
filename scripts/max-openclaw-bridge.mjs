#!/usr/bin/env node
/**
 * MAX → OpenClaw Gateway Bridge
 * Polls /updates and forwards to OpenClaw gateway for agent processing
 */

const MAX_TOKEN = process.env.MAX_API_TOKEN || '';
const MAX_BASE_URL = 'https://platform-api.max.ru';
const GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL || 'ws://127.0.0.1:18789';
const ACCOUNT_ID = process.env.MAX_ACCOUNT_ID || 'default';
const POLL_INTERVAL_MS = 2000;

let lastTimestamp = 0;
let isRunning = true;
let wsConnection = null;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function connectGateway() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(GATEWAY_URL);
    
    ws.onopen = () => {
      console.log('Connected to OpenClaw gateway');
      wsConnection = ws;
      resolve(ws);
    };
    
    ws.onerror = (err) => {
      console.error('Gateway connection error:', err.message);
      reject(err);
    };
    
    ws.onclose = () => {
      console.log('Gateway connection closed');
      wsConnection = null;
    };
    
    // Handle responses from gateway
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.method === 'max.sendMessage' && msg.params) {
          // Gateway wants us to send a message to MAX
          sendToMax(msg.params.chatId, msg.params.text);
        }
      } catch (e) {
        // Ignore non-JSON messages
      }
    };
  });
}

async function sendToMax(chatId, text) {
  try {
    const res = await fetch(`${MAX_BASE_URL}/messages?chat_id=${chatId}`, {
      method: 'POST',
      headers: {
        'Authorization': MAX_TOKEN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, notify: true }),
    });
    if (!res.ok) throw new Error(`Send failed: ${res.status}`);
    return res.json();
  } catch (err) {
    console.error('Failed to send to MAX:', err.message);
  }
}

async function emitInbound(update) {
  if (!wsConnection || wsConnection.readyState !== WebSocket.OPEN) {
    console.log('Gateway not connected, reconnecting...');
    await connectGateway();
  }
  
  const msg = update.message;
  if (!msg) return;
  
  const payload = {
    jsonrpc: '2.0',
    method: 'channel.inbound',
    params: {
      channel: 'max',
      accountId: ACCOUNT_ID,
      chatId: msg.recipient?.chat_id ? `c:${msg.recipient.chat_id}` : `u:${msg.recipient?.user_id}`,
      senderId: String(msg.sender?.user_id || 'unknown'),
      senderName: msg.sender?.first_name || 'Unknown',
      text: msg.body?.text || '',
      messageId: msg.body?.mid || String(update.timestamp),
      raw: update,
    }
  };
  
  wsConnection.send(JSON.stringify(payload));
  console.log(`[${new Date().toISOString()}] Emitted to OpenClaw: ${payload.params.text.slice(0, 50)}...`);
}

async function fetchUpdates() {
  const url = new URL(`${MAX_BASE_URL}/updates`);
  if (lastTimestamp) url.searchParams.set('offset', String(lastTimestamp));
  
  const res = await fetch(url.toString(), {
    headers: { 'Authorization': MAX_TOKEN },
  });
  
  if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
  const data = await res.json();
  return data.updates || [];
}

async function pollLoop() {
  // Initial connection
  try {
    await connectGateway();
  } catch (err) {
    console.error('Initial gateway connection failed:', err.message);
  }
  
  while (isRunning) {
    try {
      const updates = await fetchUpdates();
      
      for (const update of updates) {
        // Skip bot's own messages
        if (update.message?.sender?.is_bot) continue;
        
        await emitInbound(update);
        
        if (update.timestamp > lastTimestamp) {
          lastTimestamp = update.timestamp;
        }
      }
    } catch (error) {
      console.error('Poll error:', error.message);
    }
    
    await sleep(POLL_INTERVAL_MS);
  }
}

function shutdown() {
  console.log('Shutting down...');
  isRunning = false;
  if (wsConnection) {
    wsConnection.close();
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('🔗 MAX → OpenClaw Bridge started');
console.log('MAX:', MAX_BASE_URL);
console.log('Gateway:', GATEWAY_URL);
console.log('Account:', ACCOUNT_ID);

pollLoop().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});

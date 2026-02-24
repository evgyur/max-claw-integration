#!/usr/bin/env node
/**
 * MAX Auto-Responder
 * Polls /updates and responds with OpenClaw-style messages
 */

const MAX_TOKEN = process.env.MAX_API_TOKEN || 'YOUR_MAX_API_TOKEN';
const MAX_BASE_URL = 'https://platform-api.max.ru';
const POLL_INTERVAL_MS = 2000;

let lastTimestamp = 0;
let isRunning = true;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendMessage(chatId, text) {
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

function generateResponse(userText) {
  const lower = userText.toLowerCase();
  
  if (lower.includes('привет') || lower.includes('hi') || lower.includes('hello')) {
    return 'Привет! Я OpenClaw бот 🤖\nЧип — мой хозяин. Чем помочь?';
  }
  if (lower.includes('как') || lower.includes('how are')) {
    return 'Всё отлично! Работаю на сервере 178.63.60.99 ⚡';
  }
  if (lower.includes('кто') || lower.includes('who')) {
    return 'Я — Claw, персональный AI-ассистент Чипа. Построен на OpenClaw.';
  }
  
  return 'Понял! Передаю Чипу 👍\n\n(OpenClaw bot v0.2.0)';
}

async function processUpdate(update) {
  const msg = update.message;
  if (!msg?.body?.text) return;
  
  // Skip bot's own messages
  if (msg.sender?.is_bot) return;
  
  const chatId = msg.recipient?.chat_id;
  const userText = msg.body.text;
  const userName = msg.sender?.first_name || 'друг';
  
  console.log(`[${new Date().toISOString()}] ${userName}: ${userText}`);
  
  const response = generateResponse(userText);
  await sendMessage(chatId, response);
  
  console.log(`[${new Date().toISOString()}] Bot replied: ${response.slice(0, 50)}...`);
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
      console.error('Poll error:', error.message);
    }
    
    await sleep(POLL_INTERVAL_MS);
  }
}

function shutdown() {
  console.log('Shutting down...');
  isRunning = false;
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('MAX Auto-Responder started');
console.log('Token:', MAX_TOKEN.slice(0, 8) + '...' + MAX_TOKEN.slice(-4));
console.log('Interval:', POLL_INTERVAL_MS + 'ms');

pollLoop().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});

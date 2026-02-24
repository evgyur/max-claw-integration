#!/usr/bin/env node
/**
 * MAX → OpenClaw Bridge (v2)
 * Polls /updates and forwards to OpenClaw via gateway CLI
 * Responses come back through OpenClaw's outbound system
 */

import { spawn } from 'child_process';

const MAX_TOKEN = process.env.MAX_API_TOKEN || '';
const MAX_BASE_URL = 'https://platform-api.max.ru';
const ACCOUNT_ID = process.env.MAX_ACCOUNT_ID || 'default';
const POLL_INTERVAL_MS = 3000;

let lastTimestamp = 0;
let isRunning = true;
let pendingSends = new Map(); // Track pending responses

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Call OpenClaw gateway CLI
function gatewayCall(method, params) {
  return new Promise((resolve, reject) => {
    const paramsJson = JSON.stringify(params);
    const child = spawn('openclaw', ['gateway', 'call', method, '--params', paramsJson, '--json', '--timeout', '30000'], {
      env: { ...process.env, FORCE_COLOR: '0' }
    });
    
    let stdout = '';
    let stderr = '';
    
    child.stdout.on('data', (data) => stdout += data);
    child.stderr.on('data', (data) => stderr += data);
    
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Gateway call failed: ${stderr || stdout}`));
      } else {
        try {
          resolve(JSON.parse(stdout));
        } catch (e) {
          resolve({ raw: stdout });
        }
      }
    });
  });
}

// Send message to MAX via direct API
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

// Forward inbound message to OpenClaw
async function forwardToOpenClaw(update) {
  const msg = update.message;
  if (!msg || msg.sender?.is_bot) return;
  
  const payload = {
    accountId: ACCOUNT_ID,
    update: {
      update_type: "message_created",
      update_id: msg.body?.mid || String(update.timestamp),
      timestamp: update.timestamp,
      message: {
        message_id: msg.body?.mid,
        recipient: msg.recipient,
        sender: msg.sender,
        body: msg.body,
      }
    }
  };
  
  try {
    const result = await gatewayCall('max.ingest', payload);
    console.log(`[${new Date().toISOString()}] Forwarded: "${msg.body?.text?.slice(0, 40)}..." ->`, result.ok ? 'OK' : 'DEDUPED');
  } catch (err) {
    console.error('Failed to forward:', err.message);
  }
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
  console.log('Starting poll loop...');
  
  while (isRunning) {
    try {
      const updates = await fetchUpdates();
      
      for (const update of updates) {
        await forwardToOpenClaw(update);
        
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

// Also poll for responses from OpenClaw to send back to MAX
// This is a simplified version - in production you'd use webhook or proper async handling
async function responsePoller() {
  while (isRunning) {
    // In a full implementation, this would listen for outbound messages
    // from OpenClaw and send them to MAX
    await sleep(1000);
  }
}

function shutdown() {
  console.log('Shutting down...');
  isRunning = false;
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('🔗 MAX → OpenClaw Bridge v2');
console.log('Token:', MAX_TOKEN.slice(0, 8) + '...' + MAX_TOKEN.slice(-4));
console.log('Messages now go to OpenClaw agent, not auto-replied');
console.log('');

pollLoop().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});

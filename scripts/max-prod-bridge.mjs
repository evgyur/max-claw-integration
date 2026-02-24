#!/usr/bin/env node
/**
 * MAX ↔ OpenClaw Production Bridge
 * Polls MAX /updates and forwards to OpenClaw for processing
 */

import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';

// Config
const MAX_TOKEN = process.env.MAX_API_TOKEN || readConfig().token || '';
const MAX_BASE_URL = process.env.MAX_BASE_URL || 'https://platform-api.max.ru';
const POLL_INTERVAL_MS = Number(process.env.MAX_POLL_INTERVAL_MS || 3000);
const MAX_RETRIES = 3;

let lastTimestamp = 0;
let isRunning = true;
let consecutiveErrors = 0;

// Read token from OpenClaw config if not in env
function readConfig() {
  try {
    const configPath = `${homedir()}/.openclaw/openclaw.json`;
    if (!existsSync(configPath)) return {};
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    const account = cfg?.channels?.max?.accounts?.default;
    return { token: account?.apiToken };
  } catch {
    return {};
  }
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// Send message to OpenClaw main session via CLI
async function sendToOpenClaw(senderName, text, chatId) {
  const msg = `[MAX от ${senderName}]: ${text}`;
  
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      // Send to Telegram group (main session)
      const child = spawn('openclaw', [
        'message', 'send',
        '--channel', 'telegram',
        '--target', '-1003849089910',
        '--message', msg
      ], { stdio: 'pipe' });
      
      await new Promise((resolve, reject) => {
        child.on('close', code => code === 0 ? resolve() : reject(new Error(`Exit ${code}`)));
        child.on('error', reject);
      });
      
      console.log(`[${new Date().toISOString()}] Forwarded to OpenClaw: ${text.slice(0, 50)}...`);
      return;
    } catch (err) {
      if (attempt === MAX_RETRIES - 1) {
        console.error(`Failed to forward after ${MAX_RETRIES} attempts:`, err.message);
      } else {
        await sleep(1000 * (attempt + 1));
      }
    }
  }
}

// Send response back to MAX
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
    return res.ok;
  } catch (err) {
    console.error('Send to MAX failed:', err.message);
    return false;
  }
}

// Poll MAX for updates
async function poll() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s timeout for long-polling
  
  try {
    const url = new URL(`${MAX_BASE_URL}/updates`);
    if (lastTimestamp) url.searchParams.set('offset', String(lastTimestamp));
    
    const res = await fetch(url.toString(), {
      headers: { 'Authorization': MAX_TOKEN },
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    
    consecutiveErrors = 0;
    const data = await res.json();
    
    for (const update of data.updates || []) {
      if (update.timestamp <= lastTimestamp) continue;
      lastTimestamp = update.timestamp;
      
      const msg = update.message;
      if (!msg || msg.sender?.is_bot) continue;
      
      const text = msg.body?.text || '';
      const senderName = msg.sender?.first_name || 'Unknown';
      const chatId = msg.recipient?.chat_id;
      
      // Skip empty messages
      if (!text.trim() && !msg.attachments?.length) continue;
      
      console.log(`[${new Date().toISOString()}] ${senderName}: ${text.slice(0, 60)}${text.length > 60 ? '...' : ''}`);
      
      // Handle media
      let fullText = text;
      if (msg.attachments?.length) {
        const types = msg.attachments.map(a => a.type).join(', ');
        fullText += ` [вложения: ${types}]`;
      }
      
      // Forward to OpenClaw
      await sendToOpenClaw(senderName, fullText, chatId);
    }
  } catch (err) {
    consecutiveErrors++;
    console.error(`[${new Date().toISOString()}] Poll error (${consecutiveErrors}):`, err.message);
    
    if (consecutiveErrors > 10) {
      console.error('Too many errors, backing off...');
      await sleep(30000);
      consecutiveErrors = 0;
    }
  }
}

async function main() {
  if (!MAX_TOKEN) {
    console.error('MAX_API_TOKEN not set');
    process.exit(1);
  }
  
  console.log('MAX ↔ OpenClaw Bridge started');
  console.log('Token:', MAX_TOKEN.slice(0, 8) + '...' + MAX_TOKEN.slice(-4));
  
  while (isRunning) {
    await poll();
    await sleep(POLL_INTERVAL_MS);
  }
}

process.on('SIGINT', () => { isRunning = false; });
process.on('SIGTERM', () => { isRunning = false; });

main();

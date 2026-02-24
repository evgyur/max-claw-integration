#!/usr/bin/env node
/**
 * MAX Enhanced Auto-Responder
 * Features: voice messages, images, typing simulation
 */

const MAX_TOKEN = process.env.MAX_API_TOKEN || '';
const MAX_BASE_URL = 'https://platform-api.max.ru';
const POLL_INTERVAL_MS = 2000;
const TYPING_DELAY_MS = 1500; // Simulate typing delay

let lastTimestamp = 0;
let isRunning = true;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendMessage(chatId, text, options = {}) {
  const body = { text, notify: options.notify ?? true };
  
  if (options.attachments) {
    body.attachments = options.attachments;
  }
  if (options.format) {
    body.format = options.format;
  }
  
  const res = await fetch(`${MAX_BASE_URL}/messages?chat_id=${chatId}`, {
    method: 'POST',
    headers: {
      'Authorization': MAX_TOKEN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Send failed: ${res.status}`);
  return res.json();
}

// Simulate typing indicator by sending "..." then deleting or editing
async function showTyping(chatId) {
  // MAX doesn't have native typing indicator, so we send placeholder
  const typingMsg = await sendMessage(chatId, '⏳ ...', { format: 'markdown' });
  await sleep(TYPING_DELAY_MS);
  return typingMsg;
}

async function fetchFile(fileId) {
  // MAX file download would go here
  const res = await fetch(`${MAX_BASE_URL}/files/${fileId}`, {
    headers: { 'Authorization': MAX_TOKEN },
  });
  if (!res.ok) throw new Error(`File fetch failed: ${res.status}`);
  return res.blob();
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

function hasAttachment(update, type) {
  const msg = update.message;
  if (!msg?.attachments?.length) return false;
  return msg.attachments.some(a => a.type === type);
}

function getAttachment(update, type) {
  const msg = update.message;
  if (!msg?.attachments?.length) return null;
  return msg.attachments.find(a => a.type === type);
}

async function processUpdate(update) {
  const msg = update.message;
  if (!msg?.body && !msg?.attachments) return;
  
  // Skip bot's own messages
  if (msg.sender?.is_bot) return;
  
  const chatId = msg.recipient?.chat_id;
  const userName = msg.sender?.first_name || 'друг';
  
  // Check for attachments
  const hasVoice = hasAttachment(update, 'voice');
  const hasImage = hasAttachment(update, 'image') || hasAttachment(update, 'photo');
  const hasFile = hasAttachment(update, 'file');
  const hasVideo = hasAttachment(update, 'video');
  
  const userText = msg.body?.text || '';
  
  console.log(`[${new Date().toISOString()}] ${userName}: ${hasVoice ? '[VOICE]' : hasImage ? '[IMAGE]' : userText}`);
  
  // Show typing indicator (simulated)
  await showTyping(chatId);
  
  // Generate response based on content type
  let response;
  
  if (hasVoice) {
    const voice = getAttachment(update, 'voice');
    response = `🎙️ Получил голосовое сообщение!\n\nК сожалению, расшифровка голоса пока не реализована, но я вижу:\n• Длительность: ${voice?.payload?.duration || 'неизвестно'} сек\n• Размер: ${voice?.payload?.size || 'неизвестно'} байт\n\nПереключаюсь на текстовый режим 😉`;
  } else if (hasImage) {
    const img = getAttachment(update, 'image') || getAttachment(update, 'photo');
    response = `🖼️ Получил изображение!\n\nАнализ изображений пока в разработке. Могу видеть:\n• Размер: ${img?.payload?.width || '?'}×${img?.payload?.height || '?'}\n• Формат: ${img?.payload?.format || 'неизвестно'}\n\nЧем могу помочь текстом?`;
  } else if (hasVideo) {
    response = '🎬 Получил видео! Видео-анализ пока не поддерживается. Опиши текстом, что там? 😉';
  } else if (hasFile) {
    const file = getAttachment(update, 'file');
    response = `📎 Получил файл: ${file?.payload?.name || 'без имени'}\n\nОбработка файлов в разработке.`;
  } else {
    // Text response
    response = generateTextResponse(userText);
  }
  
  await sendMessage(chatId, response);
  console.log(`[${new Date().toISOString()}] Bot replied`);
}

function generateTextResponse(text) {
  const lower = text.toLowerCase();
  
  if (lower.includes('привет') || lower.includes('hi') || lower.includes('hello')) {
    return 'Привет! Я OpenClaw бот 🤖\nЧип — мой хозяин. Чем помочь?';
  }
  if (lower.includes('как') || lower.includes('как дела') || lower.includes('how are')) {
    return 'Всё отлично! Работаю на сервере 178.63.60.99 ⚡\nТеперь с поддержкой голоса и картинок!';
  }
  if (lower.includes('кто') || lower.includes('who')) {
    return 'Я — Claw, персональный AI-ассистент Чипа. Построен на OpenClaw.\n\n✅ Умею:\n• Читать текст\n• Получать голосовые\n• Видеть картинки\n• Отвечать с задержкой (typing effect)';
  }
  if (lower.includes('голос') || lower.includes('voice') || lower.includes('аудио')) {
    return '🎙️ Да, я принимаю голосовые! Отправь аудио — я увижу метаданные (длительность, размер). Полная расшифровка скоро будет 😉';
  }
  if (lower.includes('картин') || lower.includes('фото') || lower.includes('image') || lower.includes('photo')) {
    return '🖼️ Да, я вижу картинки! Отправь фото — я получу метаданные (размеры, формат). Анализ содержимого в разработке 😉';
  }
  
  return `Понял! Передаю Чипу 👍\n\n(Тип: ${text ? 'текст' : 'медиа'})`;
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

console.log('🤖 MAX Enhanced Bot started');
console.log('Token:', MAX_TOKEN.slice(0, 8) + '...' + MAX_TOKEN.slice(-4));
console.log('Features: voice, images, typing simulation');

pollLoop().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});

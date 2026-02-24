const POLL_INTERVAL_MS = 2000;

export default async function createMaxChannel({ config, api }) {
  const accounts = config?.accounts || {};
  const stopFns = [];
  const seenMessageIds = new Set();

  async function sendMessage(account, chatId, text) {
    const res = await fetch(`${account.apiBaseUrl || 'https://platform-api.max.ru'}/messages?chat_id=${chatId}`, {
      method: 'POST',
      headers: {
        'Authorization': account.apiToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, notify: true }),
    });
    if (!res.ok) throw new Error(`Send failed: ${res.status}`);
    return res.json();
  }

  async function pollAccount(accountId, account) {
    if (account.enabled === false) return;
    
    let lastTs = 0;
    let running = true;
    const stop = () => { running = false; };
    stopFns.push(stop);

    while (running) {
      try {
        const url = new URL(`${account.apiBaseUrl || 'https://platform-api.max.ru'}/updates`);
        if (lastTs) url.searchParams.set('offset', String(lastTs));

        const res = await fetch(url.toString(), {
          headers: { 'Authorization': account.apiToken },
        });

        if (!res.ok) {
          await new Promise(r => setTimeout(r, 5000));
          continue;
        }

        const data = await res.json();
        
        for (const update of data.updates || []) {
          if (update.timestamp <= lastTs) continue;
          lastTs = update.timestamp;

          const msg = update.message;
          if (!msg || msg.sender?.is_bot) continue;

          const msgId = msg.body?.mid || String(update.timestamp);
          if (seenMessageIds.has(msgId)) continue;
          seenMessageIds.add(msgId);

          const chatId = msg.recipient?.chat_id ? `c:${msg.recipient.chat_id}` : `u:${msg.recipient?.user_id}`;
          
          api.emitInbound({
            channel: 'max',
            accountId,
            chatId,
            senderId: String(msg.sender?.user_id || 'unknown'),
            senderName: msg.sender?.first_name || msg.sender?.username || 'Unknown',
            text: msg.body?.text || '[media]',
            messageId: msgId,
          });
        }
      } catch (err) {
        console.error(`[MAX ${accountId}] Poll error:`, err.message);
        await new Promise(r => setTimeout(r, 5000));
      }
      
      await new Promise(r => setTimeout(r, account.pollIntervalMs || POLL_INTERVAL_MS));
    }
  }

  // Start polling for all enabled accounts
  for (const [accountId, account] of Object.entries(accounts)) {
    pollAccount(accountId, account);
  }

  return {
    id: 'max',
    meta: {
      label: 'MAX',
      selectionLabel: 'MAX Messenger (RF)',
    },
    capabilities: {
      chatTypes: ['direct', 'group'],
      supportsMedia: true,
    },
    async sendText({ accountId, chatId, text }) {
      const account = accounts[accountId] || Object.values(accounts)[0];
      if (!account) throw new Error('No MAX account configured');
      
      const targetId = chatId.startsWith('c:') ? chatId.slice(2) : chatId.slice(2);
      await sendMessage(account, targetId, text);
      return { ok: true };
    },
    stop() {
      for (const stop of stopFns) stop();
    },
  };
}

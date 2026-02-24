import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";

const POLL_INTERVAL_MS = 3000;
const MAX_SEEN_IDS = 10000;

let pluginRuntime = null;
let pluginConfig = null;
let pluginLogger = null;

// Convert Markdown to MAX HTML format
function markdownToMaxHtml(text) {
  if (!text) return text;
  // Bold: **text** -> <b>text</b>
  text = text.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  // Italic: *text* -> <i>text</i> (single asterisk, not double)
  text = text.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<i>$1</i>');
  // Code: `text` -> <code>text</code>
  text = text.replace(/`([^`]+?)`/g, '<code>$1</code>');
  // Strikethrough: ~~text~~ -> <s>text</s>
  text = text.replace(/~~(.+?)~~/g, '<s>$1</s>');
  // Links: [text](url) -> <a href="url">text</a>
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return text;
}

// Helper: send message to MAX
async function sendToMax(account, chatId, text, options = {}) {
  const baseUrl = account.apiBaseUrl || 'https://platform-api.max.ru';
  const url = `${baseUrl}/messages?chat_id=${chatId}&access_token=${account.apiToken}`;
  const body = { text, notify: options.notify ?? true };
  
  if (options.attachments) body.attachments = options.attachments;
  if (options.format) body.format = options.format;
  
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

// Build inbound context and dispatch to agent
async function processMaxMessage(message, cfg, log) {
  try {
    if (!pluginRuntime) {
      log?.error?.('[MAX] Plugin runtime not available');
      return;
    }

    const runtime = pluginRuntime;
    const chatId = message.chatId;
    const senderId = message.senderId;
    const senderName = message.senderName;
    const text = message.text;
    const accountId = message.accountId || 'default';
    const timestamp = Date.now();
    
    // Resolve agent route
    let route = runtime.channel.routing.resolveAgentRoute({
      cfg,
      channel: 'max',
      accountId,
      from: `max:${senderId}`,
      chatType: 'direct',
    });
    
    // Override sessionKey to use MAX-specific session
    route = { ...route, sessionKey: `agent:main:max:${senderId}`, model: 'minimax/MiniMax-M2.5-highspeed' };
    
    log?.info?.(`[MAX] Route resolved: sessionKey=${route.sessionKey}, agentId=${route.agentId}`);
    
    // Get store path
    const storePath = runtime.channel.session.resolveStorePath(cfg.session?.store, { agentId: route.agentId });
    
    // Format envelope options
    const envelopeOptions = runtime.channel.reply.resolveEnvelopeFormatOptions(cfg);
    
    // Get previous timestamp for context
    const previousTimestamp = runtime.channel.session.readSessionUpdatedAt({
      storePath,
      sessionKey: route.sessionKey,
    });
    
    // Format inbound envelope
    const body = runtime.channel.reply.formatInboundEnvelope({
      channel: 'MAX',
      from: senderName || `user:${senderId}`,
      timestamp,
      body: text,
      chatType: 'direct',
      sender: { id: senderId, name: senderName },
      previousTimestamp,
      envelope: envelopeOptions,
    });
    
    // Finalize inbound context
    const ctx = runtime.channel.reply.finalizeInboundContext({
      Body: body,
      BodyForAgent: text,
      RawBody: text,
      CommandBody: text,
      From: `max:${chatId}`,
      To: `max:${chatId}`,
      SessionKey: route.sessionKey,
      AccountId: accountId,
      ChatType: 'direct',
      ConversationLabel: senderName || `user:${senderId}`,
      SenderId: senderId,
      SenderName: senderName,
      Provider: 'max',
      Surface: 'max',
      MessageSid: message.messageId,
      Timestamp: timestamp,
      OriginatingChannel: 'max',
      OriginatingTo: `max:${chatId}`,
    });
    
    log?.info?.(`[MAX] Context finalized: From=${ctx.From}, SessionKey=${ctx.SessionKey}`);
    
    // Record session metadata
    await runtime.channel.session.recordSessionMetaFromInbound({
      storePath,
      sessionKey: ctx.SessionKey || route.sessionKey,
      ctx,
    }).catch(err => {
      log?.warn?.(`[MAX] Failed to record session meta: ${err.message}`);
    });
    
    // Update last route for delivery
    await runtime.channel.session.updateLastRoute({
      storePath,
      sessionKey: route.mainSessionKey || route.sessionKey,
      deliveryContext: {
        channel: 'max',
        to: chatId,
        accountId,
      },
      ctx,
    }).catch(err => {
      log?.warn?.(`[MAX] Failed to update last route: ${err.message}`);
    });
    
    // Get MAX account config for sending replies
    const maxAccount = cfg?.channels?.max?.accounts?.[accountId];
    
    // Create dispatcher options for sending replies back to MAX
    const dispatcherOptions = {
      deliver: async (payload, info) => {
        const replyText = payload?.text;
        if (!replyText) return;
        
        try {
          // Convert Markdown to HTML for MAX
          const htmlText = markdownToMaxHtml(replyText);
          log?.info?.(`[MAX] Delivering reply (${info?.kind || 'final'}) to ${chatId}: ${htmlText.substring(0, 50)}...`);
          await sendToMax(maxAccount, chatId, htmlText, { format: 'html' });
        } catch (err) {
          log?.error?.(`[MAX] Failed to send reply: ${err.message}`);
        }
      },
      sendTyping: async () => {
        // MAX doesn't have typing indicator API
      },
    };
    
    // Dispatch to agent
    log?.info?.('[MAX] Dispatching to agent...');
    
    await runtime.channel.reply.dispatchReplyWithBufferedBlockDispatcher({
      ctx,
      cfg,
      dispatcherOptions,
      replyOptions: {
        channel: 'max',
        accountId,
      },
    });
    
    log?.info?.('[MAX] Message processed successfully');
    
  } catch (err) {
    log?.error?.(`[MAX] Process error: ${err.message}\n${err.stack}`);
  }
}

// startAccount returns a Promise that resolves ONLY when the channel stops
async function startMaxAccount(ctx) {
  const { account, accountId, cfg, log, abortSignal, setStatus } = ctx;
  const accCfg = account?.config || account;
  const accId = accountId || 'default';
  
  pluginConfig = cfg;
  
  if (!accCfg?.apiToken) {
    throw new Error(`[MAX ${accId}] Missing apiToken in config`);
  }
  
  log?.info?.(`[MAX ${accId}] Starting polling`);
  
  let lastMarker = null;
  const seenMessageIds = new Set();
  
  setStatus?.({
    accountId: accId,
    running: true,
    configured: true,
    enabled: true,
  });
  
  while (!abortSignal?.aborted) {
    try {
      const baseUrl = accCfg.apiBaseUrl || 'https://platform-api.max.ru';
      const url = new URL(`${baseUrl}/updates`);
      url.searchParams.set('access_token', accCfg.apiToken);
      url.searchParams.set('timeout', '25');
      url.searchParams.set('types', 'message_created');
      if (lastMarker) url.searchParams.set('marker', String(lastMarker));

      log?.debug?.(`[MAX ${accId}] Polling...`);

      const res = await fetch(url.toString(), {
        signal: abortSignal || AbortSignal.timeout(30000),
      });

      if (!res.ok) {
        log?.error?.(`[MAX ${accId}] Poll HTTP error: ${res.status}`);
        await sleep(5000, abortSignal);
        continue;
      }

      const data = await res.json();
      log?.debug?.(`[MAX ${accId}] Got ${data.updates?.length || 0} updates`);
      
      for (const update of data.updates || []) {
        const msg = update.message;
        if (!msg || msg.sender?.is_bot) continue;

        const msgId = msg.body?.mid || `${update.update_id || Date.now()}`;
        if (seenMessageIds.has(msgId)) continue;
        
        seenMessageIds.add(msgId);
        if (seenMessageIds.size > MAX_SEEN_IDS) {
          const first = seenMessageIds.values().next().value;
          seenMessageIds.delete(first);
        }

        const chatId = msg.recipient?.chat_id 
          ? String(msg.recipient.chat_id)
          : String(msg.sender?.user_id);

        const text = msg.body?.text || '';
        
        log?.info?.(`[MAX ${accId}] Message from ${msg.sender?.name || 'unknown'}: ${text.substring(0, 50)}`);

        await processMaxMessage({
          accountId: accId,
          chatId,
          senderId: String(msg.sender?.user_id || 'unknown'),
          senderName: msg.sender?.name || msg.sender?.username || 'Unknown',
          text: text || '[медиа]',
          messageId: msgId,
        }, cfg, log);
      }

      if (data.marker) lastMarker = data.marker;

    } catch (err) {
      if (err.name === 'AbortError') {
        log?.info?.(`[MAX ${accId}] Polling aborted`);
        break;
      }
      log?.error?.(`[MAX ${accId}] Poll error: ${err.message}`);
      await sleep(5000, abortSignal);
    }
    
    await sleep(POLL_INTERVAL_MS, abortSignal);
  }
  
  log?.info?.(`[MAX ${accId}] Polling stopped`);
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

const maxPlugin = {
  id: 'max',
  meta: {
    id: 'max',
    label: 'MAX',
    selectionLabel: 'MAX Messenger (RF)',
    docsPath: '/channels/max',
    docsLabel: 'max',
    blurb: 'MAX messenger via platform-api.max.ru',
  },
  capabilities: {
    chatTypes: ['direct', 'group'],
    supportsMedia: true,
    supportsThreads: false,
    supportsReactions: false,
  },
  config: {
    listAccountIds: (cfg) => Object.keys(cfg?.channels?.max?.accounts || {}),
    resolveAccount: (cfg, id) => cfg?.channels?.max?.accounts?.[id || 'default'],
  },
  outbound: {
    deliveryMode: 'direct',
    async sendText({ cfg, accountId, chatId, text }) {
      const acc = cfg?.channels?.max?.accounts?.[accountId || 'default'];
      if (!acc) return { ok: false, error: 'Account not found' };
      
      const targetId = chatId?.replace(/^max:/, '');
      const htmlText = markdownToMaxHtml(text);
      const result = await sendToMax(acc, targetId, htmlText, { format: 'html' });
      return { ok: true, messageId: result?.message?.body?.mid };
    },
  },
  gateway: {
    startAccount: startMaxAccount,
    
    async stopAccount(ctx) {
      ctx.log?.info?.(`[MAX ${ctx.accountId || 'default'}] Stop requested`);
    },
    
    async probeAccount(ctx) {
      const { account, log } = ctx;
      const cfg = account?.config || account;
      
      try {
        const baseUrl = cfg.apiBaseUrl || 'https://platform-api.max.ru';
        const url = `${baseUrl}/me?access_token=${cfg.apiToken}`;
        const res = await fetch(url, {
          signal: AbortSignal.timeout(5000),
        });
        
        if (!res.ok) {
          return { ok: false, error: `HTTP ${res.status}` };
        }
        
        const data = await res.json();
        return { 
          ok: true, 
          probe: { 
            username: data.username || 'max-bot',
            name: data.name || 'MAX Bot'
          }
        };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
  },
};

const plugin = {
  id: 'max',
  name: 'MAX Messenger',
  description: 'MAX messenger channel plugin via platform-api.max.ru',
  configSchema: emptyPluginConfigSchema(),
  register(api) {
    pluginRuntime = api.runtime;
    pluginConfig = api.config;
    pluginLogger = api.logger;
    
    const hasDispatcher = !!pluginRuntime?.channel?.reply?.dispatchReplyWithBufferedBlockDispatcher;
    const hasRouting = !!pluginRuntime?.channel?.routing?.resolveAgentRoute;
    const hasSession = !!pluginRuntime?.channel?.session?.resolveStorePath;
    
    api.logger?.info?.('[MAX] Plugin registering');
    api.logger?.info?.(`[MAX] Runtime: dispatcher=${hasDispatcher}, routing=${hasRouting}, session=${hasSession}`);
    
    api.registerChannel({ plugin: maxPlugin });
  },
};

export default plugin;

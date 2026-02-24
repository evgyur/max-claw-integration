---
name: max-messenger
description: Полная интеграция мессенджера MAX (VK/Mail.ru) с OpenClaw. Позволяет общаться с AI-ассистентом через MAX messenger на русском языке.
metadata:
  clawdbot:
    emoji: 📱
    command: /max
---

# MAX Messenger — Канал для OpenClaw

Плагин для подключения российского мессенджера MAX к OpenClaw. Поддерживает полный цикл: получение сообщений через long polling, обработку AI-агентом, отправку ответов с форматированием.

## 🚀 Быстрый старт

### 1. Получить API токен

1. Зайди в MAX → Настройки → Боты
2. Создай нового бота или используй существующего
3. Скопируй API токен

### 2. Добавить в конфиг OpenClaw

```json
{
  "channels": {
    "max": {
      "enabled": true,
      "accounts": {
        "default": {
          "apiToken": "ТВОЙ_ТОКЕН",
          "apiBaseUrl": "https://platform-api.max.ru"
        }
      }
    }
  },
  "plugins": {
    "entries": {
      "max": {
        "enabled": true,
        "source": "/путь/к/skills/max-messenger/scaffold/openclaw-max-channel"
      }
    }
  }
}
```

### 3. Перезапустить Gateway

```bash
openclaw gateway stop
openclaw gateway
```

## ⚙️ Настройка модели

По умолчанию MAX использует модель `minimax/MiniMax-M2.5-highspeed` для быстрых ответов.

Чтобы изменить модель, отредактируй строку 70 в файле:
`scaffold/openclaw-max-channel/index.js`

```javascript
route = { ...route, sessionKey: `agent:main:max:${senderId}`, model: 'minimax/MiniMax-M2.5-highspeed' };
```

Замени `minimax/MiniMax-M2.5-highspeed` на нужную модель:
- `openai-codex/gpt-5.3-codex` — мощная, но медленнее
- `kimi-coding/k2p5` — Kimi для кодинга
- `anthropic/claude-sonnet-4` — Claude

## 📝 Особенности

### Форматирование
- Автоматическая конвертация Markdown → HTML
- `**жирный**` → `<b>жирный</b>`
- `*курсив*` → `<i>курсив</i>`
- `` `код` `` → `<code>код</code>`
- `[ссылка](url)` → `<a href="url">ссылка</a>`

### Сессии
- Каждый пользователь получает **отдельную сессию**
- История не смешивается с Telegram
- SessionKey: `agent:main:max:{userId}`

### Polling
- Long polling с timeout 25 секунд
- Автоматический reconnect при ошибках
- Дедупликация сообщений (до 10000 ID в памяти)

## 🔧 Структура плагина

```
scaffold/openclaw-max-channel/
├── index.js          # Основной код плагина
├── package.json      # Зависимости (только openclaw/plugin-sdk)
└── openclaw.plugin.json  # Манифест плагина
```

## 📊 Логирование

Все события логируются с префиксом `[MAX]`:

```
[MAX] Plugin registering
[MAX default] Starting polling
[MAX default] Message from Евгений: Привет!
[MAX] Route resolved: sessionKey=agent:main:max:12345
[MAX] Dispatching to agent...
[MAX] Delivering reply (final) to 12345: Привет! Чем могу помочь?
[MAX] Message processed successfully
```

## ⚠️ Известные ограничения

1. **Нет typing indicator** — MAX API не поддерживает
2. **Нет реакций** — MAX API не поддерживает
3. **Нет тредов** — только прямые сообщения и группы
4. **Rate limit** — 30 запросов/сек на бота

## 🐛 Troubleshooting

### Бот не отвечает
1. Проверь логи: `grep MAX /tmp/openclaw-*/openclaw-*.log | tail -20`
2. Убедись что токен правильный
3. Проверь что плагин enabled в конфиге

### Ответ приходит медленно
1. Смени модель на более быструю (mmfast)
2. Проверь что агент не использует browser tool (на headless серверах не работает)

### Форматирование не работает
Убедись что в `sendToMax` передаётся `{ format: 'html' }`

## 📚 API Reference

### MAX Platform API
- Документация: https://platform-api.max.ru/docs
- Endpoint: `https://platform-api.max.ru`
- Auth: Bearer token в query string (`?access_token=...`)

### Основные методы
- `GET /updates` — long polling для получения сообщений
- `POST /messages` — отправка сообщений
- `GET /me` — информация о боте

## 📄 Лицензия

MIT — используй как хочешь.

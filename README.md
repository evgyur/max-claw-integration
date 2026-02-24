# MAX Messenger Plugin для OpenClaw

Плагин для интеграции российского мессенджера MAX с OpenClaw.

## Установка

```bash
# Добавь в openclaw.json:
{
  "plugins": {
    "entries": {
      "max": {
        "enabled": true,
        "source": "./skills/max-messenger/scaffold/openclaw-max-channel"
      }
    }
  },
  "channels": {
    "max": {
      "enabled": true,
      "accounts": {
        "default": {
          "apiToken": "YOUR_TOKEN",
          "apiBaseUrl": "https://platform-api.max.ru"
        }
      }
    }
  }
}
```

## Документация

См. [SKILL.md](./SKILL.md) для полной документации на русском языке.

## Структура

```
├── SKILL.md                    # Документация (RU)
├── README.md                   # Этот файл
├── scaffold/
│   └── openclaw-max-channel/
│       ├── index.js            # Основной код плагина
│       ├── package.json        # Зависимости
│       └── openclaw.plugin.json # Манифест
├── references/                 # Справочные материалы
└── scripts/                    # Вспомогательные скрипты
```

## Авторы

- OpenClaw Team
- Chip (@ChipCR)

## 📖 История создания

Хотите узнать как мы это делали? Читайте [HISTORY.md](./HISTORY.md) или откройте [HISTORY.html](./HISTORY.html) для красивой презентации!

*Спойлер: было весело (и немного больно)*

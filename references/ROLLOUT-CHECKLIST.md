# MAX Rollout Checklist

## Pre-prod
- [ ] Plugin manifest validates
- [ ] Config schema accepted by `gateway config.get`
- [ ] Base URL set to `https://platform-api.max.ru`
- [ ] Auth header verified (`Authorization: <token>` by default)
- [ ] Webhook secret set and validated
- [ ] Canary chat selected
- [ ] Alerting in place for send failures and 429 spikes

## Canary
- [ ] 24h canary run with low traffic
- [ ] Error rate < 1%
- [ ] No duplicate inbound messages
- [ ] No message loss observed
- [ ] Throughput stays below 30 rps target

## Production
- [ ] Enable for target accounts/chats
- [ ] Monitor logs/metrics for 48h
- [ ] Keep rollback toggle ready (`channels.max.accounts.*.enabled=false`)

## Rollback
- [ ] Disable MAX accounts
- [ ] Keep plugin installed for postmortem
- [ ] Export logs and incident summary

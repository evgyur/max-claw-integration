# MAX ↔ OpenClaw Implementation Plan

## Objective
Ship a robust OpenClaw channel plugin for MAX messenger with safe inbound/outbound message handling.

## Phase 1 (MVP)
- Outbound: `sendText` -> MAX `POST /messages?chat_id=...` (or `user_id=...`)
- Inbound: webhook receiver forwards events to `max.ingest`
- Dedupe: drop duplicate updates by stable key (`update_id/message_id/timestamp`)
- Account config: `channels.max.accounts.<id>`

## Phase 2 (Stability)
- Retry policy for 429/503/5xx with exponential backoff + jitter
- Webhook secret validation via `X-Max-Bot-Api-Secret`
- Health checks + metrics (inbound/outbound/error/latency)
- Structured logs with request ids and account ids
- Respect MAX guideline ~30 rps per bot endpoint

## Phase 3 (UX)
- Reply mapping (`link` object) once exact schema is validated in staging
- Optional media handling via upload/message attachments API
- Message action support (edit/delete) using `PUT /messages` and `DELETE /messages`

## Architecture Contract
- Plugin id: `max`
- Config section: `channels.max`
- Runtime integration: `api.registerChannel`, `api.registerGatewayMethod`
- No hardcoded tokens; all secrets in config/env

## Deployment steps
1. Install plugin (link mode in dev)
2. Enable plugin
3. Add `channels.max` config (`apiBaseUrl=https://platform-api.max.ru`, authMode `raw`)
4. Restart gateway
5. Configure MAX webhook subscription (`POST /subscriptions`) to relay endpoint
6. Run test matrix and canary on one chat

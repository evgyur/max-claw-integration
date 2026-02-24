# MAX Channel Test Matrix

## Functional
- [ ] DM inbound text reaches agent (recipient `user_id`)
- [ ] Group inbound text reaches agent (recipient `chat_id`)
- [ ] Outbound message delivery works via `POST /messages`
- [ ] Text > 4000 chars is split and delivered in order

## Reliability
- [ ] Duplicate webhook event is ignored
- [ ] MAX 429 triggers retry/backoff
- [ ] MAX 503/5xx triggers retry/backoff
- [ ] Timeout path returns clear error

## Security
- [ ] Invalid/missing `X-Max-Bot-Api-Secret` rejected
- [ ] Token not logged in plaintext
- [ ] Authorization header mode (`raw`/`bearer`) works as configured
- [ ] Unauthorized sender policies still enforced by OpenClaw

## Recovery
- [ ] Gateway restart keeps plugin healthy
- [ ] Temporary MAX outage recovers without manual restart
- [ ] Polling fallback (`GET /updates`, if enabled) resumes after webhook downtime

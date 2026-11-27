#!/usr/bin/env bash
# Sample requests. Usage: BASE=http://localhost:3000 bash docs/requests.sh
BASE=${BASE:-http://localhost:3000}
H='content-type: application/json'
T='x-tenant-id: tenant-a'
WEBHOOK_SECRET=${WEBHOOK_SECRET:-dev_webhook_secret}   # must match the server's WEBHOOK_SECRET

# Sends a signed webhook: signature = HMAC-SHA256 of the exact body, hex encoded
webhook() {
  local sig
  sig=$(printf '%s' "$1" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" | sed 's/^.* //')
  curl -s -X POST "$BASE/api/v1/webhooks/provider" -H "$H" -H "x-webhook-signature: $sig" -d "$1"; echo
}

echo "== create message"
RES=$(curl -s -X POST "$BASE/api/v1/messages" -H "$H" -H "$T" \
  -d '{"tenantId":"tenant-a","conversationId":"conv-100","to":"+919876543210","text":"Your order has shipped"}')
echo "$RES"
ID=$(echo "$RES" | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.id')

echo "== webhook DELIVERED (saved + queued, 202)"
webhook "{\"eventId\":\"evt-001\",\"messageId\":\"$ID\",\"status\":\"DELIVERED\",\"occurredAt\":\"2026-10-16T08:30:00.000Z\"}"

echo "== same eventId again (duplicate, no second effect)"
webhook "{\"eventId\":\"evt-001\",\"messageId\":\"$ID\",\"status\":\"DELIVERED\",\"occurredAt\":\"2026-10-16T08:30:00.000Z\"}"

echo "== late SENT after DELIVERED (out of order, ignored by the worker)"
webhook "{\"eventId\":\"evt-002\",\"messageId\":\"$ID\",\"status\":\"SENT\",\"occurredAt\":\"2026-10-16T08:29:00.000Z\"}"

sleep 2 # the worker applies queued events asynchronously

echo "== get message"
curl -s "$BASE/api/v1/messages/$ID" -H "$T"; echo

echo "== list conversation (page of 1)"
curl -s "$BASE/api/v1/conversations/conv-100/messages?limit=1" -H "$T"; echo

echo "== invalid payload (400)"
webhook '{"eventId":"x","status":"NOPE"}'

echo "== unknown message (404)"
webhook '{"eventId":"evt-9","messageId":"msg_unknown","status":"SENT","occurredAt":"2026-10-16T08:30:00.000Z"}'

echo "== unsigned webhook (401)"
curl -s -X POST "$BASE/api/v1/webhooks/provider" -H "$H" -d '{"eventId":"x"}'; echo

echo "== health"
curl -s "$BASE/health"; echo

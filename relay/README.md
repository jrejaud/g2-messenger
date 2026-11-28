# Messenger relay

Beeper Desktop's local API only listens on the computer where Beeper runs. This relay runs next to it and gives the lens (a WebView in the Even app) a single authenticated `wss` endpoint. Telegram does not use it.

## Run

Node 22.6+ (type stripping built in). One dependency: `ws`.

```sh
cd relay && npm install
BEEPER_TOKEN=... RELAY_TOKEN=... npm start     # node --experimental-strip-types src/server.ts
```

| Env | Required | Default | Meaning |
|---|---|---|---|
| `BEEPER_URL` | no | `http://127.0.0.1:23373` | Beeper Desktop API base URL |
| `BEEPER_TOKEN` | yes | | Beeper Desktop access token (Settings, Developers) |
| `RELAY_TOKEN` | yes | | Shared secret the lens sends in its first frame (never in the URL) |
| `PORT` | no | `8787` | Listen port |
| `HOST` | no | `127.0.0.1` | Listen address; keep loopback and put TLS in front |

Typecheck: `npm run typecheck`. Health: `GET /health` returns `{"ok":true,"beeper":true}` (`beeper` is false when Beeper Desktop is unreachable or rejects the token).

Read-only live check against a real Beeper (prints network, kind and unread only, never sends):

```sh
BEEPER_URL=... BEEPER_TOKEN=... node --experimental-strip-types scripts/live-check.ts
```

## TLS (tailscale serve)

The Even WebView needs `wss://`. On the machine running the relay:

```sh
tailscale serve --bg --https=443 http://127.0.0.1:8787
# lens URL: wss://<machine>.<tailnet>.ts.net/
```

Gotcha from earlier Even work: the WebView has not always resolved MagicDNS names. If `wss://<name>` never connects, test the name from the phone first.

## Wire protocol

JSON text frames over one WebSocket.

```
client -> relay   {t:'auth', token}                       first frame, within 10 s
relay  -> client  {t:'ready', online}                     accepted (online = Beeper event stream is up)
                  {t:'error', error:'unauthorized'}       then close code 4401
client -> relay   {id, op:'chats',    limit}
                  {id, op:'messages', chatId, limit, before?}   oldest first; before = message id
                  {id, op:'send',     chatId, text}
                  {id, op:'react',    chatId, messageId, emoji}
                  {id, op:'markRead', chatId}
                  {id, op:'media',    chatId, messageId}        photo only, <= 25 MB
relay  -> client  {id, ok:true, data} | {id, ok:false, error}
                  chats -> Chat[]   messages -> Message[]   send -> Message   react/markRead -> null
                  media -> {contentType, base64} | null
relay  -> client  {t:'message', message, chat}            new incoming message (own sends are not pushed)
                  {t:'status', online}                    Beeper event stream up/down
```

`Chat` and `Message` are the shapes in `src/core/types.ts`. Network names are display names ("Google Messages" is "SMS"); a read-only group is reported as `channel`.

Delivery of pushes is at-most-once (Beeper's own guarantee); the client refetches `chats` after a reconnect.

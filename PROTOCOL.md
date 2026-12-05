# SMS Forwarder Mini App ↔ phone protocol (v1)

The Mini App (static page on GitHub Pages) talks to the Android phone through a jprq
HTTPS relay. jprq terminates TLS and forwards plain TCP, so **every request and reply is
end-to-end encrypted** with a key only the phone and the user's Telegram know.

## Pairing code and key

- Pairing code: 24 characters from the alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`
  (32 symbols, no I/O/0/1), 120 bits of randomness, generated on the phone with SecureRandom.
- Shown as six groups of four: `K7QF-9MZT-4HXB-W2DN-6RCA-P8VE`.
- Normalising user input: uppercase, drop every character not in the alphabet. Exactly 24 must remain.
- Key: `HKDF-SHA256(ikm = UTF-8(normalised code), salt = UTF-8("sms-forwarder-miniapp-v1"), info = UTF-8("aes-256-gcm"), L = 32)`.
- QR payload: `smsfwd:1:<normalised code>:<relay host>`.
- Mini App storage: Telegram `SecureStorage` (Keychain/Keystore) if available, else
  `DeviceStorage`, else `localStorage`. Keys: `pair_code`, `relay_host`.

## Opening the Mini App

The bot sets the chat's menu button (`setChatMenuButton`, type `web_app`, text `SMS`) and sends
inline `web_app` buttons with the URL

    https://donishmand23.github.io/sms-mini-app/?relay=<relay host>

`relay host` is the jprq hostname, e.g. `sms-donish.ux.live` (no scheme). The Mini App uses the
`relay` query parameter, or the stored `relay_host` when there is none. When both are hosts of the
same phone (see "Relay host failover") it starts with the stored one, the last host that worked.
A host is stored only after a verified encrypted reply came from it.

## Relay host failover

jprq frees a tunnel only when its event connection reaches EOF. If the phone vanishes without
closing (Wi‑Fi dropped, carrier NAT expired, reset), jprq keeps the subdomain "busy" and routes
visitors to the dead tunnel until the server restarts. So the phone may be on one of three hosts.

**Candidates.** For a host `<sub>.<domain>`: `<base>` is `<sub>` without a trailing `-2` or `-3`;
the candidates are `<base>`, `<base>-2`, `<base>-3` on the same domain, in that order, leaving out
any whose subdomain would exceed 38 characters. `sms-donish-2.ux.live` →
`sms-donish.ux.live`, `sms-donish-2.ux.live`, `sms-donish-3.ux.live`. IP addresses and dotless
hosts have no alternatives. A configured subdomain should not itself end in `-2` or `-3`.

**Phone.**
- Opens the configured subdomain (the base); on `subdomain is busy` it tries the next candidate.
- While on `-2`/`-3` it tries every 10 minutes to open the base; once that opens it updates the
  links (menu button) and closes the fallback tunnel.
- The tunnel lives on cellular when there is any (Wi‑Fi toggling never touches it), with Wi‑Fi or
  whatever the default network is as fallback. Moving between networks opens the new tunnel first
  (on another candidate, since the old one still holds its subdomain), then closes the old one.
- Every tunnel it drops on purpose is closed gracefully (FIN, then waiting for the server's FIN),
  and it writes one ignored byte on the event connection every 25 s so carrier NAT keeps it alive.

**Mini App.**
1. Requests go to the current host (the last one that worked).
2. If a request fails with no answer, a timeout, an unverifiable reply or `401 bad-key`, it sends
   `GET /v1/ping` to all other candidates at once (4 s timeout) and tries the ones that answer `ok`,
   in the order they answered.
3. A candidate is ours only once an encrypted reply verifies; it then becomes the current host and
   is stored as `relay_host`. A `401 bad-key` from a candidate means another phone: keep looking.
   An encrypted error (`forbidden`, `stale`, …) does come from our phone: switch, then show it.
4. If no candidate verifies, the original error stands: `401 bad-key` from the current host still
   means the pairing changed; anything else is "phone offline".
5. `status`, `list`, `calls`, `thread` and `contacts` are re-sent on the new host. `send` is not (the first
   attempt may have reached the phone): the new host is proven with `status` and the send fails
   with "not confirmed", so the user can retry.
6. The offline probe pings all candidates (the current host with the usual 7 s timeout) and, when
   paired, proves a new host with `status` before switching.

## Transport

- `POST https://<relay host>/v1`, header `Content-Type: text/plain` (a CORS "simple request",
  so there is no preflight). Body: the request envelope.
- Envelope: `base64url(iv) + "." + base64url(ciphertext || 16-byte GCM tag)`, base64url without padding,
  iv = 12 random bytes, AES-256-GCM, tag 128 bits.
- Request AAD: UTF-8 `"sms-fwd/v1/req"`.
- Response AAD: UTF-8 `"sms-fwd/v1/res/" + n` where `n` is the request's nonce (binds reply to request).
- The phone answers every request with `Access-Control-Allow-Origin: https://donishmand23.github.io`,
  `Cache-Control: no-store`, `Connection: close`, and answers `OPTIONS` with 204 and
  `Access-Control-Allow-Methods: POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type`.
- Plain-text (unencrypted) error replies, used only when the phone can't decrypt:
  - `401` body `bad-key`: the envelope did not decrypt (wrong or reset pairing). Mini App shows pairing.
  - `400` body `bad-request`: malformed envelope, body over 64 KB.
- `GET /v1/ping` → `200` body `ok` (unencrypted, reveals nothing; used for "phone online?" and to
  find the phone's current relay host).
- Any other path → `404`.

### Request plaintext (JSON)

```json
{"v":1,"ts":1796477587000,"n":"<16 random bytes, base64url>","initData":"<Telegram.WebApp.initData>","op":"list","args":{}}
```

Phone checks, in order (any failure → encrypted `{"ok":false,"error":"<code>"}` with HTTP 200 unless noted):
1. Decrypts (else plain 401 `bad-key`).
2. `v == 1`; `|now - ts| <= 120 s` (`stale`); `n` not seen in the last 10 minutes (`replay`).
3. `initData` valid: HMAC-SHA256 check with the bot token (secret = HMAC_SHA256(key="WebAppData", msg=bot token);
   hash = hex HMAC_SHA256(key=secret, msg=data-check-string), data-check-string = all fields except `hash`
   (and the value as URL-decoded), sorted by key, `key=value` joined by `\n`); `auth_date` within 24 h;
   `user.id` equals the configured chat ID (`forbidden`). If the Mini App was opened outside Telegram
   (empty initData) → `forbidden`.

### Response plaintext (JSON)

`{"ok":true,"data":{...}}` or `{"ok":false,"error":"<code>","message":"<human text>"}`.

## Operations

All times are Unix milliseconds. Numbers: `number` is display formatting (`+90 537 409 78 26`),
`raw` is what to send to.

### `status` →
```json
{"device":"Xiaomi 11 Lite 5G NE",
 "battery":{"percent":100,"charging":true,"plug":"ac|usb|wireless|none|other","full":true,"tempC":26.4,
            "health":"good|overheat|dead|over-voltage|cold"},
 "network":"wifi|cellular|none","forwarding":true,"botListening":true,"now":1796477587000,
 "net":{"wifi":{"validated":true,"rssi":-58,"level":3},
        "cellular":{"data":true,"carrier":"Turkcell","level":4,"radio":"4G|5G|3G|2G","simReady":true},"vpn":false},
 "relay":{"state":"connected|connecting|error|off","host":"sms-donish-2.ux.live","since":1796477000000},
 "forwarded":{"last":1796477500000,"today":12,"queued":0},
 "system":{"android":"14","patch":"2025-08-01","app":"1.0","bootAt":1796470000000,"appStartAt":1796476000000,
           "storageFree":51234567890,"storageTotal":118000000000},
 "health":{"readSms":true,"sendSms":true,"calls":true,"contacts":true,"batteryUnrestricted":true}}
```
Only `device`, `battery.percent`, `battery.charging`, `network`, `forwarding`, `botListening` and `now` are sent by
every phone build. Everything else is optional: older builds leave it out, and the Mini App shows a row, tile
or warning only for what it received (unknown values are shown as text, never trusted as markup).

- `battery`: `plug` is the power source (`none` = running on battery); `full` is Android's "full" state;
  `tempC` in °C; `health` may be null when Android does not report it.
- `network` is the phone's default network. `net.wifi` is absent when the phone is not on Wi‑Fi; `validated`
  false means connected without internet; `rssi` in dBm; `level` 0–4. `net.cellular.data` true means mobile
  data is up (the backup path while on Wi‑Fi); `level` 0–4; `simReady` false means the SIM cannot receive SMS.
- `relay`: the phone's own view of its jprq tunnel; `since` is when the current tunnel came up.
- `forwarded`: `last` is the time of the last SMS forwarded to Telegram (null if none yet), `today` the count
  since local midnight, `queued` the number still waiting to be forwarded.
- `system`: `patch` is the Android security patch date (`YYYY-MM-DD`), `app` the SMS Forwarder version,
  `bootAt` / `appStartAt` when the phone booted and the app's service started, storage in bytes.
- `health`: runtime permissions the app holds and whether it is exempt from battery optimisation.
- Timestamps are on the phone's clock; the Mini App measures them against `now`, not its own clock.

The Mini App shows this on its **Phone** screen (opened from the status pill above the chat list, which itself
carries the battery level and network type). It warns, in amber or red, when: the phone is not plugged in
(red at ≤ 15 %), the battery is ≥ 40 °C (red at ≥ 45 °C) or its health is not `good`, `network` is `none` or
`cellular`, Wi‑Fi is not `validated` or its level is ≤ 1, `simReady` is false, `relay.state` is not `connected`,
`forwarding` or `botListening` is false, `queued` > 0, a permission is missing, `batteryUnrestricted` is false,
free storage is under 2 GB (red under 500 MB), or `now` differs from the Mini App's clock by more than 90 s.

### `list` (args `{}`) →
```json
{"conversations":[{"key":"+905374097826","name":"Ahmet Abi","number":"+90 537 409 78 26","initials":"AA",
  "tone":3,"preview":"Akşam görüşürüz","previewKind":"text|sent|missed","time":1796477587000,
  "unread":true,"code":"482913","canReply":true}]}
```
- `key` is the conversation id (E.164 number, or the exact sender name for business senders).
- `tone` 0–7 picks the avatar tint. `code` is the latest verification code found in the latest message, or null.
- `name` is null when the number is not in contacts. `canReply` is false for business senders.
- At most 200 conversations, newest first.
- `previewKind` `missed` only appears in the mixed list (no `kind`, see below).

Args `{"kind":"sms"}` → SMS conversations only: a conversation that has nothing but missed calls is left
out, and `preview`, `previewKind`, `time`, `unread` and `code` come from its newest SMS. Without `kind` the
list is mixed, as before: SMS and missed calls together, each conversation described by its newest item.
Phone builds from before this argument ignore it and answer with the mixed list.

### `calls` (args `{"limit":300}`, optional) →
```json
{"calls":[{"id":"c123","key":"+905374097826","name":"Ahmet Abi","number":"+90 537 409 78 26",
  "raw":"+905374097826","initials":"AA","tone":3,"time":1796477587000,"unread":true,"canReply":true,"hasChat":true}]}
```
- One entry per missed call, newest first, at most `limit` (default 300).
- `key` is the conversation id of that caller, the same one `thread` and `send` take.
- `name` and `initials` are null when the number is not in contacts. `tone` 0–7 as in `list`.
- `canReply` is false when the caller is not a number that can be messaged or called back (withheld,
  unknown). `hasChat` is true when there are SMS with this number.
- There is no op to mark a call as read: `unread` is the phone's own flag.
- Phone builds without this op answer `{"ok":false,"error":"bad-op"}` (any error that is not `stale`,
  `replay` or `forbidden` is read the same way).

### `thread` (args `{"key":"...","limit":200}`) →
```json
{"conversation":{"key":"...","name":"Ahmet Abi","number":"+90 537 409 78 26","raw":"+905374097826","canReply":true},
 "items":[{"id":"sms:123","kind":"in|out|missed","body":"...","time":1796477587000,
   "status":"received|forwarded|sent|delivered|sending|failed","viaTelegram":false}]}
```
Items are oldest first. `missed` items have an empty body.

### `send` (args `{"to":"<raw number or conversation key>","body":"..."}`) →
`{"sent":true}` or `ok:false` with `error` `send-failed` and a `message`. The phone records the SMS as
sent "via Telegram". Body at most 2000 characters; `to` must contain 3–20 digits (optional leading `+`).

### `contacts` (args `{"q":"53"}`) →
```json
{"results":[{"name":"Annem","number":"+90 533 218 64 09","raw":"+905332186409","recent":1796477587000}]}
```
Up to 20 matches from phone contacts and recent conversations, matched on name or digits.

## Polling

The list screen has two tabs, **Messages** and **Calls**. The Mini App polls the one in view every 5 s
while it is visible (`list` with `kind` `sms`, or `calls`), the other one every 30 s so its unread badge stays
right, and `status` once a minute. `calls` is also fetched once when the app opens. If the phone does not
know `calls`, the Calls tab says "Update SMS Forwarder on the phone to see calls here", Messages uses the
mixed `list`, and `calls` is tried again once a minute. Missed calls count as seen (in memory only) once the
Calls tab has been looked at. It polls `thread` every
3 s while a chat is open and `status` every 5 s while the Phone screen is open, only while the page is visible. `GET /v1/ping` failing (or fetch errors) → "phone offline" state with
the last data it received (kept in memory only, so messages are never written to disk by the Mini App).

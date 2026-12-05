# SMS Forwarder — Telegram Mini App

A static web page that runs inside Telegram and lets the owner of an Android phone read and
answer that phone's SMS from a bot chat. It is the companion of the SMS Forwarder Android app.

**This site holds no data.** It is plain HTML, CSS and JavaScript served by GitHub Pages: no
server code, no analytics, no cookies, no third-party scripts other than Telegram's own
`telegram-web-app.js`. Messages are fetched from your phone, kept in memory while the page is
open and never written to disk.

## How it works

```
Telegram Mini App  ──HTTPS──►  relay (jprq tunnel)  ──TCP──►  your Android phone
        └────────── AES-256-GCM, key known only to the two ends ──────────┘
```

- The bot's menu button opens `https://donishmand23.github.io/sms-mini-app/?relay=<relay host>`.
  The relay only forwards bytes; it cannot read or alter them.
- Every request and reply is encrypted end to end. The full wire format is in
  [PROTOCOL.md](PROTOCOL.md).

## Pairing

1. On the phone open **SMS Forwarder → Settings → Telegram Mini App**. It shows a 24-character
   pairing code (six groups of four) and a QR code.
2. In the Mini App type or paste the code, or scan the QR.
3. The code never leaves your devices. Both sides derive the key from it:
   `HKDF-SHA256(code, salt "sms-forwarder-miniapp-v1", info "aes-256-gcm")` → AES-256-GCM key.
4. The Mini App stores the code in Telegram `SecureStorage` (Keychain / Keystore) when the
   client supports it, otherwise `DeviceStorage`, otherwise `localStorage`.
   **status pill → Phone → Forget pairing on this device** deletes it.

Besides the key, the phone checks Telegram's signed `initData` on every request, so only the
phone owner's Telegram account is served. Requests carry a timestamp and a one-time nonce
(no replays), and each reply is bound to its request.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup and the Content-Security-Policy |
| `app.css` | "Daylight" theme and a dark variant that follows Telegram's colour scheme |
| `app.js` | Screens: pairing, Messages and Calls tabs, chat, new SMS, offline state, phone status |
| `api.js` | Telegram bridge, storage, encrypted transport |
| `crypto.js` | HKDF + AES-GCM envelopes (WebCrypto) |
| `PROTOCOL.md` | Mini App ↔ phone protocol |

There is no build step. Any static host works; the page must be served over HTTPS.

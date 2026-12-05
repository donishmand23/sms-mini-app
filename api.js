// Telegram bridge, storage and the encrypted transport to the phone (see PROTOCOL.md).
import { AAD_REQ, aadRes, b64u, deriveKey, open, randomBytes, seal } from './crypto.js';

/** Telegram.WebApp, or a harmless stand-in when the page is opened outside Telegram. */
export const tg = (window.Telegram && window.Telegram.WebApp) || null;

export function tgAtLeast(v) {
  try { return !!tg && tg.isVersionAtLeast(v); } catch (_) { return false; }
}

/** Call a Telegram method without ever letting an unsupported client break the app. */
export function tgTry(fn) {
  try { return tg ? fn(tg) : undefined; } catch (_) { return undefined; }
}

export function haptic(kind) {
  tgTry((t) => {
    if (!tgAtLeast('6.1') || !t.HapticFeedback) return;
    if (kind === 'success' || kind === 'error' || kind === 'warning') t.HapticFeedback.notificationOccurred(kind);
    else if (kind === 'select') t.HapticFeedback.selectionChanged();
    else t.HapticFeedback.impactOccurred(kind || 'light');
  });
}

// ---------------------------------------------------------------- storage
// SecureStorage (Keychain / Keystore) -> DeviceStorage -> localStorage.

function tgStore(name) {
  if (!tgAtLeast('9.0')) return null;
  const s = tg[name];
  return s && typeof s.getItem === 'function' ? s : null;
}

function cb(run) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => finish({ err: 'timeout' }), 2500);
    try { run((err, value) => finish({ err: err || null, value })); } catch (e) { finish({ err: e }); }
  });
}

const local = {
  get(k) { try { return localStorage.getItem('smsfwd.' + k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem('smsfwd.' + k, v); return true; } catch (_) { return false; } },
  del(k) { try { localStorage.removeItem('smsfwd.' + k); } catch (_) { /* ignore */ } },
};

export const store = {
  async get(key) {
    for (const name of ['SecureStorage', 'DeviceStorage']) {
      const s = tgStore(name);
      if (!s) continue;
      const r = await cb((done) => s.getItem(key, done));
      if (!r.err && typeof r.value === 'string' && r.value) return r.value;
    }
    return local.get(key);
  },
  async set(key, value) {
    for (const name of ['SecureStorage', 'DeviceStorage']) {
      const s = tgStore(name);
      if (!s) continue;
      const r = await cb((done) => s.setItem(key, value, done));
      if (!r.err && r.value !== false) { local.del(key); return name; }
    }
    return local.set(key, value) ? 'localStorage' : null;
  },
  async remove(key) {
    for (const name of ['SecureStorage', 'DeviceStorage']) {
      const s = tgStore(name);
      if (s) await cb((done) => s.removeItem(key, done));
    }
    local.del(key);
  },
};

// ---------------------------------------------------------------- relay

/** Local development only: lets the page talk to a mock relay over http://localhost. */
const DEV_PAGE = ['localhost', '127.0.0.1'].includes(location.hostname);

/** Accepts "host", "host:port" or a pasted URL; returns a bare lowercase host or null. */
export function cleanHost(input) {
  const h = String(input || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?$/.test(h) ? h : null;
}

function relayBase(host) {
  const localRelay = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return (DEV_PAGE && localRelay ? 'http://' : 'https://') + host;
}

export class ApiError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

async function fetchT(url, opts, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (_) {
    throw new ApiError('offline', 'Your phone is not answering');
  } finally {
    clearTimeout(timer);
  }
}

export class Relay {
  constructor(host) {
    this.host = host;
    this.base = relayBase(host);
    this.key = null;
  }

  async setCode(code) {
    this.key = await deriveKey(code);
  }

  async ping() {
    try {
      const r = await fetchT(this.base + '/v1/ping', { method: 'GET' }, 7000);
      return r.ok && (await r.text()).trim() === 'ok';
    } catch (_) {
      return false;
    }
  }

  async call(op, args = {}, timeout = 12000, retried = false) {
    if (!this.key) throw new ApiError('bad-key');
    const n = b64u(randomBytes(16));
    const body = await seal(this.key, AAD_REQ, JSON.stringify({
      v: 1, ts: Date.now(), n, initData: (tg && tg.initData) || '', op, args,
    }));
    const res = await fetchT(this.base + '/v1', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body }, timeout);
    let text;
    try { text = await res.text(); } catch (_) { throw new ApiError('offline'); }
    if (res.status === 401) throw new ApiError('bad-key', 'That code doesn’t match your phone');
    if (res.status === 400) throw new ApiError('bad-request', 'The phone rejected the request');
    if (!res.ok) throw new ApiError('offline', 'The relay answered ' + res.status);
    let msg;
    try {
      msg = JSON.parse(await open(this.key, aadRes(n), text));
    } catch (_) {
      throw new ApiError('bad-response', 'The reply could not be verified');
    }
    if (msg && msg.ok === true) return msg.data || {};
    const code = (msg && msg.error) || 'error';
    // Usually a moment of clock skew or a slow relay: try once more with a fresh timestamp.
    if (code === 'stale' && !retried) return this.call(op, args, timeout, true);
    throw new ApiError(code, (msg && msg.message) || ERROR_TEXT[code] || 'Something went wrong (' + code + ')');
  }
}

export const ERROR_TEXT = {
  forbidden: 'This app only works for the phone owner’s Telegram account',
  stale: 'The clocks on this device and your phone disagree. Check the date and time on both.',
  replay: 'That request was already used. Please try again.',
  'send-failed': 'The phone could not send this SMS',
  offline: 'Your phone is not answering',
  'bad-key': 'That code doesn’t match your phone',
};

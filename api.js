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

/**
 * The relay hosts the phone may be on, best first (PROTOCOL.md "Relay host failover"):
 * `<sub>.<domain>` gives `<base>`, `<base>-2`, `<base>-3` on the same domain, where `<base>` is `<sub>`
 * without a trailing `-2`/`-3`. IP addresses and dotless hosts (local testing) have no alternatives.
 */
export function hostCandidates(host) {
  const h = cleanHost(host);
  if (!h) return [];
  const dot = h.indexOf('.');
  if (dot <= 0 || /^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(h)) return [h];
  const base = h.slice(0, dot).replace(/-[23]$/, '');
  const domain = h.slice(dot);
  return [base, base + '-2', base + '-3'].filter((s) => s.length <= 38).map((s) => s + domain);
}

async function pingAt(host, ms) {
  try {
    const r = await fetchT(relayBase(host) + '/v1/ping', { method: 'GET' }, ms);
    return r.ok && (await r.text()).trim() === 'ok';
  } catch (_) {
    return false;
  }
}

/**
 * Pings all [hosts] at once. Returns next(): the next host that answered `ok`, in the order they
 * answered, or null once every ping has finished.
 */
function pingRace(hosts, msFor) {
  const ready = [];
  const waiting = [];
  let left = hosts.length;
  const settle = () => {
    while (waiting.length && (ready.length || left === 0)) waiting.shift()(ready.length ? ready.shift() : null);
  };
  for (const host of hosts) {
    pingAt(host, msFor(host)).then((ok) => {
      left--;
      if (ok) ready.push(host);
      settle();
    });
  }
  return () => new Promise((resolve) => { waiting.push(resolve); settle(); });
}

/** Errors that may only mean "wrong host": the phone may be answering on another candidate. */
const HOST_ERRORS = new Set(['offline', 'bad-response', 'bad-key']);
/** Operations that are safe to send again on another host. */
const IDEMPOTENT = new Set(['status', 'list', 'calls', 'thread', 'contacts']);
const RACE_MS = 4000;

export class Relay {
  /** onHost(host) runs when a verified encrypted reply came from another candidate host. */
  constructor(host, onHost) {
    this.host = host;
    this.base = relayBase(host);
    this.key = null;
    this.candidates = hostCandidates(host);
    this.onHost = onHost || null;
  }

  async setCode(code) {
    this.key = await deriveKey(code);
  }

  switchTo(host) {
    if (host === this.host) return;
    this.host = host;
    this.base = relayBase(host);
    if (this.onHost) this.onHost(host);
  }

  /** Is the phone online? If the current host is silent, finds (and with a key, proves) another. */
  async ping() {
    const next = pingRace(this.candidates.length ? this.candidates : [this.host],
      (h) => (h === this.host ? 7000 : RACE_MS));
    for (let host; (host = await next());) {
      if (host === this.host || !this.key) return true;
      if (await this.prove(host, 'status', {}, 12000)) return true;
    }
    return false;
  }

  async call(op, args = {}, timeout = 12000) {
    try {
      return await this.callAt(this.host, op, args, timeout);
    } catch (e) {
      if (!(e instanceof ApiError) || !HOST_ERRORS.has(e.code) || this.candidates.length < 2) throw e;
      const failed = this.host;
      const next = pingRace(this.candidates.filter((h) => h !== failed), () => RACE_MS);
      for (let host; (host = await next());) {
        if (IDEMPOTENT.has(op)) {
          const r = await this.prove(host, op, args, timeout);
          if (r) return r.data;
        } else if (await this.prove(host, 'status', {}, 12000)) {
          // Not resent: the first attempt may have reached the phone. The next try uses the new host.
          throw e;
        }
      }
      throw e;
    }
  }

  /**
   * Sends one request to [host]. A verified reply proves it is our phone: switch to it. Returns
   * {data}, or null when it isn't (401 there means another phone, so keep looking, never unpair).
   * Other encrypted errors also come from our phone: switch, then throw them.
   */
  async prove(host, op, args, timeout) {
    try {
      const data = await this.callAt(host, op, args, timeout);
      this.switchTo(host);
      return { data };
    } catch (e) {
      if (!(e instanceof ApiError) || HOST_ERRORS.has(e.code)) return null;
      this.switchTo(host);
      throw e;
    }
  }

  async callAt(host, op, args, timeout, retried = false) {
    if (!this.key) throw new ApiError('bad-key');
    const n = b64u(randomBytes(16));
    const body = await seal(this.key, AAD_REQ, JSON.stringify({
      v: 1, ts: Date.now() + (this.skew || 0), n, initData: (tg && tg.initData) || '', op, args,
    }));
    const res = await fetchT(relayBase(host) + '/v1', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body }, timeout);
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
    if (code === 'stale' && !retried) {
      // The phone's clock differs from this device's: adopt the phone's time (the reply is
      // authenticated, so this can't be forged by the relay) and try again.
      if (typeof msg.now === 'number' && isFinite(msg.now)) this.skew = msg.now - Date.now();
      return this.callAt(host, op, args, timeout, true);
    }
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

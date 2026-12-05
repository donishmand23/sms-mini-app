// SMS Forwarder Mini App — UI. All SMS data lives in memory only; nothing is written to disk
// except the pairing code and relay host (Telegram SecureStorage where available), and the
// keyboard's height in localStorage so the layout can rise together with it.
import { CODE_LENGTH, normaliseCode } from './crypto.js';
import { ApiError, ERROR_TEXT, Relay, cleanHost, haptic, hostCandidates, store, tg, tgAtLeast, tgTry } from './api.js';

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const html = document.documentElement;

// ---------------------------------------------------------------- icons (trusted constants)
const ICONS = {
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9z"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  clear: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  wifiOff: '<path d="M2 9a15 15 0 0 1 4.5-3M10 4.2A15 15 0 0 1 22 9M5 12.5a10 10 0 0 1 4-2.2M14.5 10.2a10 10 0 0 1 4.5 2.3M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/><path d="M3 3l18 18"/>',
  more: '<circle cx="5" cy="12" r="1.9" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.9" fill="currentColor" stroke="none"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/>',
  plane: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  call: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/><path d="M23 1l-6 6M17 1l6 6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M12 9v4M12 16.5v.01"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="3"/><path d="M22 11v2M6 10.5v3"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1"/>',
  signal: '<path d="M4 20v-3M9.3 20v-7M14.6 20V9M20 20V4"/>',
  relay: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
};
const svg = (name, size = 18, sw = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
const icon = (name, size, sw) => { const s = document.createElement('span'); s.dataset.icon = name; s.innerHTML = svg(name, size, sw); return s; };

/** Tiny DOM builder. Untrusted text always goes through text nodes, never innerHTML. */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids) if (kid != null && kid !== false) e.append(kid);
  return e;
}

/**
 * Makes [parent]'s children match [items] (each {key, sig, build}) touching only what changed, so a
 * refresh never resets a row the finger is on, the scroll momentum or a text selection.
 * Returns the keys that were built new.
 */
function patch(parent, items) {
  const old = new Map();
  for (const el of parent.children) if (el._key != null) old.set(el._key, el);
  const fresh = new Set();
  let cur = parent.firstChild;
  for (const it of items) {
    let el = old.get(it.key);
    if (el && el._sig !== it.sig) el = null;
    if (el) old.delete(it.key);
    else { el = it.build(); el._key = it.key; el._sig = it.sig; fresh.add(it.key); }
    if (el === cur) cur = cur.nextSibling;
    else parent.insertBefore(el, cur);
  }
  while (cur) { const n = cur.nextSibling; cur.remove(); cur = n; }
  return fresh;
}

// ---------------------------------------------------------------- state
const S = {
  host: null, relay: null, screen: 'boot',
  status: null, convs: [], lastSeen: 0, listLoaded: false, listSig: '', query: '',
  read: new Map(), copiedKey: null,
  chatKey: null, thread: null, threadSig: '', seenIds: new Set(), pending: new Map(), retry: new Map(),
  offline: false, countdown: 0, probing: false,
  picked: null, sending: false,
  threads: new Map(), justSent: new Set(), atBottom: true,
};
let seq = 0;

// ---------------------------------------------------------------- formatting
const pad = (n) => String(n).padStart(2, '0');
const hm = (ts) => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const midnight = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayDiff = (ts) => Math.round((midnight(Date.now()) - midnight(ts)) / 864e5);
function dateText(ts) {
  const d = new Date(ts);
  return d.getDate() + ' ' + MO[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
}
function listTime(ts) {
  const dd = dayDiff(ts);
  return dd <= 0 ? hm(ts) : dd === 1 ? 'Yesterday' : dd < 7 ? WD[new Date(ts).getDay()] : dateText(ts);
}
function dayLabel(ts) {
  const dd = dayDiff(ts);
  return dd <= 0 ? 'Today' : dd === 1 ? 'Yesterday' : dd < 7 ? WDL[new Date(ts).getDay()] : dateText(ts);
}
function ago(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : Math.floor(m / 1440) + ' d ago';
}
const fmtCode = (c) => (c.length === 6 ? c.slice(0, 3) + ' ' + c.slice(3) : c.length === 8 ? c.slice(0, 4) + ' ' + c.slice(4) : c);
const fold = (s) => String(s || '').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const initialsOf = (name) => {
  const w = String(name || '').trim().split(/\s+/).filter((x) => /\p{L}/u.test(x));
  return w.length ? (w[1] ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase() : '#';
};
const toneOf = (s) => { let x = 0; for (const ch of String(s)) x = (x * 31 + ch.codePointAt(0)) >>> 0; return x % 8; };
const brand = () => (S.status && S.status.device ? String(S.status.device).split(' ')[0] : 'phone');

// GSM 03.38: basic set counts 1 septet, extension set 2; anything else switches the SMS to UCS-2.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';
function smsInfo(text) {
  let n = 0, gsm = true;
  for (const ch of text) {
    if (GSM.includes(ch)) n += 1; else if (GSM_EXT.includes(ch)) n += 2; else { gsm = false; break; }
  }
  if (!gsm) n = text.length;
  const one = gsm ? 160 : 70, multi = gsm ? 153 : 67;
  const parts = n <= one ? 1 : Math.ceil(n / multi);
  return { n, cap: parts === 1 ? one : parts * multi, parts };
}

// ---------------------------------------------------------------- chrome: theme, toast, navigation
function applyTheme() {
  const dark = !!tg && tg.colorScheme === 'dark';
  html.dataset.theme = dark ? 'dark' : 'light';
  paintChrome();
}
function paintChrome() {
  const dark = html.dataset.theme === 'dark';
  const bg = dark ? '#0B0D12' : '#F6F7FB', surface = dark ? '#141821' : '#FFFFFF';
  const push = isPush(S.screen);
  if (!tgAtLeast('6.9')) return;
  tgTry((t) => t.setHeaderColor(push ? surface : bg));
  tgTry((t) => t.setBackgroundColor(bg));
  tgTry((t) => tgAtLeast('7.10') && t.setBottomBarColor(S.screen === 'phone' || !(push || S.screen === 'list') ? bg : surface));
}

let toastTimer;
function toast(text) {
  const t = $('toast');
  if (t.parentNode !== $('app')) $('app').append(t);
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

const isPush = (n) => n === 'chat' || n === 'new' || n === 'phone';
function show(name) {
  const prev = S.screen;
  if (prev === name) return;
  S.screen = name;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  for (const s of $$('.screen')) {
    const id = s.id.slice(2);
    s.classList.toggle('active', id === name);
    s.classList.toggle('behind', isPush(name) && id !== name && (id === 'list' || id === prev));
  }
  for (const s of $$('.screen')) { s.style.transform = ''; s.classList.remove('drag'); }
  tgTry((t) => tgAtLeast('6.1') && (isPush(name) ? t.BackButton.show() : t.BackButton.hide()));
  paintChrome();
  schedulePoll(name === 'list' && S.listLoaded ? 300 : null);
}
function goBack() {
  if (!isPush(S.screen)) return;
  S.chatKey = null;
  show('list');
  renderList();
}

function showMsg(kind) {
  const forbidden = kind === 'forbidden';
  $('msg-icon').className = 'msg-icon' + (forbidden ? ' warn' : '');
  $('msg-icon').innerHTML = svg(forbidden ? 'shield' : 'plane', 38, 1.8);
  $('msg-title').textContent = forbidden ? 'Not your phone' : 'Open from your bot';
  $('msg-text').textContent = forbidden
    ? ERROR_TEXT.forbidden + '. Open the Mini App from the bot chat in the owner’s Telegram.'
    : 'Open this from your bot’s menu button. That link tells the Mini App where to find your phone.';
  $('msg-scan').hidden = forbidden;
  $('msg-forget').hidden = !forbidden;
  stopOffline();
  show('msg');
}

function handleErr(e) {
  const code = e instanceof ApiError ? e.code : 'error';
  if (code === 'offline' || code === 'bad-response') goOffline();
  else if (code === 'bad-key') unpair('This device is no longer paired. Enter the code shown on your phone.');
  else if (code === 'forbidden') showMsg('forbidden');
  else toast(e.message || 'Something went wrong');
}

// ---------------------------------------------------------------- viewport, keyboard and touch
// iOS (Telegram and Safari) does not shrink the page when the keyboard opens: it slides the
// visible area over a page that keeps its full height, so the bottom of every list ends up under
// the keyboard and drags move the whole page instead of the list. The app is therefore sized to
// the visible area itself, and drags that no list can take are swallowed.
const vv = window.visualViewport;
let fitQueued = false, fullH = 0, fitW = 0, lastH = 0, predictUntil = 0;
// iOS only reports the keyboard's size once it has finished rising. To move together with it, the
// frame starts shrinking the moment a field is focused, to the keyboard height seen last time
// (a layout preference, not message data), and settles on the exact size when iOS reports it.
const KB_KEY = 'smsfwd.kb_h';
let kbGuess = +(() => { try { return localStorage.getItem(KB_KEY); } catch (_) { return 0; } })() || 0;
function fitViewport() {
  fitQueued = false;
  if (window.innerWidth !== fitW) { fitW = window.innerWidth; fullH = 0; } // rotated: measure again
  const visible = Math.round(Math.min(vv ? vv.height : window.innerHeight, window.innerHeight));
  // Tallest height seen while nothing is being typed = the screen without a keyboard.
  if (!isTyping()) fullH = Math.max(fullH, visible);
  const typing = isTyping();
  const kbOpen = typing && fullH - visible > 120;
  const predicting = typing && !kbOpen && performance.now() < predictUntil && kbGuess > 0;
  const app = $('app');
  const prevH = lastH;
  if (kbOpen) {
    // Only while the keyboard is up is the frame pinned to the visible area.
    predictUntil = 0;
    const kb = fullH - visible;
    if (Math.abs(kb - kbGuess) > 2) { kbGuess = kb; try { localStorage.setItem(KB_KEY, String(kb)); } catch (_) { /* fine */ } }
    html.style.setProperty('--app-h', visible + 'px');
    html.style.setProperty('--app-top', (vv ? Math.max(0, Math.round(vv.offsetTop)) : 0) + 'px');
  } else if (predicting) {
    html.style.setProperty('--app-h', (fullH - kbGuess) + 'px');
    html.style.removeProperty('--app-top');
  } else {
    // Otherwise it simply fills the page, so it grows back the instant the keyboard starts to
    // close instead of waiting for iOS to report the new size (that wait showed a dark band).
    html.style.removeProperty('--app-h');
    html.style.removeProperty('--app-top');
  }
  html.classList.toggle('kb', kbOpen || predicting);
  if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
  const newH = app.offsetHeight;
  lastH = newH;
  if (newH !== prevH) {
    const a = document.activeElement;
    if (newH < prevH && a && a.matches('input, textarea')) ensureVisible(a);
  }
}
/** A field got focus: hide what would sit on the keyboard and start rising with it, right now. */
function onFocusIn() {
  if (!isTyping()) return;
  html.classList.add('typing');
  if (!html.classList.contains('kb')) {
    if (!kbGuess && tg && tg.platform === 'ios') kbGuess = Math.round((fullH || window.innerHeight) * 0.42);
    predictUntil = performance.now() + 1200;
    fitViewport();
    setTimeout(queueFit, 1250); // no keyboard came (hardware keyboard): undo the guess
  }
}
function onFocusOut() {
  setTimeout(() => { html.classList.toggle('typing', isTyping()); fitViewport(); }, 0);
}
const queueFit = () => { if (!fitQueued) { fitQueued = true; requestAnimationFrame(fitViewport); } };
const isTyping = () => { const a = document.activeElement; return !!a && a.matches('input:not([type=button]), textarea'); };
/** Scrolls the nearest list so [el] is visible, without scrolling the fixed app frame. */
function ensureVisible(el) {
  const sc = scrollerOf(el.parentElement);
  if (!sc) return;
  const r = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
  if (r.bottom > b.bottom - 12) sc.scrollTop += r.bottom - b.bottom + 12;
  else if (r.top < b.top + 12) sc.scrollTop -= b.top + 12 - r.top;
}
/** The closest element that scrolls vertically and has something to scroll, up to the app frame. */
function scrollerOf(el) {
  for (let e = el; e && e.id !== 'app' && e !== document.body; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1) {
      const oy = getComputedStyle(e).overflowY;
      if (oy === 'auto' || oy === 'scroll') return e;
    }
  }
  return null;
}
function dismissKeyboard() {
  const a = document.activeElement;
  if (a && a.matches('input, textarea') && a.blur) a.blur();
}

// One finger: vertical drags scroll a list or are swallowed (and close the keyboard, as in native
// apps); a drag from the left edge of a chat or New SMS swipes back to the list.
let touch = null;
function onTouchStart(e) {
  if (e.touches.length !== 1) { touch = null; return; }
  const t = e.touches[0];
  touch = {
    x: t.clientX, y: t.clientY, t: performance.now(), mode: null, dx: 0,
    target: e.target, scroller: scrollerOf(e.target),
    edge: isPush(S.screen) && t.clientX < 28,
  };
}
function onTouchMove(e) {
  if (!touch) return;
  if (e.touches.length !== 1) { if (touch.mode === 'swipe') endSwipe(false); touch = null; return; }
  const t = e.touches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  if (!touch.mode) {
    if (touch.edge && dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) startSwipe();
    else if (Math.abs(dy) > 8 || Math.abs(dx) > 8) touch.mode = 'scroll';
    else return;
  }
  if (touch.mode === 'swipe') { e.preventDefault(); moveSwipe(dx); return; }
  // Vertical drag: close the keyboard unless the drag started on the field being typed in.
  const a = document.activeElement;
  if (Math.abs(dy) > 8 && a && a.matches('input, textarea') && !a.contains(touch.target) && !touch.target.closest('.composer')) dismissKeyboard();
  // Text fields keep their own drags (moving the caret, selecting text).
  if ((!touch.scroller || !touch.scroller.isConnected) && !touch.target.closest('input, textarea')) e.preventDefault();
}
function onTouchEnd() {
  if (touch && touch.mode === 'swipe') {
    const dt = Math.max(1, performance.now() - touch.t), w = $('app').clientWidth;
    endSwipe(touch.dx > w * 0.33 || (touch.dx > 40 && touch.dx / dt > 0.45));
  }
  touch = null;
}
const swipePair = () => [$('s-' + S.screen), $('s-list')];
function startSwipe() {
  touch.mode = 'swipe';
  dismissKeyboard();
  const [cur, under] = swipePair();
  for (const s of $$('.screen')) if (s.classList.contains('behind') && s !== under) s.style.visibility = 'hidden';
  under.classList.add('drag'); cur.classList.add('drag');
  under.style.visibility = 'visible';
}
function moveSwipe(dx) {
  const [cur, under] = swipePair(), w = $('app').clientWidth;
  touch.dx = Math.max(0, dx);
  const p = Math.min(1, touch.dx / w);
  cur.style.transform = `translate3d(${touch.dx}px,0,0)`;
  under.style.transform = `translate3d(${-22 * (1 - p)}%,0,0)`;
}
function endSwipe(done) {
  const [cur, under] = swipePair();
  cur.classList.remove('drag'); under.classList.remove('drag');
  void cur.offsetWidth; // transitions back on, so clearing the drag position animates from it
  for (const s of $$('.screen')) { s.style.transform = ''; s.style.visibility = ''; }
  if (done) { haptic('light'); goBack(); }
}

// ---------------------------------------------------------------- pairing
const boxes = [];
/** Pasted text may be the bare code, the grouped code, or the whole QR payload. */
function pastedCode(text) {
  const m = /smsfwd:1:([^:\s]+)/i.exec(String(text || ''));
  return normaliseCode(m ? m[1] : text);
}
function buildPairing() {
  const grid = $('code-grid');
  for (let i = 0; i < 6; i++) {
    const inp = h('input', {
      type: 'text', inputmode: 'text', autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off',
      spellcheck: 'false', placeholder: '····', 'aria-label': `Code group ${i + 1} of 6`, enterkeyhint: i === 5 ? 'go' : 'next',
    });
    inp.addEventListener('input', () => {
      const v = normaliseCode(inp.value);
      if (v.length > 4) fillFrom(i, v);
      else {
        inp.value = v;
        if (v.length === 4 && i < 5) { boxes[i + 1].focus(); boxes[i + 1].select(); }
      }
      pairChanged();
    });
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Backspace' && !inp.value && i > 0) {
        ev.preventDefault();
        boxes[i - 1].value = boxes[i - 1].value.slice(0, -1);
        boxes[i - 1].focus();
        pairChanged();
      } else if (ev.key === 'Enter') connect();
    });
    inp.addEventListener('paste', (ev) => {
      const text = pastedCode((ev.clipboardData || window.clipboardData).getData('text'));
      ev.preventDefault();
      if (!text) return;
      fillFrom(text.length >= CODE_LENGTH ? 0 : i, text);
      pairChanged();
    });
    boxes.push(inp);
    grid.append(inp);
  }
  $('pair-paste').addEventListener('click', async () => {
    let text = '';
    try { text = pastedCode(await navigator.clipboard.readText()); } catch (_) { /* not allowed here */ }
    if (text) { fillFrom(0, text); pairChanged(); haptic('select'); }
    else { boxes[0].focus(); toast('Tap and hold the first box, then choose Paste'); }
  });
  $('pair-connect').addEventListener('click', connect);
  $('pair-scan').addEventListener('click', scanQr);
  $('msg-scan').addEventListener('click', scanQr);
  $('msg-forget').addEventListener('click', forget);
}
function fillFrom(i, text) {
  let s = text.slice(0, (6 - i) * 4), last = i;
  for (let j = i; j < 6 && s; j++) { boxes[j].value = s.slice(0, 4); s = s.slice(4); last = j; }
  const next = boxes[last].value.length === 4 && last < 5 ? last + 1 : last;
  if (S.screen === 'pair') boxes[next].focus();
}
const codeValue = () => boxes.map((b) => b.value).join('');
function pairChanged() {
  for (const b of boxes) b.classList.toggle('filled', !!b.value);
  $('pair-connect').disabled = codeValue().length !== CODE_LENGTH;
  pairError(null);
}
function pairError(text) {
  const card = $('pair-card'), el = $('pair-error');
  el.hidden = !text;
  el.replaceChildren();
  card.classList.toggle('error', !!text);
  if (text) {
    el.append(icon('alert', 15, 2.2), text);
    card.classList.remove('shake');
    void card.offsetWidth;
    card.classList.add('shake');
  }
}
async function connect() {
  const code = codeValue();
  const btn = $('pair-connect');
  if (code.length !== CODE_LENGTH || btn.dataset.busy) return;
  if (!S.relay) return showMsg('norelay');
  btn.dataset.busy = '1';
  btn.replaceChildren(h('span', { class: 'spinner' }), 'Connecting…');
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  try {
    await S.relay.setCode(code);
    S.status = await S.relay.call('status');
    S.lastSeen = Date.now();
    hostProven();
    if (!(await store.set('pair_code', code))) toast('Could not save the pairing on this device');
    haptic('success');
    for (const b of boxes) b.value = '';
    pairChanged();
    enterApp(true);
  } catch (e) {
    S.relay.key = null;
    haptic('error');
    const c = e.code;
    pairError(
      c === 'bad-key' ? 'That code doesn’t match your phone'
        : c === 'offline' || c === 'bad-response' ? 'Can’t reach your phone. Check that it’s online and SMS Forwarder is running.'
        : c === 'forbidden' ? ERROR_TEXT.forbidden
        : e.message || 'Could not connect'
    );
  }
  delete btn.dataset.busy;
  btn.textContent = 'Connect';
}
function scanQr() {
  if (!tgAtLeast('6.4')) return toast('QR scanning isn’t available here. Type the code instead.');
  tgTry((t) => t.showScanQrPopup({ text: 'Scan the QR in SMS Forwarder → Settings → Telegram Mini App' }, (data) => {
    const p = String(data || '').trim().split(':');
    const code = normaliseCode(p[2]);
    if (p[0] !== 'smsfwd' || p[1] !== '1' || code.length !== CODE_LENGTH) return false; // keep scanning
    const host = cleanHost(p.slice(3).join(':'));
    setTimeout(async () => {
      if (!S.host && host) setHost(host, true);
      if (!S.relay) return showMsg('norelay');
      show('pair');
      fillFrom(0, code);
      pairChanged();
      connect();
    }, 0);
    return true;
  }));
}
function unpair(note, wipe) {
  if (S.relay) S.relay.key = null;
  // A 401 only sends the user back to pairing. The stored code is replaced by the next successful
  // pairing, so a wrong or hostile relay link cannot make this device lose a working pairing.
  if (wipe) store.remove('pair_code');
  resetData();
  show('pair');
  pairError(note || null);
}
async function forget() {
  const ok = await new Promise((res) => {
    const q = 'Forget the pairing on this device? You will need the code from your phone to connect again.';
    if (tgAtLeast('6.2')) tgTry((t) => t.showConfirm(q, res)); else res(window.confirm(q));
  });
  if (!ok) return;
  unpair(null, true);
}
function resetData() {
  stopOffline();
  clearTimeout(pollTimer);
  Object.assign(S, { status: null, convs: [], listLoaded: false, listSig: '', chatKey: null, thread: null, lastSeen: 0, query: '' });
  S.pending.clear(); S.read.clear(); S.threads.clear(); S.justSent.clear();
  $('q').value = '';
  $('list').replaceChildren();
}

// ---------------------------------------------------------------- list
function paintStatus() {
  const pill = $$('.status-pill')[0];
  const m = phoneModel(), b = m.battery, hint = $('pill-hint');
  pill.classList.toggle('pending', !S.status);
  pill.dataset.lv = m.level;
  $('status-text').textContent = S.status ? brand() + ' · online' : 'Connecting…';
  // Glanceable: battery and network right in the pill; the whole pill opens the Phone screen.
  const net = m.network === 'wifi' ? 'wifi' : m.network === 'cellular' ? 'signal' : m.network === 'none' ? 'wifiOff' : null;
  hint.hidden = !(b && b.pct != null) && !net;
  hint.replaceChildren(...(b && b.pct != null ? [batt(b.pct, b.lv), h('span', { class: 'pct' }, b.pct + '%'), b.charging ? icon('bolt', 11, 2.4) : null] : []).filter(Boolean),
    net ? h('span', { class: 'net' }, icon(net, 14, 2.2)) : '');
  const n = m.issues.length;
  pill.setAttribute('aria-label', (S.status ? brand() + ' online' + (b && b.pct != null ? ', battery ' + b.pct + '%' + (b.charging ? ' charging' : '') : '') + (n ? ', ' + n + (n === 1 ? ' warning' : ' warnings') : '') : 'Connecting') + '. Phone status and settings');
  for (const el of $$('.from-text')) el.textContent = 'Sent from your ' + brand();
}
function skeleton() {
  $('list').replaceChildren(...Array.from({ length: 7 }, () => h('div', { class: 'skel' }, h('i'), h('div', null, h('b'), h('b')))));
}
function isUnread(c) { return !!c.unread && !((S.read.get(c.key) || 0) >= c.time); }
function buildRow(c) {
  const missed = c.previewKind === 'missed';
  const unread = isUnread(c);
  const av = h('div', { class: 'av', 'data-tone': missed ? 'call' : String(c.tone ?? toneOf(c.key)), 'aria-hidden': 'true' });
  if (missed) av.append(icon('call', 19)); else av.textContent = c.initials || initialsOf(c.name);
  const preview = missed ? (c.preview || 'Missed call') : (c.previewKind === 'sent' ? 'You: ' : '') + (c.preview || '');
  const main = h('button', { type: 'button', class: 'row-main' },
    h('span', { class: 'row-line' },
      h('span', { class: 'row-name' }, c.name || c.number || c.key),
      h('span', { class: 'row-time' }, listTime(c.time)),
      unread && h('span', { class: 'row-dot', role: 'img', 'aria-label': 'Unread' })),
    h('span', { class: 'row-prev' }, preview));
  const body = h('div', { class: 'row-body' }, main);
  if (c.code) {
    const btn = h('button', { type: 'button', class: 'code', 'data-code': c.code });
    paintCode(btn, S.copiedKey === c.key);
    body.append(btn);
  }
  return h('div', { class: 'row' + (unread ? ' unread' : '') + (missed ? ' missed' : ''), role: 'listitem', 'data-key': c.key }, av, body);
}
function paintCode(btn, copied) {
  const code = btn.dataset.code;
  btn.classList.toggle('copied', copied);
  btn.setAttribute('aria-label', copied ? 'Code copied' : 'Copy code ' + code);
  btn.replaceChildren(h('span', { class: 'chip' },
    h('span', { class: 'digits' }, fmtCode(code)), h('span', { class: 'sep' }),
    icon(copied ? 'check' : 'copy', 14, copied ? 2.6 : 2), h('span', null, copied ? 'Copied' : 'Copy')));
}
function renderList() {
  const q = fold(S.query.trim()), qd = q.replace(/\D/g, '');
  const rows = !q ? S.convs : S.convs.filter((c) =>
    fold(c.name).includes(q) || fold(c.preview).includes(q) || fold(c.number).includes(q) ||
    (qd.length > 1 && (String(c.number || '') + c.key).replace(/\D/g, '').includes(qd)));
  const sig = JSON.stringify([rows, [...S.read], S.copiedKey, midnight(Date.now()), S.listLoaded]);
  if (sig === S.listSig) return;
  S.listSig = sig;
  const list = $('list');
  if (!S.listLoaded) return;
  if (!rows.length) {
    list.replaceChildren(h('div', { class: 'empty' }, h('b', null, q ? 'No matches' : 'No messages yet'),
      q ? 'Nothing matches “' + S.query.trim() + '”.' : S.offline ? 'Nothing was received before the phone went offline.' : 'SMS and missed calls from your phone will show up here.'));
    return;
  }
  if (list.firstElementChild && list.firstElementChild._key == null) list.replaceChildren(); // skeleton / empty state
  patch(list, rows.map((c) => ({ key: c.key, sig: JSON.stringify([c, isUnread(c), S.copiedKey === c.key]), build: () => buildRow(c) })));
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fall through */ }
  const ta = h('textarea', { readonly: true, 'aria-hidden': 'true' });
  ta.value = text;
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;width:1px;height:1px';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { /* ignore */ }
  ta.remove();
  return ok;
}
let copiedTimer;
async function onListClick(ev) {
  if (S.offline) return;
  const row = ev.target.closest('.row');
  if (!row) return;
  const key = row.dataset.key;
  const codeBtn = ev.target.closest('.code');
  if (codeBtn) {
    if (!(await copyText(codeBtn.dataset.code))) return toast('Could not copy. Press and hold the message instead.');
    haptic('success');
    for (const b of $$('.code.copied', $('list'))) paintCode(b, false);
    S.copiedKey = key;
    paintCode(codeBtn, true);
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { S.copiedKey = null; if (codeBtn.isConnected) paintCode(codeBtn, false); }, 1600);
    return;
  }
  const c = S.convs.find((x) => x.key === key);
  if (c) { haptic('select'); openChat(key, c); }
}
async function loadStatus() {
  S.status = await S.relay.call('status');
  S.statusAt = Date.now();
  hostProven();
  paintStatus();
  renderPhone();
}
async function refreshList() {
  const d = await S.relay.call('list');
  S.convs = Array.isArray(d.conversations) ? d.conversations : [];
  S.lastSeen = Date.now();
  S.listLoaded = true;
  renderList();
}
async function enterApp(haveStatus) {
  paintStatus();
  if (!S.listLoaded) skeleton();
  show('list');
  try {
    if (!haveStatus) await loadStatus();
    S.statusAt = Date.now();
    await refreshList();
    schedulePoll(5000);
  } catch (e) { handleErr(e); }
}

// ---------------------------------------------------------------- polling (only while visible)
let pollTimer, polling = false;
function schedulePoll(ms) {
  clearTimeout(pollTimer);
  if (ms == null) ms = S.screen === 'chat' ? 3000 : S.screen === 'list' || S.screen === 'phone' ? 5000 : -1;
  if (ms >= 0) pollTimer = setTimeout(poll, ms);
}
async function poll() {
  if (polling || S.offline || document.visibilityState !== 'visible' || !S.relay || !S.relay.key) return;
  const scr = S.screen;
  if (scr !== 'list' && scr !== 'chat' && scr !== 'phone') return;
  polling = true;
  try {
    if (scr === 'phone') await loadStatus();
    else if (scr === 'list') {
      await refreshList();
      if (Date.now() - (S.statusAt || 0) > 60000) await loadStatus();
    } else await refreshThread(false);
  } catch (e) { handleErr(e); }
  polling = false;
  if (!S.offline) schedulePoll();
}

// ---------------------------------------------------------------- offline
let offTimer;
function goOffline() {
  if (S.offline || !S.relay || !S.relay.key) return;
  S.offline = true;
  S.countdown = 20;
  document.body.classList.add('offline');
  clearInterval(offTimer);
  offTimer = setInterval(() => {
    if (document.visibilityState !== 'visible' || S.probing) return;
    if (--S.countdown <= 0) probe(); else paintOffline();
  }, 1000);
  if (!S.listLoaded) { S.listLoaded = true; }
  S.listSig = '';
  paintOffline();
  renderList();
}
function stopOffline() {
  S.offline = false; S.probing = false;
  clearInterval(offTimer);
  document.body.classList.remove('offline');
  $('off-wrap').hidden = true;
  paintStatus();
  renderPhone();
}
function paintOffline() {
  $('off-wrap').hidden = !S.offline;
  renderPhone();
  if (!S.offline) return;
  const dd = S.lastSeen ? dayDiff(S.lastSeen) : 0;
  $('off-seen').textContent = S.lastSeen
    ? 'Last seen ' + (dd <= 0 ? 'today' : dd === 1 ? 'yesterday' : dateText(S.lastSeen)) + ' ' + hm(S.lastSeen) + ' · ' + ago(S.lastSeen)
    : 'No answer through the relay';
  const name = S.status ? 'The ' + brand() : 'Your phone';
  $('off-text').textContent = name + ' isn’t answering. Check its Wi‑Fi and that SMS Forwarder is still running. New SMS will appear once it’s back.';
  const count = S.probing ? 'Checking…' : 'Retrying automatically in ' + S.countdown + ' s';
  $('off-count').textContent = count;
  $('off-retry').disabled = S.probing;
  $('off-label').hidden = !S.convs.length;
  for (const el of $$('.off-bar-text')) el.textContent = 'Phone offline · ' + (S.probing ? 'checking…' : 'retrying in ' + S.countdown + ' s');
}
async function probe() {
  if (S.probing || !S.offline) return;
  S.probing = true;
  paintOffline();
  let err = null, ok = false;
  if (await S.relay.ping()) {
    try {
      await loadStatus();
      await refreshList();
      ok = true;
    } catch (e) { err = e; }
  }
  if (!S.offline) return; // unpaired meanwhile
  S.probing = false;
  if (ok || (err && err.code !== 'offline' && err.code !== 'bad-response')) {
    stopOffline();
    S.listSig = '';
    renderList();
    if (err) return handleErr(err);
    haptic('success');
    if (S.screen === 'chat') refreshThread(false).catch(handleErr);
    schedulePoll();
  } else {
    S.countdown = 20;
    paintOffline();
  }
}

// ---------------------------------------------------------------- chat
function paintChatHeader(info) {
  const c = S.convs.find((x) => x.key === S.chatKey) || {};
  const name = info.name || c.name || info.number || c.number || S.chatKey;
  const number = info.number || c.number || '';
  const av = $('chat-av');
  av.dataset.tone = String(c.tone ?? toneOf(S.chatKey));
  av.textContent = c.initials || initialsOf(info.name || c.name);
  $('chat-name').textContent = name;
  $('chat-number').textContent = number && number !== name ? number : (info.canReply === false || c.canReply === false ? 'Business sender' : '');
  const can = (info.canReply ?? c.canReply) !== false;
  $('composer').hidden = !can;
  $('noreply').hidden = can;
}
function openChat(key, info) {
  S.chatKey = key; S.threadSig = ''; S.seenIds = new Set(); S.atBottom = true;
  // A chat opened before shows at once (kept in memory only) and refreshes behind the scenes.
  S.thread = S.threads.get(key) || null;
  paintChatHeader((S.thread && S.thread.conversation) || info || {});
  $('thread-inner').replaceChildren(h('div', { class: 'thread-note' }, h('span', { class: 'spinner big' })));
  $('msg').value = ''; growComposer();
  show('chat');
  if (S.thread) renderThread(true);
  refreshThread(true).then(() => schedulePoll(), handleErr);
}
async function refreshThread(first) {
  const key = S.chatKey, t0 = Date.now();
  if (!key) return;
  const d = await S.relay.call('thread', { key, limit: 200 });
  if (S.chatKey !== key) return;
  S.thread = { conversation: d.conversation || {}, items: Array.isArray(d.items) ? d.items : [] };
  S.threads.set(key, S.thread);
  S.lastSeen = Date.now();
  const mine = S.pending.get(key);
  if (mine) {
    const done = mine.filter((p) => p.status === 'sent' && p.sentAt <= t0);
    for (const p of done) S.justSent.add(p.body);
    S.pending.set(key, mine.filter((p) => !done.includes(p)));
  }
  const last = S.thread.items[S.thread.items.length - 1];
  S.read.set(key, Math.max(last ? last.time : 0, (S.convs.find((c) => c.key === key) || {}).time || 0));
  paintChatHeader(S.thread.conversation);
  renderThread(first);
}
const STATUS = {
  sent: ['', 'Sent', 'check', 2.6], delivered: ['', 'Delivered', 'check', 2.6],
  sending: ['sending', 'Sending…', 'clock', 2.2], failed: ['failed', 'Not sent', 'alert', 2.2],
};
function buildItem(it, fresh) {
  if (it.kind === 'missed') return h('div', { class: 'missed-row' }, h('span', null, icon('call', 13, 2.2), 'Missed call · ' + hm(it.time)));
  const out = it.kind === 'out';
  const meta = h('div', { class: 'meta-line' }, h('span', null, hm(it.time)));
  if (it.viaTelegram) meta.append(h('span', { class: 'via' }, icon('plane', 11, 2.2), 'via Telegram'));
  const st = out && STATUS[it.status];
  if (st) {
    meta.append(h('span', { class: 'st ' + st[0] }, icon(st[2], 12, st[3]), st[1]));
    if (it.status === 'failed') {
      const rid = 'r' + it.id;
      meta.append(h('button', { type: 'button', class: 'link-btn', 'data-retry-id': rid, 'aria-label': 'Retry sending this SMS' }, 'Retry'));
    }
  }
  const m = h('div', { class: 'm' + (out ? ' out' : '') + (it.local && it.status !== 'sent' ? ' pending' : '') + (fresh ? ' new' : '') },
    h('div', { class: 'bubble' }, it.body || ''), meta);
  if (it.error) m.append(h('div', { class: 'err-line' }, it.error));
  return m;
}
function renderThread(forceBottom) {
  if (!S.thread) return;
  const items = S.thread.items.concat(S.pending.get(S.chatKey) || []);
  const sig = JSON.stringify(items) + midnight(Date.now());
  if (sig === S.threadSig) return;
  S.threadSig = sig;
  const sc = $('thread'), inner = $('thread-inner');
  const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140;
  const firstPaint = S.seenIds.size === 0;
  if (inner.firstElementChild && inner.firstElementChild._key == null) inner.replaceChildren(); // spinner
  S.retry.clear();
  const rows = [];
  let day = null;
  for (const it of items) {
    const d = midnight(it.time);
    if (d !== day) { day = d; const label = dayLabel(it.time); rows.push({ key: 'day:' + d, sig: label, build: () => h('div', { class: 'day' }, h('span', null, label)) }); }
    // A bubble animates in only when it is really new: not on first paint, and not when the phone's
    // copy of an SMS just sent from here replaces the local one.
    const anim = !firstPaint && !S.seenIds.has(it.id) && !(it.kind === 'out' && !it.local && S.justSent.has(it.body));
    if (it.status === 'failed') S.retry.set('r' + it.id, it);
    rows.push({ key: it.id, sig: JSON.stringify(it), build: () => buildItem(it, anim) });
    S.seenIds.add(it.id);
  }
  if (!items.length) rows.push({ key: 'empty', sig: '', build: () => h('div', { class: 'thread-note' }, 'No messages yet') });
  patch(inner, rows);
  if (forceBottom || near) sc.scrollTop = sc.scrollHeight;
  S.atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 60;
}
async function sendChat(body, again) {
  const key = S.chatKey;
  if (!key || !body) return;
  const to = (S.thread && S.thread.conversation.raw) || key;
  const p = again || { id: 'local:' + (++seq), kind: 'out', body, local: true, viaTelegram: true };
  Object.assign(p, { time: Date.now(), status: 'sending', error: null });
  if (!again) S.pending.set(key, (S.pending.get(key) || []).concat(p));
  if (!S.thread) S.thread = { conversation: {}, items: [] };
  renderThread(true);
  try {
    await S.relay.call('send', { to, body }, 30000);
    Object.assign(p, { status: 'sent', sentAt: Date.now() });
    haptic('success');
    if (S.chatKey === key) { renderThread(true); refreshThread(false).catch(() => {}); }
  } catch (e) {
    p.status = 'failed';
    p.error = e.code === 'offline' || e.code === 'bad-response' ? 'No answer from your phone' : e.message;
    haptic('error');
    if (S.chatKey === key) renderThread(true);
    if (e.code !== 'send-failed') handleErr(e);
  }
}
function growComposer() {
  const ta = $('msg');
  ta.style.height = '48px';
  ta.style.height = Math.min(ta.scrollHeight + 2, 132) + 'px';
  $('chat-send').disabled = !ta.value.trim();
}
function submitChat() {
  const ta = $('msg');
  const body = ta.value.trim();
  if (!body) return;
  ta.value = '';
  growComposer();
  sendChat(body);
}

// ---------------------------------------------------------------- new SMS
const natFormat = (d) => [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10), d.slice(10)].filter(Boolean).join(' ');
function toParts() {
  const v = $('to').value.trim();
  const digits = v.replace(/\D/g, '');
  const intl = v.startsWith('+') || v.startsWith('00');
  const d = intl ? (v.startsWith('00') ? digits.slice(2) : digits) : digits.replace(/^0/, '');
  return { intl, digits: d, raw: d ? (intl ? '+' : '+90') + d : '' };
}
function paintNew() {
  const { intl, digits } = toParts();
  const body = $('body').value;
  const info = smsInfo(body);
  $('cc').classList.toggle('off', intl);
  $('to-clear').hidden = !$('to').value;
  $('counter').textContent = `${info.n} / ${info.cap} · ${info.parts} SMS`;
  $('new-send').disabled = S.sending || !body.trim() || digits.length < 3 || digits.length > 18;
  const hint = $('to-hint');
  hint.classList.toggle('picked', !!S.picked);
  hint.textContent = S.picked ? 'To ' + S.picked : 'One recipient per SMS. Type a number or pick a recent one.';
}
let sugTimer, sugSeq = 0;
function querySuggestions(now) {
  clearTimeout(sugTimer);
  sugTimer = setTimeout(async () => {
    const my = ++sugSeq;
    const q = toParts().digits;
    let results = [];
    try { results = (await S.relay.call('contacts', { q })).results || []; } catch (_) { /* suggestions are optional */ }
    if (my !== sugSeq || S.screen !== 'new') return;
    const box = $('sug'), title = $('sug-title');
    box.hidden = title.hidden = !results.length;
    title.textContent = q ? `Matching “${q}”` : 'Recent';
    box.replaceChildren(...results.slice(0, 20).map((r) => h('button', { type: 'button', 'data-raw': r.raw, 'data-name': r.name || '' },
      h('span', { class: 'av sm', 'data-tone': String(toneOf(r.raw)), 'aria-hidden': 'true' }, initialsOf(r.name)),
      h('span', { class: 'grow' }, h('span', { class: 's-name' }, r.name || r.number || r.raw),
        h('span', { class: 's-num' }, r.name ? r.number || r.raw : 'Not in contacts')),
      r.recent ? h('span', { class: 's-when' }, listTime(r.recent) === hm(r.recent) ? 'Today' : listTime(r.recent)) : null)));
  }, now ? 0 : 250);
}
function setTo(raw) {
  const m = /^\+90(\d+)$/.exec(raw);
  $('to').value = m ? natFormat(m[1]) : raw;
}
/** The message box shows once there is a recipient and the number field is not being typed in. */
function updatePicking() {
  const on = document.activeElement === $('to') || !$('to').value.trim();
  $('s-new').classList.toggle('picking', on);
}
function openNew() {
  $('to').value = ''; $('body').value = ''; S.picked = null;
  $('new-error').hidden = true;
  $('sug').hidden = $('sug-title').hidden = true;
  paintNew();
  show('new');
  $('s-new').querySelector('.new-body').scrollTop = 0;
  $('to').focus({ preventScroll: true });
  updatePicking();
  querySuggestions(true);
}
async function submitNew() {
  const { raw } = toParts();
  const body = $('body').value.trim();
  if ($('new-send').disabled || !raw || !body) return;
  const btn = $('new-send'), err = $('new-error');
  S.sending = true; err.hidden = true;
  const label = Array.from(btn.childNodes);
  btn.replaceChildren(h('span', { class: 'spinner' }), 'Sending…');
  paintNew();
  try {
    await S.relay.call('send', { to: raw, body }, 30000);
    haptic('success');
    const name = S.picked && S.picked !== $('to').value ? S.picked : null;
    openChat(raw, { name, number: raw.startsWith('+90') ? '+90 ' + natFormat(raw.slice(3)) : raw });
  } catch (e) {
    haptic('error');
    err.textContent = e.code === 'offline' || e.code === 'bad-response' ? 'No answer from your phone. The SMS was not confirmed.' : e.message;
    err.hidden = false;
    if (e.code !== 'send-failed') handleErr(e);
  }
  S.sending = false;
  btn.replaceChildren(...label);
  paintNew();
}

// ---------------------------------------------------------------- phone status
// Everything here is display only. Fields newer phone builds add are all optional: a row, tile or
// warning appears only when the phone sent what it needs.
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const worst = (a, b) => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b);
const LEVELS = ['ok', 'warn', 'bad'];
const SIGNAL = ['very weak', 'weak', 'fair', 'strong', 'excellent'];
const PLUG = { ac: 'AC power', usb: 'USB', wireless: 'wireless' };
const BATT_HEALTH = { good: ['Good', 'ok'], overheat: ['Overheating', 'bad'], dead: ['Worn out', 'bad'], 'over-voltage': ['Over-voltage', 'bad'], cold: ['Too cold', 'warn'] };
const PERMS = [['readSms', 'Read SMS', 'bad'], ['sendSms', 'Send SMS', 'bad'], ['calls', 'Calls', 'warn'], ['contacts', 'Contacts', 'warn']];
/** The phone's clock now: its timestamps are compared with this, so a skewed clock can't mislead. */
function phoneNow() {
  const n = S.status && num(S.status.now);
  return n && S.statusAt ? n + (Date.now() - S.statusAt) : Date.now();
}
function span(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 1) return 'under a minute';
  if (m < 60) return m + ' min';
  const hh = Math.floor(m / 60);
  if (hh < 24) return hh + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  return Math.floor(hh / 24) + ' d' + (hh % 24 ? ' ' + (hh % 24) + ' h' : '');
}
function bytes(b) {
  const g = b / 1e9;
  return g >= 10 ? Math.round(g) + ' GB' : g >= 1 ? g.toFixed(1) + ' GB' : Math.max(0, Math.round(b / 1e6)) + ' MB';
}
function patchDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m && MO[+m[2] - 1] ? +m[3] + ' ' + MO[+m[2] - 1] + ' ' + m[1] : s;
}
function wifiLevel(w) {
  const l = num(w.level), r = num(w.rssi);
  if (l != null) return Math.max(0, Math.min(4, Math.round(l)));
  return r == null ? null : r >= -55 ? 4 : r >= -65 ? 3 : r >= -72 ? 2 : r >= -80 ? 1 : 0;
}

/** Plain-data description of the Phone screen (also feeds the status pill). */
function phoneModel() {
  const s = S.status, off = S.offline;
  const issues = [], lv = { battery: 'ok', network: 'ok', relay: 'ok', forwarding: 'ok', perms: 'ok', system: 'ok' };
  const flag = (group, level, text) => { issues.push({ lv: level, text }); lv[group] = worst(lv[group], level); return level; };
  const hero = {
    name: (s && str(s.device)) || 'Your phone', state: off ? 'off' : s ? 'on' : 'wait',
    line: off
      ? (S.lastSeen ? 'Offline · last seen ' + hm(S.lastSeen) + ' · ' + ago(S.lastSeen) : 'Offline · no answer through the relay')
      : s ? 'Online now' : 'Connecting…',
  };
  const relayRows = [];
  const tiles = [], groups = [];
  const out = { hero, tiles, groups, issues, level: 'ok', battery: null, network: null };
  const relayGroup = () => {
    relayRows.push({ k: 'Host', v: S.host || '—', mono: true }, { k: 'Encryption', v: 'End-to-end · AES-256-GCM' });
    groups.push({ title: 'Relay', rows: relayRows });
  };
  if (!s) { relayGroup(); hero.notes = off ? [{ lv: 'bad', text: 'Your phone isn’t answering.' }] : []; out.level = off ? 'bad' : 'ok'; return out; }

  const now = phoneNow();
  const b = s.battery || {}, n = s.net || {}, w = n.wifi, c = n.cellular, r = s.relay || {}, f = s.forwarded, sys = s.system || {}, p = s.health;
  const since = (ts) => span(now - ts);
  const when = (ts) => ago(Date.now() - (now - ts));

  // ---- battery
  const pct = num(b.percent), plug = str(b.plug), temp = num(b.tempC), health = str(b.health);
  if (pct != null || b.charging != null) {
    const charging = b.charging === true, full = b.full === true;
    const onBattery = plug ? plug === 'none' && !charging : b.charging === false && !full && !(pct >= 95);
    const power = charging ? 'Charging' + (PLUG[plug] ? ' · ' + PLUG[plug] : '') : onBattery ? 'Not plugged in' : full ? 'Full · plugged in' : 'Plugged in, not charging';
    let l = 'ok';
    if (onBattery) l = pct != null && pct <= 15 ? flag('battery', 'bad', `Battery is low (${pct}%) and the phone isn’t plugged in`) : flag('battery', 'warn', 'Not plugged in. The phone is running on battery.');
    const rows = [{ k: 'Power', v: power + (charging && full ? ' · full' : ''), lv: l }];
    if (temp != null) {
      const tl = temp >= 45 ? 'bad' : temp >= 40 ? 'warn' : 'ok';
      if (tl !== 'ok') flag('battery', tl, `Battery is hot: ${temp.toFixed(1)} °C`);
      rows.push({ k: 'Temperature', v: temp.toFixed(1) + ' °C' + (tl !== 'ok' ? ' · hot' : ''), lv: tl });
    }
    if (health) {
      const hh = BATT_HEALTH[health] || [cap(health), 'warn'];
      if (hh[1] !== 'ok') flag('battery', hh[1], 'Battery health: ' + hh[0].toLowerCase());
      rows.push({ k: 'Health', v: hh[0], lv: hh[1] });
    }
    out.battery = { pct, charging, lv: l };
    tiles.push({
      icon: 'battery', label: 'Battery', value: pct != null ? pct + '%' : charging ? 'Charging' : 'On battery', bolt: charging,
      sub: charging ? (full ? 'Charging · full' : 'Charging') : power, lv: lv.battery, meter: pct, meterLv: l,
    });
    groups.push({ title: 'Battery', rows });
  }

  // ---- network
  const kind = str(s.network);
  if (kind || w || c) {
    const rows = [];
    let sub = 'Connected', bars = null;
    if (kind === 'none') flag('network', 'bad', 'The phone reports no network connection');
    if (w) {
      const wl = wifiLevel(w), noNet = w.validated === false;
      if (noNet) flag('network', 'warn', 'Wi‑Fi is connected but has no internet');
      else if (wl != null && wl <= 1) flag('network', 'warn', 'Wi‑Fi signal is ' + SIGNAL[wl]);
      const text = noNet ? 'No internet' : wl != null ? cap(SIGNAL[wl]) + ' signal' : 'Connected';
      rows.push({ k: 'Wi‑Fi', v: text + (num(w.rssi) != null ? ' · ' + w.rssi + ' dBm' : ''), lv: noNet || (wl != null && wl <= 1) ? 'warn' : 'ok', bars: wl });
      if (kind === 'wifi') { sub = text; bars = wl; }
    } else if (s.net && kind !== 'wifi') rows.push({ k: 'Wi‑Fi', v: 'Not connected', lv: 'warn' });
    if (kind === 'cellular') flag('network', 'warn', 'Wi‑Fi is down. The phone is on mobile data.');
    if (c) {
      const carrier = [str(c.carrier), str(c.radio)].filter(Boolean).join(' '), cl = num(c.level);
      const state = c.data === true ? (kind === 'cellular' ? 'In use' : 'Ready as backup') : c.data === false ? 'Not available' : null;
      if (state || carrier) rows.push({ k: 'Mobile data', v: [state, carrier].filter(Boolean).join(' · '), lv: c.data === false && kind !== 'wifi' ? 'warn' : 'ok', bars: cl != null ? Math.max(0, Math.min(4, Math.round(cl))) : null });
      if (c.simReady != null) {
        if (c.simReady === false) flag('network', 'bad', 'The SIM isn’t ready, so SMS can’t arrive');
        rows.push({ k: 'SIM', v: c.simReady ? 'Ready' : 'Not ready', lv: c.simReady ? 'ok' : 'bad' });
      }
      if (kind === 'cellular') { sub = carrier || 'Mobile data'; bars = cl; }
      else if (kind === 'wifi' && c.data === true) sub += ' · backup ready';
    }
    if (n.vpn === true) rows.push({ k: 'VPN', v: 'On' });
    out.network = kind;
    tiles.push({ icon: kind === 'cellular' ? 'signal' : kind === 'none' ? 'wifiOff' : 'wifi', label: 'Network',
      value: kind === 'wifi' ? 'Wi‑Fi' : kind === 'cellular' ? 'Mobile data' : kind === 'none' ? 'No network' : 'Online', sub: kind === 'none' ? 'Not connected' : sub, lv: lv.network, bars });
    if (rows.length) groups.push({ title: 'Network', rows });
  }

  // ---- relay
  {
    const st = str(r.state) || 'connected', sinceTs = num(r.since);
    const text = { connected: 'Connected', connecting: 'Connecting…', error: 'Error', off: 'Off' }[st] || cap(st);
    if (st !== 'connected') flag('relay', st === 'connecting' ? 'warn' : 'bad', st === 'connecting' ? 'The relay tunnel is reconnecting' : 'The relay tunnel reports a problem: ' + text.toLowerCase());
    tiles.push({ icon: 'relay', label: 'Relay', value: text, sub: st === 'connected' && sinceTs ? 'for ' + since(sinceTs) : st === 'connected' ? 'End-to-end encrypted' : 'Tunnel to this Mini App', lv: lv.relay });
    relayRows.push({ k: 'Tunnel', v: text + (st === 'connected' && sinceTs ? ' · since ' + hm(Date.now() - (now - sinceTs)) : ''), lv: lv.relay });
  }

  // ---- forwarding
  {
    const rows = [];
    const on = s.forwarding !== false, bot = s.botListening;
    if (s.forwarding === false) flag('forwarding', 'bad', 'Forwarding to Telegram is turned off');
    if (bot === false) flag('forwarding', 'warn', 'The bot isn’t listening for Telegram replies');
    if (s.forwarding != null) rows.push({ k: 'SMS to Telegram', v: on ? 'On' : 'Off', lv: on ? 'ok' : 'bad' });
    if (bot != null) rows.push({ k: 'Telegram bot', v: bot ? 'Listening' : 'Not listening', lv: bot ? 'ok' : 'warn' });
    let value = on ? 'On' : 'Off', sub = on ? (bot === false ? 'Bot not listening' : 'SMS go to Telegram') : 'Turned off on the phone';
    if (f) {
      const today = num(f.today), last = num(f.last), q = num(f.queued);
      if (today != null) { rows.push({ k: 'Today', v: today + ' forwarded' }); if (on) value = today + ' today'; }
      if (last != null) { rows.push({ k: 'Last forwarded', v: cap(when(last)) + ' · ' + hm(Date.now() - (now - last)) }); if (on) sub = 'Last ' + when(last); }
      else if ('last' in f) { rows.push({ k: 'Last forwarded', v: 'Nothing yet' }); if (on) sub = 'Nothing forwarded yet'; }
      if (q != null) {
        if (q > 0) { flag('forwarding', 'warn', q + (q === 1 ? ' message is' : ' messages are') + ' waiting to be forwarded'); if (on) sub = q + ' waiting to send'; }
        rows.push({ k: 'Waiting', v: q > 0 ? q + ' queued' : 'Nothing queued', lv: q > 0 ? 'warn' : 'ok' });
      }
    }
    tiles.push({ icon: 'plane', label: 'Forwarding', value, sub, lv: lv.forwarding });
    if (rows.length) groups.push({ title: 'Forwarding', rows });
  }
  relayGroup();

  // ---- permissions
  if (p && typeof p === 'object') {
    const chips = [];
    for (const [key, label, level] of PERMS) {
      if (p[key] == null) continue;
      if (p[key] === false) flag('perms', level, label + ' permission is missing on the phone');
      chips.push({ label, lv: p[key] ? 'ok' : level });
    }
    if (p.batteryUnrestricted != null) {
      if (p.batteryUnrestricted === false) flag('perms', 'warn', 'Battery restrictions are on. Android may stop the app.');
      chips.push({ label: p.batteryUnrestricted ? 'Runs unrestricted' : 'Battery restricted', lv: p.batteryUnrestricted ? 'ok' : 'warn' });
    }
    if (chips.length) groups.push({ title: 'Permissions', chips });
  }

  // ---- system
  {
    const rows = [];
    const android = str(sys.android) || (num(sys.android) != null ? String(sys.android) : null), sp = str(sys.patch), app = str(sys.app);
    const boot = num(sys.bootAt), started = num(sys.appStartAt), free = num(sys.storageFree), total = num(sys.storageTotal);
    if (android || sp) rows.push({ k: 'Android', v: [android, sp && 'patch ' + patchDate(sp)].filter(Boolean).join(' · ') });
    if (app || started) rows.push({ k: 'SMS Forwarder', v: [app && 'v' + app, started && 'running ' + since(started)].filter(Boolean).join(' · ') });
    if (boot) rows.push({ k: 'Uptime', v: 'Up ' + since(boot) });
    if (free != null) {
      const sl = free < 5e8 ? 'bad' : free < 2e9 ? 'warn' : 'ok';
      if (sl !== 'ok') flag('system', sl, 'Storage is almost full: ' + bytes(free) + ' left');
      rows.push({ k: 'Storage', v: bytes(free) + ' free' + (total ? ' of ' + bytes(total) : ''), lv: sl, meter: total > 0 ? Math.round(100 * (1 - free / total)) : null });
    }
    const skew = num(s.now) != null && S.statusAt ? s.now - S.statusAt : 0;
    if (Math.abs(skew) > 90000) {
      flag('system', 'warn', 'The phone’s clock is ' + span(Math.abs(skew)) + (skew > 0 ? ' ahead' : ' behind'));
      rows.push({ k: 'Clock', v: span(Math.abs(skew)) + (skew > 0 ? ' ahead' : ' behind'), lv: 'warn' });
    }
    if (rows.length) groups.push({ title: 'System', rows });
  }

  issues.sort((x, y) => LEVELS.indexOf(y.lv) - LEVELS.indexOf(x.lv));
  out.level = off ? 'bad' : issues.reduce((a, i) => worst(a, i.lv), 'ok');
  hero.notes = off ? [{ lv: 'bad', text: 'Not answering. This is what the phone last reported.' }]
    : !issues.length ? [{ lv: 'ok', text: 'Everything is working' }]
    // The most serious few up here; every one of them is also marked on its tile and row below.
    : issues.length > 4 ? issues.slice(0, 3).concat({ lv: 'more', text: '+ ' + (issues.length - 3) + ' more, marked below' }) : issues;
  out.stale = off;
  return out;
}

const NOTE_ICON = { ok: 'check', warn: 'alert', bad: 'alert' };
const batt = (pct, level) => { const e = h('span', { class: 'batt ' + level }, h('i')); e.style.setProperty('--p', Math.max(6, Math.min(100, pct)) + '%'); return e; };
const signalBars = (level) => h('span', { class: 'bars', role: 'img', 'aria-label': 'Signal ' + SIGNAL[level] }, ...[0, 1, 2, 3].map((i) => h('i', { class: i < level ? 'on' : null })));
function meter(pct, level) {
  const m = h('div', { class: 'meter ' + (level || 'ok'), 'aria-hidden': 'true' }, h('i'));
  m.firstChild.style.width = Math.max(2, Math.min(100, pct)) + '%';
  return m;
}
function buildHero(m) {
  return h('div', { class: 'card hero ' + m.state },
    h('div', { class: 'hero-top' },
      h('div', { class: 'hero-ico', 'aria-hidden': 'true' }, icon('phone', 26, 1.8)),
      h('div', { class: 'grow' }, h('h2', null, m.name), h('div', { class: 'hero-state' }, h('span', { class: 'dot' }), m.line))),
    m.notes.length ? h('div', { class: 'notes' }, ...m.notes.map((n) => h('div', { class: 'note ' + n.lv }, NOTE_ICON[n.lv] ? icon(NOTE_ICON[n.lv], 16, n.lv === 'ok' ? 2.6 : 2.2) : null, h('span', null, n.text)))) : null);
}
function buildTiles(tiles, stale) {
  return h('div', { class: 'tiles' + (stale ? ' stale' : '') }, ...tiles.map((t) => h('div', { class: 'card tile ' + t.lv },
    h('div', { class: 'tile-top' }, h('span', { class: 'tile-ico' }, icon(t.icon, 18)), h('span', { class: 'tile-label grow' }, t.label),
      h('span', { class: 'lv-dot', role: 'img', 'aria-label': t.lv === 'ok' ? 'OK' : t.lv === 'warn' ? 'Needs attention' : 'Problem' })),
    h('div', { class: 'tile-val' }, h('span', null, t.value), t.bolt ? icon('bolt', 16, 2.2) : null, t.bars != null ? signalBars(t.bars) : null),
    h('div', { class: 'tile-sub' }, t.sub),
    t.meter != null ? meter(t.meter, t.meterLv) : null)));
}
function buildGroup(g) {
  const card = h('div', { class: 'card pcard' });
  for (const r of g.rows || []) {
    const v = h('dd', { class: (r.mono ? 'mono ' : '') + (r.lv && r.lv !== 'ok' ? r.lv : '') }, h('span', null, r.v), r.bars != null ? signalBars(r.bars) : null);
    const row = h('div', { class: 'prow' }, h('dt', null, r.k), v);
    if (r.meter != null) row.append(meter(r.meter, r.lv));
    card.append(row);
  }
  if (g.chips) card.append(h('div', { class: 'perms' }, ...g.chips.map((c) => h('span', { class: 'perm ' + c.lv }, icon(c.lv === 'ok' ? 'check' : 'alert', 13, 2.6), c.label))));
  return h('section', { class: 'pgroup' }, h('h2', { class: 'sect' }, g.title), g.rows ? h('dl', null, card) : card);
}
function renderPhone() {
  if (S.screen !== 'phone') return;
  const m = phoneModel();
  patch($('phone-view'), [
    { key: 'hero', sig: JSON.stringify(m.hero), build: () => buildHero(m.hero) },
    m.tiles.length ? { key: 'tiles', sig: JSON.stringify([m.tiles, m.stale]), build: () => buildTiles(m.tiles, m.stale) } : null,
    ...m.groups.map((g) => ({ key: 'g:' + g.title, sig: JSON.stringify(g), build: () => buildGroup(g) })),
  ].filter(Boolean));
}
function openPhone() {
  haptic('select');
  show('phone');
  $('phone-body').scrollTop = 0;
  renderPhone();
  if (!S.offline) schedulePoll(0); // fresh numbers right away, then every 5 s while this is open
}

// ---------------------------------------------------------------- boot
function setHost(host, save) {
  S.host = host;
  S.relay = new Relay(host, relayMoved);
  S.saveHost = !!save;
}
/** The phone answered (verified) on another of its relay hosts: use and remember that one. */
function relayMoved(host) {
  S.host = host;
  S.saveHost = false;
  store.set('relay_host', host);
}
/** Called after a verified reply: only then is a relay host from a link or QR remembered. */
function hostProven() {
  if (!S.saveHost) return;
  S.saveHost = false;
  store.set('relay_host', S.host);
}
function wire() {
  for (const el of $$('[data-icon]')) el.innerHTML = svg(el.dataset.icon, +el.dataset.size || 18, +el.dataset.sw || 2);
  buildPairing();
  $('list').addEventListener('click', onListClick);
  $('q').addEventListener('input', (e) => { S.query = e.target.value; renderList(); });
  $('fab').addEventListener('click', () => { haptic('light'); openNew(); });
  $('btn-more').addEventListener('click', openPhone);
  $('btn-more-off').addEventListener('click', openPhone);
  $('set-forget').addEventListener('click', forget);
  $('off-retry').addEventListener('click', probe);
  for (const b of $$('[data-retry]')) b.addEventListener('click', probe);
  for (const b of $$('[data-back]')) b.addEventListener('click', goBack);

  $('msg').addEventListener('input', growComposer);
  $('msg').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); submitChat(); }
  });
  // Tapping send must not take the focus (and the keyboard) away from the message box.
  for (const id of ['chat-send', 'to-clear']) $(id).addEventListener('mousedown', (e) => e.preventDefault());
  $('chat-send').addEventListener('click', () => { const typing = document.activeElement === $('msg'); submitChat(); if (typing) $('msg').focus({ preventScroll: true }); });
  $('thread').addEventListener('scroll', () => { const sc = $('thread'); S.atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 60; }, { passive: true });
  $('thread').addEventListener('click', (e) => {
    const b = e.target.closest('[data-retry-id]');
    const it = b && S.retry.get(b.dataset.retryId);
    if (it) sendChat(it.body, it.local ? it : null);
  });

  $('to').addEventListener('input', () => {
    const el = $('to');
    const atEnd = el.selectionStart === el.value.length;
    let v = el.value.replace(/[^\d+ ]/g, '').replace(/(?!^)\+/g, '');
    if (atEnd && !v.startsWith('+') && !v.startsWith('00')) v = natFormat(v.replace(/\D/g, '').replace(/^0/, ''));
    if (v !== el.value) el.value = v;
    S.picked = null;
    paintNew();
    querySuggestions(false);
  });
  $('to-clear').addEventListener('click', () => { $('to').value = ''; S.picked = null; paintNew(); querySuggestions(true); $('to').focus({ preventScroll: true }); });
  // While the number is being typed the message box steps aside, so the contact list gets the room.
  $('to').addEventListener('focus', updatePicking);
  $('to').addEventListener('blur', () => setTimeout(updatePicking, 120));
  $('to').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('body').focus({ preventScroll: true }); } });
  $('sug').addEventListener('mousedown', (e) => e.preventDefault());
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('q').blur(); } });
  $('sug').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    setTo(b.dataset.raw);
    S.picked = b.dataset.name || $('to').value;
    $('sug').hidden = $('sug-title').hidden = true;
    sugSeq++;
    haptic('select');
    paintNew();
    $('body').focus({ preventScroll: true });
    updatePicking();
  });
  $('body').addEventListener('input', paintNew);
  $('new-send').addEventListener('click', submitNew);

  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') goBack(); });
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: false });
  document.addEventListener('touchend', onTouchEnd, { passive: true });
  document.addEventListener('touchcancel', onTouchEnd, { passive: true });
  if (vv) { vv.addEventListener('resize', queueFit); vv.addEventListener('scroll', queueFit); }
  window.addEventListener('resize', queueFit);
  document.addEventListener('focusin', onFocusIn);
  // While the frame changes size (keyboard rising or falling) a chat read to the end stays at the end.
  if (window.ResizeObserver) new ResizeObserver(() => { if (S.screen === 'chat' && S.atBottom) { const sc = $('thread'); sc.scrollTop = sc.scrollHeight; } }).observe($('thread'));
  // Keyboard closing: grow back right away, in the same frame the field loses focus.
  document.addEventListener('focusout', onFocusOut);
  tgTry((t) => t.onEvent('viewportChanged', queueFit));
  // Focusing a field can scroll even overflow:hidden boxes; the frame and screens never move.
  for (const el of [$('app'), ...$$('.screen')]) el.addEventListener('scroll', () => { el.scrollTop = 0; el.scrollLeft = 0; });
  fitViewport();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !S.offline) schedulePoll(0);
  });
}
async function boot() {
  tgTry((t) => t.ready());
  tgTry((t) => t.expand());
  tgTry((t) => tgAtLeast('7.7') && t.disableVerticalSwipes());
  if (tgAtLeast('6.1')) {
    html.classList.add('tg-back');
    tgTry((t) => t.BackButton.onClick(goBack));
  }
  tgTry((t) => t.onEvent('themeChanged', applyTheme));
  applyTheme();
  wire();

  const fromLink = cleanHost(new URLSearchParams(location.search).get('relay'));
  const saved = cleanHost(await store.get('relay_host'));
  // The same phone's hosts (sms-x, sms-x-2, sms-x-3): start with the last one that worked.
  if (fromLink && saved && hostCandidates(fromLink).includes(saved)) setHost(saved, false);
  else if (fromLink) setHost(fromLink, fromLink !== saved);
  else if (saved) setHost(saved, false);
  if (!S.relay) return showMsg('norelay');

  const code = normaliseCode(await store.get('pair_code'));
  if (code.length !== CODE_LENGTH) return show('pair');
  await S.relay.setCode(code);
  enterApp(false);
}
boot().catch((e) => {
  console.error(e);
  toast('SMS Forwarder could not start: ' + (e && e.message ? e.message : 'unknown error'));
});

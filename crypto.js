// End-to-end encryption for the SMS Forwarder Mini App (see PROTOCOL.md).
// HKDF-SHA256 -> AES-256-GCM, envelopes are base64url(iv) + "." + base64url(ciphertext || tag).

const te = new TextEncoder();
const td = new TextDecoder();

export const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 24;
const SALT = 'sms-forwarder-miniapp-v1';
const INFO = 'aes-256-gcm';
export const AAD_REQ = 'sms-fwd/v1/req';
export const aadRes = (nonce) => 'sms-fwd/v1/res/' + nonce;

/** Uppercase and drop every character that is not in the pairing alphabet. */
export function normaliseCode(input) {
  let out = '';
  for (const ch of String(input || '').toUpperCase()) if (ALPHABET.includes(ch)) out += ch;
  return out;
}

export function b64u(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(str) {
  if (!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad base64url');
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** Derive the AES-256-GCM key from a normalised 24-character pairing code. */
export async function deriveKey(code, extractable = false) {
  const ikm = await crypto.subtle.importKey('raw', te.encode(code), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: te.encode(SALT), info: te.encode(INFO) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt']
  );
}

/** Encrypt a UTF-8 string into an envelope. `iv` is only passed by tests. */
export async function seal(key, aad, plaintext, iv = randomBytes(12)) {
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: te.encode(aad), tagLength: 128 },
    key,
    te.encode(plaintext)
  );
  return b64u(iv) + '.' + b64u(new Uint8Array(ct));
}

/** Decrypt an envelope to a UTF-8 string. Throws when the key, AAD or data is wrong. */
export async function open(key, aad, envelope) {
  const parts = String(envelope).trim().split('.');
  if (parts.length !== 2) throw new Error('bad envelope');
  const iv = unb64u(parts[0]);
  const data = unb64u(parts[1]);
  if (iv.length !== 12 || data.length < 16) throw new Error('bad envelope');
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: te.encode(aad), tagLength: 128 },
    key,
    data
  );
  return td.decode(pt);
}

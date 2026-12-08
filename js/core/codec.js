// Reveal-link token: "c1." + base64url( checksum(4 bayt) + XOR(UTF-8 JSON) )
// Gerçek şifreleme değildir; sadece organizatörün yanlışlıkla okumasını engeller.

const PREFIX = 'c1.';
const KEY = new TextEncoder().encode('yilbasi-cekilisi-🎄-gizli-anahtar');

function xor(bytes) {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ^ KEY[i % KEY.length] ^ ((i * 31) & 0xff);
  return out;
}

function fnv1a(bytes) {
  let h = 0x811c9dc5;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  if (!/^[A-Za-z0-9_-]*$/.test(str) || str.length % 4 === 1) return null;
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeReveal({ giver, receiver, wishlist, event } = {}) {
  const payload = { giver: String(giver ?? ''), receiver: String(receiver ?? '') };
  if (wishlist) payload.wishlist = String(wishlist);
  if (event) payload.event = event;
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const h = fnv1a(plain);
  const buf = new Uint8Array(4 + plain.length);
  buf[0] = h >>> 24; buf[1] = (h >>> 16) & 0xff; buf[2] = (h >>> 8) & 0xff; buf[3] = h & 0xff;
  buf.set(xor(plain), 4);
  return PREFIX + toB64url(buf);
}

export function decodeReveal(token) {
  try {
    if (typeof token !== 'string') return null;
    let t = token.trim();
    try { t = decodeURIComponent(t); } catch { /* yoksay */ }
    if (!t.startsWith(PREFIX)) return null;
    const buf = fromB64url(t.slice(PREFIX.length));
    if (!buf || buf.length < 5) return null;
    const plain = xor(buf.subarray(4));
    const h = ((buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3]) >>> 0;
    if (fnv1a(plain) !== h) return null;
    const obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
    if (!obj || typeof obj !== 'object' || typeof obj.giver !== 'string' || typeof obj.receiver !== 'string') return null;
    return {
      giver: obj.giver,
      receiver: obj.receiver,
      wishlist: typeof obj.wishlist === 'string' ? obj.wishlist : '',
      event: obj.event && typeof obj.event === 'object' ? obj.event : {},
    };
  } catch {
    return null;
  }
}

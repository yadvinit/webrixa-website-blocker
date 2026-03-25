/** Shared SHA-256(password + salt) helpers for options page and service worker. */

function bytesToB64(bytes) {
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomSaltB64() {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return bytesToB64(salt);
}

async function hashPassword(password, saltB64) {
  const salt = b64ToBytes(saltB64);
  const enc = new TextEncoder();
  const passBytes = enc.encode(password);
  const combined = new Uint8Array(salt.length + passBytes.length);
  combined.set(salt, 0);
  combined.set(passBytes, salt.length);
  const digest = await crypto.subtle.digest('SHA-256', combined.buffer);
  return bytesToB64(new Uint8Array(digest));
}

async function verifyPassword(password, saltB64, expectedHashB64) {
  const h = await hashPassword(password, saltB64);
  return h === expectedHashB64;
}

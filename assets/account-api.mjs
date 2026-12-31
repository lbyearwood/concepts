const encoder = new TextEncoder();

// Stretch the password on the device, outside the Worker's CPU budget. Each
// canonical email has its own site-specific salt. The Worker adds an independent
// random salt and a secret HMAC key. Treat the result as a password in transit.
export async function loginKey(email, password) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = encoder.encode('csrevision.org.uk/login/v1/' + email.trim().toLowerCase());
  const key = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 }, material, 256
  );
  return Array.from(new Uint8Array(key), n => n.toString(16).padStart(2, '0')).join('');
}

export async function api(path, data) {
  const { hostname } = location;
  let base = 'https://api.csrevision.org.uk';
  if (hostname === 'localhost' || hostname === '127.0.0.1') base = 'http://' + hostname + ':8787';
  else if (location.origin !== 'https://csrevision.org.uk') throw new Error('unavailable');
  const post = data !== undefined;
  const response = await fetch(base + path, {
    credentials: 'include', method: post ? 'POST' : 'GET', cache: 'no-store',
    referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(15000),
    ...(post && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'unavailable');
  return result;
}

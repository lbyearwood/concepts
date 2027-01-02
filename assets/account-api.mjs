const encoder = new TextEncoder();

// Stretch the password on the device, outside the Worker's CPU budget.
// The Worker adds an independent random salt and a secret HMAC key.
// Treat the result as a password in transit.
async function derive(input, password) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = encoder.encode(input);
  const key = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 }, material, 256
  );
  return Array.from(new Uint8Array(key), n => n.toString(16).padStart(2, '0')).join('');
}

export function loginKey(email, password) {
  return derive('csrevision.org.uk/login/v1/' + email.trim().toLowerCase(), password);
}

// The random public salt follows the credential through an email change.
export async function newPassword(password) {
  if ([...password].length < 15) throw new Error('invalid_password');
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  return { salt, key: await derive('csrevision.org.uk/login/v2/' + salt, password) };
}

export async function signInKeys(email, password, request = api) {
  const { salt } = await request('/login/salt', { email });
  if (!/^[a-f0-9]{32}$/.test(salt)) throw new Error('unavailable');
  // A uniform request also supports accounts created before editable email addresses.
  const [key, legacyKey] = await Promise.all([
    derive('csrevision.org.uk/login/v2/' + salt, password), loginKey(email, password)
  ]);
  return { key, legacyKey };
}

export async function api(path, data) {
  const { hostname } = location;
  let base = 'https://api.csrevision.org.uk';
  if (hostname === 'localhost' || hostname === '127.0.0.1') base = 'http://' + hostname + ':8787';
  else if (location.origin !== 'https://csrevision.org.uk') throw new Error('unavailable');
  const post = data !== undefined;
  const routes = globalThis.CSRRoutes;
  const at = routes?.route();
  let response, result;
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (at && post && !['/login', '/register', '/login/salt', '/password/forgot', '/password/reset', '/email/request', '/email/verify'].includes(path)) headers['X-CSR-Screen'] = at;
    response = await fetch(base + path, {
      credentials: 'include', method: post ? 'POST' : 'GET', cache: 'no-store',
      keepalive: path === '/tests/void', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(path === '/tests/approve' ? 55000 : 15000),
      ...(post && { headers, body: JSON.stringify(data) })
    });
    result = await response.json();
  } catch (error) {
    const code = error.name === 'TimeoutError' ? 'TIMEOUT' : response ? 'INVALID_RESPONSE' : 'NETWORK';
    routes?.failure(path, code, response?.status, at);
    throw error;
  }
  if (!response.ok) {
    if (!response.headers.has('X-CSR-Logged')) {
      routes?.failure(path, result.error?.toUpperCase() || 'HTTP_ERROR', response.status, at);
    }
    if (response.status === 401) routes?.identify(null);
    const error = new Error(result.error || 'unavailable');
    if (Number.isInteger(result.deleteAt)) error.deleteAt = result.deleteAt;
    if (result.lastAttempt === true) error.lastAttempt = true;
    if (Number.isInteger(result.retryAfter)) error.retryAfter = result.retryAfter;
    throw error;
  }
  if (path === '/logout') routes?.identify(null);
  if (path === '/session' || path === '/students/results') routes?.identify(response.headers.get('X-CSR-Visit'));
  return result;
}

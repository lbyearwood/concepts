// Only the Worker can verify a challenge. Never trust a client-supplied action,
// hostname or success flag. Cloudflare enforces expiry and one use per token.
export async function verifyChallenge(secret, token, action) {
  if (!secret) throw new Error('Missing CAPTCHA configuration');
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) return false;
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret, response: token }),
    signal: AbortSignal.timeout(7000), redirect: 'manual'
  });
  if (!response.ok) throw new Error('CAPTCHA unavailable');
  const result = await response.json();
  if (result['error-codes']?.some(code => ['missing-input-secret', 'invalid-input-secret', 'internal-error'].includes(code))) {
    throw new Error('CAPTCHA unavailable');
  }
  return result.success === true && result.hostname === 'csrevision.org.uk' && result.action === action;
}

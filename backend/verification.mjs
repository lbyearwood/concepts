import { cleanEmail, digest, limit, Problem, randomHex } from './accounts.mjs';

const date = seconds => new Date(seconds * 1000).toLocaleString('en-GB', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/London'
});

// Only the database-selected current address can receive a link. Password
// resets use a separate table, so neither token works for the other purpose.
async function sendLink(env, email, accountId) {
  const db = env.DB;
  const token = randomHex(32);
  const hash = await digest(token);
  const issued = await db.prepare(`
    INSERT INTO verification_links(token_hash, user_id, expires_at)
    SELECT ?, u.id, min(p.delete_at, unixepoch() + 86400)
    FROM users u JOIN pending_verification p ON u.id = p.user_id
    WHERE u.email = ? AND (? IS NULL OR u.id = ?) AND p.delete_at > unixepoch()
      AND u.email NOT LIKE '%.test'
      AND COALESCE((SELECT messages FROM reset_budget WHERE day = date('now')), 0) < 90
      AND NOT EXISTS (SELECT 1 FROM verification_links WHERE user_id = u.id AND issued_at > unixepoch() - 60)
      AND (SELECT count(*) FROM verification_links WHERE user_id = u.id AND expires_at > unixepoch()) < 5
    RETURNING user_id, expires_at
  `).bind(hash, email, accountId, accountId).first();
  if (!issued) return;
  const pending = await db.prepare(`
    SELECT p.freeze_at, p.delete_at, p.freeze_at <= unixepoch() AS frozen
    FROM pending_verification p JOIN verification_links l ON l.user_id = p.user_id
    WHERE l.token_hash = ? AND l.expires_at > unixepoch()
  `).bind(hash).first();
  if (!pending) return;
  const reminder = pending.frozen ? 'Verify your email to unfreeze your account.' :
    'Verify your email before ' + date(pending.freeze_at) + ' to keep using your account.';
  try {
    await env.EMAIL.send({
      from: 'no-reply@csrevision.uk', to: email, subject: 'Verify your CSRevision email address',
      text: 'If this is your CSRevision account, open the link and select Verify email.\n\n' +
        'https://csrevision.org.uk/verify-email.html#' + token + '\n\n' +
        'This link works once and expires on ' + date(issued.expires_at) + '.\n\n' +
        reminder + ' Without verification, your account will be deleted on ' + date(pending.delete_at) +
        '. All times are UK time.\n\nIf you didn’t request this, ignore this email.'
    });
  } catch {
    await db.prepare('DELETE FROM verification_links WHERE token_hash = ?').bind(hash).run();
    throw new Error('Delivery failed');
  }
}

export function queueVerification(env, ctx, email, accountId = null) {
  ctx.waitUntil(sendLink(env, email, accountId).catch(() => console.error('VERIFICATION_DELIVERY_FAILED')));
}

export async function requestVerification(env, data, ctx) {
  const email = cleanEmail(data.email);
  if (!env.EMAIL?.send) throw new Problem(503, 'unavailable');
  await limit(env.ACCOUNT_LIMIT, 'verify:' + email);
  // Uniform reply for nonexistent, verified, expired and pending accounts.
  queueVerification(env, ctx, email);
  return { body: { accepted: true } };
}

export async function verifyEmail(db, data) {
  if (typeof data.token !== 'string' || !/^[a-f0-9]{64}$/.test(data.token)) throw new Problem(400, 'invalid_verification');
  // This write and the trigger that consumes every outstanding link are atomic.
  const changed = await db.prepare(`
    UPDATE users SET email_verified_at = unixepoch()
    WHERE id = (SELECT l.user_id FROM verification_links l
      JOIN pending_verification p ON p.user_id = l.user_id
      WHERE l.token_hash = ? AND l.expires_at > unixepoch() AND p.delete_at > unixepoch())
    RETURNING id
  `).bind(await digest(data.token)).first();
  if (!changed) throw new Problem(400, 'invalid_verification');
  return { body: { verified: true } };
}

// Scheduled only. The client cannot nominate a user, date or cutoff for deletion.
// Recheck eligibility in the delete itself and retain all teachers and class owners.
export async function expireUnverified(db) {
  await db.batch([
    db.prepare('DELETE FROM verification_links WHERE expires_at <= unixepoch()'),
    db.prepare('DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM pending_verification WHERE freeze_at <= unixepoch())'),
    db.prepare(`DELETE FROM users WHERE id IN (
      SELECT p.user_id FROM pending_verification p
      WHERE p.delete_at <= unixepoch()
        AND NOT EXISTS (SELECT 1 FROM classes WHERE owner_id = p.user_id)
        AND NOT EXISTS (SELECT 1 FROM student_managers WHERE user_id = p.user_id)
      ORDER BY p.delete_at LIMIT 100
    ) AND is_teacher = 0 AND email_verified_at IS NULL`)
  ]);
}

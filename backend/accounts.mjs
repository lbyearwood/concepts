import { openClassKey, readCode, sealCode } from './class-codes.mjs';

const utf8 = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
export const randomHex = size => hex(crypto.getRandomValues(new Uint8Array(size)));
export const digest = async text => hex(await crypto.subtle.digest('SHA-256', utf8.encode(text)));
const sessionCookie = '__Host-csr';
const duration = 12 * 60 * 60;
const cookie = (value, seconds) => sessionCookie + '=' + value +
  '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds;

export class Problem extends Error {
  constructor(status, code, details = {}) { super(code); this.status = status; this.details = details; }
}

export function cleanName(value) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value)) return '';
  const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  return name && [...name].length <= 80 && /[\p{L}\p{N}]/u.test(name) ? name : '';
}

export function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const local = email.split('@')[0];
  if (email.length > 254 || local.length > 64 || local.startsWith('.') || local.endsWith('.') ||
      local.includes('..') || !/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(email)) {
    throw new Problem(400, 'invalid_email');
  }
  return email;
}

function token(request) {
  const value = (request.headers.get('Cookie') || '').split(';')
    .map(pair => pair.trim()).find(pair => pair.startsWith(sessionCookie + '='))?.slice(sessionCookie.length + 1);
  return /^[a-f0-9]{64}$/.test(value || '') ? value : null;
}

export async function currentUser(request, db) {
  const session = token(request);
  if (!session) return null;
  return db.prepare(
    'SELECT u.id, u.first_name AS firstName, u.surname, u.email, u.is_teacher AS teacher, s.visit_id AS visitId, ' +
    'MIN(s.expires_at, COALESCE((SELECT freeze_at FROM pending_verification WHERE user_id=u.id), s.expires_at)) AS accessUntil, ' +
    'EXISTS(SELECT 1 FROM student_managers a WHERE a.user_id = u.id) AS managesStudents ' +
    'FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > unixepoch() ' +
    'AND NOT EXISTS (SELECT 1 FROM pending_verification p WHERE p.user_id = u.id AND p.freeze_at <= unixepoch())'
  ).bind(await digest(session)).first();
}

export async function signOut(request, db) {
  const session = token(request);
  if (session) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await digest(session)).run();
  return { body: { signedOut: true }, cookie: cookie('', 0) };
}

export async function limit(binding, key) {
  if (!(await binding.limit({ key: await digest(key) })).success) throw new Problem(429, 'slow_down');
}

// Browser PBKDF2 performs the expensive password stretching. The derived key is
// a credential. Never log or persist it. Only the Worker holds the HMAC key.
async function verifier(pepper, id, salt, key, stored) {
  const secret = await crypto.subtle.importKey('raw', utf8.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const input = utf8.encode(['csr-v1', id, salt, key].join(':'));
  if (stored === undefined) return hex(await crypto.subtle.sign('HMAC', secret, input));
  const signature = Uint8Array.from(stored.match(/../g), pair => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', secret, signature, input);
}

const isKey = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);
const isSalt = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);

// Separate HMAC namespaces keep a supplied email from being usable as a
// lookup key in the failure table, even for unregistered addresses.
async function emailTag(env, purpose, email) {
  const secret = await crypto.subtle.importKey('raw', utf8.encode(env.ACCOUNT_PEPPER),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', secret, utf8.encode(purpose + ':' + email)));
}

async function attempts(db, identity) {
  return db.prepare('SELECT failures, locked_until - unixepoch() AS wait FROM signin_attempts WHERE identity = ?')
    .bind(identity).first();
}

function requireUnlocked(state) {
  if (state?.wait > 0) throw new Problem(429, 'login_locked', { retryAfter: state.wait });
}

// The write, increment and start of a lock form one atomic D1 statement.
// A parallel submission cannot extend a lock or lose a failure.
async function badPassword(db, identity) {
  const state = await db.prepare(
    'INSERT INTO signin_attempts(identity, failures) VALUES (?, 1) ' +
    'ON CONFLICT(identity) DO UPDATE SET ' +
    'failures = CASE WHEN locked_until > 0 THEN 1 ELSE failures + 1 END, ' +
    'locked_until = CASE WHEN failures = 4 THEN unixepoch() + 600 ELSE 0 END, ' +
    'updated_at = unixepoch() WHERE locked_until <= unixepoch() ' +
    'RETURNING failures, locked_until - unixepoch() AS wait'
  ).bind(identity).first();
  requireUnlocked(state ?? await attempts(db, identity));
  throw new Problem(401, 'invalid_login', state?.failures === 4 ? { lastAttempt: true } : {});
}

// Unknown and legacy addresses receive stable, opaque salts of the same shape.
// Show the same warning for all addresses, including after a page refresh.
export async function loginSalt(env, value) {
  const email = cleanEmail(value);
  const [placeholder, identity] = await Promise.all([
    emailTag(env, 'csr-login-salt', email), emailTag(env, 'csr-failures', email)
  ]);
  const [row, state] = await Promise.all([
    env.DB.prepare('SELECT login_salt FROM users WHERE email = ?').bind(email).first(),
    attempts(env.DB, identity)
  ]);
  return { salt: row?.login_salt ?? placeholder.slice(0, 32),
    ...(state?.failures === 4 && { lastAttempt: true }),
    ...(state?.wait > 0 && { retryAfter: state.wait }) };
}

export async function authenticate(request, env, data, register) {
  const email = cleanEmail(data.email);
  if (!isKey(data.key)) throw new Problem(400, 'invalid_request');
  const identity = await emailTag(env, 'csr-failures', email);
  if (!register) requireUnlocked(await attempts(env.DB, identity));
  await limit(env.ACCOUNT_LIMIT, (register ? 'register:' : 'auth:') + email);
  const db = env.DB;
  let user;
  if (register) {
    const firstName = cleanName(data.firstName);
    const surname = cleanName(data.surname);
    if (!firstName || !surname) throw new Problem(400, 'invalid_name');
    if (data.salt !== undefined && !isSalt(data.salt)) throw new Problem(400, 'invalid_request');
    const id = crypto.randomUUID();
    const salt = randomHex(16);
    const stored = await verifier(env.ACCOUNT_PEPPER, id, salt, data.key);
    user = await db.prepare(
      'INSERT INTO users(id, first_name, surname, email, password_salt, password_verifier, login_salt) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING ' +
      'RETURNING id, first_name AS firstName, surname, email, is_teacher AS teacher'
    ).bind(id, firstName, surname, email, salt, stored, data.salt ?? null).first();
    if (!user) throw new Problem(409, 'registration_failed');
  } else {
    const row = await db.prepare(
      'SELECT id, first_name AS firstName, surname, email, is_teacher AS teacher, ' +
      'login_salt, password_salt, password_verifier FROM users WHERE email = ?'
    ).bind(email).first();
    const key = !row?.login_salt && isKey(data.legacyKey) ? data.legacyKey : data.key;
    const match = await verifier(env.ACCOUNT_PEPPER, row?.id ?? crypto.randomUUID(),
      row?.password_salt ?? randomHex(16), key, row?.password_verifier ?? '0'.repeat(64));
    if (!row || !match) return badPassword(db, identity);
    user = row;
  }
  const session = randomHex(32);
  const previous = token(request);
  const sessionHash = await digest(session);
  const statements = [
    db.prepare('DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at <= unixepoch() LIMIT 50)'),
    // Recheck both the password and lock inside the session-creation transaction.
    db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) SELECT ?, id, unixepoch() + ? FROM users ' +
      'WHERE id = ? AND email = ? AND (? IS NULL OR password_verifier = ?) AND NOT EXISTS ' +
      '(SELECT 1 FROM signin_attempts WHERE identity = ? AND locked_until > unixepoch()) AND NOT EXISTS ' +
      '(SELECT 1 FROM pending_verification p WHERE p.user_id = users.id AND p.freeze_at <= unixepoch())')
      .bind(sessionHash, duration, user.id, email, user.password_verifier ?? null, user.password_verifier ?? null,
        register ? null : identity),
    db.prepare('DELETE FROM signin_attempts WHERE identity = ? AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)')
      .bind(identity, sessionHash),
    db.prepare('DELETE FROM signin_attempts WHERE identity IN (SELECT identity FROM signin_attempts ' +
      'WHERE updated_at < unixepoch() - 2592000 LIMIT 50)')
  ];
  if (previous) statements.push(db.prepare('DELETE FROM sessions WHERE token_hash = ? AND EXISTS ' +
    '(SELECT 1 FROM sessions WHERE token_hash = ?)').bind(await digest(previous), sessionHash));
  const [, created] = await db.batch(statements);
  if ((created.meta ?? created).changes === 0) {
    requireUnlocked(await attempts(db, identity));
    // Only disclose a freeze to someone who supplied the correct password.
    const pending = await db.prepare('SELECT delete_at FROM pending_verification ' +
      'WHERE user_id = ? AND freeze_at <= unixepoch() AND delete_at > unixepoch()').bind(user.id).first();
    if (pending) throw new Problem(403, 'verification_required', { deleteAt: pending.delete_at });
    throw new Problem(401, 'invalid_login');
  }
  return { user, cookie: cookie(session, duration) };
}

// The edge handler returns the same response before this work runs for any
// valid address. Only a registered address in D1 can receive a link.
async function sendReset(env, email) {
  const db = env.DB;
  const token = randomHex(32);
  const hash = await digest(token);
  const [, , issued] = await db.batch([
    db.prepare('DELETE FROM password_resets WHERE expires_at <= unixepoch()'),
    db.prepare("DELETE FROM reset_budget WHERE day < date('now')"),
    db.prepare(
      'INSERT INTO password_resets(token_hash, user_id) SELECT ?, id FROM users u WHERE email = ? ' +
      'AND NOT EXISTS (SELECT 1 FROM pending_verification p WHERE p.user_id = u.id AND p.delete_at <= unixepoch()) ' +
      "AND COALESCE((SELECT messages FROM reset_budget WHERE day = date('now')), 0) < 90 " +
      'AND NOT EXISTS (SELECT 1 FROM password_resets WHERE user_id = u.id AND issued_at > unixepoch() - 60) ' +
      'AND (SELECT count(*) FROM password_resets WHERE user_id = u.id) < 3'
    ).bind(hash, email)
  ]);
  if (!(issued.meta ?? issued).changes) return;
  try {
    await env.EMAIL.send({
      from: 'no-reply@csrevision.uk', to: email, subject: 'Reset your CSRevision password',
      text: 'Someone asked to reset the password for this CSRevision account.\n\n' +
        'Choose a new password using this link within 15 minutes. The link works once.\n\n' +
        'https://csrevision.org.uk/reset-password.html#' + token + '\n\n' +
        'If you did not ask for this, ignore this email. Your password will stay the same.'
    });
  } catch {
    await db.prepare('DELETE FROM password_resets WHERE token_hash = ?').bind(hash).run();
    throw new Error('Delivery failed');
  }
}

export async function requestReset(env, data, ctx) {
  const email = cleanEmail(data.email);
  if (!env.EMAIL?.send) throw new Problem(503, 'unavailable');
  await limit(env.ACCOUNT_LIMIT, 'reset:' + email);
  ctx.waitUntil(sendReset(env, email).catch(() => console.error('RESET_DELIVERY_FAILED')));
  return { body: { accepted: true } };
}

export async function resetPassword(env, data) {
  if (!isKey(data.token)) throw new Problem(400, 'invalid_reset');
  if (!isKey(data.key) || !isSalt(data.salt)) throw new Problem(400, 'invalid_request');
  const db = env.DB;
  const hash = await digest(data.token);
  const row = await db.prepare('SELECT u.id, u.email FROM password_resets r JOIN users u ON u.id = r.user_id ' +
    'WHERE r.token_hash = ? AND r.expires_at > unixepoch()').bind(hash).first();
  if (!row) throw new Problem(400, 'invalid_reset');
  const salt = randomHex(16);
  const stored = await verifier(env.ACCOUNT_PEPPER, row.id, salt, data.key);
  // The first successful UPDATE consumes the link via trigger. A parallel
  // request, email change or teacher reset cannot reuse it.
  const [changed] = await db.batch([
    db.prepare('UPDATE users SET login_salt = ?, password_salt = ?, password_verifier = ?, ' +
      'student_version = student_version + 1 WHERE id = ? AND NOT EXISTS (SELECT 1 FROM pending_verification ' +
      'WHERE user_id = users.id AND delete_at <= unixepoch()) AND EXISTS (SELECT 1 FROM password_resets ' +
      'WHERE user_id = users.id AND token_hash = ? AND expires_at > unixepoch())')
      .bind(data.salt, salt, stored, row.id, hash),
    db.prepare('DELETE FROM signin_attempts WHERE identity = ? AND EXISTS ' +
      '(SELECT 1 FROM users WHERE id = ? AND password_verifier = ?)')
      .bind(await emailTag(env, 'csr-failures', row.email), row.id, stored)
  ]);
  if (!(changed.meta ?? changed).changes) throw new Problem(400, 'invalid_reset');
  return { body: { changed: true } };
}

export async function profile(db, user) {
  const classes = await db.prepare(
    'SELECT c.id, c.name FROM memberships m JOIN classes c ON c.id = m.class_id ' +
    'WHERE m.user_id = ? AND c.active = 1 ORDER BY c.name COLLATE NOCASE'
  ).bind(user.id).all();
  const result = { reference: user.id, firstName: user.firstName, surname: user.surname, email: user.email,
    teacher: !!user.teacher, classes: classes.results };
  if (!user.teacher) {
    const pending = await db.prepare('SELECT freeze_at AS freezeAt, delete_at AS deleteAt ' +
      'FROM pending_verification WHERE user_id = ?').bind(user.id).first();
    const messages = await db.prepare(`
      SELECT c.name AS className, t.score, t.marked_at AS markedAt FROM written_tests t
      JOIN classes c ON t.class_id=c.id AND c.active=1
      WHERE t.user_id=? AND t.topic='1.1' AND t.status='marked'
      ORDER BY t.marked_at DESC LIMIT 10`).bind(user.id).all();
    if (messages.results.length) result.testMessages = messages.results;
    if (pending) result.verification = { freezeAt: pending.freezeAt, deleteAt: pending.deleteAt };
  }
  if (user.teacher) {
    result.owned = (await db.prepare(
      'SELECT id, name FROM classes WHERE owner_id = ? AND active = 1 ORDER BY name COLLATE NOCASE'
    ).bind(user.id).all()).results;
  }
  return result;
}

export async function join(db, userId, value) {
  const code = typeof value === 'string' ? value.toUpperCase().replace(/[\s-]/g, '') : '';
  if (!/^[A-Z2-9]{12}$/.test(code)) return false;
  const row = await db.prepare('SELECT id FROM classes WHERE code_hash = ? AND active = 1')
    .bind(await digest(code)).first();
  if (!row) return false;
  await enrol(db, userId, row.id);
  return true;
}

async function enrol(db, userId, classId) {
  await db.prepare(
    'INSERT INTO memberships(user_id, class_id) VALUES (?, ?) ON CONFLICT(user_id, class_id) DO NOTHING'
  ).bind(userId, classId).run();
}

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), n => letters[n & 31]).join('');
}

// Repeat the class, owner and version checks in the write. Another tab may
// have changed a record while a teacher had the editor open.
const managedStudent = 'id = ? AND is_teacher = 0 AND student_version = ? ' +
  'AND EXISTS (SELECT 1 FROM memberships m JOIN classes c ON c.id = m.class_id ' +
  'JOIN student_managers a ON a.user_id = c.owner_id JOIN users t ON t.id = a.user_id ' +
  'WHERE m.user_id = users.id AND c.id = ? AND c.active = 1 AND c.owner_id = ? AND t.is_teacher = 1) ' +
  'AND NOT EXISTS (SELECT 1 FROM classes owned WHERE owned.owner_id = users.id)';

export async function changeStudent(env, user, path, data, addressChanged) {
  if (!user.teacher || !user.managesStudents) throw new Problem(403, 'forbidden');
  if (typeof data.studentId !== 'string' || typeof data.classId !== 'string' ||
      !Number.isSafeInteger(data.version) || data.version < 0) throw new Problem(400, 'invalid_request');
  const target = [data.studentId, data.version, data.classId, user.id];
  const db = env.DB;
  const student = await db.prepare('SELECT email, login_salt FROM users WHERE ' + managedStudent)
    .bind(...target).first();
  if (!student) throw new Problem(409, 'student_changed');
  if (path === '/students/delete') {
    if (data.confirmEmail !== student.email) throw new Problem(400, 'confirm_email');
    const deleted = await db.prepare('DELETE FROM users WHERE ' + managedStudent + ' AND email = ? COLLATE BINARY RETURNING id')
      .bind(...target, data.confirmEmail).first();
    if (!deleted) throw new Problem(409, 'student_changed');
    return { deleted: true };
  }
  const firstName = cleanName(data.firstName);
  const surname = cleanName(data.surname);
  const email = cleanEmail(data.email);
  if (!firstName || !surname) throw new Problem(400, 'invalid_name');
  let fields = 'first_name = ?, surname = ?, email = ?, student_version = student_version + 1';
  const values = [firstName, surname, email];
  if (data.key !== undefined || data.salt !== undefined) {
    if (!isKey(data.key) || !isSalt(data.salt)) throw new Problem(400, 'invalid_password');
    const salt = randomHex(16);
    fields += ', password_salt = ?, password_verifier = ?, login_salt = ?';
    values.push(salt, await verifier(env.ACCOUNT_PEPPER, data.studentId, salt, data.key), data.salt);
  } else if (!student.login_salt && email !== student.email) {
    // Older email-bound credentials cannot be silently invalidated.
    throw new Problem(400, 'password_needed');
  }
  const updated = await db.prepare('UPDATE OR IGNORE users SET ' + fields +
    ' WHERE ' + managedStudent + ' RETURNING id').bind(...values, ...target).first();
  if (!updated) {
    const exists = await db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').bind(email, data.studentId).first();
    throw new Problem(409, exists ? 'email_taken' : 'student_changed');
  }
  if (email !== student.email) addressChanged(email, data.studentId);
  return { saved: true };
}

// Roles are granted out of band by the D1 administrator. No client-provided
// role, owner or user ID is used to authorise a request.
export async function teacherAction(db, user, path, data, codeSecret) {
  if (!user.teacher) throw new Problem(403, 'forbidden');
  if (path === '/classes/cards') {
    const key = await openClassKey(codeSecret);
    const { results } = await db.prepare(
      'SELECT c.id, c.name, c.owner_id, c.code_box, ' +
      '(SELECT COUNT(*) FROM memberships m WHERE m.class_id = c.id) AS studentCount ' +
      'FROM classes c WHERE c.owner_id = ? AND c.active = 1 ORDER BY c.name COLLATE NOCASE, c.id'
    ).bind(user.id).all();
    const classes = await Promise.all(results.map(async row => ({
      id: row.id, name: row.name, studentCount: row.studentCount, code: await readCode(key, row)
    })));
    return { classes };
  }
  if (path === '/classes') {
    const name = cleanName(data.name);
    if (!name) throw new Problem(400, 'invalid_class_name');
    const id = crypto.randomUUID();
    const code = newCode();
    const box = await sealCode(await openClassKey(codeSecret), { id, owner_id: user.id }, code);
    await db.prepare('INSERT INTO classes(id, owner_id, name, code_hash, code_box) VALUES (?, ?, ?, ?, ?)')
      .bind(id, user.id, name, await digest(code), box).run();
    return { id, name, code };
  }
  const group = await db.prepare('SELECT id, name FROM classes WHERE id = ? AND owner_id = ? AND active = 1')
    .bind(typeof data.classId === 'string' ? data.classId : '', user.id).first();
  if (!group) throw new Problem(404, 'no_class');
  if (path === '/classes/markbook') {
    if (!Number.isInteger(data.unit) || data.unit < 1 || data.unit > 8) throw new Problem(400, 'invalid_unit');
    // Keep pupils with no attempts in the register. Use the ID only for grouping namesakes.
    const { results } = await db.prepare(`
      SELECT u.id, u.first_name, u.surname, r.topic, r.activity, r.score, r.total
      FROM classes c JOIN memberships m ON m.class_id = c.id
      JOIN users u ON u.id = m.user_id
      LEFT JOIN activity_results r ON r.class_id = c.id AND r.user_id = m.user_id AND r.topic GLOB ?
      WHERE c.id = ? AND c.owner_id = ? AND c.active = 1 AND u.is_teacher = 0
      ORDER BY u.surname COLLATE NOCASE, u.first_name COLLATE NOCASE, u.id
    `).bind(data.unit + '.*', group.id, user.id).all();
    const roster = new Map();
    for (const row of results) {
      if (!roster.has(row.id)) roster.set(row.id, { firstName: row.first_name, surname: row.surname, results: [] });
      if (row.activity !== null) {
        const { topic, activity, score, total } = row;
        roster.get(row.id).results.push({ topic, activity, score, total });
      }
    }
    return { students: Array.from(roster.values()) };
  }
  if (path === '/classes/rename') {
    const name = cleanName(data.name);
    if (!name) throw new Problem(400, 'invalid_class_name');
    if (data.currentName !== group.name) throw new Problem(409, 'class_name_changed');
    const renamed = await db.prepare(
      'UPDATE classes SET name = ? WHERE id = ? AND owner_id = ? AND active = 1 AND name = ? RETURNING id, name'
    ).bind(name, group.id, user.id, group.name).first();
    if (!renamed) throw new Problem(409, 'class_name_changed');
    return renamed;
  }
  if (path === '/classes/delete') {
    // Require the exact typed name at the point of deletion, even if another tab just renamed the class.
    if (data.confirmName !== group.name) throw new Problem(409, 'class_name_changed');
    const deleted = await db.prepare(
      'DELETE FROM classes WHERE id = ? AND owner_id = ? AND active = 1 AND name = ? RETURNING id'
    ).bind(group.id, user.id, data.confirmName).first();
    if (!deleted) throw new Problem(409, 'class_name_changed');
    // The membership foreign key removes only this register. Student accounts are independent.
    return deleted;
  }
  if (path === '/classes/code') {
    const code = newCode();
    const box = await sealCode(await openClassKey(codeSecret), { id: group.id, owner_id: user.id }, code);
    await db.prepare('UPDATE classes SET code_hash = ?, code_box = ? WHERE id = ? AND owner_id = ?')
      .bind(await digest(code), box, group.id, user.id).run();
    return { ...group, code };
  }
  if (path === '/classes/add') {
    const student = await db.prepare('SELECT id FROM users WHERE email = ? AND is_teacher = 0')
      .bind(cleanEmail(data.email)).first();
    if (!student) throw new Problem(404, 'no_student');
    await enrol(db, student.id, group.id);
  }
  const members = await db.prepare(
    'SELECT u.first_name AS firstName, u.surname, u.email' +
    (user.managesStudents ? ', u.id, u.student_version AS version, u.login_salt IS NULL AS legacy' : '') +
    ' FROM memberships m ' +
    'JOIN users u ON u.id = m.user_id WHERE m.class_id = ? AND u.is_teacher = 0 ORDER BY u.surname COLLATE NOCASE, u.first_name COLLATE NOCASE'
  ).bind(group.id).all();
  return { ...group, members: members.results };
}

// For server-side activity graders only. No route accepts marks from the browser.
// Completion times are epoch milliseconds, membership times are epoch seconds.
export async function saveActivityResult(db, userId, { topic, activity, score, total, completedAt }) {
  return db.prepare(`
    INSERT INTO activity_results (user_id, class_id, topic, activity, score, total, completed_at)
    SELECT m.user_id, m.class_id, ?, ?, ?, ?, ?
    FROM memberships m JOIN classes c ON m.class_id = c.id JOIN users u ON u.id = m.user_id
    WHERE m.user_id = ? AND c.active = 1 AND u.is_teacher = 0 AND m.joined_at * 1000 <= ?
      AND NOT EXISTS (SELECT 1 FROM pending_verification p WHERE p.user_id = u.id AND p.freeze_at <= unixepoch())
    ON CONFLICT (class_id, user_id, topic, activity) DO UPDATE SET
      score = excluded.score, total = excluded.total, completed_at = excluded.completed_at
    WHERE excluded.completed_at > activity_results.completed_at
  `).bind(topic, activity, score, total, completedAt, userId, completedAt).run();
}

// The session identifies the pupil. Never accept a class or pupil ID from the client.
// A completion can have a copy in more than one active class.
export async function studentResults(db, user) {
  if (user.teacher) throw new Problem(403, 'forbidden');
  const { results } = await db.prepare(`
    SELECT topic, activity, score, total FROM (
      SELECT r.topic, r.activity, r.score, r.total,
        ROW_NUMBER() OVER (
          PARTITION BY r.topic, r.activity ORDER BY r.completed_at DESC, r.class_id
        ) AS position
      FROM memberships m
      JOIN classes c ON c.id = m.class_id AND c.active = 1
      JOIN activity_results r ON r.class_id = m.class_id AND r.user_id = m.user_id
      WHERE m.user_id = ?
    ) WHERE position = 1
  `).bind(user.id).all();
  return { results };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { challengeControl } from '../assets/challenge.mjs';
import { saveActivityResult } from '../backend/accounts.mjs';
import worker from '../backend/worker.mjs';
import { loginKey, newPassword, signInKeys } from '../assets/account-api.mjs';

const migration = readFileSync(new URL('../backend/migrations/0001_accounts.sql', import.meta.url), 'utf8');
const site = 'https://csrevision.org.uk';
const post = { firstName: 'Asha', surname: 'Stone', email: 'student@example.test', key: 'b'.repeat(64) };

// Use the real migration and SQL statements against an isolated SQLite database.
// Expose only the part of the D1 API used by the Worker.
function fixture(t, beforeVerification) {
  const sql = new DatabaseSync(':memory:');
  t.after(async () => { await flush(); sql.close(); });
  sql.exec('PRAGMA foreign_keys=ON');
  sql.exec(migration);
  sql.exec(readFileSync(new URL('../backend/migrations/0002_class_cards.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0003_student_editor.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0004_markbook.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0005_session_history.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0006_signin.sql', import.meta.url), 'utf8'));
  beforeVerification?.(sql);
  sql.exec(readFileSync(new URL('../backend/migrations/0007_student_verification.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0008_wordsearch.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0009_written_tests.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../backend/migrations/0010_teacher_messages.sql', import.meta.url), 'utf8'));
  const sent = [];
  const pending = [];
  const ctx = { waitUntil: job => pending.push(job) };
  const flush = () => Promise.all(pending.splice(0));
  const used = new Set();
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.body.get('secret'), 'fixture-only');
    const challenge = init.body.get('response');
    if (challenge === 'down') return new Response('', { status: 503 });
    const success = !used.has(challenge) && challenge !== 'invalid';
    used.add(challenge);
    return Response.json({ success, hostname: challenge === 'other-site' ? 'other.test' : 'csrevision.org.uk',
      action: challenge.split('.')[0] });
  });
  function prepare(text, args = []) {
    const stmt = sql.prepare(text);
    return {
      bind: (...args) => prepare(text, args),
      first: () => stmt.get(...args) ?? null,
      all: () => ({ results: stmt.all(...args) }),
      run: () => stmt.run(...args)
    };
  }
  const DB = {
    prepare, batch(statements) {
      sql.exec('BEGIN');
      try {
        const result = statements.map(statement => statement.run());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
  const allow = { limit: () => ({ success: true }) };
  const env = { DB, AI:{run(){throw Error('Unexpected inference');}}, ACCOUNT_PEPPER: 'local-only'.repeat(6), CLASS_CODE_KEY: 'af'.repeat(32),
    EMAIL: { send: async message => sent.push(message) }, TURNSTILE_SECRET: 'fixture-only',
    NETWORK_LIMIT: allow, ACCOUNT_LIMIT: allow };
  async function call(path, body, cookie = '', options = {}) {
    const action = { '/login': 'login', '/register': 'register', '/password/forgot': 'recovery',
      '/email/request': 'verification' }[path];
    if (body && action) body = { challenge: action + '.' + crypto.randomUUID(), ...body };
    const headers = {
      Origin: site, Cookie: cookie, 'Content-Type': 'application/json',
      ...options.headers
    };
    const request = new Request('https://api.csrevision.org.uk' + path, {
      method: options.method ?? (body ? 'POST' : 'GET'), headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const response = await worker.fetch(request, env, ctx);
    const setCookie = response.headers.get('set-cookie');
    return { status: response.status, headers: response.headers, cookie: setCookie?.split(';')[0],
      body: response.status === 204 ? null :
        response.headers.get('Content-Type').startsWith('text/plain') ? await response.text() : await response.json() };
  }
  async function teacher(email = 'teacher@example.test') {
    const user = await call('/register', { ...post, email });
    assert.equal(user.status, 200);
    sql.prepare('UPDATE users SET is_teacher=1 WHERE id=?').run(user.body.account.reference);
    return user.cookie;
  }
  return { sql, env, call, teacher, sent, flush };
}

test('registration stores the profile and a verifier, never a raw key or session token', async t => {
  const { sql, call } = fixture(t);
  const key = await loginKey('STUDENT@example.test', 'fictional student phrase');
  const created = await call('/register', { ...post, key, email: ' STUDENT@example.test ', teacher: true });
  assert.equal(created.status, 200);
  const { reference, verification, ...profile } = created.body.account;
  assert.equal(verification.deleteAt - verification.freezeAt, 30 * 86400);
  assert.deepEqual(profile, { firstName: 'Asha', surname: 'Stone', email: post.email, teacher: false, classes: [] });
  assert.equal(created.body.failedCode, false);
  const row = sql.prepare('SELECT * FROM users').get();
  assert.equal(row.id, reference);
  assert.equal(row.password_verifier.length, 64);
  assert.ok(!JSON.stringify(row).includes(key));
  assert.ok(!JSON.stringify(created.body).includes(row.password_salt));
  const token = created.cookie.split('=')[1];
  assert.notEqual(sql.prepare('SELECT token_hash FROM sessions').get().token_hash, token);
  assert.match(created.headers.get('set-cookie'), /^__Host-csr=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200$/);
  assert.deepEqual((await call('/session', null, created.cookie)).body.account, created.body.account);
  assert.equal((await call('/register', post)).status, 409);
  assert.equal(sql.prepare('SELECT count(*) n FROM users').get().n, 1);
  const bad = await call('/login', post);
  const missing = await call('/login', { ...post, email: 'missing@example.test' });
  assert.equal(bad.status, 401);
  assert.deepEqual(bad.body, missing.body);
  const login = await call('/login', { email: post.email, key: await loginKey(post.email, 'fictional student phrase') }, created.cookie);
  assert.equal(login.status, 200);
  assert.notEqual(login.cookie, created.cookie);
  assert.equal((await call('/session', null, created.cookie)).body.account, null);
  assert.equal((await call('/logout', {}, login.cookie)).cookie, '__Host-csr=');
  assert.equal((await call('/session', null, login.cookie)).body.account, null);
});

test('a teacher can add an existing student without a code and registrations stay private', async t => {
  const { call, teacher, sql } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: '10 Computing' }, owner)).body;
  const { id: classId } = group;
  assert.ok(classId);
  assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM classes').get()).includes(group.code));
  const student = await call('/register', post);
  const add = email => call('/classes/add', { classId, email }, owner);
  assert.equal((await add('unknown@example.test')).body.error, 'no_student');
  assert.equal((await add('teacher@example.test')).body.error, 'no_student');
  const added = await add(' STUDENT@example.test ');
  assert.deepEqual(added.body.members, [{ firstName: post.firstName, surname: post.surname, email: post.email }]);
  assert.deepEqual((await add(post.email)).body.members, added.body.members);
  const profile = (await call('/session', null, student.cookie)).body.account;
  assert.deepEqual(profile.classes, [{ id: classId, name: group.name }]);
  assert.ok(!profile.owned);
  assert.deepEqual((await call('/session', null, owner)).body.account.owned, profile.classes);
  assert.deepEqual((await call('/classes/members', { classId }, owner)).body.members, added.body.members);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM users').get().n, 2);
});

test('only the owner can see active class cards, codes and unique enrolment counts', async t => {
  const { sql, call, teacher } = fixture(t);
  const owner = await teacher();
  const other = await teacher('other@example.test');
  const cards = cookie => call('/classes/cards', {}, cookie);
  assert.deepEqual((await cards(owner)).body.classes, []);
  const group = (await call('/classes', { name: 'Computing' }, owner)).body;
  const student = (await call('/register', post)).cookie;
  assert.equal((await cards()).status, 401);
  assert.equal((await cards(student)).status, 403);
  assert.deepEqual((await cards(other)).body.classes, []);
  const first = await cards(owner);
  assert.equal(first.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(first.body.classes, [{ ...group, studentCount: 0 }]);
  const target = { classId: group.id, email: post.email };
  await call('/classes/add', target, owner);
  await call('/classes/add', target, owner);
  assert.deepEqual((await cards(owner)).body.classes, [{ ...group, studentCount: 1 }]);
  const rotated = (await call('/classes/code', target, owner)).body;
  assert.notEqual(rotated.code, group.code);
  assert.deepEqual((await cards(owner)).body.classes, [{ ...rotated, studentCount: 1 }]);
  for (const cookie of [owner, student, other]) {
    assert.ok(!JSON.stringify((await call('/session', null, cookie)).body).includes(rotated.code));
  }
  sql.exec('UPDATE classes SET active = 0');
  assert.deepEqual((await cards(owner)).body.classes, []);
});

test('a legacy class keeps accepting the original code even before a display copy is saved', async t => {
  const { sql, call, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: 'Computing' }, owner)).body;
  sql.exec('UPDATE classes SET code_box = NULL');
  const student = await call('/register', { ...post, code: group.code });
  assert.equal(student.body.failedCode, false);
  assert.deepEqual((await call('/classes/cards', {}, owner)).body.classes,
    [{ id: group.id, name: group.name, studentCount: 1, code: null }]);
});

test('class code display needs the matching class, owner and configured key', async t => {
  const { sql, env, call, teacher } = fixture(t);
  const owner = await teacher();
  await call('/classes', { name: 'Computing' }, owner);
  const row = sql.prepare('SELECT * FROM classes').get();
  const { readCode, openClassKey } = await import('../backend/class-codes.mjs');
  const key = await openClassKey(env.CLASS_CODE_KEY);
  assert.ok(row.code_box);
  await assert.rejects(readCode(key, { ...row, id: 'different' }));
  await assert.rejects(readCode(key, { ...row, owner_id: 'different' }));
  env.CLASS_CODE_KEY = undefined;
  assert.equal((await call('/health')).status, 503);
  assert.equal((await call('/classes/cards', {}, owner)).status, 503);
});

test('renaming preserves the class ID, current code and register, including the student view', async t => {
  const { call, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: '10A Computing' }, owner)).body;
  const student = await call('/register', { ...post, code: group.code });
  const rename = name => call('/classes/rename', { classId: group.id, currentName: group.name, name }, owner);
  for (const invalid of ['', '   ', null, 'A'.repeat(81)]) assert.equal((await rename(invalid)).status, 400);
  const updated = await rename('  Year 10   Computing  ');
  assert.equal(updated.status, 200);
  const info = { id: group.id, name: 'Year 10 Computing' };
  assert.deepEqual(updated.body, info);
  assert.equal((await rename('Stale update')).status, 409);
  assert.deepEqual((await call('/classes/cards', {}, owner)).body.classes,
    [{ ...info, code: group.code, studentCount: 1 }]);
  assert.deepEqual((await call('/session', null, student.cookie)).body.account.classes, [info]);
  const joined = await call('/register', { ...post, email: 'second@example.test', code: group.code });
  assert.deepEqual(joined.body.account.classes, [info]);
});

test('delete requires a typed exact current name and only removes the specified class and its memberships', async t => {
  const { call, teacher, sql } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: 'Computing' }, owner)).body;
  const name = 'Year 10 Computing';
  const other = (await call('/classes', { name }, owner)).body;
  const student = (await call('/register', { ...post, code: group.code })).cookie;
  await call('/classes/join', { code: other.code }, student);
  const classId = group.id;
  await call('/classes/rename', { classId, currentName: group.name, name }, owner);
  const remove = confirmName => call('/classes/delete', { classId, confirmName }, owner);
  for (const invalid of [undefined, null, '', false, [name], group.name, 'year 10 computing', name + ' ', 'Year  10 Computing']) {
    assert.equal((await remove(invalid)).status, 409);
  }
  assert.equal((await call('/classes/members', { classId }, owner)).body.members.length, 1);
  assert.deepEqual((await remove(name)).body, { id: classId });
  assert.equal((await remove(name)).status, 404);
  assert.equal((await call('/classes/join', { code: group.code }, student)).status, 404);
  assert.equal((await call('/classes/members', { classId }, owner)).status, 404);
  assert.deepEqual((await call('/classes/cards', {}, owner)).body.classes, [{ ...other, studentCount: 1 }]);
  assert.deepEqual((await call('/session', null, student)).body.account.classes, [{ id: other.id, name }]);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM memberships').get().n, 1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM users').get().n, 2);
});

test('student and other teacher cannot list, edit or rotate a class they do not own', async t => {
  const { call, teacher } = fixture(t);
  const owner = await teacher();
  const other = await teacher('other@example.test');
  const student = (await call('/register', post)).cookie;
  const group = (await call('/classes', { name: 'Robotics' }, owner)).body;
  const data = { classId: group.id, email: post.email, teacher: true,
    name: 'New title', currentName: group.name, confirmName: group.name };
  for (const route of ['/classes/members', '/classes/code', '/classes/add', '/classes/rename', '/classes/delete']) {
    assert.equal((await call(route, data)).status, 401);
    assert.equal((await call(route, data, student)).status, 403);
    const denied = await call(route, data, other);
    assert.equal(denied.status, 404);
    assert.deepEqual(denied.body, { error: 'no_class' });
  }
  assert.equal((await call('/classes', { teacher: true, name: 'Spoofed' }, student)).status, 403);
  assert.equal((await call('/classes/join', { code: group.code }, other)).status, 403);
  assert.deepEqual((await call('/classes/members', data, owner)).body.members, []);
  assert.deepEqual((await call('/session', null, other)).body.account.owned, []);
});

test('students can join on registration or later and replacement codes keep existing members', async t => {
  const { call, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: '10A' }, owner)).body;
  const classInfo = [{ id: group.id, name: group.name }];
  const formatted = group.code.toLowerCase().match(/.{4}/g).join(' - ');
  const first = await call('/register', { ...post, code: formatted });
  assert.equal(first.body.failedCode, false);
  assert.deepEqual(first.body.account.classes, classInfo);
  const second = await call('/register', { ...post, email: 'another@example.test', code: 'typo' });
  assert.equal(second.body.failedCode, true);
  assert.deepEqual(second.body.account.classes, []);
  const target = { classId: group.id };
  const updated = await call('/classes/code', target, owner);
  assert.notEqual(updated.body.code, group.code);
  assert.equal((await call('/classes/join', { code: group.code }, second.cookie)).status, 404);
  for (let i = 0; i < 2; i++) {
    const joined = await call('/classes/join', { code: updated.body.code }, second.cookie);
    assert.deepEqual(joined.body.account.classes, classInfo);
  }
  const roster = await call('/classes/members', target, owner);
  assert.equal(roster.body.members.length, 2);
  assert.deepEqual((await call('/session', null, first.cookie)).body.account.classes, classInfo);
  assert.ok(!JSON.stringify(roster.body).includes(updated.body.code));
  assert.ok(!JSON.stringify(roster.body).includes(first.body.account.reference));
});

async function editorFixture(t) {
  const { sql, call, teacher } = fixture(t);
  const owner = await teacher();
  const manager = email => sql.prepare('INSERT INTO student_managers(user_id) SELECT id FROM users WHERE email=?').run(email);
  manager('teacher@example.test');
  const group = (await call('/classes', { name: 'Computing' }, owner)).body;
  const register = async email => (await call('/register', {
    ...post, email, ...await newPassword('original test passphrase'), code: group.code
  }));
  const student = await register(post.email);
  const login = async (email, password) => call('/login', {
    email, ...await signInKeys(email, password, async (path, body) => (await call(path, body)).body)
  });
  const members = async () => (await call('/classes/members', { classId: group.id }, owner)).body.members;
  const target = { studentId: student.body.account.reference, classId: group.id, version: 0 };
  const data = { ...target, firstName: post.firstName, surname: post.surname, email: post.email };
  return { sql, call, teacher, owner, manager, group, register, student, login, members, data };
}

test('edits preserve enrolment, change sign-in address independently and revoke old credentials and sessions', async t => {
  const { call, owner, group, student, login, members, data } = await editorFixture(t);
  const record = (await members())[0];
  assert.equal(record.id, data.studentId);
  assert.equal(record.legacy, 0);
  const name = { ...data, firstName: 'Amira', surname: 'Khan' };
  assert.equal((await call('/students/save', name, owner)).status, 200);
  const renamed = (await call('/session', null, student.cookie)).body.account;
  assert.equal(renamed.firstName, 'Amira');
  assert.equal(renamed.surname, 'Khan');
  assert.equal(renamed.classes[0].id, group.id);
  assert.equal((await call('/students/save', data, owner)).status, 409);
  const email = 'amira@example.test';
  const change = { ...name, email: ' Amira@Example.test ', version: 1 };
  assert.equal((await call('/students/save', change, owner)).status, 200);
  assert.equal((await call('/session', null, student.cookie)).body.account, null);
  assert.equal((await login(post.email, 'original test passphrase')).status, 401);
  const a = await login(email, 'original test passphrase');
  const b = await login(email, 'original test passphrase');
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(a.body.account.classes[0].id, group.id);
  await assert.rejects(newPassword('short'), /invalid_password/);
  const reset = { ...change, version: 2, ...await newPassword('a different test passphrase') };
  const saved = await call('/students/save', reset, owner);
  assert.deepEqual(saved.body, { saved: true });
  for (const session of [a, b]) assert.equal((await call('/session', null, session.cookie)).body.account, null);
  assert.equal((await login(email, 'original test passphrase')).status, 401);
  assert.equal((await login(email, 'a different test passphrase')).status, 200);
  assert.deepEqual(await members(), [{ id: data.studentId, firstName: 'Amira', surname: 'Khan', email, version: 3, legacy: 0 }]);
});

test('student writes require a designated manager, an owned active register and the correct student', async t => {
  const { call, owner, data, student, teacher, manager, sql, members } = await editorFixture(t);
  const other = await teacher('other@example.test');
  const second = (await call('/classes', { name: 'Different owner' }, other)).body;
  const viaEmail = await call('/classes/add', { classId: second.id, email: data.email }, other);
  assert.equal(viaEmail.body.members[0].id, undefined);
  const both = { ...data, classId: second.id, confirmEmail: data.email };
  for (const route of ['/students/save', '/students/delete']) {
    assert.equal((await call(route, data)).status, 401);
    assert.equal((await call(route, data, student.cookie)).status, 403);
    assert.equal((await call(route, both, other)).status, 403);
  }
  manager('other@example.test');
  const stranger = (await call('/register', { ...post, email: 'outside@example.test' })).body.account;
  const teacherID = (await call('/session', null, owner)).body.account.reference;
  for (const route of ['/students/save', '/students/delete']) {
    for (const id of [stranger.reference, teacherID]) {
      assert.equal((await call(route, { ...data, studentId: id, confirmEmail: data.email }, owner)).status, 409);
    }
    assert.equal((await call(route, { ...data, confirmEmail: data.email }, other)).status, 409);
    assert.equal((await call(route, both, owner)).status, 409);
  }
  assert.equal((await members()).length, 1);
  sql.prepare('UPDATE classes SET active = 0 WHERE id = ?').run(data.classId);
  assert.equal((await call('/students/delete', { ...data, confirmEmail: data.email }, owner)).status, 409);
});

test('invalid student changes and duplicate emails leave names, passwords and sessions intact', async t => {
  const { call, data, owner, student, register, members } = await editorFixture(t);
  await register('taken@example.test');
  const initial = await members();
  for (const change of [{ email: 'broken' }, { firstName: ' ' }, { surname: '' }, { key: 'bad' }, { salt: 'bad' }]) {
    assert.equal((await call('/students/save', { ...data, ...change }, owner)).status, 400);
  }
  const duplicate = await call('/students/save', { ...data, firstName: 'Other',
    email: 'TAKEN@example.test', ...await newPassword('unused test passphrase') }, owner);
  assert.equal(duplicate.body.error, 'email_taken');
  assert.deepEqual(await members(), initial);
  assert.ok((await call('/session', null, student.cookie)).body.account);
});

test('deletion requires the exact current email and removes only the selected account from all registers', async t => {
  const { call, owner, student, data, register, members } = await editorFixture(t);
  const other = await register('another@example.test');
  const second = (await call('/classes', { name: 'Second' }, owner)).body;
  await call('/classes/add', { classId: second.id, email: post.email }, owner);
  const remove = confirmEmail => call('/students/delete', { ...data, confirmEmail }, owner);
  for (const wrong of [undefined, '', post.email.toUpperCase(), post.email + ' ', 'another@example.test']) {
    assert.equal((await remove(wrong)).status, 400);
  }
  assert.equal((await members()).length, 2);
  assert.deepEqual((await remove(post.email)).body, { deleted: true });
  assert.equal((await remove(post.email)).status, 409);
  assert.equal((await call('/session', null, student.cookie)).body.account, null);
  assert.ok((await call('/session', null, other.cookie)).body.account);
  assert.equal((await members())[0].email, 'another@example.test');
  assert.equal((await call('/classes/members', { classId: second.id }, owner)).body.members.length, 0);
  assert.equal((await call('/classes/cards', {}, owner)).body.classes.length, 2);
});

test('changing a legacy email requires a new password and invalidates a stale delete confirmation', async t => {
  const { call, owner, group, login, members } = await editorFixture(t);
  const email = 'legacy-edit@example.test';
  const old = await call('/register', { ...post, email, code: group.code, key: await loginKey(email, 'previous login test phrase') });
  const target = { classId: group.id, studentId: old.body.account.reference, version: 0 };
  const changes = { ...target, firstName: post.firstName, surname: post.surname, email: 'changed@example.test' };
  assert.equal((await members()).find(m => m.id === target.studentId).legacy, 1);
  assert.equal((await call('/students/save', changes, owner)).body.error, 'password_needed');
  assert.ok((await call('/session', null, old.cookie)).body.account);
  const reset = await newPassword('a replacement test password');
  assert.equal((await call('/students/save', { ...changes, ...reset }, owner)).status, 200);
  assert.equal((await call('/session', null, old.cookie)).body.account, null);
  assert.equal((await call('/students/delete', { ...target, confirmEmail: email }, owner)).status, 409);
  assert.equal((await login(changes.email, 'a replacement test password')).status, 200);
  assert.equal((await members()).find(m => m.id === target.studentId).legacy, 0);
});

test('new login form still accepts existing accounts and never returns the original email in salt lookup', async t => {
  const { call, login } = await editorFixture(t);
  const email = 'legacy@example.test';
  const password = 'previous login test phrase';
  await call('/register', { ...post, email, key: await loginKey(email, password) });
  assert.equal((await login(email, password)).status, 200);
  for (const value of [email, 'unknown@example.test', post.email]) {
    const actual = (await call('/login/salt', { email: value })).body;
    assert.deepEqual(Object.keys(actual), ['salt']);
    assert.match(actual.salt, /^[0-9a-f]{32}$/);
    assert.deepEqual((await call('/login/salt', { email: value })).body, actual);
  }
});

test('expired sessions, inactive classes, unknown origins and malformed requests fail safely', async t => {
  const { call, sql, teacher, env } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: '10A' }, owner)).body;
  const student = (await call('/register', post)).cookie;
  sql.exec('UPDATE classes SET active=0');
  assert.equal((await call('/classes/join', { code: group.code }, student)).status, 404);
  assert.equal((await call('/classes/add', { classId: group.id, email: post.email }, owner)).status, 404);
  assert.equal((await call('/classes/rename', { classId: group.id, currentName: group.name, name: 'New title' }, owner)).status, 404);
  assert.equal((await call('/classes/delete', { classId: group.id, confirmName: group.name }, owner)).status, 404);
  sql.exec('UPDATE sessions SET expires_at=unixepoch()');
  assert.deepEqual((await call('/session', null, student)).body, { account: null });
  assert.equal((await call('/classes', { name: 'New' }, owner)).status, 401);
  assert.equal((await call('/register', { ...post, firstName: '  ' })).status, 400);
  assert.equal((await call('/register', { ...post, surname: '' })).status, 400);
  assert.equal((await call('/register', { ...post, email: 'bad-address' })).status, 400);
  assert.equal((await call('/register', { ...post, key: 'short' })).status, 400);
  assert.equal((await call('/login', post, '', { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  const denied = await call('/login', post, '', { headers: { Origin: 'https://other.example.test' } });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has('access-control-allow-origin'), false);
  const preflight = await call('/classes/add', null, '', { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), site);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
  assert.equal((await call('/session')).headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await call('/health')).body, { ready: true });
  const block = { limit: () => ({ success: false }) };
  const allow = env.ACCOUNT_LIMIT;
  env.ACCOUNT_LIMIT = block;
  assert.equal((await call('/login', post)).status, 429);
  env.ACCOUNT_LIMIT = allow;
  env.NETWORK_LIMIT = block;
  assert.equal((await call('/register', post)).status, 429);
  env.ACCOUNT_PEPPER = undefined;
  assert.equal((await call('/health')).status, 503);
});

test('only an active class owner can read a unit and only names and completed results leave the Worker', async t => {
  const { call, teacher, sql, env } = fixture(t);
  const owner = await teacher();
  const other = await teacher('second@example.test');
  const group = (await call('/classes', { name: 'Computing' }, owner)).body;
  const query = { classId: group.id, unit: 1 };
  const read = (cookie, data = query) => call('/classes/markbook', data, cookie);
  assert.equal((await read()).status, 401);
  assert.equal((await read(other)).status, 404);
  assert.deepEqual((await read(owner)).body, { students: [] });
  for (const unit of [0,9,1.1,'1','*',null]) {
    assert.equal((await read(owner, { ...query, unit })).status, 400);
  }
  const pupil = await call('/register', { ...post, code: group.code });
  assert.equal((await read(pupil.cookie)).status, 403);
  await call('/register', { ...post, email: 'namesake@example.test', code: group.code });
  await call('/register', { ...post, email: 'outside@example.test' });
  const first = await read(owner);
  const empty = { firstName: post.firstName, surname: post.surname, results: [] };
  assert.deepEqual(first.body.students, [empty, empty]);
  assert.match(first.headers.get('Cache-Control'), /no-store/);
  const entry = { topic: '1.16', activity: 'slides', score: 0, total: 4 };
  const save = mark => saveActivityResult(env.DB, pupil.body.account.reference, { ...mark, completedAt: Date.now() });
  await save(entry);
  await save({ ...entry, topic: '2.1', score: 1 });
  const data = (await read(owner)).body.students;
  assert.equal(data.length, 2);
  assert.deepEqual(data.flatMap(row => row.results), [entry]);
  assert.deepEqual(data.find(row => row.results.length), { ...empty, results: [entry] });
  const unit2 = await read(owner, { ...query, unit: 2 });
  assert.deepEqual(unit2.body.students.flatMap(s => s.results), [{ ...entry, topic: '2.1', score: 1 }]);
  sql.prepare('UPDATE classes SET active=0 WHERE id=?').run(group.id);
  assert.equal((await read(owner)).status, 404);
});

test('results follow current memberships, keep the latest completion and cascade with the membership', async t => {
  const { call, teacher, sql, env } = fixture(t);
  const owner = await teacher();
  const first = (await call('/classes', {name:'First'}, owner)).body;
  const next = (await call('/classes', {name:'Second'}, owner)).body;
  const pupil = await call('/register', { ...post, code: first.code });
  const id = pupil.body.account.reference;
  const timestamp = Date.now();
  const submit = (updates = {}) => saveActivityResult(env.DB, id, {
    topic: '1.1', activity: 'quiz', score: 5, total: 6, completedAt: timestamp, ...updates
  });
  const scores = async classId => (await call('/classes/markbook', { classId, unit: 1 }, owner)).body.students[0].results;
  await submit({completedAt: timestamp - 30000});
  assert.deepEqual(await scores(first.id), []);
  await submit();
  await call('/classes/join', { code: next.code }, pupil.cookie);
  assert.deepEqual(await scores(next.id), []);
  await submit({score: 0, completedAt: timestamp + 5000});
  await submit({score: 6, completedAt: timestamp + 1000});
  assert.equal((await scores(first.id))[0].score, 0);
  assert.equal((await scores(next.id))[0].score, 0);
  for (const activity of ['slides','test','crossword','mix-match','shoot']) await submit({ activity, completedAt: timestamp + 6000 });
  assert.equal((await scores(first.id)).length, 6);
  for (const invalid of [{score: 7},{score:-1},{total:0},{activity:'overall'},{topic:'1.0'}]) {
    await assert.rejects(submit({completedAt:timestamp + 7000, ...invalid}), /constraint/i);
  }
  sql.prepare('DELETE FROM memberships WHERE class_id=? AND user_id=?').run(first.id, id);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM activity_results WHERE class_id=?').get(first.id).n, 0);
  assert.equal((await scores(next.id)).length, 6);
  await call('/classes/delete', { classId: next.id, confirmName: next.name }, owner);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM activity_results').get().n, 0);
});

test('My results returns only the signed-in student’s latest scores across active classes', async t => {
  const { call, sql, teacher, env } = fixture(t);
  const owner = await teacher();
  const a = (await call('/classes', { name: 'A' }, owner)).body;
  const b = (await call('/classes', { name: 'B' }, owner)).body;
  const pupil = await call('/register', { ...post, code: a.code });
  const peer = await call('/register', { ...post, email: 'peer@example.test', code: a.code });
  const read = cookie => call('/students/results', undefined, cookie);
  const studentId = pupil.body.account.reference;

  assert.equal((await read()).status, 401);
  assert.equal((await read(owner)).status, 403);
  assert.equal((await call('/students/results?studentId=' + studentId, undefined, peer.cookie)).status, 404);
  assert.equal((await call('/students/results', { studentId, score: 5 }, peer.cookie)).status, 405);
  assert.equal((await call('/students/results', undefined, pupil.cookie, { headers: { Origin: 'https://example.test' } })).status, 403);
  assert.deepEqual((await read(pupil.cookie)).body, { results: [] });
  assert.equal((await call('/classes/join', { code: b.code }, pupil.cookie)).status, 200);

  const now = Date.now() + 1000;
  const mark = { topic:'1.16', activity:'quiz', score:0, total:10 };
  await saveActivityResult(env.DB, studentId, { ...mark, completedAt: now });
  await saveActivityResult(env.DB, peer.body.account.reference, { ...mark, score:9, completedAt: now });
  const mine = await read(pupil.cookie);
  assert.match(mine.headers.get('Cache-Control'), /private, no-store/);
  assert.deepEqual(mine.body, { results: [mark] });
  assert.deepEqual((await read(peer.cookie)).body, { results: [{ ...mark, score:9 }] });
  sql.prepare('UPDATE activity_results SET score=7, completed_at=? WHERE class_id=? AND user_id=?')
    .run(now + 10, b.id, studentId);
  assert.deepEqual((await read(pupil.cookie)).body, { results: [{ ...mark, score:7 }] });
  sql.prepare('UPDATE classes SET active=0 WHERE id=?').run(b.id);
  assert.deepEqual((await read(pupil.cookie)).body, { results: [mark] });
  sql.prepare('DELETE FROM memberships WHERE class_id=? AND user_id=?').run(a.id, studentId);
  assert.deepEqual((await read(pupil.cookie)).body, { results: [] });
  await call('/logout', {}, pupil.cookie);
  assert.equal((await read(pupil.cookie)).status, 401);
});

test('a student without a class has an empty results set', async t => {
  const { call } = fixture(t);
  const pupil = await call('/register', post);
  const response = await call('/students/results', undefined, pupil.cookie);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { results: [] });
});

async function visitFor(call, cookie) {
  const response = await call('/session', null, cookie);
  return response.headers.get('x-csr-visit');
}

test('visit history is private, belongs to the signed cookie, and survives logout without any credentials', async t => {
  const { call, sql } = fixture(t);
  const first = await call('/register', post);
  const second = await call('/register', { ...post, email: 'another@example.test' });
  const visit = await visitFor(call, first.cookie);
  assert.match(visit, /^[a-f0-9]{32}$/);
  assert.notEqual(visit, await visitFor(call, second.cookie));
  const data = { route: '/account.html', visit, email: 'ignored', userId: second.body.account.reference };
  for (const path of ['/history/list', '/history/events']) {
    assert.equal((await call(path, data)).status, 401);
    assert.equal((await call(path, data, first.cookie, { headers: { Origin: 'https://elsewhere.test' } })).status, 403);
  }
  assert.equal((await call('/history/events', data, second.cookie)).status, 403);
  assert.equal((await call('/history/events', data, first.cookie)).status, 200);
  const error = { ...data, code: 'INVALID_CODE', status: 404, feature: '/classes/join' };
  assert.equal((await call('/history/events', error, first.cookie)).status, 200);
  assert.deepEqual((await call('/history/list', { id: first.body.account.reference }, second.cookie)).body.events, []);
  await call('/logout', {}, first.cookie);
  assert.equal((await call('/history/events', data, first.cookie)).status, 401);
  const next = await call('/login', post);
  const history = (await call('/history/list', {}, next.cookie)).body;
  assert.notEqual(history.current, visit);
  assert.deepEqual(history.events.map(e => [e.visit, e.route, e.code, e.status]), [
    [visit, data.route, error.code, 404], [visit, data.route, null, null]
  ]);
  assert.ok(history.events.every(e => e.ended && e.ended >= e.started));
  assert.equal((await call('/history/events', data, next.cookie)).status, 403);
  const saved = sql.prepare('SELECT * FROM visit_sessions WHERE id=?').get(visit);
  assert.equal(saved.user_id, first.body.account.reference);
  const records = JSON.stringify([saved, history]);
  for (const privateData of ['ignored', post.email, first.cookie.split('=')[1], post.key, 'token_hash']) {
    assert.ok(!records.includes(privateData));
  }
  assert.ok(!JSON.stringify(history).includes(saved.user_id));
  sql.prepare('DELETE FROM users WHERE id = ?').run(saved.user_id);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM visit_events').get().n, 0);
});

test('diagnostics reject arbitrary text, crafted routes and fake error codes, and page older events', async t => {
  const { call, sql } = fixture(t);
  const { cookie } = await call('/register', post);
  const visit = await visitFor(call, cookie);
  const track = e => call('/history/events', { route: '/account.html', visit, ...e }, cookie);
  for (const e of [{ route: '/account.html?code=something' }, { route: '/students.html#student-email' },
    { route: '/not-a-route' }, { route: '//example.test/account.html' }, { route: '/account.html?level=something' },
    { code: post.email, feature: 'page' }, { feature: 'page', status: 101, code: 'HTTP_404' },
    { feature: post.email, code: 'INVALID_RESPONSE' }, { status: 500 }]) {
    assert.equal((await track(e)).status, 400);
  }
  assert.equal((await track({ route: '/404.html', feature: 'page', status: 404, code: 'HTTP_404' })).status, 200);
  for (let i = 0; i < 25; i++) assert.equal((await track({})).status, 200);
  const current = (await call('/history/list', {}, cookie)).body;
  assert.equal(current.events.length, 25);
  assert.equal(current.more, true);
  const older = (await call('/history/list', { before: current.events.at(-1).id }, cookie)).body;
  assert.equal(older.events.length, 1);
  assert.equal(older.events[0].code, 'HTTP_404');
  assert.equal(older.more, false);
  sql.exec('UPDATE sessions SET expires_at = unixepoch() - 1');
  assert.equal((await track({})).status, 401);
  assert.equal((await call('/history/list', {}, cookie)).status, 401);
});

test('upgrading a populated account store begins history without signing out users', async t => {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(migration);
  sql.exec("INSERT INTO users(id, first_name, surname, email, password_salt, password_verifier) VALUES ('abc','Demo','Test','demo@example.test','x','y')");
  sql.exec("INSERT INTO sessions VALUES ('active','abc',unixepoch()+120),('old','abc',unixepoch()-120)");
  sql.exec(readFileSync(new URL('../backend/migrations/0005_session_history.sql', import.meta.url), 'utf8'));
  assert.equal(sql.prepare('SELECT count(*) AS n FROM sessions').get().n, 2);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM visit_sessions').get().n, 1);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM visit_events').get().n, 0);
  assert.ok(sql.prepare("SELECT visit_id FROM sessions WHERE token_hash = 'active'").get().visit_id);
});

test('Worker logs the actual failed feature and HTTP code with no request data and flags it for de-duplication', async t => {
  const { call } = fixture(t);
  const { cookie } = await call('/register', post);
  const result = await call('/classes/join', { code: 'never-record-this' }, cookie, {
    headers: { 'X-CSR-Screen': '/account.html' }
  });
  assert.equal(result.status, 404);
  assert.equal(result.headers.get('x-csr-logged'), '1');
  const { events } = (await call('/history/list', {}, cookie)).body;
  assert.equal(events.length, 1);
  assert.equal(events[0].route, '/account.html');
  assert.equal(events[0].code, 'INVALID_CODE');
  assert.equal(events[0].status, 404);
  assert.equal(events[0].feature, '/classes/join');
  assert.ok(!JSON.stringify(events).includes('never-record-this'));
});

test('Turnstile is mandatory, bound to CSRevision and action, and failures do not count as passwords', async t => {
  const { call, sql } = fixture(t);
  await call('/register', post);
  for (const challenge of [undefined, '', 'x'.repeat(2049), 'invalid', 'other-site', 'recovery.1']) {
    const result = await call('/login', { ...post, challenge });
    assert.equal(result.body.error, 'captcha_failed');
    assert.equal(result.cookie, undefined);
  }
  assert.equal((await call('/login', { ...post, challenge: 'down' })).status, 503);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM signin_attempts').get().n, 0);
  const body = { ...post, challenge: 'login.once' };
  assert.equal((await call('/login', body)).status, 200);
  assert.equal((await call('/login', body)).body.error, 'captcha_failed');
  assert.equal((await call('/password/forgot', { email: post.email, challenge: 'login.wrong' })).body.error, 'captcha_failed');
});

test('the fourth wrong password warns, the fifth locks for ten minutes across devices, then attempts reset', async t => {
  const { call, sql } = fixture(t);
  await call('/register', post);
  const wrong = { ...post, key: 'c'.repeat(64) };
  const salt = () => call('/login/salt', { email: post.email });
  for (let i = 1; i <= 4; i++) {
    const r = await call('/login', { ...wrong, email: i % 2 ? ' STUDENT@example.test ' : post.email });
    assert.equal(r.status, 401);
    assert.equal(!!r.body.lastAttempt, i === 4);
  }
  assert.equal((await salt()).body.lastAttempt, true);
  const fifth = await call('/login', wrong);
  assert.equal(fifth.status, 429);
  assert.deepEqual(fifth.body, { error: 'login_locked', retryAfter: 600 });
  assert.equal(fifth.headers.get('Retry-After'), '600');
  const row = sql.prepare('SELECT * FROM signin_attempts').get();
  assert.equal(row.locked_until - row.updated_at, 600);
  assert.ok(!JSON.stringify(row).includes(post.email));
  sql.exec('UPDATE signin_attempts SET locked_until=unixepoch()+330');
  const retry = await call('/login', post, '', { headers: { 'CF-Connecting-IP': '192.0.2.15' } });
  assert.equal(retry.status, 429);
  assert.ok([329, 330].includes(retry.body.retryAfter));
  assert.equal(retry.cookie, undefined);
  assert.ok((await salt()).body.retryAfter <= 330);
  assert.equal((await call('/login', wrong)).status, 429);
  assert.equal(sql.prepare('SELECT failures FROM signin_attempts').get().failures, 5);
  sql.exec('UPDATE signin_attempts SET locked_until=unixepoch()');
  assert.equal((await call('/login', wrong)).status, 401);
  assert.equal(sql.prepare('SELECT failures FROM signin_attempts').get().failures, 1);
  assert.equal((await call('/login', post)).status, 200);
  assert.equal(sql.prepare('SELECT count(*) n FROM signin_attempts').get().n, 0);
});

test('a correct fifth attempt works, simultaneous failures cannot bypass the limit, and unknown addresses match', async t => {
  const { call, sql } = fixture(t);
  await call('/register', post);
  const wrong = { ...post, key: 'c'.repeat(64) };
  for (let i = 0; i < 4; i++) await call('/login', wrong);
  assert.equal((await call('/login', post)).status, 200);
  for (const email of [post.email, 'absent@example.test']) {
    const replies = await Promise.all(Array.from({length: 7}, () => call('/login', { ...wrong, email })));
    assert.equal(replies.filter(r => r.status === 401).length, 4);
    assert.equal(replies.filter(r => r.body.lastAttempt).length, 1);
    assert.equal(replies.filter(r => r.body.error === 'login_locked').length, 3);
  }
  assert.equal(sql.prepare('SELECT count(*) n FROM signin_attempts WHERE failures=5').get().n, 2);
});

test('email reset is private, throttled, single-use, and revokes all sessions and outstanding links', async t => {
  const { call, sql, sent, flush } = fixture(t);
  const a = await call('/register', post);
  const b = await call('/login', post);
  const forgot = email => call('/password/forgot', { email, redirect: 'https://example.test' });
  const missing = await forgot('unknown@example.test');
  const requested = await forgot(' STUDENT@example.test ');
  assert.deepEqual(requested.body, missing.body);
  assert.deepEqual(requested.body, { accepted: true });
  await forgot(post.email);
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, post.email);
  assert.equal(sent[0].from, 'no-reply@csrevision.uk');
  assert.ok(sent[0].text.includes('https://csrevision.org.uk/reset-password.html#'));
  const token = sent[0].text.split('#')[1].slice(0, 64);
  const record = sql.prepare('SELECT * FROM password_resets').get();
  assert.notEqual(record.token_hash, token);
  assert.equal(record.expires_at - record.issued_at, 900);
  assert.equal((await call('/session', null, a.cookie)).body.account.email, post.email);
  const password = 'correct new fictional passphrase';
  const body = { token, ...await newPassword(password) };
  assert.equal((await call('/password/reset', { ...body, key: 'bad' })).status, 400);
  sql.exec('UPDATE password_resets SET issued_at=issued_at-65');
  await forgot(post.email);
  await flush();
  assert.equal(sent.length, 2);
  for (let i = 0; i < 5; i++) await call('/login', { ...post, key: '1'.repeat(64) });
  const reset = () => call('/password/reset', body);
  const results = await Promise.all([reset(), reset()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  for (const session of [a, b]) assert.equal((await call('/session', null, session.cookie)).body.account, null);
  assert.equal(sql.prepare('SELECT count(*) n FROM password_resets').get().n, 0);
  assert.equal((await reset()).body.error, 'invalid_reset');
  assert.equal((await call('/login', post)).status, 401);
  const keys = await signInKeys(post.email, password, async (path, data) => (await call(path, data)).body);
  assert.equal((await call('/login', { email: post.email, ...keys })).status, 200);
});

test('expired links, changes of address, administrator resets and the daily mail cap are respected', async t => {
  const { call, sql, sent, flush } = fixture(t);
  await call('/register', post);
  async function request() {
    await call('/password/forgot', { email: post.email });
    await flush();
    return sent.at(-1).text.split('#')[1].slice(0, 64);
  }
  const token = await request();
  sql.exec('UPDATE password_resets SET expires_at=unixepoch()');
  assert.equal((await call('/password/reset', { token, salt: 'f'.repeat(32), key: post.key })).body.error, 'invalid_reset');
  await request();
  sql.exec("UPDATE users SET password_verifier = '" + 'd'.repeat(64) + "'");
  assert.equal(sql.prepare('SELECT count(*) n FROM password_resets').get().n, 0);
  await request();
  sql.exec("UPDATE users SET email='new@example.test'");
  assert.equal(sql.prepare('SELECT count(*) n FROM password_resets').get().n, 0);
  sql.exec('UPDATE reset_budget SET messages=90');
  await call('/password/forgot', { email: 'new@example.test' });
  await flush();
  assert.equal(sent.length, 3);
});

test('failed mail delivery invalidates the link and never records delivery details', async t => {
  const { call, sql, env, flush } = fixture(t);
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(...args));
  await call('/register', post);
  env.EMAIL.send = async () => { throw Error('sensitive mail service response'); };
  const response = await call('/password/forgot', { email: post.email });
  await flush();
  assert.deepEqual(response.body, { accepted: true });
  assert.deepEqual(logged, ['RESET_DELIVERY_FAILED']);
  assert.equal(sql.prepare('SELECT count(*) n FROM password_resets').get().n, 0);
  assert.equal(sql.prepare('SELECT messages FROM reset_budget').get().messages, 1);
  env.EMAIL = undefined;
  assert.equal((await call('/health')).status, 503);
  assert.equal((await call('/password/forgot', { email: post.email })).status, 503);
});

test('recovery pages keep reset secrets away from navigation, third-party widgets and form submissions', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const reset = read('reset-password.html');
  const forgot = read('forgot-password.html');
  assert.ok(reset.indexOf('assets/reset-password.js') < reset.indexOf('assets/routes.js'));
  assert.doesNotMatch(reset, /challenges\.cloudflare\.com/);
  assert.match(forgot, /challenges\.cloudflare\.com/);
  for (const html of [reset, forgot]) {
    assert.ok(html.includes('content="no-referrer"'));
    assert.ok(html.includes("form-action 'none'"));
    assert.doesNotMatch(html, /<input[^>]* name=/);
    assert.match(html, /<fieldset[^>]* disabled/);
  }
  const script = read('assets/reset-password.js');
  assert.match(script, /history\.replaceState\(null, '', location\.pathname\)/);
  assert.doesNotMatch(script, /sessionStorage|localStorage|console\./);
});

test('Turnstile invalidates old tokens when compact mode changes or the sign-in screen closes', t => {
  const controls = {};
  const rendered = [];
  let resize;
  globalThis.document = { getElementById(id) {
    return controls[id] = { clientWidth: 410, addEventListener() {} };
  } };
  globalThis.window = { turnstile: {
    render: (element, options) => rendered.push(options), remove() {}
  } };
  globalThis.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
  };
  t.after(() => { delete globalThis.window; delete globalThis.document; delete globalThis.ResizeObserver; });
  const widget = challengeControl('login', () => {});
  widget.show();
  assert.equal(rendered[0].size, 'flexible');
  rendered[0].callback('first');
  assert.equal(widget.token, 'first');
  controls['security-check'].clientWidth = 260;
  resize();
  assert.equal(rendered[1].size, 'compact');
  rendered[0].callback('late');
  assert.equal(widget.token, '');
  rendered[1].callback('second');
  assert.equal(widget.token, 'second');
  rendered[1]['expired-callback']();
  assert.equal(widget.token, '');
  widget.hide();
  rendered[1].callback('stale');
  assert.equal(widget.active, false);
  assert.equal(widget.token, '');
});

const oneDay = 86400;
const receivingStudent = { ...post, email: 'pupil@example.org' };
const mailToken = message => message.text.split('#')[1].slice(0, 64);
function ageStudent(sql, id, seconds) {
  sql.prepare('UPDATE users SET verification_started_at = unixepoch() - ? WHERE id = ?').run(seconds, id);
}

test('only confirmed sign-up sends a single-use verification link, never in a response or stored in clear', async t => {
  const { call, sent, flush, sql } = fixture(t);
  const { email } = receivingStudent;
  assert.equal((await call('/register', { ...receivingStudent, challenge: undefined })).body.error, 'captcha_failed');
  assert.equal((await call('/email/request', { email, challenge: 'login.invalid' })).body.error, 'captcha_failed');
  assert.equal(sql.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  const signup = await call('/register', { ...receivingStudent, email_verified_at: 1, verification_started_at: null });
  await flush();
  const account = signup.body.account;
  const row = sql.prepare('SELECT * FROM users').get();
  assert.equal(row.email_verified_at, null);
  assert.equal(row.verification_started_at, row.created_at);
  assert.deepEqual(account.verification, { freezeAt: row.created_at + 30 * oneDay, deleteAt: row.created_at + 60 * oneDay });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, email);
  assert.equal(sent[0].from, 'no-reply@csrevision.uk');
  assert.ok(sent[0].text.includes(site + '/verify-email.html#'));
  const token = mailToken(sent[0]);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(signup.body).includes(token));
  const link = sql.prepare('SELECT * FROM verification_links').get();
  assert.notEqual(link.token_hash, token);
  assert.equal(link.expires_at - link.issued_at, oneDay);
  assert.equal((await call('/email/verify', null)).status, 405);
  assert.equal((await call('/password/reset', { token, key: post.key, salt: 'c'.repeat(32) })).body.error, 'invalid_reset');
  const generic = await call('/email/request', { email: 'unknown@example.org' });
  assert.deepEqual((await call('/email/request', { email })).body, generic.body);
  assert.deepEqual(generic.body, { accepted: true });
  await flush();
  assert.equal(sent.length, 1);
  sql.exec('UPDATE verification_links SET issued_at=issued_at-65');
  await call('/email/request', { email });
  await flush();
  assert.equal(sent.length, 2);
  const twice = await Promise.all([call('/email/verify', { token }), call('/email/verify', { token })]);
  assert.deepEqual(twice.map(x => x.status).sort(), [200, 400]);
  assert.equal(twice.find(x => x.status === 200).cookie, undefined);
  assert.equal(sql.prepare('SELECT count(*) n FROM verification_links').get().n, 0);
  assert.equal((await call('/email/verify', { token: mailToken(sent[1]) })).body.error, 'invalid_verification');
  assert.equal((await call('/session', null, signup.cookie)).body.account.verification, undefined);
  assert.deepEqual((await call('/email/request', { email })).body, generic.body);
  await flush();
  assert.equal(sent.length, 2);
});

test('day 30 blocks existing sessions and new logins but verification restores classes and results', async t => {
  const { call, sql, env, sent, flush, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: '10 Computing' }, owner)).body;
  const pupil = await call('/register', { ...receivingStudent, code: group.code });
  await flush();
  const id = pupil.body.account.reference;
  const mark = { topic: '1.1', activity: 'quiz', score: 5, total: 6, completedAt: Date.now() };
  await saveActivityResult(env.DB, id, mark);
  ageStudent(sql, id, 30 * oneDay - 60);
  assert.equal((await call('/session', null, pupil.cookie)).body.account.reference, id);
  assert.equal((await call('/login', receivingStudent)).status, 200);
  ageStudent(sql, id, 30 * oneDay);
  assert.equal((await call('/session', null, pupil.cookie)).body.account, null);
  assert.equal((await call('/classes/join', { code: group.code }, pupil.cookie)).status, 401);
  assert.equal((await call('/students/results', null, pupil.cookie)).status, 401);
  assert.equal((await call('/history/events', {}, pupil.cookie)).status, 401);
  await saveActivityResult(env.DB, id, { ...mark, score: 1, completedAt: Date.now() + 1000 });
  assert.equal((await call('/login', { ...receivingStudent, key: '1'.repeat(64) })).status, 401);
  const frozen = await call('/login', receivingStudent);
  assert.equal(frozen.status, 403);
  assert.equal(frozen.body.error, 'verification_required');
  assert.equal(frozen.body.deleteAt, sql.prepare('SELECT delete_at FROM pending_verification').get().delete_at);
  assert.equal(frozen.cookie, undefined);
  sql.exec('UPDATE verification_links SET issued_at=issued_at-65, expires_at=unixepoch()');
  assert.equal((await call('/email/verify', { token: mailToken(sent[0]) })).status, 400);
  await call('/email/request', { email: receivingStudent.email });
  await flush();
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /unfreeze/);
  assert.equal((await call('/email/verify', { token: mailToken(sent[1]) })).status, 200);
  assert.equal((await call('/session', null, pupil.cookie)).body.account, null);
  const active = await call('/login', receivingStudent);
  assert.equal(active.status, 200);
  assert.deepEqual(active.body.account.classes, [{ id: group.id, name: group.name }]);
  assert.equal((await call('/students/results', null, active.cookie)).body.results[0].score, 5);
  ageStudent(sql, id, 61 * oneDay);
  await worker.scheduled({}, env);
  assert.equal((await call('/session', null, active.cookie)).body.account.reference, id);
});

test('the 60-day cutoff prevents late verification and deletes only the due student and dependent data', async t => {
  const { call, sql, env, teacher, sent, flush } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name: '10 Computing' }, owner)).body;
  const pupil = await call('/register', { ...receivingStudent, code: group.code });
  const id = pupil.body.account.reference;
  const other = await call('/register', { ...post, code: group.code });
  await flush();
  await saveActivityResult(env.DB, id, { topic: '1.2', activity: 'test', score: 5, total: 7, completedAt: Date.now() });
  sql.prepare("INSERT INTO visit_events(visit_id,route) SELECT visit_id,'/account.html' FROM sessions WHERE user_id=?").run(id);
  ageStudent(sql, id, 60 * oneDay - 180);
  ageStudent(sql, other.body.account.reference, 60 * oneDay - 60);
  sql.exec('UPDATE verification_links SET issued_at = issued_at - 75');
  await call('/email/request', { email: receivingStudent.email });
  await flush();
  const deletion = sql.prepare('SELECT delete_at FROM pending_verification WHERE user_id=?').get(id).delete_at;
  assert.equal(sql.prepare('SELECT min(expires_at) AS expiry FROM verification_links').get().expiry, deletion);
  await worker.scheduled({}, env);
  assert.equal(sql.prepare('SELECT count(*) n FROM users').get().n, 3);
  assert.equal(sql.prepare('SELECT count(*) n FROM sessions').get().n, 1);
  assert.equal(sql.prepare('SELECT count(*) n FROM visit_events').get().n, 1);
  ageStudent(sql, id, 60 * oneDay);
  assert.equal((await call('/email/verify', { token: mailToken(sent.at(-1)) })).body.error, 'invalid_verification');
  assert.equal((await call('/login', receivingStudent)).status, 401);
  await call('/email/request', { email: receivingStudent.email });
  await flush();
  assert.equal(sent.length, 2);
  await worker.scheduled({}, env);
  await worker.scheduled({}, env);
  assert.equal(sql.prepare('SELECT count(*) n FROM users').get().n, 2);
  assert.equal(sql.prepare('SELECT user_id FROM memberships').get().user_id, other.body.account.reference);
  assert.ok((await call('/session', null, owner)).body.account.teacher);
  for (const table of ['users', 'memberships', 'sessions', 'visit_sessions', 'verification_links', 'activity_results']) {
    assert.equal(sql.prepare('SELECT count(*) n FROM ' + table + ' WHERE ' +
      (table === 'users' ? 'id' : 'user_id') + '=?').get(id).n, 0);
  }
  assert.equal(sql.prepare('SELECT count(*) n FROM visit_events').get().n, 0);
  assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), []);
});

test('migration exempts just the original 15 test pupils, never future students on the same domain', async t => {
  const { sql, env, call } = fixture(t, db => {
    const add = db.prepare('INSERT INTO users(id,first_name,surname,email,password_salt,password_verifier,is_teacher,created_at) VALUES(?,?,?,?,?,?,?,?)');
    add.run('staff','Test','Teacher','staff@school.test','salt','verifier',1,1798753621);
    db.exec("INSERT INTO classes(id,owner_id,name,code_hash) VALUES('class','staff','2026 Computer Science','fixture')");
    for (let i = 0; i < 17; i++) {
      const id = 'child' + i;
      add.run(id,'Test','Student',id + '@school.test','salt','verifier',0,i === 16 ? 1798753626 : 1798753621 + i % 5);
      if (i !== 15) db.prepare("INSERT INTO memberships(user_id,class_id) VALUES(?,'class')").run(id);
    }
  });
  const count = query => sql.prepare('SELECT count(*) n FROM users WHERE ' + query).get().n;
  assert.equal(count('verification_started_at IS NULL AND is_teacher=0'), 15);
  sql.exec("UPDATE users SET email='relabelled@school.test' WHERE id='child0'");
  assert.equal(count('email_verified_at IS NOT NULL'), 0);
  assert.equal(count('verification_started_at IS NOT NULL'), 2);
  const later = await call('/register', { ...post, email: 'later@school.test', verification_started_at: null });
  assert.ok(later.body.account.verification);
  sql.exec('UPDATE users SET verification_started_at=unixepoch()-61*86400 WHERE verification_started_at IS NOT NULL');
  await worker.scheduled({}, env);
  assert.equal(count('is_teacher=0'), 15);
  assert.equal(count('is_teacher=1'), 1);
  assert.equal(sql.prepare('SELECT count(*) n FROM memberships').get().n, 15);
  assert.ok((await call('/register', { ...post, email: 'later@school.test' })).body.account.verification);
});

test('address corrections invalidate stale links without extending deadlines, and a verified address must be reconfirmed if changed', async t => {
  const { sql, call, sent, flush, teacher } = fixture(t);
  const owner = await teacher();
  sql.exec('INSERT INTO student_managers(user_id) SELECT id FROM users WHERE is_teacher=1');
  const group = (await call('/classes', { name: '10 Computing' }, owner)).body;
  const student = await call('/register', { ...receivingStudent, salt: 'c'.repeat(32), code: group.code });
  await flush();
  const studentId = student.body.account.reference;
  const save = (email, version) => call('/students/save', {
    firstName: 'Asha', surname: 'Stone', classId: group.id, studentId, version, email
  }, owner);
  const state = () => sql.prepare('SELECT verification_started_at AS start, email_verified_at AS verified FROM users WHERE id=?').get(studentId);
  ageStudent(sql, studentId, 32 * oneDay);
  const before = state();
  assert.equal((await save('new@example.org', 0)).status, 200);
  await flush();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].to, 'new@example.org');
  assert.deepEqual(state(), before);
  assert.equal((await call('/email/verify', { token: mailToken(sent[0]) })).status, 400);
  assert.equal((await call('/email/verify', { token: mailToken(sent[1]) })).status, 200);
  assert.ok(state().verified);
  assert.equal((await save('new@example.org', 1)).status, 200);
  assert.ok(state().verified);
  assert.equal((await save('third@example.org', 2)).status, 200);
  await flush();
  assert.equal(sent.length, 3);
  assert.equal(state().verified, null);
  assert.ok(state().start > before.start);
});

test('a password reset does not verify the student, unfreeze the account or buy extra time', async t => {
  const { sql, call, flush, sent } = fixture(t);
  const { email } = receivingStudent;
  const student = await call('/register', receivingStudent);
  await flush();
  ageStudent(sql, student.body.account.reference, 35 * oneDay);
  const status = () => sql.prepare('SELECT * FROM pending_verification').get();
  const deadline = status();
  await call('/password/forgot', { email });
  await flush();
  const token = mailToken(sent[1]);
  assert.equal((await call('/email/verify', { token })).status, 400);
  const password = { key: '1'.repeat(64), salt: 'f'.repeat(32) };
  assert.equal((await call('/password/reset', { token, ...password })).status, 200);
  assert.deepEqual(status(), deadline);
  assert.equal((await call('/login', { email, ...password })).body.error, 'verification_required');
  assert.equal((await call('/email/verify', { token: mailToken(sent[0]) })).status, 200);
  assert.equal((await call('/login', { email, ...password })).status, 200);
});

test('failed verification mail can be retried and shares the transactional mail cap', async t => {
  const { env, call, sql, sent, flush } = fixture(t);
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(...args));
  const deliver = env.EMAIL.send;
  env.EMAIL.send = async () => { throw Error('private mail service response'); };
  assert.equal((await call('/register', receivingStudent)).status, 200);
  await flush();
  assert.deepEqual(logged, ['VERIFICATION_DELIVERY_FAILED']);
  assert.equal(sql.prepare('SELECT count(*) n FROM verification_links').get().n, 0);
  env.EMAIL.send = deliver;
  sql.exec('UPDATE reset_budget SET messages=89');
  await call('/email/request', { email: receivingStudent.email });
  await flush();
  sql.exec('UPDATE verification_links SET issued_at=issued_at-90');
  await call('/email/request', { email: receivingStudent.email });
  await call('/password/forgot', { email: receivingStudent.email });
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(sql.prepare('SELECT messages FROM reset_budget').get().messages, 90);
});

test('verification pages strip tokens before routing and wait for explicit confirmation', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const html = read('verify-email.html');
  assert.ok(html.indexOf('assets/verify-email.js') < html.indexOf('assets/routes.js'));
  assert.ok(html.includes('content="no-referrer"'));
  assert.ok(html.includes("form-action 'none'"));
  assert.doesNotMatch(html, /challenges\.cloudflare\.com/);
  assert.match(read('resend-verification.html'), /challenges\.cloudflare\.com/);
  const script = read('assets/verify-email.js');
  assert.match(script, /history\.replaceState\(null, '', location\.pathname\)/);
  assert.ok(script.indexOf("addEventListener('submit'") < script.indexOf("api('/email/verify'"));
  assert.doesNotMatch(script, /sessionStorage|localStorage|console\./);
});

test('revision content requires a live student or teacher session on an allowed route', async t => {
  const { env, call, teacher, sql } = fixture(t);
  const { catalogue } = await import('../backend/routes.generated.mjs');
  const paths = catalogue.pages.filter(p => /^\/(courses|concepts)\//.test(p));
  let reads = 0;
  env.REVISION = { fetch(url) {
    reads++;
    assert.ok(paths.includes(new URL(url).pathname));
    return new Response('Private lesson');
  } };
  const target = '/revision' + catalogue.shoot[0];
  assert.equal((await call(target)).status, 401);
  assert.equal((await call(target, null, '__Host-csr=invalid')).status, 401);
  assert.equal((await call(target, {}, '')).status, 405);
  assert.equal((await call('/revision/login.html')).status, 404);
  assert.equal((await call(catalogue.shoot[0])).status, 404);
  assert.equal((await call(target + '?unexpected=1')).status, 404);
  assert.equal(reads, 0);
  const owner = await teacher();
  const learner = await call('/register', post);
  const student = learner.cookie;
  for (const path of paths) {
    const r = await call('/revision' + path, null, student);
    assert.equal(r.status, 200);
    assert.equal(r.body, 'Private lesson');
    assert.match(r.headers.get('Cache-Control'), /no-store/);
    assert.ok(Number(r.headers.get('X-CSR-Access-Seconds')) > 0);
    assert.ok(r.headers.get('X-CSR-Visit'));
    assert.equal(r.headers.get('X-CSR-Role'),'student');
    assert.match(r.headers.get('Access-Control-Expose-Headers'),/X-CSR-Role/);
  }
  const privileged = await call(target, null, owner);
  assert.equal(privileged.status,200);
  assert.equal(privileged.headers.get('X-CSR-Role'),'teacher');
  assert.equal((await call(target)).headers.get('X-CSR-Role'),null);
  assert.equal((await call(target, null, owner, { headers:{Origin:'https://elsewhere.example'} })).status, 403);
  ageStudent(sql, learner.body.account.reference, 30 * 86400);
  assert.equal((await call(target, null, student)).status, 401);
  await call('/logout', {}, owner);
  assert.equal((await call(target, null, owner)).status, 401);
  assert.equal(reads, paths.length + 1);
});

// In-memory requests can finish in the same millisecond on fast runners.
// Give distinct attempts distinct timestamps without sleeping or relaxing the SQL guard.
function completionClock(t) {
  let time = Date.now();
  t.mock.method(Date, 'now', () => time);
  return () => { time += 1000; };
}

test('Shoot the answer marks only a full 1.1 round for the same enrolled student and visit', async t => {
  const { call, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name:'1.1 test' }, owner)).body;
  const player = await call('/register', post);
  const session = await call('/session', null, player.cookie);
  const visit = session.headers.get('X-CSR-Visit');
  const { drawRound } = await import('../assets/shoot-1-1.mjs');
  const questions = drawRound();
  const answers = questions.map((q,i) => ({ id:q.id, shots:i < 7 ? [q.answer] : [] }));
  const submit = (data, cookie = player.cookie) => call('/activities/shoot/complete', data, cookie);
  const results = async () => (await call('/students/results', null, player.cookie)).body.results;
  assert.equal((await submit({ visit, answers }, '')).status, 401);
  assert.equal((await submit({ visit, answers })).body.saved, false);
  await call('/classes/join', { code:group.code }, player.cookie);
  assert.equal((await submit({ visit:'different', answers })).status, 401);
  assert.equal((await submit({ visit, answers, score:10 })).status, 400);
  assert.equal((await submit({ visit, answers:answers.slice(0,9) })).status, 400);
  assert.deepEqual(await results(), []);
  const nextAttempt = completionClock(t);
  assert.deepEqual((await submit({ visit, answers })).body, { saved:true, score:7, total:10 });
  const expected = [{ topic:'1.1', activity:'shoot', score:7, total:10 }];
  assert.deepEqual(await results(), expected);
  const book = await call('/classes/markbook', { classId:group.id, unit:1 }, owner);
  assert.deepEqual(book.body.students[0].results, expected);
  // Abandoning a later round must never clear the earlier completed mark.
  assert.equal((await submit({ visit, answers:answers.slice(0,9) })).status, 400);
  assert.deepEqual(await results(), expected);
  nextAttempt();
  const noHits = answers.map(r => ({ ...r, shots:[] }));
  assert.equal((await submit({ visit, answers:noHits })).status, 200);
  assert.equal((await results())[0].score, 0);
  await call('/logout', {}, player.cookie);
  assert.equal((await submit({ visit, answers })).status, 401);
});

test('Mix and Match validates the same pupil, complete game and markbook independently of Shoot', async t => {
  const { call, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', { name:'Pairing test' }, owner)).body;
  const player = await call('/register', post);
  const visit = (await call('/session', null, player.cookie)).headers.get('X-CSR-Visit');
  const { deal } = await import('../assets/match-round.mjs');
  const { board } = deal();
  const turns = board.filter(id => !id.endsWith('-description'))
    .map(id => [board.indexOf(id),board.indexOf(id + '-description')]);
  const send = (data, cookie=player.cookie) => call('/activities/mix-match/complete', data, cookie);
  const results = async () => (await call('/students/results', null, player.cookie)).body.results;
  const win = { visit, answers:{ board, turns } };
  const partial = { visit, answers:{ board, turns:turns.slice(0,5) } };
  assert.equal((await send(win,'')).status,401);
  assert.equal((await send(win)).body.saved,false);
  await call('/classes/join', { code:group.code }, player.cookie);
  assert.equal((await send({...win,visit:'changed'})).status,401);
  assert.equal((await send({...win,score:6})).status,400);
  assert.equal((await send(partial)).status,400);
  assert.deepEqual(await results(), []);
  const [a,b] = turns;
  const miss = [a[0],b[1]];
  const loss = { visit, answers:{board, turns:[turns[2],miss,[b[0],a[1]],...Array(5).fill(miss)]} };
  const nextAttempt = completionClock(t);
  assert.deepEqual((await send(loss)).body, {saved:true,score:1,total:6});
  assert.deepEqual(await results(), [{topic:'1.1',activity:'mix-match',score:1,total:6}]);
  nextAttempt();
  assert.deepEqual((await send(win)).body, {saved:true,score:6,total:6});
  assert.equal((await send(partial)).status,400);
  const expected = [{topic:'1.1',activity:'mix-match',score:6,total:6}];
  assert.deepEqual(await results(), expected);
  const book = await call('/classes/markbook',{classId:group.id,unit:1},owner);
  assert.deepEqual(book.body.students[0].results,expected);
  await call('/logout',{},player.cookie);
  assert.equal((await send(win)).status,401);
});

test('Crossword saves checked grids and intentional partial results for the enrolled pupil', async t => {
  const { call, teacher } = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes', {name:'Crossword test'}, owner)).body;
  const player = await call('/register', post);
  const visit = (await call('/session',null,player.cookie)).headers.get('X-CSR-Visit');
  const {puzzle} = await import('../assets/crossword-round.mjs');
  const answers = {id:0,letters:puzzle(0).cells.map(c=>c.letter).join('')};
  const send = (data, cookie=player.cookie) => call('/activities/crossword/complete',data,cookie);
  const results = async () => (await call('/students/results',null,player.cookie)).body.results;
  const partial = {visit,answers:{...answers,letters:answers.letters.slice(1)}};
  assert.equal((await send({visit,answers},'')).status,401);
  assert.equal((await send({visit,answers})).body.saved,false);
  await call('/classes/join',{code:group.code},player.cookie);
  assert.equal((await send({visit:'changed',answers})).status,401);
  assert.equal((await send({visit,answers,score:8})).status,400);
  assert.equal((await send(partial)).status,400);
  assert.deepEqual(await results(),[]);
  const nextAttempt = completionClock(t);
  assert.deepEqual((await send({visit,answers})).body,{saved:true,score:8,total:8});
  assert.equal((await send(partial)).status,400);
  assert.deepEqual(await results(),[{topic:'1.1',activity:'crossword',score:8,total:8}]);
  const grid = puzzle(0);
  const letters = grid.cells.map((cell,i) =>
    grid.words.slice(0,3).some(word => word.squares.includes(i)) ? cell.letter : '.').join('');
  const early = {visit,answers:{id:0,letters,finishEarly:true}};
  nextAttempt();
  assert.deepEqual((await send(early)).body,{saved:true,score:3,total:8});
  assert.equal((await send({visit,answers:{id:0,letters}})).status,400);
  assert.equal((await send({visit,answers:{...early.answers,score:8}})).status,400);
  const saved = [{topic:'1.1',activity:'crossword',score:3,total:8}];
  assert.deepEqual(await results(),saved);
  assert.deepEqual((await call('/classes/markbook',{classId:group.id,unit:1},owner)).body.students[0].results,saved);
  const later = {visit,answers:{id:0,letters:'Z'.repeat(answers.letters.length)}};
  nextAttempt();
  assert.deepEqual((await send(later)).body,{saved:true,score:0,total:8});
  const expected = [{topic:'1.1',activity:'crossword',score:0,total:8}];
  assert.deepEqual(await results(),expected);
  assert.deepEqual((await call('/classes/markbook',{classId:group.id,unit:1},owner)).body.students[0].results,expected);
});

test('Quiz submission grades each response, gives feedback and saves only the total against active classes', async t => {
  const {call,teacher} = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes',{name:'Quiz pilot'},owner)).body;
  const player = await call('/register',post);
  const visitId = async cookie => (await call('/session',null,cookie)).headers.get('X-CSR-Visit');
  const {quizPrompts} = await import('../backend/quiz-1-1.mjs');
  const values = ['Length of the match','False',['team_score','team2'],['Real','Integer','Boolean'],
    'int','24',6,'B04','print(int(age) + 1)',['3','5']];
  const answers = quizPrompts.map(([q],i) => ({id:q.id,value:values[i]}));
  const data = {visit:await visitId(player.cookie),answers};
  const send = (payload,cookie=player.cookie) => call('/activities/quiz/complete',payload,cookie);
  const get = async () => (await call('/students/results',null,player.cookie)).body.results;
  assert.equal((await send(data,'')).status,401);
  const practice = await send({...data,visit:await visitId(owner)},owner);
  assert.equal(practice.body.score,10);
  assert.equal(practice.body.saved,false);
  assert.equal((await send(data)).body.saved,false);
  await call('/classes/join',{code:group.code},player.cookie);
  assert.equal((await send({...data,visit:'stale'})).status,401);
  assert.equal((await send({...data,score:10})).status,400);
  assert.equal((await send({...data,answers:answers.slice(1)})).status,400);
  assert.deepEqual(await get(),[]);
  const nextAttempt = completionClock(t);
  const win = (await send(data)).body;
  assert.equal(win.score,10);
  assert.equal(win.saved,true);
  assert.deepEqual(await get(),[{topic:'1.1',activity:'quiz',score:10,total:10}]);
  answers[7].value = 'private response';
  answers[9].value = ['3','3'];
  // An equal timestamp must not overwrite the earlier result.
  assert.equal((await send(data)).body.saved,false);
  assert.deepEqual(await get(),[{topic:'1.1',activity:'quiz',score:10,total:10}]);
  nextAttempt();
  const next = (await send(data)).body;
  assert.equal(next.saved,true);
  assert.equal(next.score,8);
  assert.equal(next.review[7].correct,false);
  assert.equal(next.review[7].solution,'B04');
  assert.doesNotMatch(JSON.stringify(next),/private response/);
  const expected = [{topic:'1.1',activity:'quiz',score:8,total:10}];
  assert.deepEqual(await get(),expected);
  assert.deepEqual((await call('/classes/markbook',{classId:group.id,unit:1},owner)).body.students[0].results,expected);
});

test('Wordsearch submissions use the current pupil and replace only that activity in both views', async t => {
  const {call,teacher} = fixture(t);
  const owner = await teacher();
  const group = (await call('/classes',{name:'1.1 class'},owner)).body;
  const player = await call('/register',post);
  const visit = (await call('/session',null,player.cookie)).headers.get('X-CSR-Visit');
  const {newWordsearch} = await import('../assets/wordsearch-round.mjs');
  const {seed,words} = newWordsearch();
  const paths = words.map(w=>[w.start,w.end]);
  const send = (body,cookie=player.cookie) => call('/activities/wordsearch/complete',body,cookie);
  const get = async () => (await call('/students/results',null,player.cookie)).body.results;
  const data = {visit,answers:{seed,paths}};
  assert.equal((await send(data,'')).status,401);
  assert.equal((await send(data)).body.saved,false);
  await call('/classes/join',{code:group.code},player.cookie);
  assert.equal((await send({...data,visit:'expired'})).status,401);
  assert.equal((await send({...data,score:8})).status,400);
  assert.equal((await send({visit,answers:{seed,paths:[paths[0],paths[0]]}})).status,400);
  assert.deepEqual(await get(),[]);
  const nextAttempt = completionClock(t);
  assert.deepEqual((await send(data)).body,{saved:true,score:8,total:8});
  assert.deepEqual(await get(),[{topic:'1.1',activity:'wordsearch',score:8,total:8}]);
  const {puzzle,crosswordAnswers} = await import('../assets/crossword-round.mjs');
  const g = puzzle(0);
  g.letters = g.cells.map(c=>c.letter);
  await call('/activities/crossword/complete',{visit,answers:crosswordAnswers(g)},player.cookie);
  nextAttempt();
  assert.deepEqual((await send({visit,answers:{seed,paths:paths.slice(0,3)}})).body,{saved:true,score:3,total:8});
  const expected = [{topic:'1.1',activity:'crossword',score:8,total:8},{topic:'1.1',activity:'wordsearch',score:3,total:8}];
  const ordered = results => results.sort((a,b)=>a.activity.localeCompare(b.activity));
  assert.deepEqual(ordered(await get()),expected);
  assert.deepEqual(ordered((await call('/classes/markbook',{classId:group.id,unit:1},owner)).body.students[0].results),expected);
});

test('Wordsearch migration retains prior marks, constraints and membership deletion behaviour', t => {
  const sql = new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE memberships(user_id TEXT, class_id TEXT, PRIMARY KEY(user_id,class_id)); INSERT INTO memberships VALUES ('p','c');");
  sql.exec(readFileSync(new URL('../backend/migrations/0004_markbook.sql', import.meta.url),'utf8'));
  const insert = activity => sql.prepare("INSERT INTO activity_results VALUES('p','c','1.1',?,3,8,123)").run(activity);
  for(const name of ['slides','test','quiz','mix-match','crossword','shoot']) insert(name);
  const all = () => sql.prepare('SELECT * FROM activity_results ORDER BY activity').all();
  const before = all();
  sql.exec(readFileSync(new URL('../backend/migrations/0008_wordsearch.sql', import.meta.url),'utf8'));
  assert.deepEqual(all(),before);
  insert('wordsearch');
  assert.equal(all().length,7);
  assert.throws(()=>insert('unknown'));
  assert.throws(()=>insert('wordsearch'));
  assert.throws(()=>sql.exec('UPDATE activity_results SET score=9'));
  sql.exec('DELETE FROM memberships');
  assert.deepEqual(all(),[]);
});

async function writtenClass(t) {
  const {call,teacher,sql,env} = fixture(t);
  const owner = await teacher();
  const outsider = await teacher('second@example.test');
  const group = (await call('/classes',{name:'Topic 1.1'},owner)).body;
  const extra = (await call('/classes',{name:'Another class'},outsider)).body;
  const student = await call('/register',{...post,code:group.code});
  const peer = await call('/register',{...post,email:'peer@example.test',code:group.code});
  await call('/classes/join',{code:extra.code},student.cookie);
  async function client(cookie) {
    const visit = (await call('/session',null,cookie)).headers.get('X-CSR-Visit');
    return (action,fields={}) => call('/tests/'+action,{visit,...fields},cookie);
  }
  const [teach,pupil,other,second] = await Promise.all([owner,student.cookie,outsider,peer.cookie].map(client));
  const classId = group.id;
  const set = () => teach('assign',{classId,student:null});
  const profile = async () => (await call('/session',null,student.cookie)).body.account;
  const results = async () => (await call('/students/results',null,student.cookie)).body.results;
  return {call,teach,pupil,other,second,set,profile,results,classId,sql,env};
}

test('Select all sends an explicit class subset. Unticked, stale and previously set pupils stay untouched', async t => {
  const {teach,pupil,other,second,classId,sql}=await writtenClass(t);
  const [a,b]=(await teach('status',{classId})).body.students.map(row=>row.student);
  const selected={classId,students:[a]};
  assert.equal((await other('assign',selected)).status,403);
  assert.equal((await pupil('assign',selected)).status,403);
  for (const students of [null,[],[a,a],[a,123]]) {
    assert.equal((await teach('assign',{classId,students})).status,400);
  }
  assert.equal((await teach('assign',{...selected,student:null})).status,400);
  assert.equal((await teach('assign',{classId,students:[a,crypto.randomUUID()]})).status,409);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM written_tests').get().n,0);
  assert.equal((await teach('assign',selected)).status,200);
  assert.deepEqual(sql.prepare('SELECT user_id FROM written_tests').all().map(r=>r.user_id),[a]);
  const counts = await Promise.all([pupil,second].map(async client=>(await client('status')).body.tests.length));
  assert.deepEqual(counts.sort(),[0,1]);
  assert.equal((await teach('assign',{classId,students:[a,b]})).status,409);
  assert.equal((await teach('assign',{classId,students:[b]})).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM written_tests').get().n,2);
});

test('an unopened question gets clearer wording while a displayed question keeps its original wording', async t => {
  const {set,pupil,sql}=await writtenClass(t);
  await set();
  const {id}=(await pupil('status')).body.tests[0];
  const plan=['tickets1','books1','locker1','race1'];
  const key={id,position:0,ticket:crypto.randomUUID()};
  sql.prepare("UPDATE written_tests SET plan=?,status='active',ticket=? WHERE id=?").run(JSON.stringify(plan),key.ticket,id);
  assert.match((await pupil('open',key)).body.question.question,/Write the two lines/);
  assert.equal((await pupil('answer',{...key,answer:'13, 6'})).status,200);
  const q=(await pupil('open',{...key,position:1,ticket:crypto.randomUUID()})).body.question;
  assert.match(q.question,/The user enters 7/);
  assert.deepEqual(JSON.parse(sql.prepare('SELECT plan FROM written_tests WHERE id=?').get(id).plan),['tickets1','books2','locker1','race1']);
});

test('written Test is private until assigned, with a single shuffled paper for each student',async t => {
  const {call,pupil,second,teach,other,set,classId,sql} = await writtenClass(t);
  assert.equal((await call('/tests/status',{})).status,401);
  assert.deepEqual((await pupil('status')).body.tests,[]);
  assert.equal((await pupil('assign',{classId,student:null})).status,403);
  assert.equal((await pupil('status',{visit:'stale'})).status,401);
  assert.equal((await other('assign',{classId,student:null})).status,403);
  const assigned = await set();
  assert.equal(assigned.status,200);
  assert.equal(assigned.body.students.length,2);
  assert.ok(assigned.body.students.every(row => row.status==='ready' && !row.plan));
  assert.equal((await set()).status,409);
  const [paper] = (await pupil('status')).body.tests;
  assert.equal(paper.position,0);
  assert.deepEqual(Object.keys(paper).sort(),['id','name','position','score','status']);
  const key = {id:paper.id,position:0,ticket:crypto.randomUUID()};
  assert.equal((await second('open',key)).status,403);
  assert.equal((await teach('open',key)).status,403);
  assert.equal((await pupil('answer',{...key,answer:'x'})).status,409);
  assert.equal((await pupil('open',{...key,position:1})).status,409);
  assert.equal((await teach('approve',key)).status,409);
  const started = await pupil('open',key);
  assert.equal(started.body.question.marks,3);
  assert.equal(started.body.count,4);
  assert.equal(started.body.voided,false);
  assert.deepEqual((await pupil('open',key)).body,started.body);
  assert.doesNotMatch(JSON.stringify(started.body),/criteria|plan|proposed|answers|rubric/);
  assert.equal((await pupil('answer',{...key,answer:' '})).status,400);
  assert.equal((await pupil('answer',{...key,answer:'a'.repeat(701)})).status,400);
  const rows = sql.prepare('SELECT plan FROM written_tests').all();
  assert.equal(rows.length,2);
  assert.notEqual(rows[0].plan,rows[1].plan);
  assert.equal((await pupil('open',{...key,ticket:crypto.randomUUID()})).body.voided,true);
  assert.equal((await pupil('answer',{...key,answer:'stale'})).status,409);
});

test('written Test locks responses and voids, then one approval marks and notifies only the assigned student',async t => {
  const {teach,other,pupil,second,set,classId,profile,results,sql,env} = await writtenClass(t);
  await set();
  const {id} = (await pupil('status')).body.tests[0];
  const {student} = (await teach('status',{classId})).body.students.find(s=>s.id===id);
  for (let position=0;position<4;position++) {
    const key = {id,position,ticket:crypto.randomUUID()};
    assert.equal((await pupil('open',key)).status,200);
    if (position===1) {
      assert.equal((await pupil('void',key)).status,200);
      assert.equal((await pupil('void',key)).status,200);
      assert.equal((await pupil('open',key)).body.voided,true);
      assert.equal((await teach('status',{classId})).body.students.find(s=>s.id===id).alerts,1);
    }
    const fields = {...key,answer:'This is my written answer.',score:12,voided:false};
    const response = await pupil('answer',fields);
    assert.equal(response.status,200);
    assert.equal(response.body.done,position===3);
    assert.equal((await pupil('answer',fields)).status,409);
    assert.equal((await pupil('void',key)).status,409);
  }
  assert.equal((await pupil('open',{id,position:4,ticket:crypto.randomUUID()})).status,409);
  assert.equal((await pupil('script',{id})).status,403);
  assert.equal((await pupil('approve',{id})).status,403);
  assert.equal((await other('script',{id})).status,403);
  assert.equal((await other('approve',{id})).status,403);
  assert.equal((await teach('release',{id})).status,404);
  assert.equal((await teach('script',{id})).body.points,null);
  assert.equal(sql.prepare('SELECT awarded FROM written_tests WHERE id=?').get(id).awarded,null);
  assert.equal((await pupil('status')).body.tests[0].status,'submitted');
  assert.equal((await profile()).testMessages,undefined);
  assert.deepEqual(await results(),[]);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM test_ai_budget').get().n,0);
  let calls = 0;
  env.AI = { async run(model,input) {
    calls++;
    assert.match(model,/^@cf\/meta\/llama-3\.3-/);
    assert.doesNotMatch(JSON.stringify(input),/Asha|Stone|example\.test|Topic 1\.1|q2_mark/);
    assert.deepEqual((await teach('approve',{id})).status,409);
    const keys = input.response_format.json_schema.required;
    assert.equal(keys.length,9);
    return {response:Object.fromEntries(keys.map(key=>[key,true]))};
  }};
  assert.deepEqual((await teach('approve',{id,score:12})).body,{released:true,score:9});
  assert.equal((await teach('approve',{id})).status,409);
  assert.equal(calls,1);
  const marked = (await teach('script',{id})).body;
  assert.equal(marked.status,'marked');
  assert.equal(marked.paper[1].answer,'');
  assert.deepEqual(marked.points[1],[false,false,false]);
  assert.equal(sql.prepare('SELECT calls FROM test_ai_budget').get().calls,1);
  assert.deepEqual(await results(),[{topic:'1.1',activity:'test',score:9,total:12}]);
  assert.equal(sql.prepare("SELECT class_id FROM activity_results WHERE activity='test'").get().class_id,classId);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM activity_results WHERE activity='test'").get().n,1);
  assert.equal((await profile()).testMessages[0].score,9);
  assert.equal((await second('status')).body.tests[0].score,null);
  assert.equal((await pupil('open',{id,position:0,ticket:crypto.randomUUID()})).status,409);
  assert.equal((await set()).status,409);
  const reissue = {classId,student,previous:id};
  assert.equal((await teach('assign',reissue)).status,200);
  assert.equal((await teach('assign',reissue)).status,409);
  assert.equal((await pupil('status')).body.tests.length,1);
  assert.notEqual((await pupil('status')).body.tests[0].id,id);
  assert.equal((await results())[0].score,9);
  sql.prepare('DELETE FROM classes WHERE id=?').run(classId);
  assert.equal((await profile()).testMessages,undefined);
  assert.deepEqual(await results(),[]);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM written_tests').get().n,0);
});

test('a lost background void is carried by Next, including a void on the final question',async t => {
  const {teach,pupil,set,classId} = await writtenClass(t);
  const student = (await teach('status',{classId})).body.students[0].student;
  await teach('assign',{classId,student});
  await set();
  const {id} = (await pupil('status')).body.tests[0];
  for (let position=0;position<4;position++) {
    const key = {id,position,ticket:crypto.randomUUID()};
    await pupil('open',key);
    assert.equal((await pupil('answer',{...key,voided:true,answer:'ignored'})).status,200);
  }
  assert.equal((await teach('approve',{id})).body.score,0);
  const {points} = (await teach('script',{id})).body;
  assert.deepEqual(points.flat(),Array(12).fill(false));
  assert.equal((await teach('approve',{id})).status,409);
});

test('missing AI, incomplete responses and the daily cap keep submissions pending without notices or guessed marks', async t => {
  const {teach,pupil,set,env,sql,profile,results} = await writtenClass(t);
  await set();
  const {id} = (await pupil('status')).body.tests[0];
  for (let position=0;position<4;position++) {
    const key = {id,position,ticket:crypto.randomUUID()};
    await pupil('open',key);
    await pupil('answer',{...key,answer:'A written answer'});
  }
  env.AI = null;
  assert.equal((await teach('approve',{id})).status,503);
  let calls = 0;
  env.AI = {async run() { calls++; return {response:{q1a:true}}; }};
  assert.equal((await teach('approve',{id})).body.error,'marking_unavailable');
  env.AI.run = async () => { calls++; throw new Error('sensitive test data'); };
  assert.equal((await teach('approve',{id})).body.error,'marking_unavailable');
  sql.exec('UPDATE test_ai_budget SET calls=35');
  assert.equal((await teach('approve',{id})).body.error,'marking_limit');
  sql.exec('UPDATE test_ai_budget SET calls=3, reserved=8500');
  assert.equal((await teach('approve',{id})).status,429);
  assert.equal(calls,2);
  assert.equal((await pupil('status')).body.tests[0].status,'submitted');
  assert.deepEqual(await results(),[]);
  assert.equal((await profile()).testMessages,undefined);
  sql.exec("UPDATE test_ai_budget SET day=date('now','-1 day')");
  env.AI.run = async (_,input) => ({response:JSON.stringify(Object.fromEntries(
    input.response_format.json_schema.required.map(key => [key,key.endsWith('_mark1')])
  ))});
  assert.equal((await teach('approve',{id})).body.score,4);
  assert.equal((await profile()).testMessages[0].score,4);
  assert.equal(sql.prepare("SELECT calls FROM test_ai_budget WHERE day=date('now')").get().calls,1);
});

test('teacher Messages shows each completed attempt once, only to its own class teacher',async t => {
  const {call,teach,pupil,other,second,set,sql,classId} = await writtenClass(t);
  const empty = {unread:0,messages:[]};
  assert.equal((await call('/tests/messages',{})).status,401);
  assert.equal((await pupil('messages')).status,403);
  assert.equal((await teach('messages',{visit:'stale'})).status,401);
  const inbox = async () => (await teach('messages')).body;
  const count = async () => (await teach('messages',{summary:true})).body;
  await set();
  assert.deepEqual(await inbox(),empty);
  async function complete(client,before) {
    const {id} = (await client('status')).body.tests[0];
    for (let position=0;position<4;position++) {
      const key = {id,position,ticket:crypto.randomUUID()};
      assert.equal((await client('open',key)).status,200);
      assert.deepEqual(await count(),{unread:before});
      const answer = {...key,answer:'private answer'};
      assert.equal((await client('answer',answer)).status,200);
      if (position===3) assert.equal((await client('answer',answer)).status,409);
    }
    return id;
  }
  const first = await complete(pupil,0);
  const secondId = await complete(second,1);
  assert.deepEqual(await count(),{unread:2});
  const box = await inbox();
  assert.equal(box.unread,2);
  assert.equal(box.messages.length,2);
  assert.ok(box.messages[0].submittedAt >= box.messages[1].submittedAt);
  const item = box.messages.find(m=>m.id===first);
  assert.deepEqual(item,{id:first,name:'Asha Stone',topic:'1.1',className:'Topic 1.1',
    status:'submitted',submittedAt:item.submittedAt,unread:1});
  assert.equal(typeof item.submittedAt,'number');
  assert.deepEqual((await other('messages',{classId})).body,empty);
  assert.equal((await other('script',{id:first})).status,403);
  assert.deepEqual(await inbox(),box);
  for (let n=0;n<2;n++) {
    const review = (await teach('script',{id:first})).body;
    assert.equal(review.paper[0].answer,'private answer');
    assert.deepEqual(await count(),{unread:1});
    assert.equal((await inbox()).messages.find(m=>m.id===first).unread,0);
  }
  assert.equal((await inbox()).messages.find(m=>m.id===secondId).unread,1);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM written_tests WHERE status='submitted'").get().n,2);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM test_ai_budget').get().n,0);
  sql.prepare('UPDATE classes SET active=0 WHERE id=?').run(classId);
  assert.deepEqual(await inbox(),empty);
  assert.deepEqual(await count(),{unread:0});
});

test('a reissued test creates a separate alert and preserves its earlier marked script', async t => {
  const {teach,pupil,set,classId} = await writtenClass(t);
  await set();
  const ids = [];
  for (let sitting=0;sitting<2;sitting++) {
    const {id} = (await pupil('status')).body.tests[0];
    ids.push(id);
    for (let position=0;position<4;position++) {
      const key = {id,position,ticket:crypto.randomUUID()};
      assert.equal((await pupil('open',key)).status,200);
      assert.equal((await pupil('void',key)).status,200);
      assert.equal((await pupil('answer',{...key,answer:''})).status,200);
    }
    assert.deepEqual((await teach('messages',{summary:true})).body,{unread:1});
    if (!sitting) {
      const {student} = (await teach('status',{classId})).body.students.find(row=>row.id===id);
      assert.equal((await teach('approve',{id})).status,200);
      assert.deepEqual((await teach('messages',{summary:true})).body,{unread:0});
      assert.equal((await teach('assign',{classId,student,previous:id})).status,200);
    }
  }
  assert.notEqual(ids[0],ids[1]);
  const {messages} = (await teach('messages')).body;
  assert.equal(messages.length,2);
  assert.equal(messages.find(m=>m.id===ids[0]).status,'marked');
  assert.equal(messages.find(m=>m.id===ids[1]).unread,1);
  assert.equal((await teach('script',{id:ids[0]})).body.status,'marked');
  assert.deepEqual((await teach('messages',{summary:true})).body,{unread:1});
});

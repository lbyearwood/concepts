import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../backend/worker.mjs';
import { loginKey } from '../assets/account-api.mjs';

const migration = readFileSync(new URL('../backend/migrations/0001_accounts.sql', import.meta.url), 'utf8');
const site = 'https://csrevision.org.uk';
const post = { firstName: 'Asha', surname: 'Stone', email: 'student@example.test', key: 'b'.repeat(64) };

// Use the real migration and SQL statements against an isolated SQLite database.
// Expose only the part of the D1 API used by the Worker.
function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec('PRAGMA foreign_keys=ON');
  sql.exec(migration);
  sql.exec(readFileSync(new URL('../backend/migrations/0002_class_cards.sql', import.meta.url), 'utf8'));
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
  const env = { DB, ACCOUNT_PEPPER: 'local-only'.repeat(6), CLASS_CODE_KEY: 'af'.repeat(32),
    NETWORK_LIMIT: allow, ACCOUNT_LIMIT: allow };
  async function call(path, body, cookie = '', options = {}) {
    const headers = {
      Origin: site, Cookie: cookie, 'Content-Type': 'application/json',
      ...options.headers
    };
    const request = new Request('https://api.csrevision.org.uk' + path, {
      method: options.method ?? (body ? 'POST' : 'GET'), headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const response = await worker.fetch(request, env);
    const setCookie = response.headers.get('set-cookie');
    return { status: response.status, headers: response.headers, cookie: setCookie?.split(';')[0],
      body: response.status === 204 ? null : await response.json() };
  }
  async function teacher(email = 'teacher@example.test') {
    const user = await call('/register', { ...post, email });
    assert.equal(user.status, 200);
    sql.prepare('UPDATE users SET is_teacher=1 WHERE id=?').run(user.body.account.reference);
    return user.cookie;
  }
  return { sql, env, call, teacher };
}

test('registration stores the profile and a verifier, never a raw key or session token', async t => {
  const { sql, call } = fixture(t);
  const key = await loginKey('STUDENT@example.test', 'fictional student phrase');
  const created = await call('/register', { ...post, key, email: ' STUDENT@example.test ', teacher: true });
  assert.equal(created.status, 200);
  const { reference, ...profile } = created.body.account;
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

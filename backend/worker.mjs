import { catalogue } from './routes.generated.mjs';
import { writtenTest, testPaths } from './written-test.mjs';
import { gradeQuiz } from './quiz-1-1.mjs';
import { gradeWordsearch, WORDSEARCH_TOPIC } from '../assets/wordsearch-round.mjs';
import { gradeCrossword, CROSSWORD_TOPIC } from '../assets/crossword-round.mjs';
import { gradeMatch, MATCH_TOPIC } from '../assets/match-round.mjs';
import { gradeRound, TOPIC } from '../assets/shoot-1-1.mjs';
import { allowedRoute, historyPage, recordEvent } from './history.mjs';
import { expireUnverified, queueVerification, requestVerification, verifyEmail } from './verification.mjs';
import { verifyChallenge } from './challenge.mjs';
import { saveActivityResult, requestReset, resetPassword, authenticate, changeStudent, currentUser, join, limit, loginSalt, Problem, profile, signOut, studentResults, teacherAction } from './accounts.mjs';

const site = 'https://csrevision.org.uk';
const revisionPages = new Set(catalogue.pages.filter(path => /^\/(courses|concepts)\//.test(path)));
const challenges = new Map([['/login', 'login'], ['/register', 'register'], ['/password/forgot', 'recovery'],
  ['/email/request', 'verification']]);
const games = new Map([
  ['/activities/quiz/complete', { activity:'quiz', topic:'1.1', grade:gradeQuiz }],
  ['/activities/shoot/complete', { activity:'shoot', topic:TOPIC, grade:gradeRound }],
  ['/activities/mix-match/complete', { activity:'mix-match', topic:MATCH_TOPIC, grade:gradeMatch }],
  ['/activities/wordsearch/complete', { activity:'wordsearch', topic:WORDSEARCH_TOPIC, grade:gradeWordsearch }],
  ['/activities/crossword/complete', { activity:'crossword', topic:CROSSWORD_TOPIC, grade:gradeCrossword }]
]);
const methods = new Map([
  ...testPaths.map(path => [path,'POST']),
  ...Array.from(games.keys(), path => [path, 'POST']),
  ['/history/list', 'POST'], ['/history/events', 'POST'],
  ['/health', 'GET'], ['/session', 'GET'], ['/students/results', 'GET'], ['/login', 'POST'], ['/register', 'POST'],
  ['/logout', 'POST'], ['/classes/join', 'POST'], ['/classes', 'POST'],
  ['/classes/cards', 'POST'], ['/classes/code', 'POST'], ['/classes/add', 'POST'], ['/classes/members', 'POST'],
  ['/classes/markbook', 'POST'], ['/classes/rename', 'POST'], ['/classes/delete', 'POST'],
  ['/email/request', 'POST'], ['/email/verify', 'POST'],
  ['/password/forgot', 'POST'], ['/password/reset', 'POST'],
  ['/login/salt', 'POST'], ['/students/save', 'POST'], ['/students/delete', 'POST']
]);

async function readJson(request) {
  const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new Problem(415, 'invalid_request');
  if (!request.body || Number(request.headers.get('Content-Length')) > 4096) throw new Problem(400, 'invalid_request');
  const reader = request.body.getReader();
  const bytes = new Uint8Array(4096);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.byteLength > bytes.length) {
      await reader.cancel();
      throw new Problem(413, 'invalid_request');
    }
    bytes.set(value, length);
    length += value.byteLength;
  }
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* Never echo malformed request content. */ }
  throw new Problem(400, 'invalid_request');
}

async function handle(request, env, path, ctx) {
  if (!env.DB || !env.ACCOUNT_LIMIT || !env.NETWORK_LIMIT || !env.ACCOUNT_PEPPER ||
      env.ACCOUNT_PEPPER.length < 43) throw new Problem(503, 'unavailable');
  if (path === '/health') {
    if (!env.AI?.run || !env.TURNSTILE_SECRET || !env.EMAIL?.send || !/^[a-f0-9]{64}$/.test(env.CLASS_CODE_KEY || '')) throw new Problem(503, 'unavailable');
    await env.DB.prepare('SELECT wt.teacher_read_at, p.freeze_at, l.expires_at, a1.locked_until, pr.expires_at, rb.day, u.id, c.code_box, u.login_salt, u.student_version, s.visit_id FROM users u ' +
      'LEFT JOIN pending_verification p ON 0 LEFT JOIN verification_links l ON 0 ' +
      'LEFT JOIN signin_attempts a1 ON 0 LEFT JOIN password_resets pr ON 0 LEFT JOIN reset_budget rb ON 0 ' +
      'LEFT JOIN student_managers a ON a.user_id = u.id JOIN sessions s ON s.user_id = u.id ' +
      'JOIN memberships m ON m.user_id = u.id JOIN classes c ON c.id = m.class_id ' +
      'LEFT JOIN activity_results r ON r.class_id = c.id AND r.user_id = m.user_id LEFT JOIN visit_events e ON e.visit_id = s.visit_id LEFT JOIN written_tests wt ON 0 LEFT JOIN test_ai_budget ab ON 0 LIMIT 0').all();
    return { body: { ready: true } };
  }
  if (path === '/session') {
    const user = await currentUser(request, env.DB);
    return { visit: user?.visitId, body: { account: user ? await profile(env.DB, user) : null } };
  }
  if (path === '/students/results') {
    const user = await currentUser(request, env.DB);
    if (!user) throw new Problem(401, 'signed_out');
    return { visit: user.visitId, body: await studentResults(env.DB, user) };
  }
  const data = await readJson(request);
  if (testPaths.includes(path)) {
    const user = await currentUser(request,env.DB);
    if (!user?.visitId || data.visit !== user.visitId) throw new Problem(401,'signed_out');
    await limit(env.NETWORK_LIMIT,'test:' + user.id);
    return { body:await writtenTest(env,user,path,data) };
  }
  if (path === '/history/events' || path === '/history/list') {
    const user = await currentUser(request, env.DB);
    if (!user) throw new Problem(401, 'signed_out');
    await limit(env.NETWORK_LIMIT, 'history:' + user.id);
    if (path === '/history/events') return { body: await recordEvent(env.DB, user, data) };
    return { body: await historyPage(env.DB, user, data) };
  }
  if (path === '/logout') return signOut(request, env.DB);
  await limit(env.NETWORK_LIMIT, request.headers.get('CF-Connecting-IP') || 'local');
  const action = challenges.get(path);
  if (action) {
    if (!await verifyChallenge(env.TURNSTILE_SECRET, data.challenge, action)) throw new Problem(400, 'captcha_failed');
  }
  if (path === '/email/request') return requestVerification(env, data, ctx);
  if (path === '/email/verify') return verifyEmail(env.DB, data);
  if (path === '/password/forgot') return requestReset(env, data, ctx);
  if (path === '/password/reset') return resetPassword(env, data);
  if (path === '/login/salt') return { body: await loginSalt(env, data.email) };
  if (path === '/register' || path === '/login') {
    const registration = path === '/register';
    const { user, cookie } = await authenticate(request, env, data, registration);
    if (registration) queueVerification(env, ctx, user.email, user.id);
    const provided = registration && typeof data.code === 'string' && data.code.trim();
    const failedCode = !!provided && !await join(env.DB, user.id, data.code);
    return { body: { account: await profile(env.DB, user), failedCode }, cookie };
  }
  const user = await currentUser(request, env.DB);
  if (!user) throw new Problem(401, 'signed_out');
  const game = games.get(path);
  if (game) {
    // A tab must never submit a completed round to a different signed-in pupil.
    if (!user.visitId || data.visit !== user.visitId) throw new Problem(401, 'signed_out');
    const { activity, topic, grade } = game;
    if (user.teacher && activity !== 'quiz') return { body: { saved: false } };
    await limit(env.ACCOUNT_LIMIT, activity + ':' + user.id);
    const result = grade(data.answers);
    if (!result || Object.keys(data).some(key => !['visit', 'answers'].includes(key)))
      throw new Problem(400, 'invalid_request');
    if (user.teacher) return { body: { ...result, saved:false } };
    const saved = await saveActivityResult(env.DB, user.id, {
      topic, activity, score:result.score, total:result.total, completedAt: Date.now()
    });
    return { body: { ...result, saved: (saved.meta ?? saved).changes > 0 } };
  }
  if (path === '/students/save' || path === '/students/delete') {
    return { body: await changeStudent(env, user, path, data,
      (email, id) => queueVerification(env, ctx, email, id)) };
  }
  if (path === '/classes/join') {
    if (user.teacher) throw new Problem(403, 'forbidden');
    await limit(env.ACCOUNT_LIMIT, 'join:' + user.id);
    if (!await join(env.DB, user.id, data.code)) throw new Problem(404, 'invalid_code');
    return { body: { account: await profile(env.DB, user) } };
  }
  return { body: await teacherAction(env.DB, user, path, data, env.CLASS_CODE_KEY) };
}

// Record authoritative application failures even if the tab closes before
// the error response arrives. Never expand a request body into a log.
async function noteFailure(request, env, path, code, status) {
  if (path === '/history/events' || !request.headers.has('Cookie') || status === 401 || status === 429) return false;
  const screen = request.headers.get('X-CSR-Screen');
  const route = path === '/students/results' ? '/results.html' : screen;
  if (!allowedRoute(route)) return false;
  const user = await currentUser(request, env.DB);
  if (!user?.visitId) return false;
  await limit(env.NETWORK_LIMIT, 'history:' + user.id);
  await recordEvent(env.DB, user, { visit: user.visitId, route, feature: path, code: code.toUpperCase(), status });
  return true;
}

export default {
  async scheduled(_event, env) {
    await expireUnverified(env.DB);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = request.headers.get('Origin');
    const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
    const allowed = local ? 'http://' + url.hostname + ':8766' : site;
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin'
    });
    const reply = (body, status) => new Response(body ? JSON.stringify(body) : null, { status, headers });
    if (origin === allowed) {
      headers.set('Access-Control-Allow-Origin', allowed);
      headers.set('Access-Control-Allow-Credentials', 'true');
    } else if (path !== '/health' || origin) {
      return reply({ error: 'forbidden' }, 403);
    }
    // Only allow generated revision addresses. Never forward cookies, query
    // parameters, conditional headers or arbitrary paths to the asset binding.
    if (path.startsWith('/revision/') && !url.search) {
      const page = path.slice('/revision'.length);
      if (!revisionPages.has(page)) return reply({ error: 'not_found' }, 404);
      if (request.method !== 'GET') return reply({ error: 'method' }, 405);
      try {
        const user = await currentUser(request, env.DB);
        if (!user?.visitId) return reply({ error: 'signed_out' }, 401);
        const asset = await env.REVISION.fetch(new URL(page, url.origin).href);
        if (asset.status !== 200) return reply({ error: 'unavailable' }, 503);
        // The account menu needs only the role from this live access check.
        headers.set('Access-Control-Expose-Headers', 'X-CSR-Visit, X-CSR-Access-Seconds, X-CSR-Role');
        headers.set('X-CSR-Role', user.teacher ? 'teacher' : 'student');
        headers.set('X-CSR-Visit', user.visitId);
        headers.set('X-CSR-Access-Seconds', String(Math.max(0, user.accessUntil - Math.floor(Date.now() / 1000))));
        headers.set('Content-Type', 'text/plain; charset=utf-8');
        return new Response(asset.body, { headers });
      } catch {
        return reply({ error: 'unavailable' }, 503);
      }
    }
    if (!methods.has(path) || url.search) return reply({ error: 'not_found' }, 404);
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', methods.get(path));
      headers.set('Access-Control-Allow-Headers', 'Content-Type, X-CSR-Screen');
      headers.set('Access-Control-Max-Age', '600');
      return reply(null, 204);
    }
    if (request.method !== methods.get(path)) return reply({ error: 'method' }, 405);
    try {
      const result = await handle(request, env, path, ctx);
      if (result.visit) {
        headers.set('Access-Control-Expose-Headers', 'X-CSR-Visit');
        headers.set('X-CSR-Visit', result.visit);
      }
      if (result.cookie) headers.set('Set-Cookie', result.cookie);
      return reply(result.body, 200);
    } catch (err) {
      try {
        const known = err instanceof Problem;
        if (await noteFailure(request, env, path, known ? err.message : 'unavailable', known ? err.status : 503)) {
          headers.set('Access-Control-Expose-Headers', 'X-CSR-Logged');
          headers.set('X-CSR-Logged', '1');
        }
      } catch { /* Diagnostics must never mask the original error response. */ }
      if (err instanceof Problem) {
        if (err.status === 429) headers.set('Retry-After', String(err.details.retryAfter ?? 60));
        return reply({ error: err.message, ...err.details }, err.status);
      }
      return reply({ error: 'unavailable' }, 503);
    }
  }
};

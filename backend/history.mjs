import { Problem } from './accounts.mjs';
import { testPaths } from './written-test.mjs';
import { catalogue } from './routes.generated.mjs';

// The history API never accepts arbitrary paths, stack traces, form fields,
// referrers or identifiers for a different account.
const failureCodes = new Set([
  'MARKING_UNAVAILABLE', 'MARKING_LIMIT', 'TEST_CHANGED', 'SCRIPT_LOAD', 'STYLE_LOAD', 'IMAGE_LOAD', 'FRAME_LOAD', 'SCRIPT_ERROR', 'PROMISE_ERROR',
  'HTTP_404', 'HTTP_ERROR', 'NETWORK', 'TIMEOUT', 'INVALID_RESPONSE', 'COURSE_LOAD', 'SLIDE_LOAD',
  'CLIPBOARD', 'TUTOR_AUDIO', 'SESSION_COOKIE', 'UNKNOWN_ROUTE',
  'VERIFICATION_REQUIRED', 'INVALID_VERIFICATION', 'CAPTCHA_FAILED', 'INVALID_RESET', 'LOGIN_LOCKED', 'RESET_DELIVERY_FAILED',
  'INVALID_EMAIL', 'SLOW_DOWN', 'INVALID_REQUEST', 'INVALID_NAME', 'REGISTRATION_FAILED',
  'INVALID_LOGIN', 'FORBIDDEN', 'STUDENT_CHANGED', 'CONFIRM_EMAIL', 'INVALID_PASSWORD',
  'PASSWORD_NEEDED', 'INVALID_CLASS_NAME', 'NO_CLASS', 'INVALID_UNIT', 'CLASS_NAME_CHANGED',
  'NO_STUDENT', 'INVALID_CODE', 'EMAIL_TAKEN', 'UNAVAILABLE', 'SIGNED_OUT', 'NOT_FOUND', 'METHOD'
]);
const features = new Set([
  ...testPaths,
  'page', 'script', 'style', 'image', 'slides', 'tutorial', 'course', 'clipboard', 'account',
  '/activities/shoot/complete', '/activities/mix-match/complete', '/activities/crossword/complete', '/activities/wordsearch/complete', '/activities/quiz/complete', '/history/list', '/session', '/logout', '/login', '/login/salt', '/register', '/email/request', '/email/verify', '/password/forgot', '/password/reset', '/classes', '/classes/join',
  '/classes/cards', '/classes/code', '/classes/add', '/classes/members', '/classes/markbook',
  '/classes/rename', '/classes/delete', '/students/save', '/students/delete', '/students/results'
]);
const pages = new Set(catalogue.pages);
const screens = {
  '/index.html': ['about', 'how-it-helps', 'your-revision'],
  '/messages.html': ['review'],
  '/classes.html': ['edit', 'delete', 'code'],
  '/students.html': ['edit', 'delete', 'password']
};

export function allowedRoute(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 320) return false;
  let url;
  try { url = new URL(value, 'https://csrevision.org.uk'); } catch { return false; }
  const { pathname, searchParams: params, search, hash } = url;
  if (!pages.has(pathname) || value !== pathname + search + hash) return false;
  const fields = [...params.keys()];
  const only = (...keys) => new Set(fields).size === fields.length && fields.every(k => keys.includes(k));
  if (hash) {
    const name = hash.slice(1);
    if (search) return false;
    if (name === 'slides') return catalogue.lessons.includes(pathname);
    if (name === 'shoot-the-answer') return catalogue.shoot.includes(pathname);
    if (name === 'mix-match') return catalogue.match.includes(pathname);
    if (name === 'crossword') return catalogue.crossword.includes(pathname);
    if (name === 'wordsearch') return catalogue.wordsearch.includes(pathname);
    if (name === 'test') return catalogue.test.includes(pathname);
    if (name === 'quiz') return catalogue.quiz.includes(pathname);
    if (name === 'keywords') return catalogue.keywords.includes(pathname);
    return screens[pathname]?.includes(name) === true;
  }
  if (!search) return true;
  if (search !== '?' + params.toString()) return false;
  const field = key => params.get(key);
  const ordinal = (name, max = 100) => /^[1-9]\d{0,2}$/.test(field(name)) && Number(field(name)) <= max;
  if (pathname === '/results.html' || pathname === '/markbook.html') {
    return only('unit', 'topic', 'activity') && ordinal('unit', catalogue.units.length) &&
      (!params.has('topic') || ordinal('topic', catalogue.units[Number(field('unit')) - 1])) &&
      (!params.has('activity') || (pathname === '/markbook.html' && !params.has('topic') &&
        ['slides', 'quiz', 'test', 'crossword', 'mix-match', 'shoot', 'wordsearch'].includes(field('activity'))));
  }
  if (pathname !== catalogue.programming || !only('level', 'category', 'problem', 'view', 'step', 'line', 'check')) return false;
  const level = field('level'), category = field('category');
  if (!['exam', 'easy', 'medium', 'hard'].includes(level) ||
      !(level === 'exam' ? catalogue.exam : catalogue.practice).includes(category)) return false;
  if (!params.has('problem')) return only('level', 'category');
  if (!Object.hasOwn(catalogue.problems, field('problem')) ||
      catalogue.problems[field('problem')] !== level + '/' + category) return false;
  if (['question', 'collapsed'].includes(field('view'))) return only('level', 'category', 'problem', 'view');
  return ['code', 'explanation', 'check', 'prediction', 'review'].includes(field('view')) &&
    ordinal('step') && ordinal('line', 500) && (!params.has('check') || ordinal('check'));
}

export async function recordEvent(db, user, data) {
  if (!user.visitId || data.visit !== user.visitId) throw new Problem(403, 'forbidden');
  const { route, feature = null, code = null, status = null } = data;
  if (!allowedRoute(route) || (code === null ? (feature !== null || status !== null) :
      (!features.has(feature) || !failureCodes.has(code) ||
        (status !== null && (!Number.isInteger(status) || status < 400 || status > 599))))) {
    throw new Problem(400, 'invalid_request');
  }
  // Recheck the live cookie's visit at the write, including during sign-out.
  const result = await db.prepare(
    'INSERT INTO visit_events(visit_id, route, feature, error_code, http_status) ' +
    'SELECT visit_id, ?, ?, ?, ? FROM sessions WHERE visit_id = ? AND user_id = ? AND expires_at > unixepoch()'
  ).bind(route, feature, code, status, user.visitId, user.id).run();
  if (!(result.meta ?? result).changes) throw new Problem(403, 'forbidden');
  return { saved: true };
}

export async function historyPage(db, user, data) {
  const before = data.before ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(before) || before < 1) throw new Problem(400, 'invalid_request');
  const { results } = await db.prepare(
    'SELECT e.id, e.recorded_at AS time, e.route, e.feature, e.error_code AS code, e.http_status AS status, ' +
    's.started_at AS started, COALESCE(s.ended_at, CASE WHEN s.expires_at <= unixepoch() THEN s.expires_at END) AS ended, ' +
    's.id AS visit FROM visit_sessions s JOIN visit_events e ON e.visit_id = s.id ' +
    'WHERE s.user_id = ? AND e.id < ? ORDER BY e.id DESC LIMIT 26'
  ).bind(user.id, before).all();
  return { current: user.visitId, events: results.slice(0, 25), more: results.length > 25 };
}

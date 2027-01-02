import { Problem } from './accounts.mjs';
import { markPaper } from './test-marking.mjs';
import { firstOpening, newPaper, prompt, rubric } from './test-1-1.mjs';

export const testPaths = ['/tests/status','/tests/assign','/tests/open','/tests/answer',
  '/tests/void','/tests/script','/tests/approve','/tests/messages'];
const json = JSON.stringify;
function requireState(ok) {
  if (!ok) throw new Problem(409, 'test_changed');
}
function valid(ok) {
  if (!ok) throw new Problem(400, 'invalid_request');
}
function permitted(ok) {
  if (!ok) throw new Problem(403, 'forbidden');
}

// An assignment stays in its original class, even when a pupil joins another one.
async function register(db, user, data, assigning) {
  const { results:groups } = await db.prepare(
    'SELECT id, name FROM classes WHERE owner_id=? AND active=1 ORDER BY name COLLATE NOCASE'
  ).bind(user.id).all();
  const classId = data.classId ?? groups[0]?.id;
  if (!groups.length && !assigning) return { teacher:true, groups, students:[] };
  permitted(groups.some(g => g.id === classId));
  const { results:students } = await db.prepare(`
    SELECT u.id AS student, u.first_name || ' ' || u.surname AS name,
           w.id, w.status, w.score, w.position, json_array_length(w.voids) AS alerts, w.plan
    FROM memberships m JOIN users u ON u.id=m.user_id
    LEFT JOIN written_tests w ON w.id=(
      SELECT id FROM written_tests WHERE user_id=m.user_id AND class_id=m.class_id AND topic='1.1'
      ORDER BY rowid DESC LIMIT 1)
    WHERE m.class_id=? AND u.is_teacher=0
    ORDER BY u.surname COLLATE NOCASE, u.first_name COLLATE NOCASE`).bind(classId).all();
  if (assigning) {
    // Setting a class fills gaps only. Reissuing an individual test requires
    // the exact previously released script, so retries cannot grant a new sitting.
    valid(data.classId === classId);
    let targets;
    if (Object.hasOwn(data,'students')) {
      valid(Array.isArray(data.students) && data.students.length > 0 &&
        data.students.every(id => typeof id === 'string') && !Object.hasOwn(data,'student') &&
        !Object.hasOwn(data,'previous'));
      const selected = new Set(data.students);
      valid(selected.size === data.students.length);
      targets = students.filter(row => !row.id && selected.has(row.student));
      // A changed register must never broaden or silently trim the selection.
      requireState(targets.length === selected.size);
    } else {
      // Allow the previous client during rollout and the individual retake flow.
      valid(data.student === null || typeof data.student === 'string');
      targets = students.filter(row => data.student === null ? !row.id :
        row.student === data.student && (!row.id || (row.status === 'marked' && row.id === data.previous)));
      requireState(targets.length > 0);
    }
    const used = new Set(students.map(r => r.plan));
    const statements = targets.map(row => {
      let plan = json(newPaper());
      for (let n=0; n<12 && used.has(plan); n++) plan = json(newPaper());
      used.add(plan);
      return db.prepare(`
        INSERT OR IGNORE INTO written_tests (id,user_id,class_id,topic,plan,assigned_at)
        SELECT ?,m.user_id,m.class_id,'1.1',?,? FROM memberships m JOIN classes c ON c.id=m.class_id
        WHERE c.id=? AND c.owner_id=? AND c.active=1 AND m.user_id=? AND
        COALESCE((SELECT id FROM written_tests WHERE class_id=m.class_id AND user_id=m.user_id
          AND topic='1.1' ORDER BY rowid DESC LIMIT 1),'')=?`)
        .bind(crypto.randomUUID(),plan,Date.now(),classId,user.id,row.student,row.id || '');
    });
    await db.batch(statements);
    return register(db,user,{classId},false);
  }
  return { teacher:true, groups, classId, students:students.map(({plan,...student}) => student) };
}

// The submission itself is the message. Retakes get a new id and a new alert.
async function teacherMessages(db,user,summary) {
  permitted(user.teacher);
  if (summary) {
    return db.prepare(`SELECT COUNT(*) AS unread FROM written_tests w
      JOIN classes c ON c.id=w.class_id
      WHERE c.owner_id=? AND c.active=1 AND w.status='submitted' AND w.teacher_read_at IS NULL`)
      .bind(user.id).first();
  }
  const {results:messages} = await db.prepare(`
    SELECT w.id, w.topic, w.submitted_at AS submittedAt, w.status,
           w.status='submitted' AND w.teacher_read_at IS NULL AS unread,
           u.first_name || ' ' || u.surname AS name, c.name AS className
    FROM written_tests w JOIN classes c ON c.id=w.class_id JOIN users u ON u.id=w.user_id
    WHERE c.owner_id=? AND c.active=1 AND w.status IN ('submitted','marked')
    ORDER BY w.submitted_at DESC, w.id DESC`).bind(user.id).all();
  return {unread:messages.filter(m => m.unread).length, messages};
}

async function teacherScript(env,user,path,data) {
  const db = env.DB;
  valid(typeof data.id === 'string');
  const row = await db.prepare(`SELECT w.*,u.first_name || ' ' || u.surname AS name FROM written_tests w
    JOIN classes c ON w.class_id=c.id JOIN users u ON u.id=w.user_id
    WHERE w.id=? AND c.owner_id=? AND c.active=1 AND w.topic='1.1'`).bind(data.id,user.id).first();
  permitted(row);
  requireState(['submitted','marked'].includes(row.status));
  const answers = JSON.parse(row.answers);
  const voids = JSON.parse(row.voids);
  const paper = JSON.parse(row.plan).map((key,i) => ({
    ...prompt(key), answer:answers[i], voided:voids.includes(i), criteria:rubric(key)
  }));
  if (path === '/tests/approve') {
    requireState(row.status === 'submitted');
    const claim = crypto.randomUUID();
    const started = Date.now();
    // Only one teacher click can start inference. Expire an abandoned lease
    // so a disconnected Worker cannot strand a submitted test.
    requireState(await db.prepare(`UPDATE written_tests SET marking_ticket=?,approved_at=?
      WHERE id=? AND status='submitted' AND (marking_ticket IS NULL OR approved_at<?)
      RETURNING id`).bind(claim,started,row.id,started-120000).first());
    try {
      const marks = await markPaper(env,paper);
      const score = marks.flat().filter(Boolean).length;
      requireState(await db.prepare(`UPDATE written_tests SET status='marked',awarded=?,score=?,marked_at=?,marking_ticket=NULL
        WHERE id=? AND status='submitted' AND marking_ticket=? AND EXISTS (
          SELECT 1 FROM classes WHERE id=written_tests.class_id AND active=1 AND owner_id=?)
        RETURNING id`).bind(json(marks),score,Date.now(),row.id,claim,user.id).first());
      return { released:true, score };
    } catch (error) {
      await db.prepare('UPDATE written_tests SET marking_ticket=NULL WHERE id=? AND marking_ticket=?')
        .bind(row.id,claim).run();
      throw error;
    }
  }
  // Viewing through either the class register or Messages acknowledges just this test.
  if (row.status === 'submitted' && row.teacher_read_at === null) {
    await db.prepare(`UPDATE written_tests SET teacher_read_at=?
      WHERE id=? AND status='submitted' AND teacher_read_at IS NULL AND EXISTS (
        SELECT 1 FROM classes WHERE id=written_tests.class_id AND owner_id=? AND active=1)`)
      .bind(Date.now(),row.id,user.id).run();
  }
  return { id:row.id, name:row.name, status:row.status, paper, points:JSON.parse(row.awarded) };
}

async function pupil(db,user,path,data) {
  if (path === '/tests/status') {
    const { results:tests } = await db.prepare(`
      SELECT w.id,c.name,w.status,w.position,w.score FROM written_tests w
      JOIN classes c ON c.id=w.class_id AND c.active=1
      WHERE w.user_id=? AND w.topic='1.1' AND w.rowid=(SELECT MAX(rowid) FROM written_tests
        WHERE user_id=w.user_id AND class_id=w.class_id AND topic=w.topic) ORDER BY c.name`).bind(user.id).all();
    return { teacher:false, tests };
  }
  valid(typeof data.id === 'string' && Number.isInteger(data.position) &&
    typeof data.ticket === 'string' && /^[a-f0-9-]{36}$/.test(data.ticket));
  const row = await db.prepare(`SELECT w.* FROM written_tests w JOIN classes c ON c.id=w.class_id
    WHERE w.id=? AND w.user_id=? AND w.topic='1.1' AND c.active=1`).bind(data.id,user.id).first();
  permitted(row);
  const position = row.position;
  const plan = JSON.parse(row.plan);
  const voids = JSON.parse(row.voids);
  requireState(position === data.position && ['ready','active'].includes(row.status));
  const active = row.status === 'active';
  if (path === '/tests/open') {
    // A fresh document cannot reclaim a previously displayed question as new.
    // Retrying a failed request from the same view uses the same in-memory ticket.
    if (active && row.ticket !== data.ticket && !voids.includes(position)) voids.push(position);
    if (!active || row.ticket !== data.ticket) {
      if (!active) plan[position] = firstOpening(plan[position]);
      requireState(await db.prepare(`UPDATE written_tests SET status='active',ticket=?,voids=?,plan=?
        WHERE id=? AND position=? AND status=? AND ticket IS ? RETURNING id`)
        .bind(data.ticket,json(voids),json(plan),row.id,position,row.status,row.ticket).first());
    }
    return { question:prompt(plan[position]), voided:voids.includes(position), count:plan.length };
  }
  requireState(active && row.ticket === data.ticket);
  if (path === '/tests/void') {
    if (!voids.includes(position)) voids.push(position);
    requireState(await db.prepare(`UPDATE written_tests SET voids=?
      WHERE id=? AND position=? AND ticket=? AND status='active' RETURNING id`)
      .bind(json(voids),row.id,position,row.ticket).first());
    return { voided:true };
  }
  valid(typeof data.answer === 'string' && data.answer.length <= 700);
  if (data.voided === true && !voids.includes(position)) voids.push(position);
  const answers = JSON.parse(row.answers);
  const answer = voids.includes(position) ? '' : data.answer.trim();
  valid(answer.length || voids.includes(position));
  answers.push(answer);
  const done = position+1 === plan.length;
  // Compare the stored alerts as well as the position. A stale response cannot
  // overwrite a concurrent void or advance a second question.
  requireState(await db.prepare(`UPDATE written_tests SET answers=?,voids=?,position=position+1,
    status=?,ticket=NULL,submitted_at=? WHERE id=? AND position=? AND ticket=?
    AND status='active' AND voids=? RETURNING id`)
    .bind(json(answers),json(voids),done ? 'submitted':'ready',done ? Date.now():null,
      row.id,position,row.ticket,row.voids).first());
  return { done, position:position+1 };
}

export async function writtenTest(env,user,path,data) {
  const db = env.DB;
  if (path === '/tests/messages') return teacherMessages(db,user,data.summary === true);
  if (path === '/tests/status') return user.teacher ? register(db,user,data,false) : pupil(db,user,path,data);
  if (path === '/tests/assign') {
    permitted(user.teacher);
    return register(db,user,data,true);
  }
  if (['/tests/script','/tests/approve'].includes(path)) {
    permitted(user.teacher);
    return teacherScript(env,user,path,data);
  }
  permitted(!user.teacher && ['/tests/open','/tests/answer','/tests/void'].includes(path));
  return pupil(db,user,path,data);
}

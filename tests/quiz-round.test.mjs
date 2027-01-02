import test from 'node:test';
import assert from 'node:assert/strict';
import { quizPrompts, gradeQuiz } from '../backend/quiz-1-1.mjs';
import { complete, newQuiz } from '../assets/quiz-round.mjs';

const solutions = [
  ['Length of the match','False',['team2','team_score'],['Real','Integer','Boolean'],
    'int','24.00',6,'B04','print(int(age) + 1)',['3','5']],
  ['Number of seats still available','True',['score_1','highScore'],['String','Real','Integer'],
    'float','7.50',3,'82','print("Team" + str(team))',['8','0']]
];
const submissions = variant => quizPrompts.map((group,i) => ({id:group[variant].id,value:solutions[variant][i]}));

test('GCSE quiz gives ten distinct interactions without sending answers or grading notes in the lesson', () => {
  assert.equal(quizPrompts.length,10);
  assert.equal(new Set(quizPrompts.flat().map(q => q.id)).size,20);
  assert.equal(new Set(quizPrompts.map(g=>g[0].kind)).size,10);
  for(const group of quizPrompts){
    assert.equal(group.length,2);
    for(const q of group){
      assert.equal(q.kind,group[0].kind);
      assert.ok(q.prompt);
      assert.equal('key' in q || 'why' in q || 'solution' in q,false);
      assert.equal(complete(q,undefined),false);
    }
  }
  const before = structuredClone(quizPrompts);
  const a = newQuiz(quizPrompts,[],()=>0);
  const b = newQuiz(quizPrompts,a,()=>0);
  assert.notDeepEqual(a.map(q=>q.id),b.map(q=>q.id));
  assert.deepEqual(quizPrompts,before);
  assert.notDeepEqual(a[0].options,quizPrompts[0][0].options);
});

test('both variants of every question score correctly, including reversed checkboxes and the final zero', () => {
  for(const i of [0,1]){
    const data = submissions(i);
    const graded = gradeQuiz(data);
    assert.equal(graded.total,10);
    assert.equal(graded.score,10);
    assert.equal(graded.review.length,10);
    graded.review.forEach(item => {
      assert.equal(item.correct,true);
      assert.ok(item.why.length>30 && item.solution);
    });
  }
  const first = submissions(0), second = submissions(1);
  assert.equal(gradeQuiz(first.map((q,i)=> i%2 ? second[i] : q)).score,10);
});

test('wrong but complete answers get the correct solution and teaching feedback without partial credit', () => {
  const wrong = ['Minutes left','True',['team2','2ndTeam'],['Real','Boolean','Integer'],
    'Int','46',0,'B4','print(age + "1")',['3','3']];
  const result = gradeQuiz(submissions(0).map(({id},i)=>({id,value:wrong[i]})));
  assert.equal(result.score,0);
  assert.ok(result.review.every(item=>!item.correct && item.why && item.solution));
  assert.equal(result.review[4].solution,'int');
  assert.equal(result.review[7].solution,'B04');
  assert.match(result.review[9].solution,/saved → 5/);
  const values = submissions(1);
  values[4].value = ' float ';
  values[5].value = '7.500';
  assert.equal(gradeQuiz(values).score,10);
});

test('the quiz rejects incomplete, duplicate, fabricated or out-of-range responses', () => {
  const data = submissions(0);
  for(const body of [null,{},[],data.slice(1),[...data,data[0]],data.slice().reverse(),data.map(()=>data[0]),
      [null,...data.slice(1)],[{...data[0],grade:1},...data.slice(1)]]) assert.equal(gradeQuiz(body),null);
  for(const [i,value] of [[0,'invented'],[1,true],[2,['team2','team2']],[2,['team2']],
      [2,['team2','team_score','team name']],[3,['Real']],[3,['Integer','Real','alien']],
      [4,'   '],[4,'a'.repeat(33)],[5,'24p'],[5,'0x18'],[5,''],[6,'6'],[6,11],[6,-1],[6,6.9],
      [7,82],[8,1],[9,['3','']],[9,['','5']],[9,[3,5]]]){
    const invalid = submissions(0);
    invalid[i].value = value;
    assert.equal(gradeQuiz(invalid),null,JSON.stringify([i,value]));
  }
});

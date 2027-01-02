import { complete, describe } from '../assets/quiz-round.mjs';

// One question from each pair keeps the skill mix the same on every attempt.
const types = ['Integer','Real','Boolean','String'];
const groups = [
  [
    {
      id:'match-length', kind:'single', shuffle:true,
      context:'A football game lasts 90 minutes. The program updates the score and the clock during play.',
      prompt:'Which value should the program store as a constant?',
      options:['Minutes left','Home score','Length of the match','Away score'],
      key:'Length of the match',
      why:'The match length stays at 90 minutes. The time left and both scores can change while the game runs.'
    },
    {
      id:'remaining-seats', kind:'single', shuffle:true,
      context:'A cinema has 80 seats in Screen 2. Each ticket costs £6 for the whole evening.',
      prompt:'Which value needs to change as tickets are sold?',
      options:['Screen number','Ticket price','Number of seats in the room','Number of seats still available'],
      key:'Number of seats still available',
      why:'Each booking reduces the number of seats still available. A variable can store this changing value. The room still has 80 seats.'
    }
  ],
  [
    {
      id:'quoted-digits', kind:'boolean',
      code:'locker = "042"',
      prompt:'The variable locker stores an integer. True or false?',
      options:['True','False'], key:'False',
      why:'The quotation marks make "042" a string. Keeping the digits as text also preserves the zero at the start.'
    },
    {
      id:'flag-type', kind:'boolean',
      code:'doorOpen = False',
      prompt:'The variable doorOpen stores a Boolean value. True or false?',
      options:['True','False'], key:'True',
      why:'False is one of the two Boolean values. The other is True. The quotation marks in "False" would make it a string instead.'
    }
  ],
  [
    {
      id:'team-names', kind:'multi', shuffle:true, count:2,
      prompt:'Which two names can a Python program use for a variable?',
      options:['team_score','2ndTeam','team name','team2'],
      key:['team_score','team2'],
      why:'An underscore can join words. A digit can follow a letter, but it cannot start the name. Spaces are not allowed.'
    },
    {
      id:'level-names', kind:'multi', shuffle:true, count:2,
      prompt:'Which two are valid Python identifiers for a player’s score?',
      options:['score-1','highScore','1score','score_1'],
      key:['highScore','score_1'],
      why:'Both highScore and score_1 are single names. Python reads the hyphen in score-1 as subtraction. A name cannot start with 1.'
    }
  ],
  [
    {
      id:'race-types', kind:'match',
      context:'A race timer stores a finishing time in seconds, a lane number and a flag for a false start.',
      prompt:'Which data type matches each value?',
      labels:['12.75','4','False'], options:types,
      key:['Real','Integer','Boolean'],
      why:'12.75 has a fractional part. The lane is a whole number. False is a Boolean value that records that there was no false start.'
    },
    {
      id:'shop-types', kind:'match',
      context:'A shop stores a product code, a price in pounds and the number of items in stock.',
      prompt:'Which data type matches each value?',
      labels:['"0048"','2.50','16'], options:types,
      key:['String','Real','Integer'],
      why:'The quoted code is text, so its leading zeros stay in place. The price has a fractional part. The stock count is a whole number.'
    }
  ],
  [
    {
      id:'whole-cast', kind:'blank',
      prompt:'Fill the gap to convert the text "24" to an integer.',
      code:'boxes = ___("24")', hint:'Type the Python function name only.',
      key:'int', why:'int("24") produces the integer 24. The program can now use the number in a calculation.'
    },
    {
      id:'decimal-cast', kind:'blank',
      prompt:'Fill the gap to convert the text "1.75" to a number that keeps the decimal part.',
      code:'height = ___("1.75")', hint:'Type the Python function name only.',
      key:'float', why:'float("1.75") produces the number 1.75. Python uses float for numbers that can have a fractional part.'
    }
  ],
  [
    {
      id:'pack-total', kind:'number',
      context:'Each pack contains six pencils.',
      code:'packs = "4"\ntotal = int(packs) * 6',
      prompt:'What number is stored in total?',
      key:24, why:'The cast changes "4" into the number 4. Four packs of six contain 24 pencils.'
    },
    {
      id:'ticket-total', kind:'number',
      context:'A club sells three tickets at the same price.',
      code:'price = "2.50"\ncost = float(price) * 3',
      prompt:'What number is stored in cost?',
      key:7.5, why:'float converts the text price to 2.5. Three tickets cost £7.50. The numeric values 7.5 and 7.50 are equal.'
    }
  ],
  [
    {
      id:'distance-scale', kind:'scale', min:0, max:10,
      code:'distance = 6.9\nwholeKm = int(distance)',
      prompt:'Set the slider to the value stored in wholeKm.',
      key:6, why:'int removes the fractional part of 6.9. The result is 6, even though 6.9 is closer to 7.'
    },
    {
      id:'time-scale', kind:'scale', min:0, max:10,
      code:'time = 3.8\nseconds = int(time)',
      prompt:'Set the slider to the value stored in seconds.',
      key:3, why:'int keeps the whole part of 3.8 and drops the .8. Rounding to the nearest second would give 4.'
    }
  ],
  [
    {
      id:'room-output', kind:'output',
      code:'block = "B"\nroom = "04"\nprint(block + room)',
      prompt:'What appears on the screen?',
      hint:'Type the output exactly, without quotation marks.',
      key:'B04', why:'Both values are strings. The + sign joins them without a space. The zero in "04" stays in the result.'
    },
    {
      id:'points-output', kind:'output',
      code:'points = 8\nbonus = 2\nprint(str(points) + str(bonus))',
      prompt:'What appears on the screen?',
      hint:'Type the output exactly, without quotation marks.',
      key:'82', why:'str converts 8 and 2 to text. Joining "8" and "2" gives 82. Adding the original numbers would give 10.'
    }
  ],
  [
    {
      id:'age-fix', kind:'debug', shuffle:true,
      context:'The program should display 15 when the user enters 14.',
      code:'age = input("Age? ")\nprint(age + 1)',
      prompt:'Which line should replace the last line?',
      options:['print(age + "1")','print(int(age) + 1)','print(int(age + "1"))','print(str(age) + 1)'],
      key:'print(int(age) + 1)',
      why:'input returns text. Converting "14" to an integer before adding 1 gives 15. Joining "14" and "1" first gives "141".'
    },
    {
      id:'badge-fix', kind:'debug', shuffle:true,
      context:'The program should display Team7.',
      code:'team = 7\nprint("Team" + team)',
      prompt:'Which line should replace the last line?',
      options:['print("Team" + str(team))','print("Team" + int(team))','print("Team" + "team")','print(str("Team" + team))'],
      key:'print("Team" + str(team))',
      why:'The + sign can join two strings. Converting the number 7 to "7" before joining it to "Team" produces Team7.'
    }
  ],
  [
    {
      id:'lives-trace', kind:'trace',
      prompt:'Trace the program. What does each variable store after the last line?',
      code:'lives = 5\nsaved = lives\nlives = lives - 2',
      labels:['lives','saved'], key:[3,5],
      why:'Line 2 copies the current value of lives into saved. Line 3 changes lives to 3. The earlier copy is still 5.'
    },
    {
      id:'score-trace', kind:'trace',
      prompt:'Trace the program. What does each variable store after the last line?',
      code:'score = 6\nbonus = 2\nscore = score + bonus\nbonus = 0',
      labels:['score','bonus'], key:[8,0],
      why:'Line 3 stores 6 + 2 in score. Resetting bonus to 0 afterwards leaves the new score of 8 in place.'
    }
  ]
];

// Only prompts and control metadata go into the signed-in lesson.
export const quizPrompts = groups.map(group => group.map(({key,why,...question}) => question));

function correct(q, value) {
  switch (q.kind) {
    case 'multi': return q.key.every(option => value.includes(option));
    case 'match': return q.key.every((expected,i) => expected === value[i]);
    case 'trace': return q.key.every((expected,i) => expected === Number(value[i]));
    case 'number': return Number(value) === q.key;
    case 'blank':
    case 'output': return value.trim() === q.key;
    default: return value === q.key;
  }
}

export function gradeQuiz(answers) {
  if (!Array.isArray(answers) || answers.length !== groups.length) return null;
  const review = [];
  for (const [i, item] of answers.entries()) {
    const q = groups[i].find(question => question.id === item?.id);
    if (!q || Object.keys(item).length !== 2 || !complete(q,item.value)) return null;
    review.push({ correct:correct(q,item.value), solution:describe(q,q.key), why:q.why });
  }
  return { score:review.filter(item => item.correct).length, total:groups.length, review };
}

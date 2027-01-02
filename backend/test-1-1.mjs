// This bank and the marking examples stay in the Worker. A script stores its
// versioned question IDs, so a retake cannot change an earlier question.
const sets = [
  [
    ['concert1','A school concert has 180 seats. Each time a ticket is sold, the program updates the number of seats sold.', 'CAPACITY', 'sold'],
    ['race1','A race has space for 80 runners. Each time a runner signs up, the program updates the number of places taken.', 'LIMIT', 'taken']
  ].map(([id, context, fixed, count]) => ({
    id, context, code: fixed + ' = ' + (fixed === 'LIMIT' ? 80 : 180) + '\n' + count + ' = 0',
    question:'Which name should be a constant and which should be a variable? Explain each choice. Write a Python statement to increase ' + count + ' by one.',
    points:[
      fixed + ' is a constant because the total number of places stays the same.',
      count + ' is a variable because the number of places taken can change.',
      'Increases ' + count + ' by one, e.g. ' + count + ' = ' + count + ' + 1.'
    ]
  })),
  [
    ['locker1','A school stores a locker code such as 0047 and whether the locker is in use. The code must appear exactly as printed.', 'locker code','the locker is in use'],
    ['library1','A library stores a membership number such as 0059 and whether the membership is active. The number must appear exactly as printed.', 'membership number','the membership is active']
  ].map(([id, context, field, state]) => ({
    id, context,
    question:'Name a suitable data type for the ' + field + '. Explain why an integer would be unsuitable. Which data type should store whether ' + state + '?',
    points:[
      'Stores the ' + field + ' as a string (text).',
      'An integer would lose the zeros at the start.',
      'Uses a Boolean to record whether ' + state + '.'
    ]
  })),
  [
    ['books1','A class doubles the number of books in a display.', 'books','7'],
    ['laps1','A swimming club doubles the number of laps in a warm-up.', 'laps','6']
  ].map(([id, context, name, n]) => ({
    id, context:context + ' The program should display ' + (2*Number(n)) + ' when the user enters ' + n + '.',
    code:name + ' = input("How many? ")\nprint(' + name + ' + ' + name + ')',
    question:'What does this program actually display? Explain why. Rewrite the first line in Python so the program adds two numbers.',
    points:[
      'Gives the output ' + n + n + '.',
      'Explains that + joins the two strings returned by input().',
      'Converts the input to a number, e.g. ' + name + ' = int(input("How many? "))'
    ]
  })),
  [
    ['tokens1','A game keeps a record of the starting number of tokens before awarding a bonus.', 'tokens', 'start', 8, 3],
    ['tickets1','A cinema records how many tickets it has already sold. A group then buys more tickets.', 'tickets', 'original', 6, 7]
  ].map(([id, context, name, copy, a, b]) => ({
    id, context,
    code:name + ' = ' + a + '\n' + copy + ' = ' + name + '\n' + name + ' = ' + name + ' + ' + b + '\nprint(' + name + ')\nprint(' + copy + ')',
    question:'Write the two lines of output in order. Explain why changing ' + name + ' does not change ' + copy + '.',
    points:[
      'First output is ' + (a+b) + '.',
      'Second output is ' + a + '.',
      'The earlier assignment stored the original value. Only ' + name + ' is reassigned.'
    ]
  }))
];
// Version 1 stays available to mark and review questions already shown.
const original = sets.flat();
const bank = new Map(original.map(q => [q.id, q]));

// Keep the same code, values and assessment objectives. Each part corresponds
// to the stated number of independent criteria in the teacher's review.
function revise(key, context, parts, points) {
  const prior = bank.get(key + '1');
  const id = key + '2';
  const question = parts.map(([text,marks=1],i) =>
    '(' + 'abc'[i] + ') ' + text + ' (' + marks + (marks === 1 ? ' mark)' : ' marks)')).join('\n');
  const item = {id, context, code:prior.code, question, points};
  bank.set(id,item);
  return id;
}
const papers = [
  [
    ['concert','A school hall has 180 seats. The booking system records how many tickets have been sold for a concert.',
      'CAPACITY','sold','the number of seats in the hall','the number of tickets sold','a ticket is sold'],
    ['race','A race has places for 80 runners. The booking system records how many runners have signed up.',
      'LIMIT','taken','the maximum number of runners','the number of places taken','a runner signs up']
  ].map(([key,context,fixed,count,limit,amount,event]) => revise(key,context,[
    ['Should ' + fixed + ' be a constant or a variable? Explain why.'],
    ['Should ' + count + ' be a constant or a variable? Explain why.'],
    ['Write one line of Python to increase ' + count + ' by 1 when ' + event + '.']
  ],[
    fixed + ' is a constant because ' + limit + ' stays the same.',
    count + ' is identified as a variable with a reason why ' + amount + ' can change. An update line alone earns no credit for this explanation.',
    'Increases the current value by one, e.g. ' + count + ' = ' + count + ' + 1 or ' + count + ' += 1.'
  ])),
  [
    ['locker','A school gives each locker a four-digit code, such as 0047. The system must keep all four digits. It also records whether the locker is in use.',
      'locker code','the locker is in use'],
    ['library','A library prints a four-digit membership number, such as 0059, on each card. The system must keep all four digits. It also records whether the membership is active.',
      'membership number','the membership is active']
  ].map(([key,context,field,state]) => revise(key,context,[
    ['Which data type should store the ' + field + '?'],
    ['Explain why storing ' + (key === 'locker' ? '0047' : '0059') + ' as an integer would cause a problem.'],
    ['Which data type should store whether ' + state + '?']
  ],[
    'A string (text) stores the ' + field + '.',
    'An integer loses the zeros at the start, leaving ' + (key === 'locker' ? '47' : '59') + '.',
    'States Boolean (bool or a true/false type) for whether ' + state + '. An answer of string, text or integer for this field is incorrect.'
  ])),
  [
    ['books','Two shelves each hold the same number of books. The program asks how many books are on one shelf. It should display the total for both shelves.','books','7'],
    ['laps','A swimming club runs two identical training sessions each week. The program asks for the number of laps in one session and should display the total for the week.','laps','6']
  ].map(([key,context,name,n]) => revise(key,context,[
    ['The user enters ' + n + '. What will the print statement output?'],
    ['Explain why the program gives this output.'],
    ['Rewrite the first line in Python so that the program calculates the correct total for any whole number entered.']
  ],[
    'The print statement outputs ' + n + n + '.',
    'input() returns a string, so + joins the text instead of adding numbers.',
    'Converts the input to an integer on the first line, e.g. ' + name + ' = int(input("How many? ")). Accept an equivalent conversion that prints the correct whole number.'
  ])),
  [
    ['tokens','A game records how many tokens a player has before adding a bonus.','tokens','start',8,3],
    ['tickets','A cinema records how many tickets it has sold before a group buys more tickets.','tickets','original',6,7]
  ].map(([key,context,name,copy,a,b]) => revise(key,context,[
    ['What will be output from running this code? Give both values in the order they appear.',2],
    ['Explain why changing ' + name + ' does not change ' + copy + '.']
  ],[
    'The first output is ' + (a+b) + '.',
    'The second output is ' + a + '.',
    copy + ' was assigned the value of ' + name + ' before the increase. Only ' + name + ' is updated.'
  ]))
];

// Select the new wording only when a question is first opened. A pupil
// already looking at a question and its reviewer must see the same version.
export function firstOpening(id) {
  return id.endsWith('1') && bank.has(id.slice(0,-1)+'2') ? id.slice(0,-1)+'2' : id;
}

export function newPaper() {
  const plan = papers.map(set => set[Math.floor(Math.random() * set.length)]);
  for (let i = plan.length-1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i+1));
    [plan[i], plan[j]] = [plan[j], plan[i]];
  }
  return plan;
}

export function prompt(id) {
  const { context, code, question, points } = bank.get(id);
  return { context, code, question, marks:points.length };
}

export function rubric(id) {
  return bank.get(id).points.slice();
}

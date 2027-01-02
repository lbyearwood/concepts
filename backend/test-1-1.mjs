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
const bank = new Map(sets.flat().map(q => [q.id, q]));

export function newPaper() {
  const plan = sets.map(set => set[Math.floor(Math.random() * set.length)].id);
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

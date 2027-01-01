// One independent question bank for 1.1. Each set has a common pool of plausible targets.
export const TOPIC = '1.1';
export const SPARES = 2;
export const PASSES = 3;
const types = ['Integer', 'Real', 'Boolean', 'Character', 'String'];
const terms = ['Variable', 'Constant', 'Identifier', 'Assignment', 'Casting'];
const casts = ['int()', 'float()', 'str()', 'input()', 'print()'];

function pool(choices, rows) {
  return rows.map(([id, prompt, answer, why, options = choices]) => ({ id, prompt, answer, why, options }));
}

export const sets = [
  pool(terms, [
    ['lives', 'A game stores the number of lives left. What should it use if that number can change?', 'Variable', 'A variable can hold a new value each time a player loses a life.'],
    ['seats', 'A cinema has 120 seats. The capacity must stay fixed while the program runs. What should store it?', 'Constant', 'A constant keeps the capacity fixed. The number of seats still available can change.'],
    ['score', 'A player earns points during a match. What should store the current score?', 'Variable', 'The score changes during play, so the program needs to update it.'],
    ['rate', 'A café charges the same price for every extra topping. What should store this fixed price?', 'Constant', 'The number of toppings can change, but the price per topping stays the same.'],
    ['name', 'What is the programming term for the name given to a variable?', 'Identifier', 'An identifier is the name used to refer to a stored value in the program.'],
    ['store', 'Which term means storing a value in a variable?', 'Assignment', 'For example, total = 5 assigns the value 5 to total.']
  ]),
  pool(null, [
    ['tickets', 'In `tickets = 12`, which part is the identifier?', 'tickets', 'The name is tickets. The value stored under that name is 12.', ['tickets', '12', '=', 'Integer', 'tickets = 12']],
    ['update', 'A program runs `score = 7` then `score = 3`. What is stored in score now?', '3', 'The second assignment replaces 7 with 3. It does not add the two numbers.', ['3', '7', '10', '4', '73']],
    ['increase', 'After `points = 6` and `points = points + 2`, what is stored in points?', '8', 'Python works out 6 + 2 first, then stores 8 in points.', ['8', '6', '2', '62', '4']],
    ['legal', 'Which of these is a valid Python variable name?', 'team_score', 'An underscore is allowed. A name cannot start with a digit, contain spaces or use a Python keyword.', ['team_score', '2teams', 'team score', 'team-score', 'class']],
    ['set', 'Which Python statement stores the number 8 in a variable called age?', 'age = 8', 'A single equals sign assigns the value on the right to the variable on the left.', ['age = 8', '8 = age', 'age == 8', 'age = "8"', 'age + 8']],
    ['copy', 'A program runs `a = 4`, `b = a`, then `a = 9`. What is the value of b?', '4', 'The value 4 was copied into b. Changing a later leaves b unchanged.', ['4', '9', '13', '5', '0']]
  ]),
  pool(types, [
    ['temp', 'Which data type is best for a temperature of −2.5 °C?', 'Real', 'Real numbers can have a fractional part. An integer cannot store the half degree.'],
    ['pupils', 'Which data type is best for the number of pupils present in a class?', 'Integer', 'A count of pupils is always a whole number.'],
    ['race', 'A stopwatch records 12.37 seconds. Which data type should store the time for calculations?', 'Real', 'The hundredths of a second matter. A real number keeps the fractional part.'],
    ['negative', 'Which data type does Python give the value `-15`?', 'Integer', 'Python stores -15 as an integer. Integers include negative whole numbers, zero and positive whole numbers.'],
    ['books', 'A library counts the books on a shelf. Which data type best suits the count?', 'Integer', 'The count can be zero or another whole number. There are no fractions of a book in this count.'],
    ['distance', 'A race is 4.75 km long. Which data type can store this as a number without losing the .75?', 'Real', 'A real number can store a fractional distance. In Python this type is called float.']
  ]),
  pool(types, [
    ['code', 'Which data type keeps the first zero in the locker code `"042"`?', 'String', 'A code is text. Converting it to the integer 42 would lose its first zero.'],
    ['rain', 'A weather station stores whether it is raining as True or False. Which data type is this?', 'Boolean', 'A Boolean has just two possible values, True and False.'],
    ['initial', 'In GCSE pseudocode, which type is designed to store exactly one letter, such as a middle initial?', 'Character', 'A character holds a single symbol. Python uses a string of length one for the same job.'],
    ['quoted', 'In Python, what data type is stored by `ready = "False"`?', 'String', 'The quotation marks make False text. Without them, False would be a Boolean.'],
    ['login', 'Which data type best stores whether a player has unlocked a level?', 'Boolean', 'There are only two states. True means unlocked and False means locked.'],
    ['postcode', 'Which type should store the postcode `"SW1A 1AA"`?', 'String', 'A string stores a sequence of characters, including letters, digits and spaces.']
  ]),
  pool(casts, [
    ['goals', 'Which Python function turns the text `"12"` into the integer 12?', 'int()', 'int("12") gives a whole number that can be used in calculations.'],
    ['weight', 'Which Python function turns `"3.5"` into a number that keeps the decimal part?', 'float()', 'float("3.5") gives 3.5. The text contains a decimal point, so int("3.5") would fail.'],
    ['message', 'Which Python function converts the number 8 into text so it can be joined to `"Score: "`?', 'str()', 'str(8) gives "8". Both parts are now strings and can be joined with +.'],
    ['input', 'A player types 17. What type does Python store after `age = input()`?', 'String', 'input() returns text even when every character typed is a digit. Use int(age) to get an integer.', types],
    ['total', 'What does Python display for `print(int("6") + 2)`?', '8', 'The cast converts "6" to the number 6 before Python adds 2.', ['8', '62', '6', '2', 'An error']],
    ['join', 'What does Python display for `print("4" + str(2))`?', '42', 'str(2) gives the text "2". Joining the strings "4" and "2" produces 42.', ['42', '6', '4', '2', 'An error']]
  ])
];

const perSet = 2;
export const LENGTH = sets.length * perSet;
const index = new Map(sets.flatMap((pool, group) => pool.map(item => [item.id, { item, group }])));

function shuffled(values, random) {
  const order = values.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function drawRound(random = Math.random) {
  const picked = sets.flatMap(pool => shuffled(pool, random).slice(0, perSet));
  return shuffled(picked, random).map(item => ({ ...item, options: shuffled(item.options, random) }));
}

// A null shot missed the flock. An empty list means the last pass got away.
// Validate and grade the entire round again in the Worker using the canonical bank.
export function gradeRound(answers) {
  if (!Array.isArray(answers) || answers.length !== LENGTH) return null;
  const seen = new Set(), counts = sets.map(() => 0);
  let score = 0, spare = SPARES;
  for (const row of answers) {
    const entry = index.get(row?.id);
    if (!entry || seen.has(row.id) || !Array.isArray(row.shots) || row.shots.length > 1 + spare) return null;
    if (++counts[entry.group] > perSet) return null;
    seen.add(row.id);
    spare -= Math.max(0, row.shots.length - 1);
    const hit = new Set();
    for (const choice of row.shots) {
      if (hit.has(entry.item.answer)) return null;
      if (choice === null) continue;
      if (!entry.item.options.includes(choice) || hit.has(choice)) return null;
      hit.add(choice);
      if (choice === entry.item.answer) score++;
    }
  }
  return { score, total: LENGTH };
}

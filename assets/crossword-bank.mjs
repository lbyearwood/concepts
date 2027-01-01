// Topic 1.1 has its own crossword clues and connected grids.
// Each entry is [answer, starting row, starting column], counting from zero.
export const clues = {
  VARIABLE: 'A named place to store a value that can change, such as a game score.',
  CONSTANT: 'A named value that stays fixed while a program runs.',
  REAL: 'A number type for measurements such as 3.75 metres.',
  STRING: 'The data type of "007" when all three digits must be kept as text.',
  CHARACTER: 'In GCSE pseudocode, the type for a single letter or symbol.',
  BOOLEAN: 'A data type with only two possible values, True and False.',
  INTEGER: 'The data type for a whole number such as −7 or 42.',
  IDENTIFIER: 'The name given to a variable, such as highScore.',
  ASSIGNMENT: 'The action of storing a value in a variable, as in lives = 3.',
  CASTING: 'Changing a value from one data type to another, such as "5" to 5.'
};

export const grids = [
  {
    across: [['VARIABLE',0,2], ['REAL',3,4], ['STRING',6,3], ['ASSIGNMENT',8,0]],
    down:   [['INTEGER',0,5], ['BOOLEAN',0,7], ['CONSTANT',3,0], ['CASTING',4,3]]
  },
  {
    across: [['VARIABLE',0,0], ['REAL',3,2], ['STRING',6,1], ['IDENTIFIER',8,1]],
    down:   [['INTEGER',0,3], ['BOOLEAN',0,5], ['CHARACTER',1,9], ['CASTING',4,1]]
  },
  {
    across: [['CONSTANT',0,3], ['CASTING',3,4], ['INTEGER',5,0], ['BOOLEAN',7,0]],
    down:   [['ASSIGNMENT',0,8], ['VARIABLE',2,0], ['STRING',3,6], ['REAL',4,3]]
  },
  {
    across: [['BOOLEAN',1,0], ['STRING',3,2], ['INTEGER',7,0], ['CHARACTER',9,2]],
    down:   [['CONSTANT',0,2], ['VARIABLE',0,5], ['CASTING',3,0], ['REAL',7,6]]
  }
];

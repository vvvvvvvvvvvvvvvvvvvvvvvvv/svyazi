import test from 'node:test';
import assert from 'node:assert/strict';
import '../logic.js';
import '../puzzles.js';

const L = globalThis.SvyaziLogic;
const PUZZLES = globalThis.SVYAZI_PUZZLES;

test('банк пазлов проходит валидацию', () => {
  assert.deepEqual(L.validatePuzzles(PUZZLES), []);
  assert.ok(PUZZLES.length >= 14, 'нужно минимум 14 пазлов');
});

test('валидатор ловит повтор слова внутри пазла', () => {
  const bad = {
    id: 99,
    groups: [
      { title: 'A', words: ['один', 'два', 'три', 'четыре'] },
      { title: 'B', words: ['один', 'пять', 'шесть', 'семь'] },
      { title: 'C', words: ['a', 'b', 'c', 'd'] },
      { title: 'D', words: ['e', 'f', 'g', 'h'] }
    ]
  };
  const errors = L.validatePuzzle(bad);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /повторяется/);
});

test('валидатор ловит неверное число групп и слов', () => {
  assert.ok(L.validatePuzzle({ id: 1, groups: [] }).some((e) => /ровно 4 группы/.test(e)));
  const bad = {
    id: 2,
    groups: [
      { title: 'A', words: ['один', 'два', 'три'] },
      { title: '', words: ['a', 'b', 'c', 'd'] },
      { title: 'C', words: ['e', 'f', 'g', 'h'] },
      { title: 'D', words: ['i', 'j', 'k', 'l'] }
    ]
  };
  const errors = L.validatePuzzle(bad);
  assert.ok(errors.some((e) => /должно быть 4 слова/.test(e)));
  assert.ok(errors.some((e) => /без названия/.test(e)));
  assert.ok(L.validatePuzzles([]).length > 0);
});

test('поле пазла: 16 слов, без потерь и повторов, порядок детерминирован', () => {
  for (const puzzle of PUZZLES) {
    const a = L.shuffleGrid(puzzle);
    const b = L.shuffleGrid(puzzle);
    assert.deepEqual(a, b, `пазл #${puzzle.id}: порядок должен быть стабильным`);
    assert.equal(a.length, 16);
    const expected = puzzle.groups.flatMap((g) => g.words).sort();
    assert.deepEqual(a.slice().sort(), expected);
    assert.equal(new Set(a.map(L.normalizeWord)).size, 16);
  }
});

test('порядок поля не совпадает с порядком групп', () => {
  const puzzle = PUZZLES[0];
  const grid = L.shuffleGrid(puzzle);
  const grouped = puzzle.groups.flatMap((g) => g.words);
  assert.notDeepEqual(grid, grouped);
});

test('checkSelection: верная группа, ошибка и «почти»', () => {
  const p = PUZZLES[0];
  const [g0, g1, g2] = p.groups.map((g) => g.words);

  assert.deepEqual(L.checkSelection(p, g0, []), { type: 'correct', group: 0 });
  assert.deepEqual(L.checkSelection(p, g2.slice().reverse(), [0, 1]), { type: 'correct', group: 2 });

  assert.deepEqual(L.checkSelection(p, [g0[0], g0[1], g0[2], g1[0]], []), { type: 'almost' });
  assert.deepEqual(L.checkSelection(p, [g0[0], g1[0], g2[0], p.groups[3].words[0]], []), { type: 'wrong' });
});

test('checkSelection: слова из уже открытой группы не дают «почти»', () => {
  const p = PUZZLES[0];
  const g0 = p.groups[0].words;
  const g1 = p.groups[1].words;
  assert.deepEqual(L.checkSelection(p, [g0[0], g0[1], g0[2], g1[0]], [0]), { type: 'wrong' });
  assert.deepEqual(L.checkSelection(p, [g0[0], g0[1], g1[0], g1[1]], [0]), { type: 'wrong' });
});

test('checkSelection: е и ё не различаются', () => {
  const p = PUZZLES.find((x) => x.id === 5);
  assert.deepEqual(L.checkSelection(p, ['красный', 'оранжевый', 'желтый', 'зеленый'], []), { type: 'correct', group: 0 });
});

test('dayNumber и puzzleIndexForDay', () => {
  assert.equal(L.dayNumber(new Date(1970, 0, 1)), 0);
  assert.equal(L.dayNumber(new Date(1970, 0, 2)), 1);
  assert.equal(L.dayNumber(new Date(2026, 2, 30)) - L.dayNumber(new Date(2026, 2, 29)), 1);
  assert.equal(L.dayNumber(new Date(2026, 11, 31)) - L.dayNumber(new Date(2026, 0, 1)), 364);

  assert.equal(L.puzzleIndexForDay(0, 16), 0);
  assert.equal(L.puzzleIndexForDay(15, 16), 15);
  assert.equal(L.puzzleIndexForDay(16, 16), 0);
  assert.equal(L.puzzleIndexForDay(17, 16), 1);
  assert.equal(L.puzzleIndexForDay(-1, 16), 15);
  assert.equal(L.puzzleIndexForDay(5, 0), 0);
});

test('formatShare: сетка эмодзи без спойлеров', () => {
  const text = L.formatShare({
    puzzleNumber: 7,
    attempts: [
      { type: 'wrong' },
      { type: 'correct', group: 1 },
      { type: 'correct', group: 0 },
      { type: 'correct', group: 3 },
      { type: 'correct', group: 2 }
    ],
    mistakes: 1,
    won: true
  });
  assert.equal(
    text,
    ['Связи #7', '🟥🟥🟥🟥', '🟩🟩🟩🟩', '🟨🟨🟨🟨', '🟪🟪🟪🟪', '🟦🟦🟦🟦', 'Ошибок: 1/4'].join('\n')
  );
  assert.doesNotMatch(text, /зима|весна|лето|осень/i);

  const perfect = L.formatShare({ puzzleNumber: 1, attempts: [], mistakes: 0, won: true });
  assert.match(perfect, /Без ошибок/);

  const lost = L.formatShare({ puzzleNumber: 1, attempts: [{ type: 'wrong' }], mistakes: 4, won: false });
  assert.match(lost, /Не угадал/);
});

test('nextStreak: рост, пропуск и рекорд', () => {
  assert.deepEqual(L.nextStreak(undefined, 100), { current: 1, best: 1, lastWinDay: 100 });
  assert.deepEqual(L.nextStreak({ current: 1, best: 1, lastWinDay: 100 }, 100), { current: 1, best: 1, lastWinDay: 100 });
  assert.deepEqual(L.nextStreak({ current: 1, best: 1, lastWinDay: 100 }, 101), { current: 2, best: 2, lastWinDay: 101 });
  assert.deepEqual(L.nextStreak({ current: 4, best: 4, lastWinDay: 100 }, 103), { current: 1, best: 4, lastWinDay: 103 });
  assert.deepEqual(L.nextStreak({ current: 0, best: 6, lastWinDay: null }, 7), { current: 1, best: 6, lastWinDay: 7 });
});

test('цвета групп и эмодзи', () => {
  assert.deepEqual(L.GROUP_COLORS, ['yellow', 'green', 'blue', 'purple']);
  assert.equal(L.groupEmoji(0), '🟨');
  assert.equal(L.groupEmoji(1), '🟩');
  assert.equal(L.groupEmoji(2), '🟦');
  assert.equal(L.groupEmoji(3), '🟪');
  assert.equal(L.groupEmoji(99), '🟥');
  assert.equal(L.MAX_MISTAKES, 4);
});

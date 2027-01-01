/*
 * Связи — чистая логика игры.
 * Обычный <script> без модулей: работает и по file://, и в Node (через import).
 * Всё состояние наружу не хранит, поэтому легко тестируется.
 */
(function (root) {
  'use strict';

  var MAX_MISTAKES = 4;
  var DAY_MS = 86400000;
  var GROUP_COLORS = ['yellow', 'green', 'blue', 'purple'];
  var GROUP_EMOJI = { yellow: '🟨', green: '🟩', blue: '🟦', purple: '🟪' };
  var WRONG_EMOJI = '🟥';

  /** Приводит слово к виду для сравнения: регистр, пробелы, ё → е. */
  function normalizeWord(value) {
    return String(value == null ? '' : value).trim().toLowerCase().replace(/ё/g, 'е');
  }

  /** Возвращает список ошибок в одном пазле (пустой массив — всё хорошо). */
  function validatePuzzle(puzzle) {
    var errors = [];
    if (!puzzle || typeof puzzle !== 'object') return ['пазл не является объектом'];

    var label = '#' + puzzle.id;
    if (!Number.isInteger(puzzle.id)) errors.push(label + ': id должен быть целым числом');
    if (!Array.isArray(puzzle.groups) || puzzle.groups.length !== 4) {
      errors.push(label + ': нужно ровно 4 группы');
      return errors;
    }

    var seen = new Map();
    puzzle.groups.forEach(function (group, gi) {
      var title = group && typeof group.title === 'string' ? group.title.trim() : '';
      if (!title) errors.push(label + ': группа ' + (gi + 1) + ' без названия');
      if (!group || !Array.isArray(group.words) || group.words.length !== 4) {
        errors.push(label + ': в группе «' + title + '» должно быть 4 слова');
        return;
      }
      group.words.forEach(function (word) {
        if (typeof word !== 'string' || !word.trim()) {
          errors.push(label + ': пустое слово в группе «' + title + '»');
          return;
        }
        var key = normalizeWord(word);
        if (seen.has(key)) {
          errors.push(label + ': слово «' + word + '» повторяется (группы ' + (seen.get(key) + 1) + ' и ' + (gi + 1) + ')');
        } else {
          seen.set(key, gi);
        }
      });
    });
    return errors;
  }

  /** Проверяет весь список пазлов: структуру, слова, уникальность id. */
  function validatePuzzles(puzzles) {
    if (!Array.isArray(puzzles) || puzzles.length === 0) return ['список пазлов пуст'];
    var errors = [];
    var ids = new Set();
    puzzles.forEach(function (puzzle) {
      errors = errors.concat(validatePuzzle(puzzle));
      if (puzzle && ids.has(puzzle.id)) errors.push('#' + puzzle.id + ': id повторяется');
      if (puzzle) ids.add(puzzle.id);
    });
    return errors;
  }

  function sameWordSet(a, b) {
    if (a.length !== b.length) return false;
    var set = new Set(a);
    if (set.size !== b.length) return false;
    return b.every(function (word) { return set.has(word); });
  }

  /**
   * Проверяет выбор игрока.
   * solvedGroups — индексы уже открытых групп (их слова в выборе не участвуют).
   * Возвращает { type: 'correct', group } | { type: 'almost' } | { type: 'wrong' }.
   */
  function checkSelection(puzzle, selectedWords, solvedGroups) {
    var solved = new Set(solvedGroups || []);
    var chosen = selectedWords.map(normalizeWord);

    for (var gi = 0; gi < puzzle.groups.length; gi++) {
      if (solved.has(gi)) continue;
      var groupWords = puzzle.groups[gi].words.map(normalizeWord);
      if (sameWordSet(groupWords, chosen)) return { type: 'correct', group: gi };
    }

    for (var gj = 0; gj < puzzle.groups.length; gj++) {
      if (solved.has(gj)) continue;
      var words = new Set(puzzle.groups[gj].words.map(normalizeWord));
      var hits = chosen.filter(function (word) { return words.has(word); }).length;
      if (hits === 3) return { type: 'almost' };
    }

    return { type: 'wrong' };
  }

  /** Быстрый детерминированный ГПСЧ (mulberry32). */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Перемешивание Фишера — Йетса; исходный массив не меняется. */
  function shuffle(items, rng) {
    var out = items.slice();
    var random = rng || Math.random;
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  /** Начальный порядок 16 слов на поле — одинаковый для одного и того же пазла. */
  function shuffleGrid(puzzle) {
    var words = [];
    puzzle.groups.forEach(function (group) {
      group.words.forEach(function (word) { words.push(word); });
    });
    return shuffle(words, mulberry32((puzzle.id + 1) * 9973 + 17));
  }

  /** Номер дня (полдень не нужен): количество суток с 1970-01-01 по локальной дате. */
  function dayNumber(date) {
    var d = date || new Date();
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  }

  /** Индекс пазла дня: циклический перебор, корректно работает и для отрицательных чисел. */
  function puzzleIndexForDay(day, total) {
    if (!total || total < 1) return 0;
    return ((Math.floor(day) % total) + total) % total;
  }

  /** Эмодзи группы по её индексу (порядок групп = жёлтая, зелёная, синяя, фиолетовая). */
  function groupEmoji(groupIndex) {
    return GROUP_EMOJI[GROUP_COLORS[groupIndex]] || WRONG_EMOJI;
  }

  function groupColor(groupIndex) {
    return GROUP_COLORS[groupIndex] || 'yellow';
  }

  /**
   * Текст для шаринга без спойлеров.
   * attempts — хронология попыток: { type: 'correct', group } или { type: 'wrong' }.
   */
  function formatShare(options) {
    var attempts = options.attempts || [];
    var lines = ['Связи #' + options.puzzleNumber];
    attempts.forEach(function (attempt) {
      lines.push(attempt.type === 'correct' ? groupEmoji(attempt.group).repeat(4) : WRONG_EMOJI.repeat(4));
    });
    if (options.won) {
      lines.push(options.mistakes === 0 ? 'Без ошибок 🔥' : 'Ошибок: ' + options.mistakes + '/' + MAX_MISTAKES);
    } else {
      lines.push('Не угадал(а) 😔');
    }
    return lines.join('\n');
  }

  /**
   * Стрик побед. Считается только для пазла дня.
   * state: { current, best, lastWinDay }; day — номер дня победы.
   */
  function nextStreak(state, day) {
    var s = state && typeof state === 'object' ? state : {};
    var current = Number.isInteger(s.current) ? s.current : 0;
    var best = Number.isInteger(s.best) ? s.best : 0;
    var last = Number.isInteger(s.lastWinDay) ? s.lastWinDay : null;

    var next;
    if (last === day) next = current > 0 ? current : 1;
    else if (last === day - 1) next = current + 1;
    else next = 1;

    return { current: next, best: Math.max(best, next), lastWinDay: day };
  }

  root.SvyaziLogic = {
    MAX_MISTAKES: MAX_MISTAKES,
    GROUP_COLORS: GROUP_COLORS,
    normalizeWord: normalizeWord,
    validatePuzzle: validatePuzzle,
    validatePuzzles: validatePuzzles,
    checkSelection: checkSelection,
    mulberry32: mulberry32,
    shuffle: shuffle,
    shuffleGrid: shuffleGrid,
    dayNumber: dayNumber,
    puzzleIndexForDay: puzzleIndexForDay,
    groupColor: groupColor,
    groupEmoji: groupEmoji,
    formatShare: formatShare,
    nextStreak: nextStreak
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

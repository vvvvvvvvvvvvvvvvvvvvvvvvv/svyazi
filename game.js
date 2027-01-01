/*
 * Связи — интерфейс и состояние игры.
 * Зависит от logic.js (SvyaziLogic) и puzzles.js (SVYAZI_PUZZLES).
 */
(function () {
  'use strict';

  var L = globalThis.SvyaziLogic;
  var PUZZLES = globalThis.SVYAZI_PUZZLES || [];
  var STORAGE_KEY = 'svyazi:v1';
  var MODAL_IDS = ['modal-rules', 'modal-archive', 'modal-result'];

  var dataErrors = L.validatePuzzles(PUZZLES);
  if (dataErrors.length) console.error('Связи: ошибки в банке пазлов:\n' + dataErrors.join('\n'));

  function $(id) { return document.getElementById(id); }

  var store, mode, puzzle, state, currentDay;
  var messageTimer = null;
  var toastTimer = null;

  /* ================= Хранилище ================= */

  function emptyStore() {
    return {
      v: 1,
      rulesSeen: false,
      daily: { day: null, state: null },
      archive: {},
      stats: { played: 0, won: 0, streak: { current: 0, best: 0, lastWinDay: null } }
    };
  }

  function loadStore() {
    var empty = emptyStore();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return empty;
      var data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || data.v !== 1) return empty;
      var stats = data.stats && typeof data.stats === 'object' ? data.stats : {};
      var streak = stats.streak && typeof stats.streak === 'object' ? stats.streak : {};
      return {
        v: 1,
        rulesSeen: !!data.rulesSeen,
        daily: data.daily && typeof data.daily === 'object' ? data.daily : empty.daily,
        archive: data.archive && typeof data.archive === 'object' ? data.archive : {},
        stats: {
          played: Number.isFinite(stats.played) ? stats.played : 0,
          won: Number.isFinite(stats.won) ? stats.won : 0,
          streak: {
            current: Number.isInteger(streak.current) ? streak.current : 0,
            best: Number.isInteger(streak.best) ? streak.best : 0,
            lastWinDay: Number.isInteger(streak.lastWinDay) ? streak.lastWinDay : null
          }
        }
      };
    } catch (err) {
      return empty;
    }
  }

  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (err) { /* приватный режим и т.п. */ }
  }

  /* ================= Состояние пазла ================= */

  function todayDay() { return L.dayNumber(new Date()); }

  function dailyPuzzleFor(day) {
    return PUZZLES[L.puzzleIndexForDay(day, PUZZLES.length)];
  }

  function createState(p) {
    return { order: L.shuffleGrid(p), selected: [], solved: [], attempts: [], mistakes: 0, status: 'playing' };
  }

  function isValidState(s, p) {
    if (!s || typeof s !== 'object') return false;
    if (!Array.isArray(s.order) || s.order.length !== 16) return false;
    if (!Array.isArray(s.selected) || !Array.isArray(s.solved) || !Array.isArray(s.attempts)) return false;
    if (!Number.isInteger(s.mistakes) || s.mistakes < 0 || s.mistakes > L.MAX_MISTAKES) return false;
    if (s.status !== 'playing' && s.status !== 'won' && s.status !== 'lost') return false;

    var expected = [];
    p.groups.forEach(function (g) { g.words.forEach(function (w) { expected.push(L.normalizeWord(w)); }); });
    var actual = s.order.map(L.normalizeWord);
    if (expected.slice().sort().join('|') !== actual.slice().sort().join('|')) return false;

    for (var i = 0; i < s.solved.length; i++) {
      if (!Number.isInteger(s.solved[i]) || s.solved[i] < 0 || s.solved[i] > 3) return false;
    }
    if (new Set(s.solved).size !== s.solved.length) return false;
    if (s.status === 'won' && s.solved.length !== 4) return false;
    if (s.status === 'playing' && s.solved.length >= 4) return false;
    return true;
  }

  function startDaily() {
    mode = 'daily';
    currentDay = todayDay();
    puzzle = dailyPuzzleFor(currentDay);

    if (store.daily.day === currentDay && isValidState(store.daily.state, puzzle)) {
      state = store.daily.state;
    } else {
      state = createState(puzzle);
      store.daily = { day: currentDay, state: state };
      saveStore();
    }
    clearMessage();
    closeAllModals();
    renderAll();
  }

  function startArchive(id) {
    var p = null;
    for (var i = 0; i < PUZZLES.length; i++) if (PUZZLES[i].id === id) { p = PUZZLES[i]; break; }
    if (!p) return;

    mode = 'archive';
    puzzle = p;
    if (isValidState(store.archive[id], p)) {
      state = store.archive[id];
    } else {
      state = createState(p);
      store.archive[id] = state;
      saveStore();
    }
    clearMessage();
    closeAllModals();
    renderAll();
  }

  /* ================= Отрисовка ================= */

  function solvedIndices() {
    var list = state.solved.slice();
    if (state.status === 'lost') {
      for (var gi = 0; gi < puzzle.groups.length; gi++) {
        if (list.indexOf(gi) === -1) list.push(gi);
      }
    }
    return list;
  }

  function solvedWordKeys() {
    var keys = new Set();
    solvedIndices().forEach(function (gi) {
      puzzle.groups[gi].words.forEach(function (w) { keys.add(L.normalizeWord(w)); });
    });
    return keys;
  }

  function renderHeader() {
    $('puzzle-label').textContent = (mode === 'archive' ? 'Архив' : 'Пазл дня') + ' · #' + puzzle.id;
    $('streak-value').textContent = store.stats.streak.current;
  }

  function renderLives() {
    var lives = $('lives');
    lives.innerHTML = '';
    for (var i = 0; i < L.MAX_MISTAKES; i++) {
      var dot = document.createElement('span');
      dot.className = 'life' + (i < state.mistakes ? ' lost' : '');
      lives.appendChild(dot);
    }
    var left = Math.max(0, L.MAX_MISTAKES - state.mistakes);
    lives.setAttribute('aria-label', 'Осталось попыток: ' + left + ' из ' + L.MAX_MISTAKES);
  }

  function makeSolvedRow(gi) {
    var group = puzzle.groups[gi];
    var row = document.createElement('div');
    row.className = 'solved-row c-' + L.groupColor(gi);

    var title = document.createElement('div');
    title.className = 'solved-title';
    title.textContent = group.title;

    var words = document.createElement('div');
    words.className = 'solved-words';
    words.textContent = group.words.join(' · ');

    row.appendChild(title);
    row.appendChild(words);
    return row;
  }

  function renderSolved() {
    var box = $('solved');
    box.innerHTML = '';
    solvedIndices().forEach(function (gi) { box.appendChild(makeSolvedRow(gi)); });
  }

  function renderGrid() {
    var grid = $('grid');
    grid.innerHTML = '';
    var hidden = solvedWordKeys();
    var selected = new Set(state.selected.map(L.normalizeWord));

    state.order.forEach(function (word) {
      var key = L.normalizeWord(word);
      if (hidden.has(key)) return;

      var tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'tile' + (selected.has(key) ? ' selected' : '');
      tile.textContent = word;
      tile.dataset.word = word;
      tile.setAttribute('aria-pressed', selected.has(key) ? 'true' : 'false');
      grid.appendChild(tile);
    });
  }

  function renderControls() {
    var playing = state.status === 'playing';
    $('btn-submit').disabled = !playing || state.selected.length !== 4;
    $('btn-shuffle').disabled = !playing;
    $('btn-clear').disabled = !playing || state.selected.length === 0;
  }

  function renderAll() {
    renderHeader();
    renderLives();
    renderSolved();
    renderGrid();
    renderControls();
  }

  /* ================= Сообщения и тосты ================= */

  function showMessage(text, ms) {
    clearTimeout(messageTimer);
    $('message').textContent = text;
    if (ms) {
      messageTimer = setTimeout(function () { $('message').textContent = ''; }, ms);
    }
  }

  function clearMessage() {
    clearTimeout(messageTimer);
    $('message').textContent = '';
  }

  function toast(text) {
    var el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ================= Действия игрока ================= */

  function toggleWord(word) {
    if (state.status !== 'playing') return;
    var key = L.normalizeWord(word);
    var index = -1;
    for (var i = 0; i < state.selected.length; i++) {
      if (L.normalizeWord(state.selected[i]) === key) { index = i; break; }
    }

    if (index >= 0) {
      state.selected.splice(index, 1);
    } else if (state.selected.length >= 4) {
      showMessage('Уже выбрано 4 слова', 1200);
      return;
    } else {
      state.selected.push(word);
    }

    clearMessage();
    saveStore();
    renderGrid();
    renderControls();
  }

  function clearSelection() {
    if (state.status !== 'playing') return;
    state.selected = [];
    clearMessage();
    saveStore();
    renderGrid();
    renderControls();
  }

  function reshuffle() {
    if (state.status !== 'playing') return;
    var hidden = solvedWordKeys();
    var slots = [];
    state.order.forEach(function (word, index) {
      if (!hidden.has(L.normalizeWord(word))) slots.push(index);
    });
    var words = slots.map(function (index) { return state.order[index]; });
    var mixed = L.shuffle(words);
    slots.forEach(function (slot, k) { state.order[slot] = mixed[k]; });
    clearMessage();
    saveStore();
    renderGrid();
  }

  function submit() {
    if (state.status !== 'playing' || state.selected.length !== 4) return;
    var result = L.checkSelection(puzzle, state.selected, state.solved);
    if (result.type === 'correct') handleCorrect(result.group);
    else handleWrong(result.type === 'almost');
  }

  function handleCorrect(groupIndex) {
    clearMessage();
    state.solved.push(groupIndex);
    state.attempts.push({ type: 'correct', group: groupIndex });
    state.selected = [];

    if (state.solved.length === 3) {
      for (var gi = 0; gi < puzzle.groups.length; gi++) {
        if (state.solved.indexOf(gi) === -1) {
          state.solved.push(gi);
          state.attempts.push({ type: 'correct', group: gi });
          break;
        }
      }
    }

    if (state.solved.length === 4) state.status = 'won';

    if (state.status === 'won') finalize();
    else { saveStore(); renderAll(); }
  }

  function handleWrong(almost) {
    state.mistakes += 1;
    state.attempts.push({ type: 'wrong' });
    state.selected = [];
    if (state.mistakes >= L.MAX_MISTAKES) state.status = 'lost';
    saveStore();

    showMessage(almost ? 'Почти!' : 'Мимо');
    renderLives();
    renderControls();

    var grid = $('grid');
    var tiles = grid.querySelectorAll('.tile.selected');
    for (var i = 0; i < tiles.length; i++) {
      tiles[i].classList.add('wrong');
      tiles[i].classList.remove('selected');
    }
    grid.classList.add('shake');

    setTimeout(function () {
      grid.classList.remove('shake');
      if (state.status === 'lost') finalize();
      else renderAll();
    }, 380);
  }

  /* ================= Финал и шаринг ================= */

  function finalize() {
    var won = state.status === 'won';

    if (mode === 'daily' && !state.counted) {
      state.counted = true;
      var stats = store.stats;
      stats.played += 1;
      if (won) {
        stats.won += 1;
        stats.streak = L.nextStreak(stats.streak, currentDay);
      }
    }

    saveStore();
    renderAll();
    openResultModal();
  }

  function shareText() {
    return L.formatShare({
      puzzleNumber: puzzle.id,
      attempts: state.attempts,
      mistakes: state.mistakes,
      won: state.status === 'won'
    });
  }

  function resultSummary() {
    var won = state.status === 'won';
    var parts = [];
    if (won) {
      parts.push(state.mistakes === 0
        ? 'Идеально: ни одной ошибки!'
        : 'Ошибок: ' + state.mistakes + ' из ' + L.MAX_MISTAKES + '.');
      if (mode === 'daily') parts.push('Серия побед: ' + store.stats.streak.current + ' 🔥');
    } else {
      parts.push('Попытки закончились — правильные группы открыты на поле.');
    }
    return parts.join(' ');
  }

  function openResultModal() {
    var won = state.status === 'won';
    $('result-emoji').textContent = won ? (state.mistakes === 0 ? '🏆' : '🎉') : '😔';
    $('result-title').textContent = won ? 'Победа!' : 'Не вышло';
    $('result-text').textContent = resultSummary();
    $('share-preview').textContent = shareText();
    openModal('modal-result');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      document.body.removeChild(area);
      if (ok) resolve(); else reject(new Error('copy failed'));
    });
  }

  function copyWithToast(text) {
    copyText(text).then(
      function () { toast('Результат скопирован'); },
      function () { toast('Не удалось скопировать'); }
    );
  }

  function shareResult() {
    var text = shareText();
    if (navigator.share) {
      navigator.share({ text: text }).catch(function (err) {
        if (!err || err.name !== 'AbortError') copyWithToast(text);
      });
    } else {
      copyWithToast(text);
    }
  }

  /* ================= Модалки и архив ================= */

  function openModal(id) { $(id).hidden = false; }
  function closeModal(id) { $(id).hidden = true; }

  function closeAllModals() {
    MODAL_IDS.forEach(function (id) { closeModal(id); });
  }

  function stateForArchiveItem(p, today, todayPuzzle) {
    if (todayPuzzle && p.id === todayPuzzle.id && store.daily.day === today && store.daily.state) {
      return store.daily.state;
    }
    return store.archive[p.id] || null;
  }

  function renderArchive() {
    var list = $('archive-list');
    list.innerHTML = '';
    var today = todayDay();
    var todayPuzzle = dailyPuzzleFor(today);

    PUZZLES.forEach(function (p) {
      var saved = stateForArchiveItem(p, today, todayPuzzle);
      var extra = '';
      var label = '—';
      if (saved) {
        if (saved.status === 'won') { extra = ' done'; label = 'решён'; }
        else if (saved.status === 'lost') { extra = ' failed'; label = 'провал'; }
        else { label = 'в игре'; }
      }
      if (todayPuzzle && p.id === todayPuzzle.id) extra += ' today';

      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'archive-item' + extra;

      var num = document.createElement('span');
      num.textContent = '#' + p.id;
      var small = document.createElement('small');
      small.textContent = label;

      item.appendChild(num);
      item.appendChild(small);
      item.addEventListener('click', function () {
        closeModal('modal-archive');
        startArchive(p.id);
      });
      list.appendChild(item);
    });
  }

  /* ================= События ================= */

  function bindEvents() {
    $('grid').addEventListener('click', function (event) {
      var tile = event.target.closest ? event.target.closest('.tile') : null;
      if (!tile) return;
      toggleWord(tile.dataset.word);
    });

    $('btn-submit').addEventListener('click', submit);
    $('btn-clear').addEventListener('click', clearSelection);
    $('btn-shuffle').addEventListener('click', reshuffle);

    $('btn-rules').addEventListener('click', function () { openModal('modal-rules'); });

    $('btn-archive').addEventListener('click', function () {
      renderArchive();
      openModal('modal-archive');
    });

    $('btn-result-share').addEventListener('click', shareResult);
    $('btn-result-close').addEventListener('click', function () { closeModal('modal-result'); });
    $('btn-result-archive').addEventListener('click', function () {
      closeModal('modal-result');
      renderArchive();
      openModal('modal-archive');
    });

    var closers = document.querySelectorAll('[data-close]');
    for (var i = 0; i < closers.length; i++) {
      closers[i].addEventListener('click', function () {
        var modal = this.closest('.modal');
        if (modal) modal.hidden = true;
      });
    }

    MODAL_IDS.forEach(function (id) {
      $(id).addEventListener('click', function (event) {
        if (event.target === $(id)) $(id).hidden = true;
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeAllModals();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && mode === 'daily' && todayDay() !== currentDay) {
        startDaily();
      }
    });
  }

  function init() {
    if (!PUZZLES.length) {
      $('message').textContent = 'Нет пазлов — проверьте puzzles.js';
      return;
    }
    store = loadStore();
    bindEvents();
    startDaily();

    if (!store.rulesSeen) {
      store.rulesSeen = true;
      saveStore();
      openModal('modal-rules');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

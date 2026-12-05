/* ==========================================================================
   SCRABBLE WORD FINDER UI CONTROLLER (US / MERRIAM-WEBSTER NWL DICTIONARY)
   - Persistent private "My Rack" tray (stored locally per device)
   - 3 Board Situation modes (zero scoring clutter — pure word finding!):
       1. Find Words (Rack + Board Anchor Letters + Quick Filters)
       2. Board Slots (Visual pattern & gap finder)
       3. Hooks & Board (Front/back hooks, extensions & 2-letter parallels)
   - Clean 2-3 column regular-text results sorted 2-letter counting up A-Z
   - Synced 1-tap "On the Board" chips from live game history
   - Tap any word for definition, "Played It" rack cleanup, or Send Word
   ========================================================================== */
(function (global) {
  'use strict';

  const WF_STORAGE_KEY = 'scrabble_wordfinder_private_v1';
  const LETTER_PTS = {
    A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8,
    K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1,
    U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10, '?': 0
  };

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  class WordFinderController {
    constructor(dict, callbacks = {}) {
      this.dict = dict;
      this.onPlayWord = callbacks.onPlayWord || (() => {});
      this.getPlayersContext = callbacks.getPlayersContext || (() => ({ players: [], activePlayerIndex: 0 }));
      this.getBoardWords = callbacks.getBoardWords || (() => []);
      this.showToast = callbacks.showToast || (() => {});

      this.wf = this._loadPrivateState();
      this.expandedWord = null;
      this.playDraft = { points: '', bingo: false, playerIndex: 0 };
      this.expandedLengths = new Set();
      this.lastResults = [];
      this.lastTotalMatches = 0;
      this.lastHookData = null;
      this.defFetchSeq = 0;
      this._searchTimer = null;
    }

    _loadPrivateState() {
      const defaults = {
        rack: '',
        subTab: 'find', // 'find' | 'slots' | 'hooks'
        anchors: '',
        startsWith: '',
        contains: '',
        endsWith: '',
        showAdvanced: false,
        filter: 'all', // 'all' | 'bingos' | 'two' | 'qnou' | 'vowels' | 'highvalue'
        slots: Array.from({ length: 7 }, () => ({ letter: '' })),
        lockStart: false,
        lockEnd: false,
        hookWord: ''
      };
      try {
        const raw = localStorage.getItem(WF_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const merged = { ...defaults, ...parsed };
          if (!Array.isArray(merged.slots) || merged.slots.length < 3) {
            merged.slots = defaults.slots;
          } else {
            merged.slots = merged.slots.map(s => ({ letter: (s && s.letter) || '' }));
          }
          return merged;
        }
      } catch (_) {}
      return defaults;
    }

    _savePrivateState() {
      try {
        localStorage.setItem(WF_STORAGE_KEY, JSON.stringify(this.wf));
      } catch (_) {}
    }

    init() {
      this._bindEvents();
      this._syncInputsFromState();
      this.renderRackTray();
      this.renderBoardWordChips();
      this.renderSubTabVisibility();
      this.renderSlotsGrid();
      this.runSearchNow();
    }

    _bindEvents() {
      const rackInput = document.getElementById('wf-rack-input');
      if (rackInput) {
        rackInput.addEventListener('input', (e) => {
          const cleaned = e.target.value.toUpperCase().replace(/[^A-Z?*]/g, '').replace(/\*/g, '?').slice(0, 12);
          if (e.target.value !== cleaned) e.target.value = cleaned;
          this.wf.rack = cleaned;
          this._savePrivateState();
          this.renderRackTray();
          this.scheduleSearch();
        });
      }

      const anchorInput = document.getElementById('wf-anchor-input');
      if (anchorInput) {
        anchorInput.addEventListener('input', (e) => {
          const cleaned = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
          if (e.target.value !== cleaned) e.target.value = cleaned;
          this.wf.anchors = cleaned;
          this._savePrivateState();
          this.scheduleSearch();
        });
      }

      const bindField = (id, key) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', (e) => {
          const cleaned = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 12);
          if (e.target.value !== cleaned) e.target.value = cleaned;
          this.wf[key] = cleaned;
          this._savePrivateState();
          this._updateAdvancedIndicator();
          this.scheduleSearch();
        });
      };

      bindField('wf-starts-input', 'startsWith');
      bindField('wf-contains-input', 'contains');
      bindField('wf-ends-input', 'endsWith');

      const hookInput = document.getElementById('wf-hook-input');
      if (hookInput) {
        hookInput.addEventListener('input', (e) => {
          const cleaned = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 14);
          if (e.target.value !== cleaned) e.target.value = cleaned;
          this.wf.hookWord = cleaned;
          this._savePrivateState();
          this.scheduleSearch();
        });
      }
    }

    _syncInputsFromState() {
      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || '';
      };
      setVal('wf-rack-input', this.wf.rack);
      setVal('wf-anchor-input', this.wf.anchors);
      setVal('wf-starts-input', this.wf.startsWith);
      setVal('wf-contains-input', this.wf.contains);
      setVal('wf-ends-input', this.wf.endsWith);
      setVal('wf-hook-input', this.wf.hookWord);

      const advPanel = document.getElementById('wf-advanced-panel');
      if (advPanel) advPanel.classList.toggle('hidden', !this.wf.showAdvanced);
      this._updateAdvancedIndicator();
      this._updateFilterButtons();
      this._updateSlotLockButtons();
    }

    _updateAdvancedIndicator() {
      const badge = document.getElementById('wf-adv-dot');
      if (!badge) return;
      const active = Boolean(this.wf.startsWith || this.wf.contains || this.wf.endsWith);
      badge.classList.toggle('hidden', !active);
    }

    // ---- Rack Tray Actions ----
    addBlankTile() {
      if (this.wf.rack.length >= 12) return;
      this.wf.rack += '?';
      const input = document.getElementById('wf-rack-input');
      if (input) input.value = this.wf.rack;
      this._savePrivateState();
      this.renderRackTray();
      this.scheduleSearch(true);
    }

    removeRackTileAt(index) {
      if (index < 0 || index >= this.wf.rack.length) return;
      this.wf.rack = this.wf.rack.slice(0, index) + this.wf.rack.slice(index + 1);
      const input = document.getElementById('wf-rack-input');
      if (input) input.value = this.wf.rack;
      this._savePrivateState();
      this.renderRackTray();
      this.scheduleSearch(true);
    }

    shuffleRack() {
      if (this.wf.rack.length < 2) return;
      const arr = this.wf.rack.split('');
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      this.wf.rack = arr.join('');
      const input = document.getElementById('wf-rack-input');
      if (input) input.value = this.wf.rack;
      this._savePrivateState();
      this.renderRackTray();
    }

    clearRack() {
      this.wf.rack = '';
      const input = document.getElementById('wf-rack-input');
      if (input) {
        input.value = '';
        input.focus();
      }
      this._savePrivateState();
      this.renderRackTray();
      this.scheduleSearch(true);
    }

    renderRackTray() {
      const tray = document.getElementById('wf-rack-tray');
      const countEl = document.getElementById('wf-rack-count');
      const clearBtn = document.getElementById('wf-rack-clear-btn');
      if (!tray) return;

      const letters = this.wf.rack.split('');
      if (countEl) countEl.textContent = `${letters.length}/7`;
      if (clearBtn) clearBtn.classList.toggle('hidden', letters.length === 0);

      if (letters.length === 0) {
        tray.innerHTML = `<span class="wf-tray-empty">Type your rack tiles above (use <strong>?</strong> for blank tiles)</span>`;
        return;
      }

      tray.innerHTML = letters.map((ch, idx) => {
        const isBlank = ch === '?';
        const pts = LETTER_PTS[ch] ?? 0;
        return `
          <button
            type="button"
            onclick="wordFinder.removeRackTileAt(${idx})"
            title="Tap to remove ${isBlank ? 'blank tile' : ch}"
            class="wf-rack-tile ${isBlank ? 'wf-tile-blank' : 'scrabble-tile'}"
          >
            <span class="wf-tile-ch">${isBlank ? '?' : ch}</span>
            <span class="wf-tile-pt">${pts}</span>
            <span class="wf-tile-x" aria-hidden="true">×</span>
          </button>
        `;
      }).join('');
    }

    // ---- Synced "On the Board" Word Chips ----
    renderBoardWordChips() {
      const bar = document.getElementById('wf-board-chips-bar');
      const list = document.getElementById('wf-board-chips-list');
      if (!bar || !list) return;

      const words = this.getBoardWords();
      if (!words || words.length === 0) {
        bar.classList.add('hidden');
        return;
      }

      bar.classList.remove('hidden');
      list.innerHTML = words.map(w => {
        const active = this.wf.subTab === 'hooks' && this.wf.hookWord === w;
        return `
          <button
            type="button"
            onclick="wordFinder.inspectBoardWord('${esc(w)}')"
            class="wf-board-chip ${active ? 'wf-board-chip-active' : ''}"
            title="Explore hooks & extensions for ${esc(w)}"
          >
            ${esc(w)}
          </button>
        `;
      }).join('');
    }

    inspectBoardWord(word) {
      const clean = (word || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!clean) return;
      this.wf.hookWord = clean;
      this.wf.subTab = 'hooks';
      const hookInput = document.getElementById('wf-hook-input');
      if (hookInput) hookInput.value = clean;
      this._savePrivateState();
      this.renderSubTabVisibility();
      this.renderBoardWordChips();
      this.runSearchNow();
    }

    // ---- Sub-Tabs (Find Words | Board Slots | Hooks & Board) ----
    setSubTab(tab) {
      if (!['find', 'slots', 'hooks'].includes(tab)) return;
      this.wf.subTab = tab;
      this.expandedWord = null;
      this.expandedLengths.clear();
      this._savePrivateState();
      this.renderSubTabVisibility();
      this.renderBoardWordChips();
      this.runSearchNow();
    }

    renderSubTabVisibility() {
      const tabs = ['find', 'slots', 'hooks'];
      tabs.forEach(t => {
        const btn = document.getElementById(`wf-subtab-${t}`);
        const panel = document.getElementById(`wf-panel-${t}`);
        const active = this.wf.subTab === t;
        if (btn) btn.classList.toggle('wf-subtab-active', active);
        if (panel) panel.classList.toggle('hidden', !active);
      });
    }

    toggleAdvanced() {
      this.wf.showAdvanced = !this.wf.showAdvanced;
      const panel = document.getElementById('wf-advanced-panel');
      if (panel) panel.classList.toggle('hidden', !this.wf.showAdvanced);
      this._savePrivateState();
    }

    setFilter(filter) {
      this.wf.filter = filter;
      this.expandedLengths.clear();
      this._updateFilterButtons();
      this._savePrivateState();
      this.scheduleSearch(true);
    }

    _updateFilterButtons() {
      document.querySelectorAll('[data-wf-filter]').forEach(btn => {
        const active = btn.getAttribute('data-wf-filter') === this.wf.filter;
        btn.classList.toggle('wf-pill-active', active);
      });
    }

    expandLengthGroup(len) {
      this.expandedLengths.add(Number(len));
      this.runSearchNow();
    }

    jumpToLengthGroup(len) {
      const el = document.getElementById(`wf-len-group-${len}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ---- Visual Board Slots (Tab 2 — Pure Pattern & Gap Finder) ----
    renderSlotsGrid() {
      const grid = document.getElementById('wf-slots-grid');
      const lenEl = document.getElementById('wf-slots-len');
      if (!grid) return;

      if (lenEl) lenEl.textContent = `${this.wf.slots.length} squares`;

      grid.innerHTML = this.wf.slots.map((slot, idx) => {
        const hasLetter = Boolean(slot.letter);
        return `
          <div class="wf-slot-col">
            <input
              type="text"
              maxlength="1"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="characters"
              spellcheck="false"
              aria-label="Board square ${idx + 1}"
              value="${esc(slot.letter)}"
              placeholder="·"
              data-slot-idx="${idx}"
              oninput="wordFinder.onSlotLetterInput(${idx}, this)"
              onkeydown="wordFinder.onSlotKeyDown(${idx}, event)"
              class="wf-slot-input ${hasLetter ? 'wf-slot-filled' : ''}"
            />
          </div>
        `;
      }).join('');
    }

    onSlotLetterInput(idx, inputEl) {
      const ch = inputEl.value.toUpperCase().replace(/[^A-Z]/g, '').slice(-1);
      inputEl.value = ch;
      this.wf.slots[idx].letter = ch;
      inputEl.classList.toggle('wf-slot-filled', Boolean(ch));
      this._savePrivateState();

      if (ch && idx < this.wf.slots.length - 1) {
        const next = document.querySelector(`[data-slot-idx="${idx + 1}"]`);
        if (next) next.focus();
      }
      this.scheduleSearch();
    }

    onSlotKeyDown(idx, event) {
      if (event.key === 'Backspace' && !event.target.value && idx > 0) {
        event.preventDefault();
        const prev = document.querySelector(`[data-slot-idx="${idx - 1}"]`);
        if (prev) prev.focus();
      } else if (event.key === 'ArrowLeft' && idx > 0) {
        const prev = document.querySelector(`[data-slot-idx="${idx - 1}"]`);
        if (prev) prev.focus();
      } else if (event.key === 'ArrowRight' && idx < this.wf.slots.length - 1) {
        const next = document.querySelector(`[data-slot-idx="${idx + 1}"]`);
        if (next) next.focus();
      }
    }

    addSlot() {
      if (this.wf.slots.length >= 15) return;
      this.wf.slots.push({ letter: '' });
      this._savePrivateState();
      this.renderSlotsGrid();
      this.scheduleSearch(true);
    }

    removeSlot() {
      if (this.wf.slots.length <= 3) return;
      this.wf.slots.pop();
      this._savePrivateState();
      this.renderSlotsGrid();
      this.scheduleSearch(true);
    }

    clearSlots() {
      this.wf.slots = this.wf.slots.map(() => ({ letter: '' }));
      this.wf.lockStart = false;
      this.wf.lockEnd = false;
      this._savePrivateState();
      this.renderSlotsGrid();
      this._updateSlotLockButtons();
      this.scheduleSearch(true);
    }

    toggleSlotLock(edge) {
      if (edge === 'start') this.wf.lockStart = !this.wf.lockStart;
      else this.wf.lockEnd = !this.wf.lockEnd;
      this._savePrivateState();
      this._updateSlotLockButtons();
      this.scheduleSearch(true);
    }

    _updateSlotLockButtons() {
      const startBtn = document.getElementById('wf-lock-start-btn');
      const endBtn = document.getElementById('wf-lock-end-btn');
      if (startBtn) startBtn.classList.toggle('wf-pill-active', this.wf.lockStart);
      if (endBtn) endBtn.classList.toggle('wf-pill-active', this.wf.lockEnd);
    }

    // ---- Search Execution (Always Sorted 2->15 Alphabetical) ----
    scheduleSearch(immediate = false) {
      if (this._searchTimer) clearTimeout(this._searchTimer);
      if (immediate) {
        this.runSearchNow();
      } else {
        this._searchTimer = setTimeout(() => this.runSearchNow(), 45);
      }
    }

    runSearchNow() {
      const statusEl = document.getElementById('wf-results-meta');
      const container = document.getElementById('wf-results-list');
      if (!container) return;

      if (!this.dict.loaded) {
        if (statusEl) statusEl.textContent = 'Loading Merriam-Webster Scrabble dictionary…';
        container.innerHTML = `<div class="wf-empty-state">Loading official US Scrabble dictionary…</div>`;
        return;
      }

      const t0 = performance.now();

      if (this.wf.subTab === 'hooks') {
        this._renderHooksView(container, statusEl);
        return;
      }

      let out;
      if (this.wf.subTab === 'slots') {
        const hasAnyInput = this.wf.rack.length > 0 || this.wf.slots.some(s => s.letter);
        if (!hasAnyInput) {
          if (statusEl) statusEl.textContent = 'Enter your rack tiles and place board letters in slots';
          container.innerHTML = `
            <div class="wf-empty-state">
              <div class="wf-empty-title">Board Pattern &amp; Gap Finder</div>
              <p>Type letters already on the board into any squares above (leave blank squares for your rack) to find every word that fits.</p>
            </div>`;
          return;
        }
        out = this.dict.findPatternPlays(this.wf.slots, {
          rack: this.wf.rack,
          lockStart: this.wf.lockStart,
          lockEnd: this.wf.lockEnd,
          sortBy: 'lenAlpha'
        });
      } else {
        const browsingCheatSheet = !this.wf.rack && (this.wf.filter === 'two' || this.wf.filter === 'qnou');
        if (!this.wf.rack && !this.wf.anchors && !this.wf.startsWith && !this.wf.contains && !this.wf.endsWith && !browsingCheatSheet) {
          if (statusEl) statusEl.textContent = `US Scrabble (NWL) • ${this.dict.wordCount.toLocaleString()} words`;
          container.innerHTML = `
            <div class="wf-empty-state">
              <div class="wf-empty-title">Ready to Find Words</div>
              <p>Type your tiles in <strong>My Rack</strong> above, optionally add a board letter to play through, or tap <strong>2-Letter</strong> / <strong>Q no U</strong> to browse handy lists.</p>
            </div>`;
          return;
        }
        out = this.dict.findWords({
          rack: this.wf.rack,
          anchors: this.wf.anchors,
          startsWith: this.wf.startsWith,
          contains: this.wf.contains,
          endsWith: this.wf.endsWith,
          filter: this.wf.filter,
          sortBy: 'lenAlpha'
        });
      }

      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      this.lastResults = out.results;
      this.lastTotalMatches = out.totalMatches;

      if (statusEl) {
        statusEl.textContent = `${out.totalMatches.toLocaleString()} ${out.totalMatches === 1 ? 'word' : 'words'} • A–Z by length • ${elapsed}ms`;
      }

      if (out.results.length === 0) {
        container.innerHTML = `
          <div class="wf-empty-state">
            <div class="wf-empty-title">No Matching Scrabble Words</div>
            <p>Try clearing a board filter, adding a different board anchor letter, or checking your rack tiles.</p>
          </div>`;
        return;
      }

      container.innerHTML = this._renderGroupedByLength(out.results);
    }

    _formatWordText(item) {
      let html = '';
      for (let i = 0; i < item.tiles.length; i++) {
        const t = item.tiles[i];
        if (t.src === 'board') {
          html += `<span class="wf-ch-board">${t.ch}</span>`;
        } else if (t.src === 'blank') {
          html += `<span class="wf-ch-blank">${t.ch}</span>`;
        } else {
          html += t.ch;
        }
      }
      return html;
    }

    _renderGroupedByLength(results) {
      const groups = new Map();
      for (let i = 0; i < results.length; i++) {
        const item = results[i];
        const len = item.word.length;
        if (!groups.has(len)) groups.set(len, []);
        groups.get(len).push(item);
      }

      const sortedLengths = Array.from(groups.keys()).sort((a, b) => a - b);

      const jumpBar = sortedLengths.length > 1
        ? `<div class="wf-len-jump-bar score-scroll">
            ${sortedLengths.map(len => {
              const arr = groups.get(len);
              const hasBingo = arr.some(x => x.isBingo);
              return `
                <button type="button" onclick="wordFinder.jumpToLengthGroup(${len})" class="wf-len-jump-pill ${hasBingo ? 'wf-len-jump-bingo' : ''}">
                  ${len}L <span class="wf-len-jump-cnt">${arr.length}</span>${hasBingo ? '★' : ''}
                </button>
              `;
            }).join('')}
          </div>`
        : '';

      const sectionsHtml = sortedLengths.map(len => {
        const arr = groups.get(len);
        const hasBingo = arr.some(x => x.isBingo);
        const isExpandedLen = this.expandedLengths.has(len);
        const cap = isExpandedLen ? arr.length : 72;
        const visible = arr.slice(0, cap);
        const remaining = arr.length - visible.length;
        const colClass = len <= 5 ? 'wf-word-grid wf-cols-3' : 'wf-word-grid wf-cols-2';

        const cellsHtml = visible.map(item => this._renderWordCell(item)).join('');
        const moreBtn = remaining > 0
          ? `<button type="button" onclick="wordFinder.expandLengthGroup(${len})" class="wf-show-more-btn">
               Show ${remaining} more ${len}-letter words
             </button>`
          : '';

        return `
          <div id="wf-len-group-${len}" class="wf-len-section">
            <div class="wf-len-header">
              <span>${len}-Letter Words ${hasBingo ? '<span class="wf-bingo-pill">★ 7-TILE</span>' : ''}</span>
              <span class="wf-len-count">${arr.length}</span>
            </div>
            <div class="${colClass}">
              ${cellsHtml}
            </div>
            ${moreBtn}
          </div>
        `;
      }).join('');

      return jumpBar + sectionsHtml;
    }

    _renderWordCell(item) {
      const isExpanded = this.expandedWord === item.word;
      const bingoStar = item.isBingo ? `<span class="wf-cell-star" title="Uses all 7 rack tiles">★</span>` : '';

      const cellBtn = `
        <button
          type="button"
          onclick="wordFinder.toggleExpandWord('${esc(item.word)}')"
          class="wf-word-cell ${item.isBingo ? 'wf-cell-bingo' : ''} ${isExpanded ? 'wf-cell-open' : ''}"
        >
          <span class="wf-cell-word">${this._formatWordText(item)}</span>
          ${bingoStar}
        </button>
      `;

      if (!isExpanded) return cellBtn;
      return cellBtn + this._renderExpandedDetails(item);
    }

    _initPlayDraft(item) {
      const ctx = this.getPlayersContext();
      this.playDraft = {
        points: '',
        bingo: Boolean(item && item.isBingo),
        playerIndex: Math.max(0, Math.min((ctx.players.length || 1) - 1, ctx.activePlayerIndex || 0))
      };
    }

    setPlayDraftPlayer(idx) {
      this.playDraft.playerIndex = Number(idx) || 0;
      document.querySelectorAll('[data-wf-play-player]').forEach(btn => {
        const active = Number(btn.getAttribute('data-wf-play-player')) === this.playDraft.playerIndex;
        btn.classList.toggle('wf-play-player-active', active);
      });
    }

    onPlayDraftPointsInput(val) {
      const cleaned = String(val).replace(/[^0-9]/g, '');
      this.playDraft.points = cleaned;
      this._updatePlayDraftButton();
    }

    togglePlayDraftBingo() {
      this.playDraft.bingo = !this.playDraft.bingo;
      const btn = document.getElementById('wf-play-bingo-btn');
      if (btn) {
        btn.classList.toggle('wf-play-bingo-on', this.playDraft.bingo);
        btn.textContent = this.playDraft.bingo ? '★ +50 Bingo' : '+50 Bingo';
      }
      this._updatePlayDraftButton();
    }

    _updatePlayDraftButton() {
      const btn = document.getElementById('wf-play-submit-btn');
      if (!btn) return;
      const rawPts = parseInt(this.playDraft.points, 10);
      const hasPts = this.playDraft.points !== '' && !isNaN(rawPts);
      const total = (hasPts ? rawPts : 0) + (this.playDraft.bingo ? 50 : 0);
      if (hasPts || this.playDraft.bingo) {
        btn.textContent = `✓ Play Word (${total})`;
      } else {
        btn.textContent = '✓ Play Word';
      }
    }

    _renderExpandedDetails(item) {
      const cached = this.dict.getOfflineGloss(item.word);
      const defBody = cached
        ? `<span class="wf-def-pos">${esc(cached.partOfSpeech || 'Scrabble')}</span> ${esc(cached.definition)}`
        : `<span class="wf-def-loading">Looking up definition…</span>`;

      let remText = '';
      if (this.wf.rack.length > 0 && item.rackTilesUsed && item.rackTilesUsed.length > 0) {
        const rem = this._computeRemainingRack(item.rackTilesUsed);
        remText = rem.length > 0
          ? `Leaves in rack: <strong>${esc(rem.split('').join(' '))}</strong>`
          : `Uses <strong>all</strong> your rack tiles!`;
      }

      const ctx = this.getPlayersContext();
      const players = ctx.players || [];
      const activeIdx = Math.max(0, Math.min(Math.max(0, players.length - 1), this.playDraft.playerIndex));
      this.playDraft.playerIndex = activeIdx;

      const playerPillsHtml = players.length > 0
        ? `<div class="wf-play-players" role="group" aria-label="Score for player">
            <span class="wf-play-for-lbl">For:</span>
            ${players.map((p, idx) => `
              <button
                type="button"
                data-wf-play-player="${idx}"
                onclick="wordFinder.setPlayDraftPlayer(${idx})"
                class="wf-play-player-pill ${idx === activeIdx ? 'wf-play-player-active' : ''}"
              >
                ${esc(p.name)}
              </button>
            `).join('')}
          </div>`
        : '';

      const rawPts = parseInt(this.playDraft.points, 10);
      const hasPts = this.playDraft.points !== '' && !isNaN(rawPts);
      const totalPreview = (hasPts ? rawPts : 0) + (this.playDraft.bingo ? 50 : 0);
      const submitLabel = (hasPts || this.playDraft.bingo) ? `✓ Play Word (${totalPreview})` : '✓ Play Word';

      const badges = [];
      if (item.isBingo) badges.push(`<span class="wf-bingo-pill">★ 7-TILE</span>`);
      if (item.blanksUsed > 0) badges.push(`<span class="wf-blank-note">Uses ${item.blanksUsed} blank</span>`);

      return `
        <div class="wf-inline-detail">
          <div class="wf-inline-detail-top">
            <div class="wf-inline-detail-word">
              <strong>${this._formatWordText(item)}</strong>
              ${badges.join(' ')}
            </div>
            <button type="button" onclick="wordFinder.toggleExpandWord('${esc(item.word)}')" aria-label="Close details" class="wf-inline-close">✕</button>
          </div>

          <div id="wf-def-box-${esc(item.word)}" class="wf-def-box">${defBody}</div>
          ${remText ? `<div class="wf-rem-rack">${remText}</div>` : ''}

          <!-- Tally & Play Word Controls -->
          <div class="wf-play-dock">
            ${playerPillsHtml}
            <div class="wf-play-score-row">
              <div class="wf-play-pts-wrap">
                <span class="wf-play-pts-lbl">Pts</span>
                <input
                  id="wf-play-pts-input"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  placeholder="0"
                  value="${esc(this.playDraft.points)}"
                  oninput="wordFinder.onPlayDraftPointsInput(this.value)"
                  onkeydown="if (event.key === 'Enter') { event.preventDefault(); wordFinder.playWord('${esc(item.word)}'); }"
                  aria-label="Points scored for ${esc(item.word)}"
                  class="wf-play-pts-input"
                />
              </div>
              <button
                id="wf-play-bingo-btn"
                type="button"
                onclick="wordFinder.togglePlayDraftBingo()"
                class="wf-play-bingo-btn ${this.playDraft.bingo ? 'wf-play-bingo-on' : ''}"
                title="Add +50 Bingo bonus for using all 7 tiles"
              >
                ${this.playDraft.bingo ? '★ +50 Bingo' : '+50 Bingo'}
              </button>
            </div>
            <div class="wf-detail-actions">
              <button id="wf-play-submit-btn" type="button" onclick="wordFinder.playWord('${esc(item.word)}')" class="wf-act-btn wf-act-primary wf-act-grow">
                ${submitLabel}
              </button>
              <button type="button" onclick="wordFinder.inspectBoardWord('${esc(item.word)}')" class="wf-act-btn wf-act-subtle">
                Explore Hooks
              </button>
            </div>
          </div>
        </div>
      `;
    }

    async toggleExpandWord(word) {
      if (this.expandedWord === word) {
        this.expandedWord = null;
        this.runSearchNow();
        return;
      }

      this.expandedWord = word;
      const item = this.lastResults.find(r => r.word === word)
        || (this.lastHookData && this.lastHookData.extensions.find(r => r.word === word));
      this._initPlayDraft(item);
      this.runSearchNow();

      const seq = ++this.defFetchSeq;
      const def = await this.dict.fetchDefinition(word);
      if (seq !== this.defFetchSeq || this.expandedWord !== word) return;

      const box = document.getElementById(`wf-def-box-${word}`);
      if (!box) return;
      if (def && def.definition) {
        box.innerHTML = `<span class="wf-def-pos">${esc(def.partOfSpeech || 'Scrabble')}</span> ${esc(def.definition)}`;
      } else {
        box.innerHTML = `<span class="wf-def-pos">Valid Word</span> Official Merriam-Webster Scrabble word (connect online for definition).`;
      }
    }

    _computeRemainingRack(rackTilesUsed) {
      const rem = this.wf.rack.split('');
      for (const tile of rackTilesUsed) {
        const idx = rem.indexOf(tile);
        if (idx !== -1) rem.splice(idx, 1);
      }
      return rem.join('');
    }

    playWord(word) {
      const item = this.lastResults.find(r => r.word === word)
        || (this.lastHookData && this.lastHookData.extensions.find(r => r.word === word));

      const ptsInput = document.getElementById('wf-play-pts-input');
      const rawStr = ptsInput ? ptsInput.value.trim() : this.playDraft.points.trim();
      const parsedPts = parseInt(rawStr, 10);
      const hasPts = rawStr !== '' && !isNaN(parsedPts);
      const basePoints = hasPts ? Math.max(0, parsedPts) : 0;
      const bingo = Boolean(this.playDraft.bingo);

      if (!hasPts && !bingo) {
        this.showToast(`Enter your points for "${word}" first`, 'warning');
        if (ptsInput) ptsInput.focus();
        return;
      }

      let remaining = this.wf.rack;
      // Automatically remove only the rack tiles used by this word
      if (item && item.rackTilesUsed && item.rackTilesUsed.length > 0 && this.wf.rack.length > 0) {
        remaining = this._computeRemainingRack(item.rackTilesUsed);
        this.wf.rack = remaining;
        const input = document.getElementById('wf-rack-input');
        if (input) input.value = remaining;
        this._savePrivateState();
        this.renderRackTray();
      }

      const playerIndex = this.playDraft.playerIndex;
      this.expandedWord = null;
      this.runSearchNow();
      this.onPlayWord({
        word,
        basePoints,
        bingo,
        playerIndex,
        remainingRack: remaining
      });
    }

    // ---- Hooks & Board View (Tab 3) ----
    _renderHooksView(container, statusEl) {
      const boardWord = this.wf.hookWord;
      if (!boardWord) {
        if (statusEl) statusEl.textContent = 'Tap any played word chip above or type a board word';
        container.innerHTML = `
          <div class="wf-empty-state">
            <div class="wf-empty-title">Hook &amp; Extension Explorer</div>
            <p>Type any word currently on the board—or tap one of the <strong>On board</strong> chips above—to see front/back hooks, extensions with your rack, and parallel 2-letter plays.</p>
          </div>`;
        return;
      }

      const data = this.dict.exploreHooks(boardWord, this.wf.rack, 150);
      this.lastHookData = data;
      this.lastResults = data.extensions;

      if (statusEl) {
        statusEl.textContent = `${data.frontHooks.length} front · ${data.backHooks.length} back · ${data.totalExtensions} extensions`;
      }

      const renderHookChips = (hooks, prefix) => {
        if (hooks.length === 0) return `<span class="wf-none-text">None</span>`;
        return hooks.map(h => `
          <button
            type="button"
            onclick="wordFinder.inspectBoardWord('${esc(h.word)}')"
            class="wf-hook-chip ${h.inRack ? 'wf-hook-inrack' : ''}"
            title="${esc(h.word)}${h.inRack ? ' — you have this tile!' : ''}"
          >
            <span class="wf-hook-letter">${prefix ? h.letter + '·' : '·' + h.letter}</span>
            <span class="wf-hook-word">${esc(h.word)}</span>
          </button>
        `).join('');
      };

      const parallelHtml = data.parallelPairs.length === 0
        ? `<span class="wf-none-text">Add rack tiles to filter playable parallel 2-letter combos</span>`
        : data.parallelPairs.map(p => `
            <div class="wf-parallel-row">
              <span class="wf-parallel-anchor">${p.letter}</span>
              <div class="wf-parallel-combos">
                ${[...p.before, ...p.after].map(pair => `<span class="wf-pair-chip">${pair}</span>`).join('')}
              </div>
            </div>
          `).join('');

      const extHtml = data.extensions.length === 0
        ? `<div class="wf-none-text" style="padding:8px 0;">No longer extensions found with current rack tiles.</div>`
        : this._renderGroupedByLength(data.extensions);

      container.innerHTML = `
        <div class="wf-hooks-sections">
          <div class="wf-hook-card">
            <div class="wf-hook-header">
              <span class="wf-hook-target">${esc(boardWord)}</span>
              <span class="wf-valid-pill ${data.isValidWord ? 'wf-valid-yes' : 'wf-valid-no'}">
                ${data.isValidWord ? '✓ Valid Word' : 'Not standalone word'}
              </span>
            </div>

            <div class="wf-hook-group">
              <div class="wf-hook-label">Front Hooks (_${esc(boardWord)}) ${this.wf.rack ? '<span class="wf-hook-hint">• glowing = in your rack</span>' : ''}</div>
              <div class="wf-hook-chips">${renderHookChips(data.frontHooks, true)}</div>
            </div>

            <div class="wf-hook-group">
              <div class="wf-hook-label">Back Hooks (${esc(boardWord)}_)</div>
              <div class="wf-hook-chips">${renderHookChips(data.backHooks, false)}</div>
            </div>
          </div>

          <div class="wf-hook-card">
            <div class="wf-hook-label">Parallel 2-Letter Cross Combos ${this.wf.rack ? '(from your rack)' : '(all US Scrabble)'}</div>
            <div class="wf-parallel-list">${parallelHtml}</div>
          </div>

          <div class="wf-hook-ext-section">
            <div class="wf-hook-label" style="margin-bottom:6px;">
              Extensions Containing "${esc(boardWord)}" (${data.totalExtensions})
            </div>
            <div class="wf-ext-list">${extHtml}</div>
          </div>
        </div>
      `;
    }
  }

  global.WordFinderController = WordFinderController;
})(typeof window !== 'undefined' ? window : globalThis);

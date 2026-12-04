/* ==========================================================================
   SCRABBLE WORD FINDER UI CONTROLLER (CSW21 / OPEN-BOOK PLAY)
   - Persistent private "My Rack" tray (stored locally per device)
   - 3 Board Situation modes:
       1. Find Words (Rack + Board Anchor Letters + Rescue Filters)
       2. Board Slots (Visual pattern, gap finder & DL/TL/DW/TW scorer)
       3. Hooks & Board (Front/back hooks, extensions & 2-letter parallels)
   - Synced 1-tap "On the Board" chips from live game history
   - Tap any result to expand definition, "Played It" rack cleanup, or
     "Send to Scoreboard" (in Scorekeeper mode)
   ========================================================================== */
(function (global) {
  'use strict';

  const WF_STORAGE_KEY = 'scrabble_wordfinder_private_v1';
  const LETTER_PTS = {
    A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8,
    K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1,
    U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10, '?': 0
  };
  const MULT_CYCLE = ['', 'DL', 'TL', 'DW', 'TW'];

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
      this.onSendToScoreboard = callbacks.onSendToScoreboard || (() => {});
      this.getBoardWords = callbacks.getBoardWords || (() => []);
      this.isHostMode = callbacks.isHostMode || (() => true);
      this.showToast = callbacks.showToast || (() => {});

      this.wf = this._loadPrivateState();
      this.expandedWord = null;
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
        sortBy: 'score', // 'score' | 'length' | 'leave'
        slots: Array.from({ length: 7 }, () => ({ letter: '', mult: '' })),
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
      this._updateSortButtons();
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

    clearBoardFilters() {
      this.wf.anchors = '';
      this.wf.startsWith = '';
      this.wf.contains = '';
      this.wf.endsWith = '';
      this.wf.filter = 'all';
      this._syncInputsFromState();
      this._savePrivateState();
      this.scheduleSearch(true);
    }

    renderRackTray() {
      const tray = document.getElementById('wf-rack-tray');
      const countEl = document.getElementById('wf-rack-count');
      const clearBtn = document.getElementById('wf-rack-clear-btn');
      if (!tray) return;

      const letters = this.wf.rack.split('');
      if (countEl) {
        countEl.textContent = `${letters.length}/7`;
      }
      if (clearBtn) {
        clearBtn.classList.toggle('hidden', letters.length === 0);
      }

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

    setSort(sortBy) {
      this.wf.sortBy = sortBy;
      this._updateSortButtons();
      this._savePrivateState();
      this.scheduleSearch(true);
    }

    _updateSortButtons() {
      document.querySelectorAll('[data-wf-sort]').forEach(btn => {
        const active = btn.getAttribute('data-wf-sort') === this.wf.sortBy;
        btn.classList.toggle('wf-sort-active', active);
      });
    }

    // ---- Visual Board Slots (Tab 2) ----
    renderSlotsGrid() {
      const grid = document.getElementById('wf-slots-grid');
      const lenEl = document.getElementById('wf-slots-len');
      if (!grid) return;

      if (lenEl) lenEl.textContent = `${this.wf.slots.length} squares`;

      grid.innerHTML = this.wf.slots.map((slot, idx) => {
        const hasLetter = Boolean(slot.letter);
        const multClass = slot.mult ? `wf-mult-${slot.mult.toLowerCase()}` : '';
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
            <button
              type="button"
              onclick="wordFinder.cycleSlotMultiplier(${idx})"
              title="Tap to cycle bonus square (DL / TL / DW / TW)"
              class="wf-slot-mult ${multClass}"
            >
              ${slot.mult || '·'}
            </button>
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

      // Auto-advance cursor to next square when a letter is typed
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

    cycleSlotMultiplier(idx) {
      const cur = this.wf.slots[idx].mult || '';
      const nextIdx = (MULT_CYCLE.indexOf(cur) + 1) % MULT_CYCLE.length;
      this.wf.slots[idx].mult = MULT_CYCLE[nextIdx];
      this._savePrivateState();
      this.renderSlotsGrid();
      this.scheduleSearch(true);
    }

    addSlot() {
      if (this.wf.slots.length >= 15) return;
      this.wf.slots.push({ letter: '', mult: '' });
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
      this.wf.slots = this.wf.slots.map(() => ({ letter: '', mult: '' }));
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

    // ---- Search Execution ----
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
        if (statusEl) statusEl.textContent = 'Loading CSW21 dictionary (279k words)…';
        container.innerHTML = `<div class="wf-empty-state">Loading official CSW21 Scrabble dictionary…</div>`;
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
              <div class="wf-empty-title">Visual Board Slot Builder</div>
              <p>Type letters from the board into any squares above (leave blank squares for your rack), and tap <strong>·</strong> beneath a square to mark <strong>DL / TL / DW / TW</strong> bonus squares.</p>
            </div>`;
          return;
        }
        out = this.dict.findPatternPlays(this.wf.slots, {
          rack: this.wf.rack,
          lockStart: this.wf.lockStart,
          lockEnd: this.wf.lockEnd,
          sortBy: this.wf.sortBy,
          limit: 150
        });
      } else {
        // Tab 1: Find Words
        const browsingCheatSheet = !this.wf.rack && (this.wf.filter === 'two' || this.wf.filter === 'qnou');
        if (!this.wf.rack && !this.wf.anchors && !this.wf.startsWith && !this.wf.contains && !this.wf.endsWith && !browsingCheatSheet) {
          if (statusEl) statusEl.textContent = `CSW21 Ready • ${this.dict.wordCount.toLocaleString()} words`;
          container.innerHTML = `
            <div class="wf-empty-state">
              <div class="wf-empty-title">Ready to Find Words</div>
              <p>Type your tiles in <strong>My Rack</strong> above, optionally add a board letter to play through, or tap <strong>2-Letter</strong> / <strong>Q no U</strong> to browse handy CSW21 lists.</p>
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
          sortBy: this.wf.sortBy,
          limit: 150
        });
      }

      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      this.lastResults = out.results;
      this.lastTotalMatches = out.totalMatches;

      if (statusEl) {
        const shownNote = out.totalMatches > out.results.length
          ? `Showing top ${out.results.length} of ${out.totalMatches.toLocaleString()}`
          : `${out.totalMatches.toLocaleString()} ${out.totalMatches === 1 ? 'word' : 'words'}`;
        statusEl.textContent = `${shownNote} • ${elapsed}ms`;
      }

      if (out.results.length === 0) {
        container.innerHTML = `
          <div class="wf-empty-state">
            <div class="wf-empty-title">No Matching CSW21 Words</div>
            <p>Try clearing a board filter, adding a different board anchor letter, or checking your rack tiles.</p>
          </div>`;
        return;
      }

      container.innerHTML = out.results.map((item, idx) => this._renderResultCard(item, idx)).join('');
    }

    _renderResultCard(item, idx) {
      const isExpanded = this.expandedWord === item.word;
      const tilesHtml = item.tiles.map(t => {
        const cls = t.src === 'board'
          ? 'wf-res-tile wf-res-board'
          : t.src === 'blank'
            ? 'wf-res-tile wf-res-blank'
            : 'wf-res-tile wf-res-rack';
        const multBadge = t.mult ? `<span class="wf-res-mult wf-mult-${t.mult.toLowerCase()}">${t.mult}</span>` : '';
        return `
          <span class="${cls}">
            <span>${t.ch}</span>
            <span class="wf-res-pt">${t.src === 'blank' ? '0' : (LETTER_PTS[t.ch] || 0)}</span>
            ${multBadge}
          </span>
        `;
      }).join('');

      const bingoPill = item.isBingo ? `<span class="wf-bingo-pill">★ BINGO</span>` : '';
      const wordMultPill = item.wordMult && item.wordMult > 1 ? `<span class="wf-wmult-pill">${item.wordMult}×W</span>` : '';
      const leavePill = (this.wf.sortBy === 'leave' && this.wf.rack.length > 0)
        ? `<span class="wf-leave-pill" title="Rack leave quality">Leave ${item.leaveScore >= 0 ? '+' : ''}${item.leaveScore}</span>`
        : '';

      const detailHtml = isExpanded ? this._renderExpandedDetails(item) : '';

      return `
        <div class="wf-result-card ${item.isBingo ? 'wf-result-bingo' : ''} ${isExpanded ? 'wf-result-open' : ''}">
          <button
            type="button"
            onclick="wordFinder.toggleExpandWord('${esc(item.word)}')"
            class="wf-result-row"
          >
            <div class="wf-result-tiles-wrap">
              <div class="wf-result-tiles">${tilesHtml}</div>
              <div class="wf-result-badges">${bingoPill}${wordMultPill}${leavePill}</div>
            </div>
            <div class="wf-result-score">
              <span class="wf-score-num">${item.score}</span>
              <span class="wf-score-lbl">pts</span>
            </div>
          </button>
          ${detailHtml}
        </div>
      `;
    }

    _renderExpandedDetails(item) {
      const cached = this.dict.getOfflineGloss(item.word);
      const defBody = cached
        ? `<span class="wf-def-pos">${esc(cached.partOfSpeech || 'CSW21')}</span> ${esc(cached.definition)}`
        : `<span class="wf-def-loading">Looking up definition…</span>`;

      // Compute remaining rack preview
      let remText = '';
      if (this.wf.rack.length > 0 && item.rackTilesUsed && item.rackTilesUsed.length > 0) {
        const rem = this._computeRemainingRack(item.rackTilesUsed);
        remText = rem.length > 0
          ? `Leaves in rack: <strong>${esc(rem.split('').join(' '))}</strong>`
          : `Uses <strong>all</strong> your rack tiles!`;
      }

      const sendBtn = this.isHostMode()
        ? `<button type="button" onclick="wordFinder.sendWordToScoreboard('${esc(item.word)}', ${item.baseScore}, ${item.isBingo})" class="wf-act-btn wf-act-primary">
             + Send to Scoreboard
           </button>`
        : '';

      const playedBtn = (this.wf.rack.length > 0 && item.rackTilesUsed && item.rackTilesUsed.length > 0)
        ? `<button type="button" onclick="wordFinder.markWordPlayed('${esc(item.word)}')" class="wf-act-btn wf-act-amber">
             ✓ Played It (Update Rack)
           </button>`
        : '';

      return `
        <div class="wf-result-detail">
          <div id="wf-def-box-${esc(item.word)}" class="wf-def-box">${defBody}</div>
          ${remText ? `<div class="wf-rem-rack">${remText}</div>` : ''}
          <div class="wf-detail-actions">
            ${playedBtn}
            ${sendBtn}
            <button type="button" onclick="wordFinder.inspectBoardWord('${esc(item.word)}')" class="wf-act-btn wf-act-subtle">
              Explore Hooks
            </button>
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
      this.runSearchNow();

      const seq = ++this.defFetchSeq;
      const def = await this.dict.fetchDefinition(word);
      if (seq !== this.defFetchSeq || this.expandedWord !== word) return;

      const box = document.getElementById(`wf-def-box-${word}`);
      if (!box) return;
      if (def && def.definition) {
        box.innerHTML = `<span class="wf-def-pos">${esc(def.partOfSpeech || 'CSW21')}</span> ${esc(def.definition)}`;
      } else {
        box.innerHTML = `<span class="wf-def-pos">CSW21 Valid</span> Official international Scrabble word (connect online for full definition).`;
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

    markWordPlayed(word) {
      const item = this.lastResults.find(r => r.word === word)
        || (this.lastHookData && this.lastHookData.extensions.find(r => r.word === word));
      if (!item || !item.rackTilesUsed) return;

      const remaining = this._computeRemainingRack(item.rackTilesUsed);
      this.wf.rack = remaining;
      this.expandedWord = null;

      const input = document.getElementById('wf-rack-input');
      if (input) input.value = remaining;

      this._savePrivateState();
      this.renderRackTray();
      this.runSearchNow();
      this.showToast(
        remaining ? `Rack updated — remaining: ${remaining}` : 'All rack tiles cleared! Draw new tiles.',
        'success'
      );
    }

    sendWordToScoreboard(word, baseScore, isBingo) {
      this.onSendToScoreboard({ word, baseScore, isBingo });
    }

    // ---- Hooks & Board View (Tab 3) ----
    _renderHooksView(container, statusEl) {
      const boardWord = this.wf.hookWord;
      if (!boardWord) {
        if (statusEl) statusEl.textContent = 'Tap any played word chip above or type a board word';
        container.innerHTML = `
          <div class="wf-empty-state">
            <div class="wf-empty-title">Hook & Extension Explorer</div>
            <p>Type any word currently on the board—or tap one of the <strong>On board</strong> chips above—to see front/back hooks, extensions with your rack, and parallel 2-letter plays.</p>
          </div>`;
        return;
      }

      const data = this.dict.exploreHooks(boardWord, this.wf.rack, 80);
      this.lastHookData = data;
      this.lastResults = data.extensions;

      if (statusEl) {
        statusEl.textContent = `${data.frontHooks.length} front · ${data.backHooks.length} back · ${data.totalExtensions} extensions`;
      }

      const renderHookChips = (hooks, prefix) => {
        if (hooks.length === 0) return `<span class="wf-none-text">None in CSW21</span>`;
        return hooks.map(h => `
          <button
            type="button"
            onclick="wordFinder.inspectBoardWord('${esc(h.word)}')"
            class="wf-hook-chip ${h.inRack ? 'wf-hook-inrack' : ''}"
            title="${esc(h.word)} (${h.pts} pts)${h.inRack ? ' — you have this tile!' : ''}"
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
        : data.extensions.map((item, idx) => this._renderResultCard(item, idx)).join('');

      container.innerHTML = `
        <div class="wf-hooks-sections">
          <div class="wf-hook-card">
            <div class="wf-hook-header">
              <span class="wf-hook-target">${esc(boardWord)}</span>
              <span class="wf-valid-pill ${data.isValidWord ? 'wf-valid-yes' : 'wf-valid-no'}">
                ${data.isValidWord ? '✓ Valid CSW21' : 'Not standalone word'}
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
            <div class="wf-hook-label">Parallel 2-Letter Cross Combos ${this.wf.rack ? '(from your rack)' : '(all CSW21)'}</div>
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

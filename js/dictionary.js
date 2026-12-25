/* ==========================================================================
   CSW21 (SOWPODS) SCRABBLE DICTIONARY & WORD FINDER ENGINE
   - 279,077 official international Scrabble words (lengths 2–15)
   - Fast 26-bit mask index for instant (<10ms) offline word finding
   - Supports Rack-only, Board Anchor Letters, Visual Board Slots + Bonus
     Multipliers (DL/TL/DW/TW), Hook & Extension Explorer, Parallel 2-Letter
     Helpers, Rescue Lists, Rack Leave scoring, and Cached Definitions
   ========================================================================== */
(function (global) {
  'use strict';

  const POINTS = {
    A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8,
    K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1,
    U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10, '?': 0
  };

  // Concise offline hints for all 127 CSW21 two-letter words
  const TWO_LETTER_GLOSSES = {
    AA: 'rough, jagged volcanic lava',
    AB: 'an abdominal muscle',
    AD: 'an advertisement',
    AE: 'one (Scots)',
    AG: 'relating to agriculture',
    AH: 'exclamation of surprise or delight',
    AI: 'a three-toed sloth',
    AL: 'an East Indian mulberry tree',
    AM: 'first-person singular of be',
    AN: 'indefinite article before a vowel',
    AR: 'the letter R',
    AS: 'to the same degree; while',
    AT: 'in or near the location of',
    AW: 'expression of affection or regret',
    AX: 'a chopping tool (axe)',
    AY: 'yes; an affirmative vote',
    BA: 'the soul in ancient Egyptian belief',
    BE: 'to exist',
    BI: 'bisexual; occurring every two',
    BO: 'a friend or pal; a martial arts staff',
    BY: 'near; beside; through',
    CH: 'I (archaic dialect)',
    DA: 'dad or father',
    DE: 'of or from (in names)',
    DI: 'plural of deus (gods)',
    DO: 'to perform an action; musical note',
    EA: 'a river or stream (dialect)',
    ED: 'education (informal)',
    EE: 'an eye (Scots)',
    EF: 'the letter F',
    EH: 'questioning exclamation',
    EL: 'the letter L; an elevated railway',
    EM: 'the letter M; a printer’s unit',
    EN: 'the letter N; half an em',
    ER: 'hesitation sound',
    ES: 'the letter S',
    ET: 'past tense of eat (dialect)',
    EW: 'exclamation of disgust',
    EX: 'the letter X; a former partner',
    FA: 'fourth note of the musical scale',
    FE: 'a Hebrew letter',
    FY: 'exclamation of disapproval (fie)',
    GI: 'a martial arts uniform',
    GO: 'to move or travel; a board game',
    GU: 'a traditional Shetland violin',
    HA: 'exclamation of laughter or triumph',
    HE: 'male pronoun',
    HI: 'casual greeting',
    HM: 'sound of thinking or hesitation',
    HO: 'exclamation to draw attention',
    ID: 'instinctive part of the psyche',
    IF: 'on condition that',
    IN: 'inside; fashionable',
    IO: 'a cry of joy; a moon of Jupiter',
    IS: 'third-person singular of be',
    IT: 'neuter pronoun',
    JA: 'yes (informal/Germanic)',
    JO: 'a sweetheart (Scots)',
    KA: 'spiritual double in ancient Egypt',
    KI: 'vital life energy (qi)',
    KO: 'a Maori digging stick; knockout',
    KY: 'cows (Scots)',
    LA: 'sixth note of the musical scale',
    LI: 'a Chinese unit of distance',
    LO: 'look! behold!',
    MA: 'mother',
    ME: 'first-person object pronoun',
    MI: 'third note of the musical scale',
    MM: 'sound of contentment or thought',
    MO: 'a moment (informal)',
    MU: 'a Greek letter',
    MY: 'belonging to me',
    NA: 'no or not (Scots)',
    NE: 'born with the name (née)',
    NO: 'a negative response',
    NU: 'a Greek letter',
    NY: 'to approach (archaic)',
    OB: 'an objection',
    OD: 'a hypothetical natural force',
    OE: 'a whirlwind off the Faroe Islands',
    OF: 'belonging to or made from',
    OH: 'exclamation of surprise',
    OI: 'attention-getting call',
    OK: 'all right; acceptable',
    OM: 'a sacred meditative mantra',
    ON: 'resting atop; active',
    OO: 'wool (Scots)',
    OP: 'a style of abstract art; operation',
    OR: 'introducing an alternative',
    OS: 'a bone; a ridge of glacial gravel',
    OU: 'a fellow or bloke (South African)',
    OW: 'exclamation of sudden pain',
    OX: 'a domesticated bovine',
    OY: 'exclamation of dismay (oy vey)',
    PA: 'father',
    PE: 'a Hebrew letter',
    PI: 'a Greek letter (3.14159…)',
    PO: 'a chamber pot',
    QI: 'vital life force in Chinese tradition',
    RE: 'second musical note; regarding',
    SH: 'call for silence',
    SI: 'seventh musical note (ti)',
    SO: 'therefore; fifth musical note',
    ST: 'call for quiet or attention',
    TA: 'thank you (informal British)',
    TE: 'seventh note of the musical scale',
    TI: 'a tropical tree; musical note',
    TO: 'toward or in the direction of',
    UG: 'to feel loathing (Scots)',
    UH: 'sound of hesitation',
    UM: 'sound of pausing to think',
    UN: 'one (informal)',
    UP: 'toward a higher place',
    UR: 'primitive or earliest; hesitation',
    US: 'first-person plural object pronoun',
    UT: 'old name for musical note do',
    WE: 'first-person plural pronoun',
    WO: 'woe or sorrow (archaic)',
    XI: 'a Greek letter',
    XU: 'a small Vietnamese currency unit',
    YA: 'you (informal)',
    YE: 'you (archaic/plural)',
    YO: 'casual greeting or call',
    YU: 'precious jade',
    ZA: 'pizza (slang)',
    ZE: 'gender-neutral pronoun',
    ZO: 'a Tibetan yak-cattle hybrid'
  };

  // Leave evaluation weights (higher = nicer tile to keep on your rack)
  const LEAVE_WEIGHTS = {
    '?': 24, S: 10, E: 5, R: 4.5, T: 4, A: 3.5, N: 3.5, I: 3, L: 3, D: 2.5,
    O: 2, U: 1, C: 2, H: 2, M: 2, P: 1.5, B: 1, G: 1, Y: 1.5, F: 0.5,
    K: 1, W: 0, V: -2, X: 2, J: 1, Z: 2, Q: -8
  };

  const VOWEL_SET = new Set(['A', 'E', 'I', 'O', 'U']);

  function popcount32(x) {
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }

  function letterCounts(str) {
    const counts = new Uint8Array(26);
    let blanks = 0;
    let mask = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      if (ch >= 65 && ch <= 90) {
        const idx = ch - 65;
        counts[idx]++;
        mask |= (1 << idx);
      } else if (ch === 63 || ch === 42) { // '?' or '*'
        blanks++;
      }
    }
    return { counts, blanks, mask };
  }

  function evaluateLeave(rackCounts, rackBlanks, usedCounts, usedBlanks) {
    let score = 0;
    let vowels = 0;
    let consonants = 0;
    let totalLeft = 0;
    let duplicatesPenalty = 0;
    let hasQ = false;
    let hasU = false;

    const blanksLeft = Math.max(0, rackBlanks - usedBlanks);
    score += blanksLeft * LEAVE_WEIGHTS['?'];
    totalLeft += blanksLeft;

    for (let i = 0; i < 26; i++) {
      const rem = rackCounts[i] - usedCounts[i];
      if (rem <= 0) continue;
      const ch = String.fromCharCode(65 + i);
      totalLeft += rem;
      if (VOWEL_SET.has(ch)) vowels += rem;
      else consonants += rem;
      if (ch === 'Q') hasQ = true;
      if (ch === 'U') hasU = true;
      score += (LEAVE_WEIGHTS[ch] || 0) * rem;
      if (rem >= 2) duplicatesPenalty += (rem - 1) * 4.5;
    }

    score -= duplicatesPenalty;
    if (hasQ && !hasU && blanksLeft === 0) score -= 12;

    // Penalize severe vowel/consonant imbalance in remaining rack
    if (totalLeft >= 2) {
      const diff = Math.abs(vowels - consonants);
      if (vowels === 0 || consonants === 0) score -= 7;
      else if (diff >= 3) score -= (diff - 2) * 3;
      else score += 3;
    }

    return Math.round(score * 10) / 10;
  }

  class ScrabbleDictionary {
    constructor() {
      this.loaded = false;
      this.loadingPromise = null;
      this.wordCount = 0;
      this.wordSet = new Set();
      this.wordsByLen = Array.from({ length: 16 }, () => []);
      this.masksByLen = new Array(16);
      this.twoLetterSet = new Set();
      this.qWithoutU = [];
      this.defCache = new Map();
      this._loadDefCacheFromStorage();
    }

    _loadDefCacheFromStorage() {
      try {
        const raw = localStorage.getItem('scrabble_def_cache_v1');
        if (raw) {
          const obj = JSON.parse(raw);
          Object.entries(obj).forEach(([k, v]) => this.defCache.set(k, v));
        }
      } catch (_) {}
    }

    _saveDefCacheToStorage() {
      try {
        const entries = Array.from(this.defCache.entries()).slice(-250);
        localStorage.setItem('scrabble_def_cache_v1', JSON.stringify(Object.fromEntries(entries)));
      } catch (_) {}
    }

    async load(url = './data/nwl2023.dat') {
      if (this.loaded) return true;
      if (this.loadingPromise) return this.loadingPromise;

      this.loadingPromise = (async () => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to load Scrabble dictionary (${res.status})`);
        const text = await res.text();
        this.loadFromText(text);
        return true;
      })();

      try {
        return await this.loadingPromise;
      } catch (err) {
        this.loadingPromise = null;
        throw err;
      }
    }

    loadFromText(text) {
      const lines = text.split('\n');
      const byLen = Array.from({ length: 16 }, () => []);
      const set = new Set();
      const twoSet = new Set();
      const qNoU = [];

      let prev = '';
      let count = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const c0 = line.charCodeAt(0);
        const prefixLen = c0 <= 57 ? (c0 - 48) : (c0 >= 97 ? (c0 - 87) : (c0 - 55));
        const word = prev.slice(0, prefixLen) + line.slice(1);
        prev = word;

        const len = word.length;
        if (len < 2 || len > 15) continue;

        set.add(word);
        byLen[len].push(word);
        count++;

        if (len === 2) twoSet.add(word);
        if (word.indexOf('Q') !== -1 && word.indexOf('U') === -1) {
          qNoU.push(word);
        }
      }

      const masksByLen = new Array(16);
      for (let len = 2; len <= 15; len++) {
        const arr = byLen[len];
        const masks = new Uint32Array(arr.length);
        for (let i = 0; i < arr.length; i++) {
          const w = arr[i];
          let m = 0;
          for (let j = 0; j < len; j++) {
            m |= (1 << (w.charCodeAt(j) - 65));
          }
          masks[i] = m;
        }
        masksByLen[len] = masks;
      }

      this.wordSet = set;
      this.wordsByLen = byLen;
      this.masksByLen = masksByLen;
      this.twoLetterSet = twoSet;
      this.qWithoutU = qNoU;
      this.wordCount = count;
      this.loaded = true;
    }

    isValid(word) {
      if (!this.loaded || !word) return false;
      return this.wordSet.has(word.trim().toUpperCase());
    }

    getOfflineGloss(word) {
      const w = (word || '').toUpperCase();
      if (TWO_LETTER_GLOSSES[w]) {
        return { word: w, partOfSpeech: '2-letter word', definition: TWO_LETTER_GLOSSES[w], source: 'offline' };
      }
      if (this.defCache.has(w)) {
        return this.defCache.get(w);
      }
      return null;
    }

    async fetchDefinition(word) {
      const w = (word || '').trim().toUpperCase();
      if (!w) return null;

      if (this.defCache.has(w)) {
        return this.defCache.get(w);
      }

      // Always return instant offline gloss for 2-letter words if offline, or enrich online
      const offline = TWO_LETTER_GLOSSES[w]
        ? { word: w, partOfSpeech: '2-letter word', definition: TWO_LETTER_GLOSSES[w], source: 'offline' }
        : null;

      // Try Wiktionary REST API first (best coverage of obscure CSW/SOWPODS words)
      try {
        const res = await fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(w.toLowerCase())}`);
        if (res.ok) {
          const data = await res.json();
          const enEntries = data && Array.isArray(data.en) ? data.en : [];
          for (const entry of enEntries) {
            const defs = entry.definitions || [];
            for (const d of defs) {
              const cleaned = stripHtmlToText(d.definition || '');
              if (cleaned) {
                const result = {
                  word: w,
                  partOfSpeech: entry.partOfSpeech || '',
                  definition: cleaned,
                  source: 'wiktionary'
                };
                this.defCache.set(w, result);
                this._saveDefCacheToStorage();
                return result;
              }
            }
          }
        }
      } catch (_) {
        // Fallback below
      }

      // Fallback to dictionaryapi.dev
      try {
        const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w.toLowerCase())}`);
        if (res.ok) {
          const data = await res.json();
          const meaning = data?.[0]?.meanings?.[0];
          const def = meaning?.definitions?.[0]?.definition;
          if (def) {
            const result = {
              word: w,
              partOfSpeech: meaning.partOfSpeech || '',
              definition: def,
              source: 'dictionaryapi'
            };
            this.defCache.set(w, result);
            this._saveDefCacheToStorage();
            return result;
          }
        }
      } catch (_) {
        // Offline or network error
      }

      return offline;
    }

    /**
     * Find playable words using rack + optional loose board anchor letters.
     * Each anchor letter MUST appear in the word (played through on the board).
     *
     * Options:
     *  - rack: string (e.g. "AEIRST?")
     *  - anchors: string (e.g. "R" or "ST") - letters on board to play through
     *  - startsWith: string
     *  - endsWith: string
     *  - contains: string (contiguous substring on board)
     *  - minLen / maxLen: number
     *  - filter: 'all' | 'two' | 'qnou' | 'vowels' | 'highvalue' | 'bingos'
     *  - sortBy: 'score' | 'length' | 'leave' | 'alpha'
     *  - limit: number
     */
    findWords(opts = {}) {
      if (!this.loaded) return { results: [], totalMatches: 0 };

      const rackStr = (opts.rack || '').toUpperCase().replace(/[^A-Z?*]/g, '');
      const anchorStr = (opts.anchors || '').toUpperCase().replace(/[^A-Z]/g, '');
      const startsWith = (opts.startsWith || '').toUpperCase().replace(/[^A-Z]/g, '');
      const endsWith = (opts.endsWith || '').toUpperCase().replace(/[^A-Z]/g, '');
      const contains = (opts.contains || '').toUpperCase().replace(/[^A-Z]/g, '');
      const filter = opts.filter || 'all';
      const sortBy = opts.sortBy || 'score';
      const limit = opts.limit || 2000;

      // Special browse-without-rack modes for rescue filters
      const hasRack = rackStr.length > 0;
      const rackInfo = letterCounts(rackStr);

      // Required board letters (anchors + startsWith + endsWith + contains are treated as board tiles if user entered them)
      const boardCombined = anchorStr + startsWith + endsWith + contains;
      const boardInfo = letterCounts(boardCombined);

      // Total available pool = rack + board tiles
      const poolCounts = new Uint8Array(26);
      let poolMask = 0;
      for (let i = 0; i < 26; i++) {
        poolCounts[i] = rackInfo.counts[i] + boardInfo.counts[i];
        if (poolCounts[i] > 0) poolMask |= (1 << i);
      }
      const rackBlanks = rackInfo.blanks;
      const totalAvailable = rackStr.length + boardCombined.length;

      let minLen = Math.max(2, opts.minLen || 2);
      let maxLen = Math.min(15, opts.maxLen || (hasRack ? Math.min(15, totalAvailable) : 15));

      if (filter === 'two') {
        minLen = 2;
        maxLen = 2;
      } else if (filter === 'bingos') {
        minLen = Math.max(minLen, 7);
      }

      if (maxLen < minLen) return { results: [], totalMatches: 0 };

      // Anchor requirement mask (every anchor char must be present in sufficient count)
      const reqAnchorCounts = letterCounts(anchorStr).counts;
      const reqAnchorMask = letterCounts(anchorStr).mask;

      const results = [];
      let totalMatches = 0;
      const usedRackCounts = new Uint8Array(26);
      const wordCounts = new Uint8Array(26);

      for (let len = maxLen; len >= minLen; len--) {
        const words = this.wordsByLen[len];
        const masks = this.masksByLen[len];
        if (!words || words.length === 0) continue;

        for (let idx = 0; idx < words.length; idx++) {
          const wMask = masks[idx];

          // Fast bitmask checks!
          if (reqAnchorMask && (wMask & reqAnchorMask) !== reqAnchorMask) continue;
          if (hasRack) {
            const missingBits = wMask & ~poolMask;
            if (missingBits !== 0) {
              if (rackBlanks === 0 || popcount32(missingBits) > rackBlanks) continue;
            }
          }

          const word = words[idx];

          // Quick substring constraints
          if (startsWith && !word.startsWith(startsWith)) continue;
          if (endsWith && !word.endsWith(endsWith)) continue;
          if (contains && word.indexOf(contains) === -1) continue;

          // Rescue filter checks
          if (filter === 'qnou') {
            if (word.indexOf('Q') === -1 || word.indexOf('U') !== -1) continue;
          } else if (filter === 'vowels') {
            let v = 0;
            for (let j = 0; j < len; j++) {
              const ch = word[j];
              if (ch === 'A' || ch === 'E' || ch === 'I' || ch === 'O' || ch === 'U') v++;
            }
            if (v / len < 0.6 || v < 2) continue;
          } else if (filter === 'highvalue') {
            let hasHigh = false;
            for (let j = 0; j < len; j++) {
              const ch = word[j];
              if (ch === 'J' || ch === 'Q' || ch === 'X' || ch === 'Z' || ch === 'K') {
                hasHigh = true;
                break;
              }
            }
            if (!hasHigh) continue;
          }

          // If browsing without a rack (e.g., Hooks & Board or cheat-sheet), still tag board letters!
          if (!hasRack) {
            if (anchorStr.length > 0) {
              wordCounts.fill(0);
              for (let j = 0; j < len; j++) wordCounts[word.charCodeAt(j) - 65]++;
              let anchorOk = true;
              for (let j = 0; j < 26; j++) {
                if (reqAnchorCounts[j] > wordCounts[j]) {
                  anchorOk = false;
                  break;
                }
              }
              if (!anchorOk) continue;
            }

            const posSrc = new Array(len).fill('rack');
            const usedBoardBudget = new Uint8Array(boardInfo.counts);
            if (startsWith) {
              for (let j = 0; j < startsWith.length; j++) {
                if (posSrc[j] === 'rack') {
                  posSrc[j] = 'board';
                  const ci = word.charCodeAt(j) - 65;
                  if (usedBoardBudget[ci] > 0) usedBoardBudget[ci]--;
                }
              }
            }
            if (endsWith) {
              const startPos = len - endsWith.length;
              for (let j = 0; j < endsWith.length; j++) {
                const p = startPos + j;
                if (posSrc[p] === 'rack') {
                  posSrc[p] = 'board';
                  const ci = word.charCodeAt(p) - 65;
                  if (usedBoardBudget[ci] > 0) usedBoardBudget[ci]--;
                }
              }
            }
            if (contains) {
              const cPos = word.indexOf(contains);
              for (let j = 0; j < contains.length; j++) {
                const p = cPos + j;
                if (posSrc[p] === 'rack') {
                  posSrc[p] = 'board';
                  const ci = word.charCodeAt(p) - 65;
                  if (usedBoardBudget[ci] > 0) usedBoardBudget[ci]--;
                }
              }
            }
            for (let j = 0; j < len; j++) {
              if (posSrc[j] === 'board') continue;
              const ci = word.charCodeAt(j) - 65;
              if (usedBoardBudget[ci] > 0) {
                posSrc[j] = 'board';
                usedBoardBudget[ci]--;
              }
            }

            const tiles = [];
            const rackTilesUsed = [];
            let score = 0;
            for (let j = 0; j < len; j++) {
              const ch = word[j];
              const src = posSrc[j];
              const pts = POINTS[ch] || 0;
              score += pts;
              tiles.push({ ch, src, pts, mult: '' });
              if (src === 'rack') rackTilesUsed.push(ch);
            }
            totalMatches++;
            results.push({
              word,
              score,
              baseScore: score,
              isBingo: false,
              rackTilesUsed,
              blanksUsed: 0,
              leaveScore: 0,
              tiles
            });
            continue;
          }

          // Exact letter count verification
          wordCounts.fill(0);
          for (let j = 0; j < len; j++) {
            wordCounts[word.charCodeAt(j) - 65]++;
          }

          // Check required anchor counts
          let ok = true;
          if (anchorStr.length > 0) {
            for (let j = 0; j < 26; j++) {
              if (reqAnchorCounts[j] > wordCounts[j]) {
                ok = false;
                break;
              }
            }
            if (!ok) continue;
          }

          // Determine which positions are board-anchored (startsWith, endsWith, contains, anchors)
          const posSrc = new Array(len).fill('rack');
          const usedBoardBudget = new Uint8Array(boardInfo.counts);

          if (startsWith) {
            for (let j = 0; j < startsWith.length; j++) {
              if (posSrc[j] === 'rack') {
                posSrc[j] = 'board';
                const ci = word.charCodeAt(j) - 65;
                if (usedBoardBudget[ci] > 0) usedBoardBudget[ci]--;
              }
            }
          }
          if (endsWith) {
            const startPos = len - endsWith.length;
            for (let j = 0; j < endsWith.length; j++) {
              const p = startPos + j;
              if (posSrc[p] === 'rack') {
                posSrc[p] = 'board';
                const ci = word.charCodeAt(p) - 65;
                if (usedBoardBudget[ci] > 0) usedBoardBudget[ci]--;
              }
            }
          }
          if (contains) {
            const cPos = word.indexOf(contains);
            for (let j = 0; j < contains.length; j++) {
              const p = cPos + j;
              if (posSrc[p] === 'rack') {
                posSrc[p] = 'board';
                const ci = word.charCodeAt(p) - 65;
                if (usedBoardBudget[ci] > 0) usedBoardBudget[ci]--;
              }
            }
          }
          // Remaining loose anchor letters (mark first matching rack slot as board)
          for (let j = 0; j < len; j++) {
            if (posSrc[j] === 'board') continue;
            const ci = word.charCodeAt(j) - 65;
            if (usedBoardBudget[ci] > 0) {
              posSrc[j] = 'board';
              usedBoardBudget[ci]--;
            }
          }

          // Now verify remaining 'rack' positions can be fulfilled by rackInfo + blanks
          usedRackCounts.fill(0);
          let blanksNeeded = 0;
          let rackUsedCount = 0;

          for (let j = 0; j < len; j++) {
            if (posSrc[j] === 'board') continue;
            const ci = word.charCodeAt(j) - 65;
            if (usedRackCounts[ci] < rackInfo.counts[ci]) {
              usedRackCounts[ci]++;
              rackUsedCount++;
            } else {
              blanksNeeded++;
              if (blanksNeeded > rackBlanks) {
                ok = false;
                break;
              }
              posSrc[j] = 'blank';
              rackUsedCount++;
            }
          }

          if (!ok) continue;
          // Must use at least 1 tile from rack when playing with a rack
          if (rackUsedCount === 0) continue;

          // If user used blanks, optimize so blanks cover the lowest-value needed letter?
          // Wait: blanks are only used when rack doesn't have the letter at all, so the letter
          // assignment is already uniquely forced!
          const isBingo = rackUsedCount >= 7;
          if (filter === 'bingos' && !isBingo) continue;

          let baseScore = 0;
          const tiles = [];
          const rackTilesUsed = [];

          for (let j = 0; j < len; j++) {
            const ch = word[j];
            const src = posSrc[j];
            const pts = src === 'blank' ? 0 : (POINTS[ch] || 0);
            baseScore += pts;
            tiles.push({ ch, src, pts, mult: '' });
            if (src === 'rack') rackTilesUsed.push(ch);
            else if (src === 'blank') rackTilesUsed.push('?');
          }

          const score = baseScore + (isBingo ? 50 : 0);
          const leaveScore = evaluateLeave(rackInfo.counts, rackBlanks, usedRackCounts, blanksNeeded);

          totalMatches++;
          results.push({
            word,
            score,
            baseScore,
            isBingo,
            rackTilesUsed,
            blanksUsed: blanksNeeded,
            leaveScore,
            tiles
          });
        }
      }

      sortResults(results, sortBy);
      return {
        results: sortBy === 'lenAlpha' ? results : results.slice(0, limit),
        totalMatches
      };
    }

    /**
     * Visual Board Slot Pattern Finder with DL/TL/DW/TW Multipliers!
     * slots: Array of { letter: '' | 'A'..'Z', mult: '' | 'DL' | 'TL' | 'DW' | 'TW' }
     * opts: { rack, lockStart, lockEnd, sortBy, limit }
     *
     * Rules:
     * - Fixed board letters (slot.letter !== '') stay anchored in place.
     * - Empty slots (slot.letter === '') are filled by your rack (or blanks).
     * - If lockStart is true, word must start at index 0.
     * - If lockEnd is true, word must end at slots.length - 1.
     * - Otherwise, word can slide anywhere inside the slot strip, MUST cover at least
     *   one fixed board letter (if any exist) and MUST NOT be immediately adjacent to
     *   an uncovered fixed board letter!
     * - Bonus multipliers (DL/TL/DW/TW) only apply to newly placed rack/blank tiles,
     *   just like official Scrabble rules!
     */
    findPatternPlays(slots, opts = {}) {
      if (!this.loaded || !Array.isArray(slots) || slots.length < 2) {
        return { results: [], totalMatches: 0 };
      }

      const rackStr = (opts.rack || '').toUpperCase().replace(/[^A-Z?*]/g, '');
      const lockStart = Boolean(opts.lockStart);
      const lockEnd = Boolean(opts.lockEnd);
      const sortBy = opts.sortBy || 'score';
      const limit = opts.limit || 2000;

      const N = Math.min(15, slots.length);
      const cleanSlots = slots.slice(0, N).map(s => ({
        letter: (s.letter || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1),
        mult: s.mult || ''
      }));

      const hasFixedBoard = cleanSlots.some(s => s.letter !== '');
      const rackInfo = letterCounts(rackStr);
      const rackBlanks = rackInfo.blanks;

      // Enumerate all valid [start, end] windows within the slot strip
      const windows = [];
      for (let start = 0; start < N; start++) {
        if (lockStart && start !== 0) continue;
        // Cannot start right after a fixed board letter (that letter would be part of the word!)
        if (start > 0 && cleanSlots[start - 1].letter !== '') continue;

        for (let end = start + 1; end < N; end++) {
          if (lockEnd && end !== N - 1) continue;
          // Cannot end right before a fixed board letter
          if (end < N - 1 && cleanSlots[end + 1].letter !== '') continue;

          const winLen = end - start + 1;
          let fixedCount = 0;
          let emptyCount = 0;
          let fixedMask = 0;
          for (let p = start; p <= end; p++) {
            if (cleanSlots[p].letter) {
              fixedCount++;
              fixedMask |= (1 << (cleanSlots[p].letter.charCodeAt(0) - 65));
            } else {
              emptyCount++;
            }
          }

          // Must place at least 1 tile from rack, and cannot need more empty slots than rack size
          if (emptyCount === 0) continue;
          if (rackStr.length > 0 && emptyCount > rackStr.length) continue;
          // If there are fixed letters in the strip, word must attach to at least one of them
          if (hasFixedBoard && fixedCount === 0) continue;

          windows.push({ start, end, len: winLen, fixedCount, emptyCount, fixedMask });
        }
      }

      if (windows.length === 0) return { results: [], totalMatches: 0 };

      // Group windows by length for super-fast single pass per word length
      const windowsByLen = new Map();
      for (const w of windows) {
        if (!windowsByLen.has(w.len)) windowsByLen.set(w.len, []);
        windowsByLen.get(w.len).push(w);
      }

      const bestByWord = new Map(); // Keep highest-scoring placement per word
      const usedRackCounts = new Uint8Array(26);

      for (const [len, winList] of windowsByLen.entries()) {
        const words = this.wordsByLen[len];
        const masks = this.masksByLen[len];
        if (!words || words.length === 0) continue;

        for (const win of winList) {
          const poolMask = rackInfo.mask | win.fixedMask;

          for (let idx = 0; idx < words.length; idx++) {
            const wMask = masks[idx];
            if (win.fixedMask && (wMask & win.fixedMask) !== win.fixedMask) continue;
            if (rackStr.length > 0) {
              const missingBits = wMask & ~poolMask;
              if (missingBits !== 0) {
                if (rackBlanks === 0 || popcount32(missingBits) > rackBlanks) continue;
              }
            }

            const word = words[idx];

            // Verify fixed letter positions
            let match = true;
            for (let j = 0; j < len; j++) {
              const fixed = cleanSlots[win.start + j].letter;
              if (fixed && word[j] !== fixed) {
                match = false;
                break;
              }
            }
            if (!match) continue;

            // Verify rack tiles cover all empty slots
            usedRackCounts.fill(0);
            let blanksNeeded = 0;
            let rackUsedCount = 0;
            let wordMult = 1;
            let baseScore = 0;
            const tiles = [];
            const rackTilesUsed = [];

            for (let j = 0; j < len; j++) {
              const slot = cleanSlots[win.start + j];
              const ch = word[j];
              if (slot.letter) {
                const pts = POINTS[ch] || 0;
                baseScore += pts;
                tiles.push({ ch, src: 'board', pts, mult: '' });
              } else {
                const ci = ch.charCodeAt(0) - 65;
                let src = 'rack';
                if (rackStr.length > 0) {
                  if (usedRackCounts[ci] < rackInfo.counts[ci]) {
                    usedRackCounts[ci]++;
                    rackTilesUsed.push(ch);
                  } else {
                    blanksNeeded++;
                    if (blanksNeeded > rackBlanks) {
                      match = false;
                      break;
                    }
                    src = 'blank';
                    rackTilesUsed.push('?');
                  }
                } else {
                  rackTilesUsed.push(ch);
                }

                rackUsedCount++;
                let tilePts = src === 'blank' ? 0 : (POINTS[ch] || 0);
                if (slot.mult === 'DL') tilePts *= 2;
                else if (slot.mult === 'TL') tilePts *= 3;
                else if (slot.mult === 'DW') wordMult *= 2;
                else if (slot.mult === 'TW') wordMult *= 3;

                baseScore += tilePts;
                tiles.push({ ch, src, pts: tilePts, mult: slot.mult });
              }
            }

            if (!match) continue;

            const isBingo = rackUsedCount >= 7;
            const score = baseScore * wordMult + (isBingo ? 50 : 0);
            const leaveScore = rackStr.length > 0
              ? evaluateLeave(rackInfo.counts, rackBlanks, usedRackCounts, blanksNeeded)
              : 0;

            const candidate = {
              word,
              score,
              baseScore: baseScore * wordMult,
              wordMult,
              isBingo,
              rackTilesUsed,
              blanksUsed: blanksNeeded,
              leaveScore,
              tiles,
              slotStart: win.start
            };

            const prev = bestByWord.get(word);
            if (!prev || candidate.score > prev.score) {
              bestByWord.set(word, candidate);
            }
          }
        }
      }

      const results = Array.from(bestByWord.values());
      sortResults(results, sortBy);
      return {
        results: sortBy === 'lenAlpha' ? results : results.slice(0, limit),
        totalMatches: results.length
      };
    }

    /**
     * Hook & Extension Explorer for a word already on the board!
     * Returns:
     *  - isValidWord: boolean
     *  - frontHooks: [{ letter, word, inRack, pts }]
     *  - backHooks: [{ letter, word, inRack, pts }]
     *  - extensions: playable words containing boardWord (from rack + boardWord)
     *  - parallelPairs: per-letter 2-letter cross combos playable from rack!
     */
    exploreHooks(boardWordRaw, rackRaw = '', limit = 80) {
      const boardWord = (boardWordRaw || '').toUpperCase().replace(/[^A-Z]/g, '');
      const rackStr = (rackRaw || '').toUpperCase().replace(/[^A-Z?*]/g, '');
      if (!this.loaded || !boardWord) {
        return { boardWord, isValidWord: false, frontHooks: [], backHooks: [], extensions: [], parallelPairs: [] };
      }

      const rackInfo = letterCounts(rackStr);
      const hasRack = rackStr.length > 0;
      const canPlayLetter = (ch) => {
        if (!hasRack) return true;
        const ci = ch.charCodeAt(0) - 65;
        return rackInfo.counts[ci] > 0 || rackInfo.blanks > 0;
      };

      const frontHooks = [];
      const backHooks = [];
      for (let i = 0; i < 26; i++) {
        const ch = String.fromCharCode(65 + i);
        const fw = ch + boardWord;
        if (this.wordSet.has(fw)) {
          frontHooks.push({
            letter: ch,
            word: fw,
            inRack: hasRack ? canPlayLetter(ch) : false,
            pts: scorePlainWord(fw)
          });
        }
        const bw = boardWord + ch;
        if (this.wordSet.has(bw)) {
          backHooks.push({
            letter: ch,
            word: bw,
            inRack: hasRack ? canPlayLetter(ch) : false,
            pts: scorePlainWord(bw)
          });
        }
      }

      // Sort hooks so letters you actually hold in your rack appear first, then A-Z
      frontHooks.sort((a, b) => (b.inRack - a.inRack) || a.letter.localeCompare(b.letter));
      backHooks.sort((a, b) => (b.inRack - a.inRack) || a.letter.localeCompare(b.letter));

      // Extensions: words strictly longer than boardWord that contain boardWord as a contiguous block
      const extSearch = this.findWords({
        rack: rackStr,
        contains: boardWord,
        minLen: boardWord.length + 1,
        maxLen: Math.min(15, boardWord.length + (hasRack ? rackStr.length : 4)),
        sortBy: 'lenAlpha',
        limit
      });

      // Parallel 2-letter cross combos for each unique letter in boardWord
      const parallelPairs = [];
      const seen = new Set();
      for (let j = 0; j < boardWord.length; j++) {
        const bCh = boardWord[j];
        if (seen.has(bCh)) continue;
        seen.add(bCh);

        const before = [];
        const after = [];
        for (let i = 0; i < 26; i++) {
          const rCh = String.fromCharCode(65 + i);
          if (hasRack && !canPlayLetter(rCh)) continue;
          if (this.twoLetterSet.has(rCh + bCh)) before.push(rCh + bCh);
          if (this.twoLetterSet.has(bCh + rCh)) after.push(bCh + rCh);
        }
        if (before.length > 0 || after.length > 0) {
          parallelPairs.push({ letter: bCh, before, after });
        }
      }

      // Parallel multi-tile plays alongside boardWord (overlapping >= 2 tiles)
      const parallelPlays = hasRack
        ? this.findParallelPlays(boardWord, rackStr, { minOverlap: 2, limit })
        : [];

      return {
        boardWord,
        isValidWord: this.wordSet.has(boardWord),
        frontHooks,
        backHooks,
        extensions: extSearch.results,
        totalExtensions: extSearch.totalMatches,
        parallelPairs,
        parallelPlays
      };
    }

    /**
     * Find words playable from `rackRaw` that can be laid PARALLEL alongside `boardWordRaw`
     * (either immediately before/above or after/below it), overlapping at least `minOverlap`
     * tiles where every touching pair forms a valid 2-letter Scrabble word.
     */
    findParallelPlays(boardWordRaw, rackRaw = '', opts = {}) {
      const boardWord = (boardWordRaw || '').toUpperCase().replace(/[^A-Z]/g, '');
      const rackStr = (rackRaw || '').toUpperCase().replace(/[^A-Z?*]/g, '');
      const minOverlap = Math.max(2, opts.minOverlap || 2);
      if (!this.loaded || boardWord.length < minOverlap || rackStr.length < minOverlap) {
        return [];
      }

      const B = boardWord.length;
      const rackInfo = letterCounts(rackStr);
      const beforeMasks = new Uint32Array(B);
      const afterMasks = new Uint32Array(B);

      for (let p = 0; p < B; p++) {
        const bCh = boardWord[p];
        let bm = 0;
        let am = 0;
        for (let c = 0; c < 26; c++) {
          if (rackInfo.counts[c] === 0 && rackInfo.blanks === 0) continue;
          const rCh = String.fromCharCode(65 + c);
          if (this.twoLetterSet.has(rCh + bCh)) bm |= (1 << c);
          if (this.twoLetterSet.has(bCh + rCh)) am |= (1 << c);
        }
        beforeMasks[p] = bm;
        afterMasks[p] = am;
      }

      // Quick exit if neither side has at least minOverlap consecutive compatible squares
      const hasRun = (masks) => {
        let run = 0;
        for (let p = 0; p < B; p++) {
          run = masks[p] ? run + 1 : 0;
          if (run >= minOverlap) return true;
        }
        return false;
      };
      const canBefore = hasRun(beforeMasks);
      const canAfter = hasRun(afterMasks);
      if (!canBefore && !canAfter) return [];

      // Get all words playable solely from the player's rack
      const rackWords = this.findWords({
        rack: rackStr,
        minLen: minOverlap,
        maxLen: Math.min(15, rackStr.length),
        sortBy: 'lenAlpha'
      }).results;

      const results = [];
      const sides = [];
      if (canBefore) sides.push({ side: 'before', masks: beforeMasks });
      if (canAfter) sides.push({ side: 'after', masks: afterMasks });

      for (let wi = 0; wi < rackWords.length; wi++) {
        const item = rackWords[wi];
        const word = item.word;
        const L = word.length;
        const placements = [];

        for (let si = 0; si < sides.length; si++) {
          const { side, masks } = sides[si];
          const minOff = minOverlap - L;
          const maxOff = B - minOverlap;

          for (let offset = minOff; offset <= maxOff; offset++) {
            const ovStart = offset > 0 ? offset : 0;
            const ovEnd = (offset + L - 1) < (B - 1) ? (offset + L - 1) : (B - 1);
            const overlapCount = ovEnd - ovStart + 1;
            if (overlapCount < minOverlap) continue;

            let valid = true;
            for (let p = ovStart; p <= ovEnd; p++) {
              const chIdx = word.charCodeAt(p - offset) - 65;
              if ((masks[p] & (1 << chIdx)) === 0) {
                valid = false;
                break;
              }
            }
            if (!valid) continue;

            const crossWords = [];
            for (let p = ovStart; p <= ovEnd; p++) {
              const wCh = word[p - offset];
              const bCh = boardWord[p];
              crossWords.push(side === 'before' ? (wCh + bCh) : (bCh + wCh));
            }
            placements.push({ side, offset, overlapCount, crossWords });
          }
        }

        if (placements.length === 0) continue;

        // Sort placements: most overlapping cross-words first, then tightest fit (least overhang), then before before after
        placements.sort((a, b) =>
          (b.overlapCount - a.overlapCount) ||
          ((L - a.overlapCount) - (L - b.overlapCount)) ||
          (a.side === b.side ? (a.offset - b.offset) : (a.side === 'before' ? -1 : 1))
        );

        const best = placements[0];
        results.push({
          ...item,
          isParallelPlay: true,
          boardWord,
          side: best.side,
          offset: best.offset,
          overlapCount: best.overlapCount,
          crossWords: best.crossWords,
          placements
        });
      }

      // Most cross-words first, then shorter/snappier words counting up, then alphabetical A-Z
      results.sort((a, b) =>
        (b.overlapCount - a.overlapCount) ||
        (a.word.length - b.word.length) ||
        (a.word < b.word ? -1 : (a.word > b.word ? 1 : 0))
      );

      return results;
    }
  }

  function scorePlainWord(word) {
    let s = 0;
    for (let i = 0; i < word.length; i++) s += (POINTS[word[i]] || 0);
    return s;
  }

  function sortResults(results, sortBy) {
    if (sortBy === 'lenAlpha') {
      results.sort((a, b) => (a.word.length - b.word.length) || a.word.localeCompare(b.word));
    } else if (sortBy === 'length') {
      results.sort((a, b) => (b.word.length - a.word.length) || (b.score - a.score) || a.word.localeCompare(b.word));
    } else if (sortBy === 'leave') {
      results.sort((a, b) => ((b.score + b.leaveScore) - (a.score + a.leaveScore)) || (b.score - a.score));
    } else if (sortBy === 'alpha') {
      results.sort((a, b) => a.word.localeCompare(b.word));
    } else {
      // Highest score first, then longest, then best rack leave
      results.sort((a, b) => (b.score - a.score) || (b.word.length - a.word.length) || (b.leaveScore - a.leaveScore));
    }
  }

  function stripHtmlToText(html) {
    if (!html) return '';
    if (typeof document !== 'undefined') {
      const div = document.createElement('div');
      div.innerHTML = html;
      return (div.textContent || div.innerText || '').replace(/\s+/g, ' ').trim();
    }
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  global.ScrabbleDictionary = ScrabbleDictionary;
  global.SCRABBLE_TWO_LETTER_GLOSSES = TWO_LETTER_GLOSSES;
})(typeof window !== 'undefined' ? window : globalThis);

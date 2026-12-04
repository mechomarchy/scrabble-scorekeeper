/* ==========================================================================
   LIVE TWO-TO-FOUR PHONE SYNC ENGINE (FIREBASE REALTIME DATABASE REST + SSE)
   - Zero external SDK / zero build step — pure fetch() + native EventSource
   - Supports 1 Scorekeeper (Host) + 1 to 3 Players (Mom, Sister, etc.)
   - Automatically reconnects when mobile phones wake from sleep
   - Gracefully falls back to 100% local offline mode when unconfigured/offline
   ========================================================================== */
(function (global) {
  'use strict';

  const SYNC_CONFIG_KEY = 'scrabble_sync_config_v1';

  // Pre-configured Firebase Realtime Database URL for Carl & family
  const DEFAULT_FIREBASE_URL = 'https://scrabble-scorekeeper-9949c-default-rtdb.firebaseio.com';

  function generateDeviceId() {
    return 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function normalizeDbUrl(raw) {
    let s = (raw || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    s = s.replace(/\/+$/, '');
    // Strip trailing .json or path if user accidentally copied a sub-path
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
        return '';
      }
      return u.origin;
    } catch (_) {
      return '';
    }
  }

  function normalizeRoomCode(raw) {
    return (raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
  }

  class ScrabbleSyncManager {
    constructor(callbacks = {}) {
      this.onRemoteState = callbacks.onRemoteState || (() => {});
      this.onPendingPlay = callbacks.onPendingPlay || (() => {});
      this.onStatusChange = callbacks.onStatusChange || (() => {});
      this.getLocalSharedState = callbacks.getLocalSharedState || (() => null);

      this.config = this._loadConfig();
      this.status = 'local'; // 'local' | 'connecting' | 'live' | 'offline' | 'error'
      this.statusMessage = 'Local device only';
      this.lastSyncAt = null;
      this.localRevision = 0;
      this._lastHandledPendingId = this._loadLastPendingId();

      this._eventSource = null;
      this._pushTimer = null;
      this._reconnectTimer = null;
      this._pollTimer = null;
      this._reconnectDelay = 1500;
      this._pendingPush = false;

      this._bindLifecycleEvents();
    }

    _loadConfig() {
      const defaults = {
        dbUrl: normalizeDbUrl(DEFAULT_FIREBASE_URL),
        roomCode: '',
        role: 'host', // 'host' (Scorekeeper) | 'player' (Mom/Sister)
        enabled: false,
        deviceId: generateDeviceId()
      };
      try {
        const raw = localStorage.getItem(SYNC_CONFIG_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            ...defaults,
            ...parsed,
            dbUrl: normalizeDbUrl(parsed.dbUrl || DEFAULT_FIREBASE_URL),
            roomCode: normalizeRoomCode(parsed.roomCode || ''),
            role: parsed.role === 'player' ? 'player' : 'host',
            deviceId: parsed.deviceId || defaults.deviceId
          };
        }
      } catch (_) {}
      return defaults;
    }

    _saveConfig() {
      try {
        localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(this.config));
      } catch (_) {}
    }

    _loadLastPendingId() {
      try {
        return localStorage.getItem('scrabble_last_pending_id_v1') || '';
      } catch (_) {
        return '';
      }
    }

    _saveLastPendingId(id) {
      this._lastHandledPendingId = id || '';
      try {
        localStorage.setItem('scrabble_last_pending_id_v1', this._lastHandledPendingId);
      } catch (_) {}
    }

    getPendingPlayUrl() {
      if (!this.config.dbUrl || !this.config.roomCode) return '';
      return `${this.config.dbUrl}/scrabble_rooms/${encodeURIComponent(this.config.roomCode)}/pendingPlay.json`;
    }

    async sendPendingPlay({ word, isBingo = false }) {
      if (!this.isConfigured()) return { ok: false, localOnly: true };
      const url = this.getPendingPlayUrl();
      if (!url) return { ok: false, localOnly: true };

      const payload = {
        id: 'pp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        word: (word || '').toUpperCase().replace(/[^A-Z]/g, ''),
        isBingo: Boolean(isBingo),
        sentAt: Date.now(),
        sentBy: this.config.deviceId
      };
      if (!payload.word) return { ok: false };

      try {
        const res = await fetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
        return { ok: true, payload };
      } catch (_) {
        return { ok: false, error: 'Offline' };
      }
    }

    async clearPendingPlay() {
      const url = this.getPendingPlayUrl();
      if (!url || !this.isConfigured()) return;
      try {
        await fetch(url, { method: 'DELETE' });
      } catch (_) {}
    }

    _maybeDeliverPendingPlay(pending) {
      if (this.config.role !== 'host') return;
      if (!pending || !pending.id || !pending.word) return;
      if (pending.sentBy === this.config.deviceId) return;
      if (pending.id === this._lastHandledPendingId) return;

      this._saveLastPendingId(pending.id);
      this.onPendingPlay(pending);
      this.clearPendingPlay();
    }

    /**
     * Check URL query parameters (?db=...&room=...&role=player) on startup
     * so Mom or Sister can tap a texted invite link and be synced automatically!
     */
    applyInviteFromUrl() {
      try {
        const params = new URLSearchParams(window.location.search);
        const roomParam = normalizeRoomCode(params.get('room') || '');
        const dbParam = normalizeDbUrl(params.get('db') || '');
        const roleParam = params.get('role');

        if (!roomParam && !dbParam && !roleParam) return { applied: false };

        if (dbParam) this.config.dbUrl = dbParam;
        if (roomParam) this.config.roomCode = roomParam;
        if (roleParam === 'player' || roleParam === 'host') {
          this.config.role = roleParam;
        }
        if (this.config.dbUrl && this.config.roomCode) {
          this.config.enabled = true;
        }
        this._saveConfig();

        // Clean URL bar slightly only if not needed — actually keep params if user might bookmark?
        // Stripping ?db= keeps the address bar tidy while localStorage holds config.
        if (window.history && window.history.replaceState) {
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState({}, document.title, cleanUrl);
        }

        return {
          applied: true,
          role: this.config.role,
          roomCode: this.config.roomCode,
          enabled: this.config.enabled
        };
      } catch (_) {
        return { applied: false };
      }
    }

    parseInviteLink(inputStr) {
      const trimmed = (inputStr || '').trim();
      if (!trimmed) return null;
      try {
        const u = new URL(trimmed);
        const db = normalizeDbUrl(u.searchParams.get('db') || '');
        const room = normalizeRoomCode(u.searchParams.get('room') || '');
        const role = u.searchParams.get('role') === 'host' ? 'host' : 'player';
        if (room) return { dbUrl: db, roomCode: room, role };
      } catch (_) {}
      return null;
    }

    buildInviteLink(role = 'player') {
      if (!this.config.dbUrl || !this.config.roomCode) return '';
      const base = window.location.origin + window.location.pathname;
      const params = new URLSearchParams({
        room: this.config.roomCode,
        role
      });
      // Only include db= in the link if using a custom non-default database
      if (this.config.dbUrl !== normalizeDbUrl(DEFAULT_FIREBASE_URL)) {
        params.set('db', this.config.dbUrl);
      }
      return `${base}?${params.toString()}`;
    }

    isPlayerMode() {
      return this.config.role === 'player';
    }

    isConfigured() {
      return Boolean(this.config.enabled && this.config.dbUrl && this.config.roomCode);
    }

    getEndpointUrl() {
      if (!this.config.dbUrl || !this.config.roomCode) return '';
      return `${this.config.dbUrl}/scrabble_rooms/${encodeURIComponent(this.config.roomCode)}.json`;
    }

    _setStatus(status, message) {
      this.status = status;
      this.statusMessage = message;
      this.onStatusChange({
        status: this.status,
        message: this.statusMessage,
        role: this.config.role,
        roomCode: this.config.roomCode,
        enabled: this.isConfigured(),
        lastSyncAt: this.lastSyncAt
      });
    }

    setRole(role) {
      this.config.role = role === 'player' ? 'player' : 'host';
      this._saveConfig();
      this._setStatus(this.status, this.statusMessage);
    }

    async configure({ dbUrl, roomCode, role, enabled }) {
      const cleanDb = normalizeDbUrl(dbUrl || this.config.dbUrl || DEFAULT_FIREBASE_URL);
      const cleanRoom = normalizeRoomCode(roomCode || this.config.roomCode || generateRoomCode());
      const cleanRole = role === 'player' ? 'player' : 'host';

      this.config.dbUrl = cleanDb;
      this.config.roomCode = cleanRoom;
      this.config.role = cleanRole;
      this.config.enabled = Boolean(enabled && cleanDb && cleanRoom);
      this._saveConfig();

      this.disconnect();

      if (!this.isConfigured()) {
        this._setStatus('local', 'Local device only');
        return { ok: true, mode: 'local' };
      }

      const test = await this.connect();
      return test;
    }

    disconnect(disable = false) {
      if (this._eventSource) {
        try { this._eventSource.close(); } catch (_) {}
        this._eventSource = null;
      }
      if (this._reconnectTimer) {
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
      }
      if (this._pollTimer) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
      }
      if (this._pushTimer) {
        clearTimeout(this._pushTimer);
        this._pushTimer = null;
      }
      if (disable) {
        this.config.enabled = false;
        this._saveConfig();
        this._setStatus('local', 'Local device only');
      }
    }

    async connect() {
      if (!this.isConfigured()) {
        this._setStatus('local', 'Local device only');
        return { ok: true, mode: 'local' };
      }

      this._setStatus('connecting', `Connecting to room ${this.config.roomCode}…`);

      // Step 1: Immediate REST GET to validate connection & fetch latest state
      const pullResult = await this.pullNow();
      if (!pullResult.ok) {
        if (!navigator.onLine) {
          this._setStatus('offline', 'Offline — will sync when reconnected');
        } else {
          this._setStatus('error', pullResult.error || 'Could not reach Firebase database');
        }
        this._scheduleReconnect();
        return pullResult;
      }

      // If we're host and the room is brand-new/empty, publish our current local state immediately
      if (this.config.role === 'host' && !pullResult.hasData) {
        await this.pushNow();
      }

      // Step 2: Open live SSE stream for instant sub-second updates
      this._openStream();

      // Step 3: Gentle background heartbeat check every 25s (resilient if mobile OS throttles SSE)
      if (this._pollTimer) clearInterval(this._pollTimer);
      this._pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine && this.isConfigured()) {
          this.pullNow(true);
        }
      }, 25000);

      return { ok: true, hasData: pullResult.hasData };
    }

    async pullNow(silent = false) {
      const url = this.getEndpointUrl();
      if (!url) return { ok: false, error: 'Missing database URL or room code' };

      try {
        const res = await fetch(url, { method: 'GET', cache: 'no-store' });
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            return { ok: false, error: 'Permission denied — check Firebase Realtime Database rules' };
          }
          return { ok: false, error: `Database returned HTTP ${res.status}` };
        }
        const data = await res.json();
        this.lastSyncAt = Date.now();
        if (!silent) {
          this._setStatus('live', `Synced • Room ${this.config.roomCode}`);
        }
        if (data && typeof data === 'object' && Array.isArray(data.players)) {
          this._handleIncomingData(data);
          return { ok: true, hasData: true };
        }
        return { ok: true, hasData: false };
      } catch (err) {
        return { ok: false, error: navigator.onLine ? 'Network error reaching Firebase' : 'Offline' };
      }
    }

    _openStream() {
      const url = this.getEndpointUrl();
      if (!url || typeof EventSource === 'undefined') return;

      if (this._eventSource) {
        try { this._eventSource.close(); } catch (_) {}
      }

      try {
        const es = new EventSource(url);
        this._eventSource = es;

        es.addEventListener('open', () => {
          this._reconnectDelay = 1500;
          this._setStatus('live', `Live • Room ${this.config.roomCode}`);
        });

        es.addEventListener('put', (evt) => {
          try {
            const payload = JSON.parse(evt.data);
            this.lastSyncAt = Date.now();
            if (payload && payload.path === '/pendingPlay') {
              if (payload.data) this._maybeDeliverPendingPlay(payload.data);
            } else if (payload && payload.path === '/' && payload.data && Array.isArray(payload.data.players)) {
              this._handleIncomingData(payload.data);
            } else if (payload && payload.path && payload.path !== '/') {
              // Sub-path update — fetch clean full snapshot
              this.pullNow(true);
            }
          } catch (_) {}
        });

        es.addEventListener('patch', () => {
          this.pullNow(true);
        });

        es.addEventListener('cancel', () => {
          this._setStatus('error', 'Database access revoked — check Firebase rules');
        });

        es.onerror = () => {
          if (!this.isConfigured()) return;
          if (!navigator.onLine) {
            this._setStatus('offline', 'Offline — will sync automatically');
          } else {
            this._setStatus('connecting', 'Reconnecting live sync…');
          }
          try { es.close(); } catch (_) {}
          this._eventSource = null;
          this._scheduleReconnect();
        };
      } catch (_) {
        this._scheduleReconnect();
      }
    }

    _scheduleReconnect() {
      if (!this.isConfigured()) return;
      if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
      const delay = this._reconnectDelay;
      this._reconnectDelay = Math.min(15000, Math.round(this._reconnectDelay * 1.6));
      this._reconnectTimer = setTimeout(() => {
        if (this.isConfigured() && navigator.onLine) {
          this.connect();
        }
      }, delay);
    }

    _handleIncomingData(data) {
      if (!data) return;
      if (data.pendingPlay) {
        this._maybeDeliverPendingPlay(data.pendingPlay);
      }
      if (!Array.isArray(data.players) || data.players.length < 2) return;

      // Ignore our own echoes
      const rev = Number(data.revision) || 0;
      if (data.updatedBy === this.config.deviceId && rev <= this.localRevision) {
        return;
      }

      if (rev > this.localRevision) {
        this.localRevision = rev;
      }

      // Normalize Firebase arrays (Firebase sometimes strips empty arrays, so ensure entries/usedLetters exist)
      const normalized = {
        players: data.players.filter(Boolean).map((p, idx) => ({
          id: p.id || `p${idx + 1}`,
          name: p.name || `Player ${idx + 1}`,
          entries: Array.isArray(p.entries)
            ? p.entries.filter(Boolean).map(e => ({
                ...e,
                usedLetters: Array.isArray(e.usedLetters) ? e.usedLetters : []
              }))
            : []
        })),
        activePlayerIndex: Math.max(0, Math.min((data.players.length || 2) - 1, Number(data.activePlayerIndex) || 0)),
        turnHistory: Array.isArray(data.turnHistory) ? data.turnHistory.filter(Boolean) : [],
        autoDeductTiles: data.autoDeductTiles !== false,
        manualBagAdjustments: (data.manualBagAdjustments && typeof data.manualBagAdjustments === 'object')
          ? data.manualBagAdjustments
          : {},
        pastGames: Array.isArray(data.pastGames) ? data.pastGames.filter(Boolean) : []
      };

      this.onRemoteState(normalized, data);
    }

    schedulePush() {
      if (!this.isConfigured() || this.config.role !== 'host') return;
      this._pendingPush = true;
      if (this._pushTimer) clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => {
        this.pushNow();
      }, 150);
    }

    async pushNow() {
      if (!this.isConfigured() || this.config.role !== 'host') return { ok: false };
      const url = this.getEndpointUrl();
      const shared = this.getLocalSharedState();
      if (!url || !shared) return { ok: false };

      if (!navigator.onLine) {
        this._pendingPush = true;
        this._setStatus('offline', 'Offline — changes queued');
        return { ok: false, error: 'Offline' };
      }

      this.localRevision = Math.max(this.localRevision + 1, Date.now());
      const payload = {
        ...shared,
        revision: this.localRevision,
        updatedAt: Date.now(),
        updatedBy: this.config.deviceId
      };

      try {
        const res = await fetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          this._setStatus('error', `Sync save failed (HTTP ${res.status})`);
          return { ok: false, error: `HTTP ${res.status}` };
        }
        this._pendingPush = false;
        this.lastSyncAt = Date.now();
        this._setStatus('live', `Live • Room ${this.config.roomCode}`);
        return { ok: true };
      } catch (_) {
        this._pendingPush = true;
        this._setStatus('offline', 'Offline — will sync when online');
        return { ok: false };
      }
    }

    _bindLifecycleEvents() {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.isConfigured()) {
          if (this._pendingPush && this.config.role === 'host') {
            this.pushNow();
          } else {
            this.pullNow(true);
          }
          if (!this._eventSource || this._eventSource.readyState === EventSource.CLOSED) {
            this._openStream();
          }
        }
      });

      window.addEventListener('online', () => {
        if (!this.isConfigured()) return;
        if (this._pendingPush && this.config.role === 'host') {
          this.pushNow();
        }
        this.connect();
      });

      window.addEventListener('offline', () => {
        if (this.isConfigured()) {
          this._setStatus('offline', 'Offline — local mode active');
        }
      });
    }
  }

  global.ScrabbleSyncManager = ScrabbleSyncManager;
  global.generateScrabbleRoomCode = generateRoomCode;
  global.normalizeFirebaseDbUrl = normalizeDbUrl;
  global.normalizeScrabbleRoomCode = normalizeRoomCode;
})(typeof window !== 'undefined' ? window : globalThis);

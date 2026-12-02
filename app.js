(function () {
  'use strict';

  const core = window.YTPortCore;
  const musicCore = window.PortMusicCore;
  if (!core) {
    console.error('YTPortCore failed to load');
    return;
  }

  const STORAGE_KEYS = {
    clientId: 'yt_port_client_id_v1',
    clientIds: 'yt_port_client_ids_v1',
    likedMode: 'yt_port_liked_mode_v1',
    legacyData: 'yt_port_saved_data_v1',
    appMode: 'port_active_platform_v1',
    musicDir: 'port_music_direction_v1',
    spotifyClientId: 'port_spotify_client_id_v1',
    spotifyPkceVerifier: 'port_spotify_pkce_verifier_v1',
    spotifyPkceRole: 'port_spotify_pkce_role_v1',
    spotifyPkceState: 'port_spotify_pkce_state_v1',
    musicData: 'port_music_data_v1',
  };

  const DEFAULT_CLIENT_ID =
    '198667858252-ltpaevka8uujg41pgg6rr5jf0vgg93dc.apps.googleusercontent.com';
  const DEFAULT_SPOTIFY_CLIENT_ID = '3d0cf7003f504a659c8bb3e2563d2690';

  const IDB_NAME = 'yt_port_db_v1';
  const IDB_STORE = 'state';
  const IDB_KEY = 'portData';
  const PAGE_SIZE = 100;

  const SCOPES = {
    read: 'https://www.googleapis.com/auth/youtube.readonly',
    write: 'https://www.googleapis.com/auth/youtube',
  };

  const state = {
    appMode: 'youtube', // 'youtube' | 'music'
    musicDir: 'yandex_to_spotify', // 'yandex_to_spotify' | 'spotify_to_yandex'
    clientId: DEFAULT_CLIENT_ID,
    clientIds: [DEFAULT_CLIENT_ID],
    spotifyClientId: DEFAULT_SPOTIFY_CLIENT_ID,
    spotifyToken: '',
    spotifyUser: null,
    portData: core.createEmptyPortData(),
    musicData: musicCore ? musicCore.createEmptyMusicData('yandex') : { playlists: [], likedTracks: [] },
    activeTab: 'subs',
    searchQuery: '',
    visibleLimit: PAGE_SIZE,
    expandedPlaylists: new Set(),
    playlistItemLimits: new Map(),
    likedMode: 'playlist',
    targetToken: '',
    targetChannel: null,
    isRunning: false,
    isLoadingSource: false,
    isConnectingTarget: false,
    abortController: null,
    logs: [],
  };

  const els = {
    modeYoutubeBtn: document.getElementById('modeYoutubeBtn'),
    modeMusicBtn: document.getElementById('modeMusicBtn'),
    ytLeftCol: document.getElementById('ytLeftCol'),
    ytRightCol: document.getElementById('ytRightCol'),
    ytActionDock: document.getElementById('ytActionDock'),
    musicLeftCol: document.getElementById('musicLeftCol'),
    musicRightCol: document.getElementById('musicRightCol'),
    musicActionDock: document.getElementById('musicActionDock'),

    fileProtocolBanner: document.getElementById('fileProtocolBanner'),
    globalAlert: document.getElementById('globalAlert'),
    globalAlertText: document.getElementById('globalAlertText'),
    btnCloseAlert: document.getElementById('btnCloseAlert'),

    orbCanvas: document.getElementById('orbCanvas'),
    orbPct: document.getElementById('orbPct'),
    orbStatusLine: document.getElementById('orbStatusLine'),
    progressTrack: document.getElementById('progressTrack'),
    progressFill: document.getElementById('progressFill'),

    btnOpenOAuthModal: document.getElementById('btnOpenOAuthModal'),
    btnCloseOAuthModal: document.getElementById('btnCloseOAuthModal'),
    modalOAuth: document.getElementById('modalOAuth'),
    oauthTabYt: document.getElementById('oauthTabYt'),
    oauthTabSp: document.getElementById('oauthTabSp'),
    oauthTabYm: document.getElementById('oauthTabYm'),
    oauthPaneYt: document.getElementById('oauthPaneYt'),
    oauthPaneSp: document.getElementById('oauthPaneSp'),
    oauthPaneYm: document.getElementById('oauthPaneYm'),
    oauthClientIdInput: document.getElementById('oauthClientIdInput'),
    btnSaveClientId: document.getElementById('btnSaveClientId'),
    savedClientsList: document.getElementById('savedClientsList'),
    currentOriginCode: document.getElementById('currentOriginCode'),
    btnCopyOrigin: document.getElementById('btnCopyOrigin'),
    spotifyClientIdInput: document.getElementById('spotifyClientIdInput'),
    btnSaveSpotifyClientId: document.getElementById('btnSaveSpotifyClientId'),
    spotifyRedirectCode: document.getElementById('spotifyRedirectCode'),
    btnCopySpotifyRedirect: document.getElementById('btnCopySpotifyRedirect'),

    btnOpenMenuModal: document.getElementById('btnOpenMenuModal'),
    btnCloseMenu: document.getElementById('btnCloseMenu'),
    modalMenu: document.getElementById('modalMenu'),
    optExportSubs: document.getElementById('optExportSubs'),
    optExportPlaylists: document.getElementById('optExportPlaylists'),
    optExportLiked: document.getElementById('optExportLiked'),
    menuQuotaSummary: document.getElementById('menuQuotaSummary'),
    btnOpenExplorerMenu: document.getElementById('btnOpenExplorerMenu'),
    btnDownloadJsonMenu: document.getElementById('btnDownloadJsonMenu'),
    btnResetAll: document.getElementById('btnResetAll'),

    btnLoadSourceOAuth: document.getElementById('btnLoadSourceOAuth'),
    sourceDot: document.getElementById('sourceDot'),
    sourceChannelChip: document.getElementById('sourceChannelChip'),
    sourceChannelAvatar: document.getElementById('sourceChannelAvatar'),
    sourceChannelName: document.getElementById('sourceChannelName'),
    btnOpenExplorer: document.getElementById('btnOpenExplorer'),
    sourceTileSub: document.getElementById('sourceTileSub'),

    sourceDropTile: document.getElementById('sourceDropTile'),
    dropSubText: document.getElementById('dropSubText'),
    fileInput: document.getElementById('fileInput'),

    btnConnectTarget: document.getElementById('btnConnectTarget'),
    targetDot: document.getElementById('targetDot'),
    targetChannelChip: document.getElementById('targetChannelChip'),
    targetChannelAvatar: document.getElementById('targetChannelAvatar'),
    targetChannelName: document.getElementById('targetChannelName'),
    sameChannelWarning: document.getElementById('sameChannelWarning'),
    targetTileSub: document.getElementById('targetTileSub'),

    btnStartTransfer: document.getElementById('btnStartTransfer'),
    btnPauseTransfer: document.getElementById('btnPauseTransfer'),
    btnToggleLog: document.getElementById('btnToggleLog'),
    logBox: document.getElementById('logBox'),

    // Music DOM
    btnMusicSourceAction: document.getElementById('btnMusicSourceAction'),
    musicSourceDot: document.getElementById('musicSourceDot'),
    musicSourceChip: document.getElementById('musicSourceChip'),
    musicSourceAvatar: document.getElementById('musicSourceAvatar'),
    musicSourceUser: document.getElementById('musicSourceUser'),
    btnOpenMusicStats: document.getElementById('btnOpenMusicStats'),
    musicSourceTitle: document.getElementById('musicSourceTitle'),
    musicSourceSub: document.getElementById('musicSourceSub'),
    musicDropTile: document.getElementById('musicDropTile'),
    musicDropSub: document.getElementById('musicDropSub'),
    musicFileInput: document.getElementById('musicFileInput'),

    btnMusicTargetAction: document.getElementById('btnMusicTargetAction'),
    musicTargetDot: document.getElementById('musicTargetDot'),
    musicTargetChip: document.getElementById('musicTargetChip'),
    musicTargetAvatar: document.getElementById('musicTargetAvatar'),
    musicTargetUser: document.getElementById('musicTargetUser'),
    musicTargetTitle: document.getElementById('musicTargetTitle'),
    musicTargetSub: document.getElementById('musicTargetSub'),

    btnSwapMusicDir: document.getElementById('btnSwapMusicDir'),
    btnStartMusicTransfer: document.getElementById('btnStartMusicTransfer'),
    btnPauseMusicTransfer: document.getElementById('btnPauseMusicTransfer'),
    btnToggleMusicLog: document.getElementById('btnToggleMusicLog'),

    modalMusicPaste: document.getElementById('modalMusicPaste'),
    btnCloseMusicPaste: document.getElementById('btnCloseMusicPaste'),
    musicPasteTextarea: document.getElementById('musicPasteTextarea'),
    musicPastePreview: document.getElementById('musicPastePreview'),
    btnApplyMusicPaste: document.getElementById('btnApplyMusicPaste'),

    modalMusicExport: document.getElementById('modalMusicExport'),
    btnCloseMusicExport: document.getElementById('btnCloseMusicExport'),
    musicExportSummary: document.getElementById('musicExportSummary'),
    btnDownloadMusicTxt: document.getElementById('btnDownloadMusicTxt'),
    btnDownloadMusicCsv: document.getElementById('btnDownloadMusicCsv'),
    btnDownloadMusicJson: document.getElementById('btnDownloadMusicJson'),
    btnCopyMusicTxt: document.getElementById('btnCopyMusicTxt'),

    modalExplorer: document.getElementById('modalExplorer'),
    btnCloseExplorer: document.getElementById('btnCloseExplorer'),
    tabSubs: document.getElementById('tabSubs'),
    tabPlaylists: document.getElementById('tabPlaylists'),
    tabLiked: document.getElementById('tabLiked'),
    countSubs: document.getElementById('countSubs'),
    countPlaylists: document.getElementById('countPlaylists'),
    countLiked: document.getElementById('countLiked'),
    btnSelectAllTab: document.getElementById('btnSelectAllTab'),
    btnDeselectAllTab: document.getElementById('btnDeselectAllTab'),
    searchFilterInput: document.getElementById('searchFilterInput'),
    likedModeBox: document.getElementById('likedModeBox'),
    listContainer: document.getElementById('listContainer'),
    optSkipExistingSubs: document.getElementById('optSkipExistingSubs'),
    optMergePlaylists: document.getElementById('optMergePlaylists'),
    optForcePrivate: document.getElementById('optForcePrivate'),
    optMaxOpsPerRun: document.getElementById('optMaxOpsPerRun'),
  };

  const orb = window.YTPortOrb ? window.YTPortOrb.createPlasmaOrb(els.orbCanvas) : null;

  /* --- IndexedDB persistence --- */
  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePortDataDB(data) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(data, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch (_) {
      try {
        localStorage.setItem(STORAGE_KEYS.legacyData, JSON.stringify(data));
      } catch (__) {}
    }
  }

  async function loadPortDataDB() {
    try {
      const db = await openDb();
      const val = await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (val) return val;
    } catch (_) {}

    const legacy = localStorage.getItem(STORAGE_KEYS.legacyData);
    if (legacy) {
      try {
        return JSON.parse(legacy);
      } catch (_) {}
    }
    return null;
  }

  async function clearPortDataDB() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch (_) {}
    localStorage.removeItem(STORAGE_KEYS.legacyData);
  }

  function saveMusicDataLocal() {
    try {
      localStorage.setItem(STORAGE_KEYS.musicData, JSON.stringify(state.musicData));
    } catch (_) {}
  }

  function hasAnyData(data = state.portData) {
    return (
      data.subscriptions.length > 0 ||
      data.playlists.length > 0 ||
      data.likedVideos.length > 0
    );
  }

  function hasAnyMusicData(data = state.musicData) {
    return (data.playlists && data.playlists.length > 0) || (data.likedTracks && data.likedTracks.length > 0);
  }

  function countMusicTracks(data = state.musicData) {
    const plCount = (data.playlists || []).reduce((acc, p) => acc + (p.tracks ? p.tracks.length : 0), 0);
    return plCount + (data.likedTracks ? data.likedTracks.length : 0);
  }

  function showAlert(message, type = 'warn') {
    els.globalAlertText.textContent = message;
    els.globalAlert.className = `banner ${type}`;
    els.globalAlert.classList.remove('hidden');
  }

  function hideAlert() {
    els.globalAlert.classList.add('hidden');
  }

  function setOrbReadout({ pct = null, line = null, mode = null } = {}) {
    if (pct !== null) els.orbPct.textContent = pct;
    if (line !== null) els.orbStatusLine.textContent = line;
    if (mode && orb) orb.setMode(mode);
  }

  function formatErrorMessage(err, fallback = 'Произошла ошибка.') {
    if (err && (err.isQuotaExceeded || (err.status === 403 && /quota/i.test(err.message || '')))) {
      return 'Дневная квота YouTube API (10 000 ед./день, ~200 операций) исчерпана. Прогресс сохранён — квота обновится завтра в 10:00–11:00 МСК, или добавьте ещё один Client ID в ⓘ чтобы продолжить сейчас.';
    }
    const raw = (err && err.message) || fallback;
    return String(raw).replace(/<[^>]*>/g, '').trim();
  }

  function downloadFile(content, filename, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadJsonBackup(prefix = 'port-backup') {
    const isMusic = state.appMode === 'music';
    const payload = JSON.stringify(isMusic ? state.musicData : state.portData, null, 2);
    downloadFile(
      payload,
      `${prefix}-${isMusic ? 'music-' : ''}${new Date().toISOString().slice(0, 10)}.json`,
      'application/json;charset=utf-8'
    );
  }

  function requestGoogleToken(scope) {
    return new Promise((resolve, reject) => {
      const clientId = state.clientId.trim();
      if (!clientId) {
        reject(new Error('Добавьте Google OAuth Client ID в настройках (ⓘ вверху слева).'));
        return;
      }
      if (window.location.protocol === 'file:') {
        reject(
          new Error(
            'Google OAuth не работает с file://. Откройте сайт по HTTPS или через локальный сервер.'
          )
        );
        return;
      }
      if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
        reject(
          new Error(
            'Google Identity Services ещё не загрузился или заблокирован блокировщиком.'
          )
        );
        return;
      }

      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope,
        callback: (resp) => {
          if (resp && resp.error) {
            reject(new Error(resp.error_description || resp.error));
          } else if (resp && resp.access_token) {
            resolve(resp.access_token);
          } else {
            reject(new Error('Не удалось получить OAuth access token.'));
          }
        },
        error_callback: (err) => {
          reject(new Error((err && err.message) || 'Окно авторизации Google было закрыто.'));
        },
      });

      tokenClient.requestAccessToken({ prompt: 'select_account' });
    });
  }

  function getSpotifyRedirectUri() {
    return `${window.location.origin}${window.location.pathname}`;
  }

  async function startSpotifyOAuth(role) {
    if (!musicCore) return;
    const clientId = state.spotifyClientId.trim();
    if (!clientId) {
      openOAuthTab('sp');
      openModal(els.modalOAuth);
      showAlert('Укажите ваш Spotify Client ID во вкладке Spotify (ⓘ).', 'warn');
      return;
    }
    if (window.location.protocol === 'file:') {
      showAlert('Spotify OAuth работает только по HTTPS или http://localhost.', 'warn');
      return;
    }

    const { verifier, challenge } = await musicCore.createPkcePair();
    const stateToken = Math.random().toString(36).slice(2);
    localStorage.setItem(STORAGE_KEYS.spotifyPkceVerifier, verifier);
    localStorage.setItem(STORAGE_KEYS.spotifyPkceRole, role);
    localStorage.setItem(STORAGE_KEYS.spotifyPkceState, stateToken);
    localStorage.setItem(STORAGE_KEYS.appMode, 'music');
    localStorage.setItem(STORAGE_KEYS.musicDir, state.musicDir);

    const authUrl = musicCore.buildSpotifyAuthUrl({
      clientId,
      redirectUri: getSpotifyRedirectUri(),
      codeChallenge: challenge,
      stateToken,
    });
    window.location.assign(authUrl);
  }

  async function handleSpotifyCallbackIfPresent() {
    if (!musicCore) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const errParam = params.get('error');
    if (!code && !errParam) return;

    const cleanUrl = `${window.location.origin}${window.location.pathname}`;
    window.history.replaceState({}, document.title, cleanUrl);

    if (errParam) {
      showAlert(`Spotify OAuth: ${errParam}`, 'err');
      return;
    }

    const verifier = localStorage.getItem(STORAGE_KEYS.spotifyPkceVerifier) || '';
    const role = localStorage.getItem(STORAGE_KEYS.spotifyPkceRole) || 'target';
    const clientId =
      localStorage.getItem(STORAGE_KEYS.spotifyClientId) || DEFAULT_SPOTIFY_CLIENT_ID;
    localStorage.removeItem(STORAGE_KEYS.spotifyPkceVerifier);
    localStorage.removeItem(STORAGE_KEYS.spotifyPkceRole);
    localStorage.removeItem(STORAGE_KEYS.spotifyPkceState);

    if (!verifier || !clientId) return;

    try {
      state.appMode = 'music';
      setOrbReadout({ pct: 'Spotify', line: 'Завершение входа в Spotify...', mode: 'active' });
      const tokenResp = await musicCore.exchangeSpotifyCode({
        clientId,
        code,
        redirectUri: getSpotifyRedirectUri(),
        codeVerifier: verifier,
      });

      state.spotifyToken = tokenResp.access_token;
      const spClient = musicCore.createSpotifyClient({ accessToken: state.spotifyToken });
      const me = await spClient.getMe();
      state.spotifyUser = me;

      if (role === 'source') {
        state.musicDir = 'spotify_to_yandex';
        localStorage.setItem(STORAGE_KEYS.musicDir, state.musicDir);
        const exported = await musicCore.exportFromSpotify(spClient, {
          onProgress: ({ message }) => setOrbReadout({ pct: 'Экспорт', line: message }),
        });
        state.musicData = exported;
        saveMusicDataLocal();
        showAlert(
          `Spotify выгружен: ${exported.playlists.length} плейлистов, ${countMusicTracks(exported)} треков.`,
          'ok'
        );
      } else {
        state.musicDir = 'yandex_to_spotify';
        localStorage.setItem(STORAGE_KEYS.musicDir, state.musicDir);
        showAlert(`Spotify подключён (${me.title}). Нажмите «Перенести».`, 'ok');
      }
    } catch (err) {
      showAlert(err.message || 'Ошибка входа в Spotify.', 'err');
    }
  }

  function appendLog(message, type = 'info') {
    const time = new Date().toLocaleTimeString('ru-RU', { hour12: false });
    state.logs.push({ time, message, type });
    if (state.logs.length > 150) {
      state.logs.shift();
      if (els.logBox.firstChild) els.logBox.removeChild(els.logBox.firstChild);
    }

    els.btnToggleLog.classList.remove('hidden');
    els.btnToggleMusicLog.classList.remove('hidden');
    const line = document.createElement('div');
    line.className = `log-line ${type}`;
    line.textContent = `[${time}] ${message}`;
    els.logBox.appendChild(line);
    els.logBox.scrollTop = els.logBox.scrollHeight;
  }

  function statusBadge(status, errorMsg) {
    const span = document.createElement('span');
    span.className = 'pill';
    if (status === 'done') {
      span.classList.add('ok');
      span.textContent = 'Готово';
    } else if (status === 'skipped') {
      span.classList.add('info');
      span.textContent = 'Пропущено';
    } else if (status === 'error') {
      span.classList.add('err');
      span.textContent = 'Ошибка';
      if (errorMsg) span.title = errorMsg;
    } else {
      span.textContent = 'Ожидает';
    }
    return span;
  }

  function privacyLabel(status) {
    if (status === 'public') return 'Публичный';
    if (status === 'unlisted') return 'По ссылке';
    return 'Приватный';
  }

  function computeOverallProgress() {
    const d = state.portData;
    let totalSelected = 0;
    let finishedSelected = 0;

    for (const s of d.subscriptions) {
      if (s.selected !== false) {
        totalSelected++;
        if (s.status !== 'pending') finishedSelected++;
      }
    }
    for (const pl of d.playlists) {
      if (pl.selected === false) continue;
      for (const it of pl.items) {
        if (it.selected !== false) {
          totalSelected++;
          if (it.status !== 'pending') finishedSelected++;
        }
      }
    }
    for (const v of d.likedVideos) {
      if (v.selected !== false) {
        totalSelected++;
        if (v.status !== 'pending') finishedSelected++;
      }
    }

    const pct = totalSelected > 0 ? Math.round((finishedSelected / totalSelected) * 100) : 0;
    return { totalSelected, finishedSelected, pct };
  }

  function renderSavedClients() {
    els.savedClientsList.innerHTML = '';
    if (state.clientIds.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted-text';
      p.textContent = 'Сохранённых Client ID пока нет.';
      els.savedClientsList.appendChild(p);
      return;
    }

    for (const cid of state.clientIds) {
      const chip = document.createElement('div');
      chip.className = `client-chip${cid === state.clientId ? ' active' : ''}`;

      const text = document.createElement('span');
      text.style.overflow = 'hidden';
      text.style.textOverflow = 'ellipsis';
      text.textContent = cid;

      const actions = document.createElement('div');
      actions.className = 'btn-row';

      if (cid !== state.clientId) {
        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'btn btn-sm';
        useBtn.textContent = 'Выбрать';
        useBtn.addEventListener('click', () => {
          state.clientId = cid;
          localStorage.setItem(STORAGE_KEYS.clientId, cid);
          state.targetToken = '';
          renderStage();
          renderSavedClients();
          showAlert('Client ID переключён. Войдите в новый аккаунт и нажмите «Продолжить».', 'ok');
        });
        actions.appendChild(useBtn);
      } else {
        const activePill = document.createElement('span');
        activePill.className = 'pill ok';
        activePill.textContent = 'Активен';
        actions.appendChild(activePill);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        state.clientIds = state.clientIds.filter((x) => x !== cid);
        if (state.clientId === cid) {
          state.clientId = state.clientIds[0] || '';
          localStorage.setItem(STORAGE_KEYS.clientId, state.clientId);
        }
        localStorage.setItem(STORAGE_KEYS.clientIds, JSON.stringify(state.clientIds));
        renderStage();
        renderSavedClients();
      });

      actions.appendChild(delBtn);
      chip.append(text, actions);
      els.savedClientsList.appendChild(chip);
    }
  }

  function renderMusicStage() {
    const isYandexToSpotify = state.musicDir === 'yandex_to_spotify';
    const hasMusic = hasAnyMusicData();
    const trackTotal = countMusicTracks();

    // Swap glow themes on left/right tiles based on direction
    els.btnMusicSourceAction.classList.toggle('glow-amber', isYandexToSpotify);
    els.btnMusicSourceAction.classList.toggle('glow-mint', !isYandexToSpotify);
    els.btnMusicTargetAction.classList.toggle('glow-mint', isYandexToSpotify);
    els.btnMusicTargetAction.classList.toggle('glow-amber', !isYandexToSpotify);

    if (isYandexToSpotify) {
      els.musicSourceTitle.textContent = 'Яндекс Музыка';
      els.musicSourceSub.textContent = hasMusic
        ? 'Нажмите, чтобы добавить треки'
        : 'Вставить список треков';
      els.musicSourceDot.classList.toggle('on', hasMusic);
      els.musicSourceChip.classList.add('hidden');
      els.musicDropSub.textContent = 'TXT, CSV или JSON треков';

      els.musicTargetTitle.textContent = 'Spotify';
      els.musicTargetDot.classList.toggle('on', Boolean(state.spotifyToken));
      if (state.spotifyUser) {
        els.musicTargetChip.classList.remove('hidden');
        els.musicTargetUser.textContent = state.spotifyUser.title;
        if (state.spotifyUser.thumbnail) {
          els.musicTargetAvatar.src = state.spotifyUser.thumbnail;
          els.musicTargetAvatar.classList.remove('hidden');
        } else {
          els.musicTargetAvatar.classList.add('hidden');
        }
        els.musicTargetSub.textContent = 'Готов к импорту';
      } else {
        els.musicTargetChip.classList.add('hidden');
        els.musicTargetSub.textContent = 'Войти через Spotify';
      }
    } else {
      els.musicSourceTitle.textContent = 'Spotify';
      els.musicSourceDot.classList.toggle('on', Boolean(state.spotifyToken) || hasMusic);
      if (state.spotifyUser) {
        els.musicSourceChip.classList.remove('hidden');
        els.musicSourceUser.textContent = state.spotifyUser.title;
        if (state.spotifyUser.thumbnail) {
          els.musicSourceAvatar.src = state.spotifyUser.thumbnail;
          els.musicSourceAvatar.classList.remove('hidden');
        } else {
          els.musicSourceAvatar.classList.add('hidden');
        }
        els.musicSourceSub.textContent = 'Нажмите для смены';
      } else {
        els.musicSourceChip.classList.add('hidden');
        els.musicSourceSub.textContent = 'Войти через Spotify';
      }
      els.musicDropSub.textContent = 'Или загрузить CSV / JSON';

      els.musicTargetTitle.textContent = 'Яндекс Музыка';
      els.musicTargetDot.classList.toggle('on', hasMusic);
      els.musicTargetChip.classList.add('hidden');
      els.musicTargetSub.textContent = hasMusic ? 'Скачать список для импорта' : 'Экспорт TXT / CSV / JSON';
    }

    if (hasMusic) {
      els.btnOpenMusicStats.classList.remove('hidden');
      els.btnOpenMusicStats.textContent = `${state.musicData.playlists.length} плейл. · ${trackTotal.toLocaleString('ru-RU')} треков`;
    } else {
      els.btnOpenMusicStats.classList.add('hidden');
    }

    els.btnDownloadJsonMenu.disabled = !hasMusic;
    els.btnOpenExplorerMenu.disabled = true;
    els.menuQuotaSummary.textContent = hasMusic
      ? `Музыка: ${state.musicData.playlists.length} плейлистов и ${trackTotal} треков.`
      : 'Загрузите треки из Яндекс Музыки или Spotify.';

    if (!state.isRunning) {
      els.progressTrack.classList.add('hidden');
      if (isYandexToSpotify) {
        els.btnStartMusicTransfer.textContent = 'Перенести в Spotify';
        els.btnStartMusicTransfer.disabled = !(hasMusic && Boolean(state.spotifyToken));
        setOrbReadout({
          pct: hasMusic ? `${trackTotal} треков` : 'Готов',
          line: !hasMusic
            ? 'Вставьте список треков Яндекс Музыки или загрузите файл'
            : state.spotifyToken
            ? 'Готово к переносу в Spotify'
            : 'Войдите в Spotify справа',
          mode: hasMusic && state.spotifyToken ? 'idle' : 'idle',
        });
      } else {
        els.btnStartMusicTransfer.textContent = 'Экспорт в Яндекс';
        els.btnStartMusicTransfer.disabled = !hasMusic;
        setOrbReadout({
          pct: hasMusic ? `${trackTotal} треков` : 'Готов',
          line: hasMusic
            ? 'Нажмите «Экспорт в Яндекс», чтобы скачать готовый список'
            : 'Войдите в Spotify слева или загрузите CSV/JSON',
          mode: hasMusic ? 'done' : 'idle',
        });
      }
    }
  }

  function renderStage() {
    const isMusic = state.appMode === 'music';

    els.modeYoutubeBtn.classList.toggle('active', !isMusic);
    els.modeYoutubeBtn.setAttribute('aria-selected', String(!isMusic));
    els.modeMusicBtn.classList.toggle('active', isMusic);
    els.modeMusicBtn.setAttribute('aria-selected', String(isMusic));

    els.ytLeftCol.classList.toggle('hidden', isMusic);
    els.ytRightCol.classList.toggle('hidden', isMusic);
    els.ytActionDock.classList.toggle('hidden', isMusic);

    els.musicLeftCol.classList.toggle('hidden', !isMusic);
    els.musicRightCol.classList.toggle('hidden', !isMusic);
    els.musicActionDock.classList.toggle('hidden', !isMusic);

    if (isMusic) {
      renderMusicStage();
      return;
    }

    const d = state.portData;
    const hasData = hasAnyData(d);
    const totalVideos = d.playlists.reduce((acc, pl) => acc + pl.items.length, 0);
    const est = core.estimateQuota(d, { likedMode: state.likedMode });
    const overall = computeOverallProgress();

    // Left: Old Account tile
    els.sourceDot.classList.toggle('on', hasData || Boolean(d.sourceChannel));
    if (d.sourceChannel) {
      els.sourceChannelChip.classList.remove('hidden');
      els.sourceChannelName.textContent = d.sourceChannel.title;
      if (d.sourceChannel.thumbnail) {
        els.sourceChannelAvatar.src = d.sourceChannel.thumbnail;
        els.sourceChannelAvatar.classList.remove('hidden');
      } else {
        els.sourceChannelAvatar.classList.add('hidden');
      }
      els.sourceTileSub.textContent = 'Нажмите для смены';
    } else {
      els.sourceChannelChip.classList.add('hidden');
      els.sourceTileSub.textContent = 'Войти через Google';
    }

    if (hasData) {
      els.btnOpenExplorer.classList.remove('hidden');
      els.btnOpenExplorer.textContent = `${d.subscriptions.length.toLocaleString('ru-RU')} подп. · ${totalVideos.toLocaleString('ru-RU')} видео`;
      els.dropSubText.textContent = 'Добавить ещё CSV или JSON';
    } else {
      els.btnOpenExplorer.classList.add('hidden');
      els.dropSubText.textContent = 'Takeout CSV или JSON бэкап';
    }

    // Right: New Account tile
    els.targetDot.classList.toggle('on', Boolean(state.targetChannel));
    if (state.targetChannel) {
      els.targetChannelChip.classList.remove('hidden');
      els.targetChannelName.textContent = state.targetChannel.title;
      if (state.targetChannel.thumbnail) {
        els.targetChannelAvatar.src = state.targetChannel.thumbnail;
        els.targetChannelAvatar.classList.remove('hidden');
      } else {
        els.targetChannelAvatar.classList.add('hidden');
      }
      els.targetTileSub.textContent = 'Готов к импорту';
      els.btnConnectTarget.classList.remove('glow-periwinkle');
      els.btnConnectTarget.classList.add('glow-coral');

      const same = d.sourceChannel && d.sourceChannel.id === state.targetChannel.id;
      els.sameChannelWarning.classList.toggle('hidden', !same);
    } else {
      els.targetChannelChip.classList.add('hidden');
      els.sameChannelWarning.classList.add('hidden');
      els.targetTileSub.textContent = 'Войти через Google';
      els.btnConnectTarget.classList.remove('glow-coral');
      els.btnConnectTarget.classList.add('glow-periwinkle');
    }

    // Menu modal stats
    els.btnDownloadJsonMenu.disabled = !hasData;
    els.btnOpenExplorerMenu.disabled = !hasData;
    if (hasData) {
      els.menuQuotaSummary.textContent =
        est.writeOps > 0
          ? `Осталось ${est.writeOps.toLocaleString('ru-RU')} операций (~${est.totalUnits.toLocaleString('ru-RU')} ед., ~${est.daysNeeded} дн. на 1 проекте). Сохраняется в IndexedDB.`
          : `Все ${overall.finishedSelected.toLocaleString('ru-RU')} объектов обработаны.`;
    } else {
      els.menuQuotaSummary.textContent =
        'Прогресс автоматически сохраняется в IndexedDB (подходит для тысяч видео).';
    }

    // Center Orb & Action Dock
    if (overall.totalSelected > 0 && overall.finishedSelected > 0) {
      els.progressTrack.classList.remove('hidden');
      els.progressFill.style.width = `${overall.pct}%`;
    } else if (!state.isRunning) {
      els.progressTrack.classList.add('hidden');
    }

    if (!state.isRunning && !state.isLoadingSource) {
      els.btnStartTransfer.textContent =
        overall.finishedSelected > 0 && est.writeOps > 0 ? 'Продолжить' : 'Перенести';
      els.btnStartTransfer.disabled = !(Boolean(state.targetToken) && est.writeOps > 0);

      if (!hasData) {
        setOrbReadout({
          pct: 'Готов',
          line: 'Войдите в старый аккаунт или импортируйте файлы',
          mode: 'idle',
        });
      } else if (est.writeOps === 0) {
        setOrbReadout({
          pct: '100% · Готово',
          line: `Перенесено ${overall.finishedSelected.toLocaleString('ru-RU')} объектов`,
          mode: 'done',
        });
      } else if (overall.finishedSelected > 0) {
        setOrbReadout({
          pct: `${overall.pct}% · Пауза`,
          line: `Осталось ${est.writeOps.toLocaleString('ru-RU')} операций (~${est.daysNeeded} дн.)`,
          mode: 'paused',
        });
      } else {
        setOrbReadout({
          pct: `${est.writeOps.toLocaleString('ru-RU')} операций`,
          line: state.targetToken
            ? `Готово к запуску (~${est.daysNeeded} дн. квоты)`
            : 'Теперь войдите в новый аккаунт справа',
          mode: 'idle',
        });
      }
    }
  }

  /* --- YouTube Explorer --- */
  function renderExplorerList() {
    const d = state.portData;
    els.countSubs.textContent = d.subscriptions.length.toLocaleString('ru-RU');
    els.countPlaylists.textContent = d.playlists.length.toLocaleString('ru-RU');
    els.countLiked.textContent = d.likedVideos.length.toLocaleString('ru-RU');

    els.tabSubs.classList.toggle('active', state.activeTab === 'subs');
    els.tabPlaylists.classList.toggle('active', state.activeTab === 'playlists');
    els.tabLiked.classList.toggle('active', state.activeTab === 'liked');
    els.likedModeBox.classList.toggle('hidden', state.activeTab !== 'liked');

    const query = state.searchQuery.trim().toLowerCase();
    const container = els.listContainer;
    container.innerHTML = '';

    if (!hasAnyData(d)) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Данные ещё не загружены.';
      container.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();

    if (state.activeTab === 'subs') {
      const filtered = d.subscriptions.filter(
        (s) =>
          !query ||
          s.title.toLowerCase().includes(query) ||
          s.channelId.toLowerCase().includes(query)
      );
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Подписки не найдены.';
        container.appendChild(empty);
        return;
      }

      for (const sub of filtered.slice(0, state.visibleLimit)) {
        const row = document.createElement('div');
        row.className = 'item-row';

        const label = document.createElement('label');
        label.className = 'item-main check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = sub.selected !== false;
        cb.disabled = state.isRunning;
        cb.addEventListener('change', () => {
          sub.selected = cb.checked;
          savePortDataDB(state.portData);
          renderStage();
        });

        const textWrap = document.createElement('div');
        textWrap.style.minWidth = '0';
        const title = document.createElement('div');
        title.className = 'item-title';
        title.textContent = sub.title;
        const idSub = document.createElement('div');
        idSub.className = 'item-sub';
        idSub.textContent = sub.channelId;

        textWrap.append(title, idSub);
        label.append(cb, textWrap);
        row.append(label, statusBadge(sub.status, sub.error));
        frag.appendChild(row);
      }

      if (filtered.length > state.visibleLimit) {
        frag.appendChild(createLoadMoreRow(filtered.length - state.visibleLimit));
      }
    } else if (state.activeTab === 'playlists') {
      const filtered = d.playlists.filter(
        (pl) =>
          !query ||
          pl.title.toLowerCase().includes(query) ||
          pl.items.some((it) => it.title.toLowerCase().includes(query))
      );

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Плейлисты не найдены.';
        container.appendChild(empty);
        return;
      }

      for (const pl of filtered) {
        const box = document.createElement('div');
        box.className = 'playlist-box';

        const head = document.createElement('div');
        head.className = 'playlist-head';

        const label = document.createElement('label');
        label.className = 'item-main check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = pl.selected !== false;
        cb.disabled = state.isRunning;
        cb.addEventListener('change', () => {
          pl.selected = cb.checked;
          savePortDataDB(state.portData);
          renderStage();
        });

        const titleWrap = document.createElement('div');
        titleWrap.style.minWidth = '0';
        const title = document.createElement('div');
        title.className = 'item-title';
        title.textContent = pl.title;
        const meta = document.createElement('div');
        meta.className = 'item-sub';
        meta.textContent = `${privacyLabel(pl.privacyStatus)} · ${pl.items.length.toLocaleString('ru-RU')} видео`;
        titleWrap.append(title, meta);
        label.append(cb, titleWrap);

        const rightControls = document.createElement('div');
        rightControls.className = 'btn-row';
        rightControls.appendChild(statusBadge(pl.status, pl.error));

        const plKey = pl.sourceId || pl.title;
        const isExpanded = state.expandedPlaylists.has(plKey);

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'btn btn-sm';
        toggleBtn.textContent = isExpanded ? 'Скрыть' : 'Видео';
        toggleBtn.addEventListener('click', () => {
          if (state.expandedPlaylists.has(plKey)) state.expandedPlaylists.delete(plKey);
          else state.expandedPlaylists.add(plKey);
          renderExplorerList();
        });

        rightControls.appendChild(toggleBtn);
        head.append(label, rightControls);
        box.appendChild(head);

        if (isExpanded) {
          const itemsWrap = document.createElement('div');
          itemsWrap.className = 'playlist-items';
          const matchingItems = query
            ? pl.items.filter(
                (it) =>
                  it.title.toLowerCase().includes(query) ||
                  it.videoId.toLowerCase().includes(query)
              )
            : pl.items;
          const limit = state.playlistItemLimits.get(plKey) || PAGE_SIZE;

          for (const item of matchingItems.slice(0, limit)) {
            const itemRow = document.createElement('div');
            itemRow.className = 'item-row';

            const itemLabel = document.createElement('label');
            itemLabel.className = 'item-main check-row';
            const itemCb = document.createElement('input');
            itemCb.type = 'checkbox';
            itemCb.checked = item.selected !== false;
            itemCb.disabled = state.isRunning;
            itemCb.addEventListener('change', () => {
              item.selected = itemCb.checked;
              savePortDataDB(state.portData);
              renderStage();
            });

            const itemText = document.createElement('div');
            itemText.style.minWidth = '0';
            const itemTitle = document.createElement('div');
            itemTitle.className = 'item-title';
            itemTitle.textContent = item.title;
            const itemSub = document.createElement('div');
            itemSub.className = 'item-sub';
            itemSub.textContent = item.channelTitle
              ? `${item.videoId} · ${item.channelTitle}`
              : item.videoId;
            itemText.append(itemTitle, itemSub);

            itemLabel.append(itemCb, itemText);
            itemRow.append(itemLabel, statusBadge(item.status, item.error));
            itemsWrap.appendChild(itemRow);
          }

          if (matchingItems.length > limit) {
            const moreRow = document.createElement('div');
            moreRow.className = 'load-more-row';
            const moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'btn btn-sm';
            const rem = matchingItems.length - limit;
            moreBtn.textContent = `Показать ещё ${Math.min(200, rem)} (${rem.toLocaleString('ru-RU')} осталось)`;
            moreBtn.addEventListener('click', () => {
              state.playlistItemLimits.set(plKey, limit + 200);
              renderExplorerList();
            });
            moreRow.appendChild(moreBtn);
            itemsWrap.appendChild(moreRow);
          }

          box.appendChild(itemsWrap);
        }

        frag.appendChild(box);
      }
    } else {
      const filtered = d.likedVideos.filter(
        (v) =>
          !query ||
          v.title.toLowerCase().includes(query) ||
          v.channelTitle.toLowerCase().includes(query) ||
          v.videoId.toLowerCase().includes(query)
      );

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Понравившиеся видео не найдены.';
        container.appendChild(empty);
        return;
      }

      for (const video of filtered.slice(0, state.visibleLimit)) {
        const row = document.createElement('div');
        row.className = 'item-row';

        const label = document.createElement('label');
        label.className = 'item-main check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = video.selected !== false;
        cb.disabled = state.isRunning;
        cb.addEventListener('change', () => {
          video.selected = cb.checked;
          savePortDataDB(state.portData);
          renderStage();
        });

        const textWrap = document.createElement('div');
        textWrap.style.minWidth = '0';
        const title = document.createElement('div');
        title.className = 'item-title';
        title.textContent = video.title;
        const sub = document.createElement('div');
        sub.className = 'item-sub';
        sub.textContent = video.channelTitle
          ? `${video.videoId} · ${video.channelTitle}`
          : video.videoId;
        textWrap.append(title, sub);

        label.append(cb, textWrap);
        row.append(label, statusBadge(video.status, video.error));
        frag.appendChild(row);
      }

      if (filtered.length > state.visibleLimit) {
        frag.appendChild(createLoadMoreRow(filtered.length - state.visibleLimit));
      }
    }

    container.appendChild(frag);
  }

  function createLoadMoreRow(remaining) {
    const row = document.createElement('div');
    row.className = 'load-more-row';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm';
    btn.textContent = `Показать ещё ${Math.min(200, remaining)} (${remaining.toLocaleString('ru-RU')} осталось)`;
    btn.addEventListener('click', () => {
      state.visibleLimit += 200;
      renderExplorerList();
    });
    row.appendChild(btn);
    return row;
  }

  function setTabSelection(selectAll) {
    const d = state.portData;
    if (state.activeTab === 'subs') {
      for (const s of d.subscriptions) s.selected = selectAll;
    } else if (state.activeTab === 'playlists') {
      for (const pl of d.playlists) {
        pl.selected = selectAll;
        for (const it of pl.items) it.selected = selectAll;
      }
    } else {
      for (const v of d.likedVideos) v.selected = selectAll;
    }
    savePortDataDB(state.portData);
    renderStage();
    renderExplorerList();
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setOrbReadout({ pct: 'Чтение', line: 'Обработка файлов...', mode: 'active' });

    const descriptors = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        text: await f.text(),
      }))
    );

    const { data, warnings } = core.parseImportedFiles(descriptors);
    if (!hasAnyData(data)) {
      renderStage();
      showAlert(
        warnings[0] || 'В выбранных файлах не найдено подписок или плейлистов.',
        'warn'
      );
      return;
    }

    const current = state.portData;
    const subSet = new Set(current.subscriptions.map((s) => s.channelId));
    for (const sub of data.subscriptions) {
      if (!subSet.has(sub.channelId)) {
        subSet.add(sub.channelId);
        current.subscriptions.push(sub);
      }
    }
    for (const pl of data.playlists) {
      current.playlists.push(pl);
    }
    const likedSet = new Set(current.likedVideos.map((v) => v.videoId));
    for (const v of data.likedVideos) {
      if (!likedSet.has(v.videoId)) {
        likedSet.add(v.videoId);
        current.likedVideos.push(v);
      }
    }
    if (!current.sourceChannel && data.sourceChannel) {
      current.sourceChannel = data.sourceChannel;
    }
    if (!current.likedTargetPlaylistId && data.likedTargetPlaylistId) {
      current.likedTargetPlaylistId = data.likedTargetPlaylistId;
    }

    await savePortDataDB(state.portData);
    if (orb) orb.pulse(0.75);
    renderStage();
    if (!els.modalExplorer.classList.contains('hidden')) {
      renderExplorerList();
    }

    const totalVideos = data.playlists.reduce((acc, pl) => acc + pl.items.length, 0);
    if (warnings.length > 0) {
      showAlert(`Загружено с замечаниями: ${warnings.join(' ')}`, 'warn');
    } else {
      showAlert(
        `Загружено: подписок ${data.subscriptions.length.toLocaleString('ru-RU')}, плейлистов ${data.playlists.length} (${totalVideos.toLocaleString('ru-RU')} видео).`,
        'ok'
      );
    }
  }

  async function handleMusicFiles(fileList) {
    if (!musicCore) return;
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setOrbReadout({ pct: 'Чтение', line: 'Обработка музыкальных файлов...', mode: 'active' });
    const descriptors = await Promise.all(
      files.map(async (f) => ({ name: f.name, text: await f.text() }))
    );

    const { data, warnings } = musicCore.parseMusicFiles(
      descriptors,
      state.musicDir === 'yandex_to_spotify' ? 'yandex' : 'spotify'
    );
    if (!hasAnyMusicData(data)) {
      renderStage();
      showAlert(warnings[0] || 'Треки в файлах не найдены.', 'warn');
      return;
    }

    state.musicData.playlists.push(...data.playlists);
    state.musicData.likedTracks.push(...data.likedTracks);
    saveMusicDataLocal();
    if (orb) orb.pulse(0.75);
    renderStage();
    showAlert(`Загружено треков: ${countMusicTracks(data)}.`, warnings.length ? 'warn' : 'ok');
  }

  async function handleLoadSourceOAuth() {
    if (state.isLoadingSource || state.isRunning) return;
    hideAlert();

    try {
      state.isLoadingSource = true;
      setOrbReadout({ pct: 'Экспорт', line: 'Авторизация в старом аккаунте...', mode: 'active' });

      const token = await requestGoogleToken(SCOPES.read);
      const client = core.createYouTubeClient({ accessToken: token });

      let pulseCounter = 0;
      const exported = await core.exportFromYouTube(client, {
        includeSubscriptions: els.optExportSubs.checked,
        includePlaylists: els.optExportPlaylists.checked,
        includeLiked: els.optExportLiked.checked,
        onProgress: ({ current, total, message }) => {
          const pctText =
            total > 0 && current > 0
              ? `Экспорт · ${Math.min(99, Math.round((current / total) * 100))}%`
              : 'Экспорт...';
          setOrbReadout({ pct: pctText, line: message });
          pulseCounter++;
          if (orb && pulseCounter % 3 === 0) orb.pulse(0.35);
        },
      });

      state.portData = exported;
      await savePortDataDB(state.portData);
      if (orb) orb.pulse(0.85);
      showAlert('Выгрузка завершена. Вы можете скачать JSON-бэкап в меню ≡ или сразу начать перенос.', 'ok');
    } catch (err) {
      showAlert(formatErrorMessage(err, 'Ошибка выгрузки из YouTube.'), err?.isQuotaExceeded ? 'warn' : 'err');
    } finally {
      state.isLoadingSource = false;
      renderStage();
    }
  }

  async function handleConnectTarget() {
    if (state.isConnectingTarget || state.isRunning) return;
    hideAlert();

    try {
      state.isConnectingTarget = true;
      const token = await requestGoogleToken(SCOPES.write);
      const client = core.createYouTubeClient({ accessToken: token });
      const channel = await client.getMyChannel();
      if (!channel) {
        throw new Error(
          'У выбранного аккаунта нет канала YouTube. Откройте youtube.com, создайте канал и повторите.'
        );
      }
      state.targetToken = token;
      state.targetChannel = channel;
      if (orb) orb.pulse(0.55);
      renderStage();
    } catch (err) {
      showAlert(formatErrorMessage(err, 'Не удалось войти в новый аккаунт.'), err?.isQuotaExceeded ? 'warn' : 'err');
    } finally {
      state.isConnectingTarget = false;
    }
  }

  async function handleStartTransfer() {
    if (state.isRunning || !state.targetToken) return;
    hideAlert();

    state.isRunning = true;
    state.abortController = new AbortController();
    els.btnStartTransfer.disabled = true;
    els.btnPauseTransfer.classList.remove('hidden');
    els.progressTrack.classList.remove('hidden');

    const overallBefore = computeOverallProgress();
    const totalGoal = overallBefore.totalSelected;
    let opsDoneInRun = 0;

    setOrbReadout({
      pct: `${overallBefore.pct}%`,
      line: 'Подготовка к переносу...',
      mode: 'active',
    });

    const client = core.createYouTubeClient({ accessToken: state.targetToken });
    const maxOps = Math.max(0, parseInt(els.optMaxOpsPerRun.value || '0', 10) || 0);

    appendLog(
      maxOps > 0
        ? `Старт пакетного переноса (лимит: ${maxOps} операций)...`
        : 'Старт переноса в новый аккаунт...',
      'info'
    );

    try {
      const { summary } = await core.importToYouTube(client, state.portData, {
        skipExistingSubscriptions: els.optSkipExistingSubs.checked,
        mergePlaylistsByTitle: els.optMergePlaylists.checked,
        forcePrivatePlaylists: els.optForcePrivate.checked,
        likedMode: state.likedMode,
        delayMs: 90,
        maxOpsPerRun: maxOps,
        checkpointInterval: 10,
        signal: state.abortController.signal,
        onProgress: ({ phase, message }) => {
          if (phase === 'subscriptions' || phase === 'playlistItems' || phase === 'liked') {
            opsDoneInRun++;
            if (orb && opsDoneInRun % 5 === 0) orb.pulse(0.35);
          }
          const doneNow = Math.min(totalGoal, overallBefore.finishedSelected + opsDoneInRun);
          const pct = totalGoal > 0 ? Math.min(100, Math.round((doneNow / totalGoal) * 100)) : 100;
          els.progressFill.style.width = `${pct}%`;
          setOrbReadout({ pct: `${pct}%`, line: message });
        },
        onLog: (msg, level) => appendLog(msg, level),
        onCheckpoint: async (updatedData) => {
          await savePortDataDB(updatedData);
        },
      });

      await savePortDataDB(state.portData);

      if (summary.stoppedReason === 'quotaExceeded') {
        showAlert(
          'Дневная квота YouTube API (10 000 ед./день) исчерпана. Прогресс сохранён — квота обновится завтра в 10:00–11:00 МСК, или добавьте ещё один Client ID в ⓘ чтобы продолжить сейчас.',
          'warn'
        );
      } else if (summary.stoppedReason === 'maxOpsReached') {
        appendLog(`Пакет из ${maxOps} операций завершён. Прогресс сохранён.`, 'warn');
        showAlert(`Пакет из ${maxOps} операций выполнен. Нажмите «Продолжить» для следующего.`, 'ok');
      } else if (summary.stoppedReason === 'aborted') {
        appendLog('Перенос поставлен на паузу.', 'warn');
      } else {
        const msg = `Готово: подписок +${summary.subscribed} (пропущено ${summary.subscriptionsSkipped}), плейлистов +${summary.playlistsCreated}, видео +${summary.videosAdded}, лайков +${summary.likedRated}, ошибок ${summary.errors}.`;
        appendLog(msg, 'success');
        showAlert(msg, summary.errors > 0 ? 'warn' : 'ok');
      }
    } catch (err) {
      const msg = formatErrorMessage(err, 'Ошибка при переносе.');
      appendLog(`Ошибка: ${msg}`, 'error');
      showAlert(msg, err?.isQuotaExceeded ? 'warn' : 'err');
    } finally {
      state.isRunning = false;
      state.abortController = null;
      els.btnPauseTransfer.classList.add('hidden');
      renderStage();
    }
  }

  async function handleStartMusicTransfer() {
    if (!musicCore || state.isRunning) return;
    hideAlert();

    if (state.musicDir === 'spotify_to_yandex') {
      const total = countMusicTracks();
      els.musicExportSummary.textContent = `Готово к экспорту: ${state.musicData.playlists.length} плейлистов и ${total} треков в формате «Исполнитель - Название» для импорта в Яндекс Музыку.`;
      openModal(els.modalMusicExport);
      return;
    }

    if (!state.spotifyToken) {
      startSpotifyOAuth('target');
      return;
    }

    state.isRunning = true;
    state.abortController = new AbortController();
    els.btnStartMusicTransfer.disabled = true;
    els.btnPauseMusicTransfer.classList.remove('hidden');
    els.progressTrack.classList.remove('hidden');

    const totalTracks = countMusicTracks();
    let done = 0;

    setOrbReadout({ pct: '0%', line: 'Поиск треков в Spotify...', mode: 'active' });
    appendLog('Старт переноса треков в Spotify...', 'info');

    try {
      const client = musicCore.createSpotifyClient({ accessToken: state.spotifyToken });
      const { summary } = await musicCore.importToSpotify(client, state.musicData, {
        delayMs: 50,
        signal: state.abortController.signal,
        onProgress: ({ message }) => {
          done++;
          const pct = totalTracks > 0 ? Math.min(100, Math.round((done / totalTracks) * 100)) : 100;
          els.progressFill.style.width = `${pct}%`;
          setOrbReadout({ pct: `${pct}%`, line: message });
          if (orb && done % 4 === 0) orb.pulse(0.35);
        },
        onLog: (msg, level) => appendLog(msg, level),
        onCheckpoint: async () => saveMusicDataLocal(),
      });

      saveMusicDataLocal();
      if (summary.stoppedReason === 'aborted') {
        appendLog('Перенос музыки поставлен на паузу.', 'warn');
      } else {
        const msg = `Готово: плейлистов +${summary.playlistsCreated}, треков +${summary.tracksAdded}, лайков +${summary.likedSaved}, не найдено ${summary.notFound}.`;
        appendLog(msg, 'success');
        showAlert(msg, summary.notFound > 0 ? 'warn' : 'ok');
      }
    } catch (err) {
      const msg = formatErrorMessage(err, 'Ошибка переноса в Spotify.');
      appendLog(`Ошибка: ${msg}`, 'error');
      showAlert(msg, 'err');
    } finally {
      state.isRunning = false;
      state.abortController = null;
      els.btnPauseMusicTransfer.classList.add('hidden');
      renderStage();
    }
  }

  function openOAuthTab(tab) {
    els.oauthTabYt.classList.toggle('active', tab === 'yt');
    els.oauthTabSp.classList.toggle('active', tab === 'sp');
    els.oauthTabYm.classList.toggle('active', tab === 'ym');
    els.oauthPaneYt.classList.toggle('hidden', tab !== 'yt');
    els.oauthPaneSp.classList.toggle('hidden', tab !== 'sp');
    els.oauthPaneYm.classList.toggle('hidden', tab !== 'ym');
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  function openExplorer(tab = 'subs') {
    state.activeTab = tab;
    state.visibleLimit = PAGE_SIZE;
    renderExplorerList();
    openModal(els.modalExplorer);
  }

  async function init() {
    if (window.location.protocol === 'file:') {
      els.fileProtocolBanner.classList.remove('hidden');
      els.currentOriginCode.textContent = 'http://localhost:8080';
      els.spotifyRedirectCode.textContent = 'http://localhost:8080/';
    } else {
      els.currentOriginCode.textContent = window.location.origin;
      els.spotifyRedirectCode.textContent = getSpotifyRedirectUri();
    }

    state.appMode = localStorage.getItem(STORAGE_KEYS.appMode) === 'music' ? 'music' : 'youtube';
    state.musicDir =
      localStorage.getItem(STORAGE_KEYS.musicDir) === 'spotify_to_yandex'
        ? 'spotify_to_yandex'
        : 'yandex_to_spotify';

    state.clientId = localStorage.getItem(STORAGE_KEYS.clientId) || DEFAULT_CLIENT_ID;
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEYS.clientIds) || '[]');
      if (Array.isArray(list)) state.clientIds = list;
    } catch (_) {}
    if (!state.clientIds.includes(DEFAULT_CLIENT_ID)) {
      state.clientIds.push(DEFAULT_CLIENT_ID);
    }
    if (state.clientId && !state.clientIds.includes(state.clientId)) {
      state.clientIds.unshift(state.clientId);
    }

    state.spotifyClientId = localStorage.getItem(STORAGE_KEYS.spotifyClientId) || '';
    els.spotifyClientIdInput.value = state.spotifyClientId;

    const savedLikedMode = localStorage.getItem(STORAGE_KEYS.likedMode);
    if (savedLikedMode === 'rate' || savedLikedMode === 'playlist') {
      state.likedMode = savedLikedMode;
      const radio = document.querySelector(`input[name="likedMode"][value="${savedLikedMode}"]`);
      if (radio) radio.checked = true;
    }

    const storedData = await loadPortDataDB();
    if (storedData) {
      state.portData = core.normalizePortData(storedData);
    }

    const storedMusicRaw = localStorage.getItem(STORAGE_KEYS.musicData);
    if (storedMusicRaw && musicCore) {
      try {
        state.musicData = musicCore.normalizeMusicData(JSON.parse(storedMusicRaw));
      } catch (_) {}
    }

    await handleSpotifyCallbackIfPresent();

    // Step 1 Mode switcher
    els.modeYoutubeBtn.addEventListener('click', () => {
      if (state.isRunning) return;
      state.appMode = 'youtube';
      localStorage.setItem(STORAGE_KEYS.appMode, 'youtube');
      renderStage();
    });
    els.modeMusicBtn.addEventListener('click', () => {
      if (state.isRunning) return;
      state.appMode = 'music';
      localStorage.setItem(STORAGE_KEYS.appMode, 'music');
      renderStage();
    });

    // OAuth Modal & tabs
    els.btnOpenOAuthModal.addEventListener('click', () => {
      renderSavedClients();
      openOAuthTab(state.appMode === 'music' ? 'sp' : 'yt');
      openModal(els.modalOAuth);
    });
    els.btnCloseOAuthModal.addEventListener('click', () => closeModal(els.modalOAuth));
    els.modalOAuth.addEventListener('click', (e) => {
      if (e.target === els.modalOAuth) closeModal(els.modalOAuth);
    });
    els.oauthTabYt.addEventListener('click', () => openOAuthTab('yt'));
    els.oauthTabSp.addEventListener('click', () => openOAuthTab('sp'));
    els.oauthTabYm.addEventListener('click', () => openOAuthTab('ym'));

    els.btnOpenMenuModal.addEventListener('click', () => {
      renderStage();
      openModal(els.modalMenu);
    });
    els.btnCloseMenu.addEventListener('click', () => closeModal(els.modalMenu));
    els.modalMenu.addEventListener('click', (e) => {
      if (e.target === els.modalMenu) closeModal(els.modalMenu);
    });

    els.btnCloseExplorer.addEventListener('click', () => closeModal(els.modalExplorer));
    els.modalExplorer.addEventListener('click', (e) => {
      if (e.target === els.modalExplorer) closeModal(els.modalExplorer);
    });

    els.btnOpenExplorer.addEventListener('click', (e) => {
      e.stopPropagation();
      openExplorer('subs');
    });
    els.btnOpenExplorerMenu.addEventListener('click', () => {
      closeModal(els.modalMenu);
      openExplorer('subs');
    });

    els.btnCloseAlert.addEventListener('click', hideAlert);

    // Save OAuth Client IDs
    els.btnSaveClientId.addEventListener('click', () => {
      const val = els.oauthClientIdInput.value.trim();
      if (!val) return;
      state.clientId = val;
      if (!state.clientIds.includes(val)) state.clientIds.unshift(val);
      localStorage.setItem(STORAGE_KEYS.clientId, val);
      localStorage.setItem(STORAGE_KEYS.clientIds, JSON.stringify(state.clientIds));
      els.oauthClientIdInput.value = '';
      renderSavedClients();
      renderStage();
      showAlert('YouTube OAuth Client ID добавлен.', 'ok');
    });

    els.btnSaveSpotifyClientId.addEventListener('click', () => {
      const val = els.spotifyClientIdInput.value.trim();
      state.spotifyClientId = val;
      if (val) {
        localStorage.setItem(STORAGE_KEYS.spotifyClientId, val);
        showAlert('Spotify Client ID сохранён.', 'ok');
      } else {
        localStorage.removeItem(STORAGE_KEYS.spotifyClientId);
      }
      renderStage();
    });

    els.btnCopyOrigin.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(els.currentOriginCode.textContent);
        els.btnCopyOrigin.textContent = 'Скопировано';
        setTimeout(() => (els.btnCopyOrigin.textContent = 'Копировать'), 1600);
      } catch (_) {}
    });

    els.btnCopySpotifyRedirect.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(els.spotifyRedirectCode.textContent);
        els.btnCopySpotifyRedirect.textContent = 'Скопировано';
        setTimeout(() => (els.btnCopySpotifyRedirect.textContent = 'Копировать'), 1600);
      } catch (_) {}
    });

    // YouTube tile events
    els.btnLoadSourceOAuth.addEventListener('click', handleLoadSourceOAuth);
    els.btnLoadSourceOAuth.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleLoadSourceOAuth();
      }
    });

    els.btnConnectTarget.addEventListener('click', handleConnectTarget);
    els.btnConnectTarget.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleConnectTarget();
      }
    });

    els.btnStartTransfer.addEventListener('click', handleStartTransfer);
    els.btnPauseTransfer.addEventListener('click', () => {
      if (state.abortController) state.abortController.abort();
    });

    // Music tile events
    els.btnSwapMusicDir.addEventListener('click', () => {
      if (state.isRunning) return;
      state.musicDir =
        state.musicDir === 'yandex_to_spotify' ? 'spotify_to_yandex' : 'yandex_to_spotify';
      localStorage.setItem(STORAGE_KEYS.musicDir, state.musicDir);
      renderStage();
    });

    els.btnMusicSourceAction.addEventListener('click', () => {
      if (state.musicDir === 'yandex_to_spotify') {
        openModal(els.modalMusicPaste);
      } else {
        startSpotifyOAuth('source');
      }
    });

    els.btnMusicTargetAction.addEventListener('click', () => {
      if (state.musicDir === 'yandex_to_spotify') {
        startSpotifyOAuth('target');
      } else if (hasAnyMusicData()) {
        handleStartMusicTransfer();
      } else {
        openOAuthTab('ym');
        openModal(els.modalOAuth);
      }
    });

    els.btnStartMusicTransfer.addEventListener('click', handleStartMusicTransfer);
    els.btnPauseMusicTransfer.addEventListener('click', () => {
      if (state.abortController) state.abortController.abort();
    });
    els.btnToggleMusicLog.addEventListener('click', () => els.logBox.classList.toggle('hidden'));

    els.btnOpenMusicStats.addEventListener('click', (e) => {
      e.stopPropagation();
      openModal(els.modalMusicPaste);
    });

    // Music paste modal with live smart recognition
    els.btnCloseMusicPaste.addEventListener('click', () => closeModal(els.modalMusicPaste));
    els.modalMusicPaste.addEventListener('click', (e) => {
      if (e.target === els.modalMusicPaste) closeModal(els.modalMusicPaste);
    });
    els.musicPasteTextarea.addEventListener('input', () => {
      if (!musicCore) return;
      const text = els.musicPasteTextarea.value.trim();
      if (!text) {
        els.musicPastePreview.textContent = 'Ожидание текста';
        els.musicPastePreview.className = 'pill';
        return;
      }
      const parsed = musicCore.parseSmartMusicInput(text, 'Яндекс Музыка');
      const total = countMusicTracks({ playlists: parsed.playlists, likedTracks: parsed.likedTracks });
      if (total > 0) {
        els.musicPastePreview.textContent = `Распознано: ${total} треков`;
        els.musicPastePreview.className = 'pill ok';
      } else if (parsed.yandexUrl) {
        els.musicPastePreview.textContent = 'Найдена ссылка Яндекс Музыки';
        els.musicPastePreview.className = 'pill warn';
      } else {
        els.musicPastePreview.textContent = 'Треки не распознаны';
        els.musicPastePreview.className = 'pill';
      }
    });
    els.btnApplyMusicPaste.addEventListener('click', () => {
      if (!musicCore) return;
      const text = els.musicPasteTextarea.value.trim();
      if (!text) return;
      const parsed = musicCore.parseSmartMusicInput(text, 'Яндекс Музыка');
      const total = countMusicTracks({ playlists: parsed.playlists, likedTracks: parsed.likedTracks });

      if (total === 0 && parsed.yandexUrl) {
        showAlert(
          'Яндекс Музыка запрещает сторонним сайтам читать ссылки напрямую (CORS). Откройте этот плейлист в браузере, выделите и скопируйте список треков (или выгрузите TXT/CSV/JSON) и вставьте сюда — Port сам разберёт названия и исполнителей.',
          'warn'
        );
        return;
      }

      if (total === 0) {
        showAlert('Не удалось распознать треки. Попробуйте формат «Исполнитель - Название».', 'warn');
        return;
      }

      state.musicData.playlists.push(...parsed.playlists);
      state.musicData.likedTracks.push(...parsed.likedTracks);
      saveMusicDataLocal();
      closeModal(els.modalMusicPaste);
      els.musicPasteTextarea.value = '';
      els.musicPastePreview.textContent = 'Ожидание текста';
      els.musicPastePreview.className = 'pill';
      if (orb) orb.pulse(0.7);
      renderStage();
      showAlert(`Распознано и добавлено треков: ${total}.`, 'ok');
    });

    // Music export modal
    els.btnCloseMusicExport.addEventListener('click', () => closeModal(els.modalMusicExport));
    els.modalMusicExport.addEventListener('click', (e) => {
      if (e.target === els.modalMusicExport) closeModal(els.modalMusicExport);
    });
    els.btnDownloadMusicTxt.addEventListener('click', () => {
      if (!musicCore) return;
      downloadFile(musicCore.exportMusicToText(state.musicData), 'port-yandex-music.txt');
    });
    els.btnDownloadMusicCsv.addEventListener('click', () => {
      if (!musicCore) return;
      downloadFile(
        musicCore.exportMusicToCsv(state.musicData),
        'port-yandex-music.csv',
        'text/csv;charset=utf-8'
      );
    });
    els.btnDownloadMusicJson.addEventListener('click', () => downloadJsonBackup('port-music'));
    els.btnCopyMusicTxt.addEventListener('click', async () => {
      if (!musicCore) return;
      try {
        await navigator.clipboard.writeText(musicCore.exportMusicToText(state.musicData));
        els.btnCopyMusicTxt.textContent = 'Скопировано!';
        setTimeout(() => (els.btnCopyMusicTxt.textContent = 'Копировать список'), 1600);
      } catch (_) {}
    });

    // Menu actions
    els.btnDownloadJsonMenu.addEventListener('click', () => downloadJsonBackup('port-backup'));
    els.btnToggleLog.addEventListener('click', () => els.logBox.classList.toggle('hidden'));

    els.btnResetAll.addEventListener('click', async () => {
      if (state.isRunning) return;
      if (state.appMode === 'music') {
        state.musicData = musicCore ? musicCore.createEmptyMusicData() : { playlists: [], likedTracks: [] };
        state.spotifyToken = '';
        state.spotifyUser = null;
        localStorage.removeItem(STORAGE_KEYS.musicData);
      } else {
        state.portData = core.createEmptyPortData();
        state.targetToken = '';
        state.targetChannel = null;
        state.expandedPlaylists.clear();
        state.playlistItemLimits.clear();
        await clearPortDataDB();
      }
      state.logs = [];
      els.logBox.innerHTML = '';
      els.logBox.classList.add('hidden');
      els.btnToggleLog.classList.add('hidden');
      els.btnToggleMusicLog.classList.add('hidden');
      hideAlert();
      closeModal(els.modalMenu);
      renderStage();
    });

    // YouTube Explorer tabs & search
    els.tabSubs.addEventListener('click', () => {
      state.activeTab = 'subs';
      state.visibleLimit = PAGE_SIZE;
      renderExplorerList();
    });
    els.tabPlaylists.addEventListener('click', () => {
      state.activeTab = 'playlists';
      state.visibleLimit = PAGE_SIZE;
      renderExplorerList();
    });
    els.tabLiked.addEventListener('click', () => {
      state.activeTab = 'liked';
      state.visibleLimit = PAGE_SIZE;
      renderExplorerList();
    });

    let searchTimer = null;
    els.searchFilterInput.addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      const val = e.target.value || '';
      searchTimer = setTimeout(() => {
        state.searchQuery = val;
        state.visibleLimit = PAGE_SIZE;
        renderExplorerList();
      }, 120);
    });

    els.btnSelectAllTab.addEventListener('click', () => setTabSelection(true));
    els.btnDeselectAllTab.addEventListener('click', () => setTabSelection(false));

    document.querySelectorAll('input[name="likedMode"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        state.likedMode = e.target.value;
        localStorage.setItem(STORAGE_KEYS.likedMode, state.likedMode);
        renderStage();
      });
    });

    // File drops: YouTube
    els.sourceDropTile.addEventListener('click', () => els.fileInput.click());
    els.sourceDropTile.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.fileInput.click();
      }
    });
    els.fileInput.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });
    els.sourceDropTile.addEventListener('dragover', (e) => {
      e.preventDefault();
      els.sourceDropTile.classList.add('dragover');
    });
    els.sourceDropTile.addEventListener('dragleave', () => {
      els.sourceDropTile.classList.remove('dragover');
    });
    els.sourceDropTile.addEventListener('drop', (e) => {
      e.preventDefault();
      els.sourceDropTile.classList.remove('dragover');
      handleFiles(e.dataTransfer.files);
    });

    // File drops: Music
    els.musicDropTile.addEventListener('click', () => els.musicFileInput.click());
    els.musicDropTile.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.musicFileInput.click();
      }
    });
    els.musicFileInput.addEventListener('change', (e) => {
      handleMusicFiles(e.target.files);
      e.target.value = '';
    });
    els.musicDropTile.addEventListener('dragover', (e) => {
      e.preventDefault();
      els.musicDropTile.classList.add('dragover');
    });
    els.musicDropTile.addEventListener('dragleave', () => {
      els.musicDropTile.classList.remove('dragover');
    });
    els.musicDropTile.addEventListener('drop', (e) => {
      e.preventDefault();
      els.musicDropTile.classList.remove('dragover');
      handleMusicFiles(e.dataTransfer.files);
    });

    renderStage();
  }

  init();
})();

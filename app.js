(function () {
  'use strict';

  const core = window.YTPortCore;
  if (!core) {
    console.error('YTPortCore failed to load');
    return;
  }

  const STORAGE_KEYS = {
    clientId: 'yt_port_client_id_v1',
    clientIds: 'yt_port_client_ids_v1',
    likedMode: 'yt_port_liked_mode_v1',
    legacyData: 'yt_port_saved_data_v1',
  };

  const IDB_NAME = 'yt_port_db_v1';
  const IDB_STORE = 'state';
  const IDB_KEY = 'portData';
  const PAGE_SIZE = 100;

  const SCOPES = {
    read: 'https://www.googleapis.com/auth/youtube.readonly',
    write: 'https://www.googleapis.com/auth/youtube',
  };

  const state = {
    clientId: '',
    clientIds: [],
    portData: core.createEmptyPortData(),
    activeTab: 'subs', // 'subs' | 'playlists' | 'liked'
    searchQuery: '',
    visibleLimit: PAGE_SIZE,
    expandedPlaylists: new Set(),
    playlistItemLimits: new Map(),
    likedMode: 'playlist', // 'playlist' | 'rate'
    targetToken: '',
    targetChannel: null,
    isRunning: false,
    abortController: null,
    logs: [],
  };

  const els = {
    fileProtocolBanner: document.getElementById('fileProtocolBanner'),
    globalAlert: document.getElementById('globalAlert'),
    globalAlertText: document.getElementById('globalAlertText'),
    btnCloseAlert: document.getElementById('btnCloseAlert'),

    orbCanvas: document.getElementById('orbCanvas'),
    orbPct: document.getElementById('orbPct'),
    orbSub: document.getElementById('orbSub'),
    orbStatusLine: document.getElementById('orbStatusLine'),

    btnOpenOAuthModal: document.getElementById('btnOpenOAuthModal'),
    btnCloseOAuthModal: document.getElementById('btnCloseOAuthModal'),
    modalOAuth: document.getElementById('modalOAuth'),
    oauthClientIdInput: document.getElementById('oauthClientIdInput'),
    btnSaveClientId: document.getElementById('btnSaveClientId'),
    savedClientsList: document.getElementById('savedClientsList'),
    currentOriginCode: document.getElementById('currentOriginCode'),
    btnCopyOrigin: document.getElementById('btnCopyOrigin'),

    btnOpenMenuModal: document.getElementById('btnOpenMenuModal'),
    btnCloseMenu: document.getElementById('btnCloseMenu'),
    modalMenu: document.getElementById('modalMenu'),
    optExportSubs: document.getElementById('optExportSubs'),
    optExportPlaylists: document.getElementById('optExportPlaylists'),
    optExportLiked: document.getElementById('optExportLiked'),
    btnDownloadJsonMenu: document.getElementById('btnDownloadJsonMenu'),
    btnResetAll: document.getElementById('btnResetAll'),

    sourceDropTile: document.getElementById('sourceDropTile'),
    sourceTileValue: document.getElementById('sourceTileValue'),
    sourceTileMeta: document.getElementById('sourceTileMeta'),
    sourceChannelChip: document.getElementById('sourceChannelChip'),
    sourceChannelAvatar: document.getElementById('sourceChannelAvatar'),
    sourceChannelName: document.getElementById('sourceChannelName'),
    btnLoadSourceOAuth: document.getElementById('btnLoadSourceOAuth'),
    btnPickFiles: document.getElementById('btnPickFiles'),
    fileInput: document.getElementById('fileInput'),
    clientIdMiniPill: document.getElementById('clientIdMiniPill'),

    targetTileValue: document.getElementById('targetTileValue'),
    targetTileMeta: document.getElementById('targetTileMeta'),
    targetChannelChip: document.getElementById('targetChannelChip'),
    targetChannelAvatar: document.getElementById('targetChannelAvatar'),
    targetChannelName: document.getElementById('targetChannelName'),
    sameChannelWarning: document.getElementById('sameChannelWarning'),
    btnConnectTarget: document.getElementById('btnConnectTarget'),
    targetStatusPill: document.getElementById('targetStatusPill'),

    tileSubs: document.getElementById('tileSubs'),
    subsTileValue: document.getElementById('subsTileValue'),
    subsTileMeta: document.getElementById('subsTileMeta'),
    subsProgressPill: document.getElementById('subsProgressPill'),

    tilePlaylists: document.getElementById('tilePlaylists'),
    playlistsTileValue: document.getElementById('playlistsTileValue'),
    playlistsTileMeta: document.getElementById('playlistsTileMeta'),
    playlistsProgressPill: document.getElementById('playlistsProgressPill'),

    quotaTitle: document.getElementById('quotaTitle'),
    quotaMeta: document.getElementById('quotaMeta'),
    quotaBadge: document.getElementById('quotaBadge'),
    progressTrack: document.getElementById('progressTrack'),
    progressFill: document.getElementById('progressFill'),
    btnStartTransfer: document.getElementById('btnStartTransfer'),
    btnPauseTransfer: document.getElementById('btnPauseTransfer'),
    btnSaveProgress: document.getElementById('btnSaveProgress'),
    btnToggleLog: document.getElementById('btnToggleLog'),
    logBox: document.getElementById('logBox'),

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

  /* --- IndexedDB async persistence (handles 10,000+ items cleanly) --- */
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

  function hasAnyData(data = state.portData) {
    return (
      data.subscriptions.length > 0 ||
      data.playlists.length > 0 ||
      data.likedVideos.length > 0
    );
  }

  function showAlert(message, type = 'warn') {
    els.globalAlertText.textContent = message;
    els.globalAlert.className = `banner ${type}`;
    els.globalAlert.classList.remove('hidden');
  }

  function hideAlert() {
    els.globalAlert.classList.add('hidden');
  }

  function setOrbReadout({ pct = null, sub = null, line = null, mode = null } = {}) {
    if (pct !== null) els.orbPct.textContent = pct;
    if (sub !== null) els.orbSub.textContent = sub;
    if (line !== null) els.orbStatusLine.textContent = line;
    if (mode && orb) orb.setMode(mode);
  }

  function downloadJsonBackup(prefix = 'port-backup') {
    const payload = JSON.stringify(state.portData, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function requestGoogleToken(scope) {
    return new Promise((resolve, reject) => {
      const clientId = state.clientId.trim();
      if (!clientId) {
        reject(new Error('Сначала добавьте Google OAuth Client ID (иконка ⓘ вверху слева).'));
        return;
      }
      if (window.location.protocol === 'file:') {
        reject(
          new Error(
            'Google OAuth не работает с file://. Запустите локальный сервер: python3 -m http.server 8080.'
          )
        );
        return;
      }
      if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
        reject(
          new Error(
            'Google Identity Services ещё не загружен или заблокирован блокировщиком рекламы.'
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
          reject(
            new Error(
              (err && err.message) || 'Окно авторизации Google было закрыто или заблокировано.'
            )
          );
        },
      });

      tokenClient.requestAccessToken({ prompt: 'select_account' });
    });
  }

  function appendLog(message, type = 'info') {
    const time = new Date().toLocaleTimeString('ru-RU', { hour12: false });
    state.logs.push({ time, message, type });
    if (state.logs.length > 150) {
      state.logs.shift();
      if (els.logBox.firstChild) els.logBox.removeChild(els.logBox.firstChild);
    }

    els.btnToggleLog.classList.remove('hidden');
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
          renderTiles();
          renderSavedClients();
          showAlert('Активный OAuth Client ID переключён. Войдите в аккаунт-получатель и нажмите «Продолжить».', 'ok');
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
      delBtn.title = 'Удалить';
      delBtn.addEventListener('click', () => {
        state.clientIds = state.clientIds.filter((x) => x !== cid);
        if (state.clientId === cid) {
          state.clientId = state.clientIds[0] || '';
          localStorage.setItem(STORAGE_KEYS.clientId, state.clientId);
        }
        localStorage.setItem(STORAGE_KEYS.clientIds, JSON.stringify(state.clientIds));
        renderTiles();
        renderSavedClients();
      });

      actions.appendChild(delBtn);
      chip.append(text, actions);
      els.savedClientsList.appendChild(chip);
    }
  }

  function renderTiles() {
    const d = state.portData;
    const hasData = hasAnyData(d);
    const totalVideos = d.playlists.reduce((acc, pl) => acc + pl.items.length, 0);

    // Client ID status pill
    if (state.clientId.trim()) {
      els.clientIdMiniPill.textContent =
        state.clientIds.length > 1
          ? `OAuth · ${state.clientIds.length} проекта`
          : 'OAuth задан';
      els.clientIdMiniPill.className = 'pill ok';
    } else {
      els.clientIdMiniPill.textContent = 'OAuth не задан';
      els.clientIdMiniPill.className = 'pill';
    }

    // Source Tile
    if (d.sourceChannel) {
      els.sourceChannelChip.classList.remove('hidden');
      els.sourceChannelName.textContent = d.sourceChannel.title;
      if (d.sourceChannel.thumbnail) {
        els.sourceChannelAvatar.src = d.sourceChannel.thumbnail;
        els.sourceChannelAvatar.classList.remove('hidden');
      } else {
        els.sourceChannelAvatar.classList.add('hidden');
      }
      els.sourceTileValue.textContent = 'Источник готов';
      els.sourceTileMeta.textContent = `${d.subscriptions.length.toLocaleString('ru-RU')} подп. · ${totalVideos.toLocaleString('ru-RU')} видео`;
    } else if (hasData) {
      els.sourceChannelChip.classList.add('hidden');
      els.sourceTileValue.textContent = 'Файлы загружены';
      els.sourceTileMeta.textContent = `${d.subscriptions.length.toLocaleString('ru-RU')} подп. · ${totalVideos.toLocaleString('ru-RU')} видео`;
    } else {
      els.sourceChannelChip.classList.add('hidden');
      els.sourceTileValue.textContent = 'Источник';
      els.sourceTileMeta.textContent = 'OAuth или перетащите CSV / JSON';
    }

    // Target Tile
    if (state.targetChannel) {
      els.targetChannelChip.classList.remove('hidden');
      els.targetChannelName.textContent = state.targetChannel.title;
      if (state.targetChannel.thumbnail) {
        els.targetChannelAvatar.src = state.targetChannel.thumbnail;
        els.targetChannelAvatar.classList.remove('hidden');
      } else {
        els.targetChannelAvatar.classList.add('hidden');
      }
      els.targetTileValue.textContent = 'Получатель готов';
      els.targetTileMeta.textContent = state.targetChannel.id;
      els.targetStatusPill.textContent = 'Подключён';
      els.targetStatusPill.className = 'pill ok';

      const same = d.sourceChannel && d.sourceChannel.id === state.targetChannel.id;
      els.sameChannelWarning.classList.toggle('hidden', !same);
    } else {
      els.targetChannelChip.classList.add('hidden');
      els.sameChannelWarning.classList.add('hidden');
      els.targetTileValue.textContent = 'Получатель';
      els.targetTileMeta.textContent = 'Куда перенести данные';
      els.targetStatusPill.textContent = 'Не подключён';
      els.targetStatusPill.className = 'pill';
    }

    // Subscriptions Tile
    const subsSelected = d.subscriptions.filter((s) => s.selected !== false).length;
    const subsDone = d.subscriptions.filter((s) => s.selected !== false && s.status !== 'pending').length;
    els.subsTileValue.textContent = `${d.subscriptions.length.toLocaleString('ru-RU')} подписок`;
    els.subsTileMeta.textContent = hasData
      ? `Выбрано: ${subsSelected.toLocaleString('ru-RU')} · Готово: ${subsDone.toLocaleString('ru-RU')}`
      : 'Нажмите для просмотра и фильтра';
    if (d.subscriptions.length > 0 && subsDone === subsSelected && subsSelected > 0) {
      els.subsProgressPill.textContent = 'Перенесены';
      els.subsProgressPill.className = 'pill ok';
    } else if (subsDone > 0) {
      els.subsProgressPill.textContent = `${subsDone}/${subsSelected}`;
      els.subsProgressPill.className = 'pill info';
    } else {
      els.subsProgressPill.textContent = 'Ожидает';
      els.subsProgressPill.className = 'pill';
    }

    // Playlists & Likes Tile
    let plItemsSelected = 0;
    let plItemsDone = 0;
    for (const pl of d.playlists) {
      if (pl.selected === false) continue;
      for (const it of pl.items) {
        if (it.selected !== false) {
          plItemsSelected++;
          if (it.status !== 'pending') plItemsDone++;
        }
      }
    }
    const likedSelected = d.likedVideos.filter((v) => v.selected !== false).length;
    const likedDone = d.likedVideos.filter((v) => v.selected !== false && v.status !== 'pending').length;

    els.playlistsTileValue.textContent = `${d.playlists.length.toLocaleString('ru-RU')} плейлистов`;
    els.playlistsTileMeta.textContent = `${totalVideos.toLocaleString('ru-RU')} видео · ${d.likedVideos.length.toLocaleString('ru-RU')} лайков`;

    const totalPlAndLiked = plItemsSelected + likedSelected;
    const donePlAndLiked = plItemsDone + likedDone;
    if (totalPlAndLiked > 0 && donePlAndLiked === totalPlAndLiked) {
      els.playlistsProgressPill.textContent = 'Перенесены';
      els.playlistsProgressPill.className = 'pill ok';
    } else if (donePlAndLiked > 0) {
      els.playlistsProgressPill.textContent = `${donePlAndLiked}/${totalPlAndLiked}`;
      els.playlistsProgressPill.className = 'pill info';
    } else {
      els.playlistsProgressPill.textContent = 'Ожидает';
      els.playlistsProgressPill.className = 'pill';
    }

    // Quota & Transfer Tile
    const est = core.estimateQuota(d, { likedMode: state.likedMode });
    const overall = computeOverallProgress();

    els.btnSaveProgress.disabled = !hasData;
    els.btnDownloadJsonMenu.disabled = !hasData;

    if (est.writeOps === 0 && overall.finishedSelected > 0) {
      els.quotaTitle.textContent = 'Все выбранные элементы перенесены';
      els.quotaMeta.textContent = `Обработано ${overall.finishedSelected.toLocaleString('ru-RU')} объектов`;
      els.quotaBadge.textContent = 'Готово';
      els.quotaBadge.className = 'pill ok';
    } else if (est.writeOps > 0) {
      els.quotaTitle.textContent = `Осталось ${est.writeOps.toLocaleString('ru-RU')} операций`;
      els.quotaMeta.textContent =
        est.daysNeeded <= 1
          ? `~${est.totalUnits.toLocaleString('ru-RU')} ед. квоты (поместится в 1 день)`
          : `~${est.totalUnits.toLocaleString('ru-RU')} ед. (~${est.daysNeeded} дн. на 1 проекте или переключите Client ID)`;
      els.quotaBadge.textContent =
        est.daysNeeded <= 1 ? `${est.totalUnits.toLocaleString('ru-RU')} ед.` : `~${est.daysNeeded} дн.`;
      els.quotaBadge.className = est.daysNeeded <= 1 ? 'pill ok' : 'pill warn';
    } else {
      els.quotaTitle.textContent = 'Перенос готов к настройке';
      els.quotaMeta.textContent = 'Загрузите данные и выберите аккаунт-получатель';
      els.quotaBadge.textContent = '0 ед. / день';
      els.quotaBadge.className = 'pill';
    }

    if (overall.totalSelected > 0 && overall.finishedSelected > 0) {
      els.progressTrack.classList.remove('hidden');
      els.progressFill.style.width = `${overall.pct}%`;
    } else if (!state.isRunning) {
      els.progressTrack.classList.add('hidden');
    }

    if (!state.isRunning) {
      els.btnStartTransfer.textContent =
        overall.finishedSelected > 0 && est.writeOps > 0 ? 'Продолжить перенос' : 'Начать перенос';
      els.btnStartTransfer.disabled = !(Boolean(state.targetToken) && est.writeOps > 0);
      setOrbReadout({
        pct: `${overall.pct}%`,
        sub:
          overall.totalSelected === 0
            ? 'Готов'
            : est.writeOps === 0
            ? 'Завершено'
            : overall.finishedSelected > 0
            ? 'Пауза'
            : 'Ожидает',
        line:
          overall.totalSelected === 0
            ? 'Подключите источник или перетащите файлы Google Takeout / JSON'
            : est.writeOps === 0
            ? `Готово: ${overall.finishedSelected.toLocaleString('ru-RU')} объектов перенесено`
            : `${overall.finishedSelected.toLocaleString('ru-RU')} из ${overall.totalSelected.toLocaleString('ru-RU')} выполнено · осталось ${est.writeOps.toLocaleString('ru-RU')}`,
        mode:
          overall.totalSelected > 0 && est.writeOps === 0
            ? 'done'
            : overall.finishedSelected > 0
            ? 'paused'
            : 'idle',
      });
    }
  }

  /* --- High-Scale Chunked Explorer Renderer (1000s of items in <16ms) --- */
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

      const slice = filtered.slice(0, state.visibleLimit);
      for (const sub of slice) {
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
          renderTiles();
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
          renderTiles();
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
          if (state.expandedPlaylists.has(plKey)) {
            state.expandedPlaylists.delete(plKey);
          } else {
            state.expandedPlaylists.add(plKey);
          }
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
          const itemSlice = matchingItems.slice(0, limit);

          for (const item of itemSlice) {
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
              renderTiles();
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
            moreBtn.textContent = `Показать ещё ${Math.min(200, rem)} (осталось ${rem.toLocaleString('ru-RU')})`;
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

      const slice = filtered.slice(0, state.visibleLimit);
      for (const video of slice) {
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
          renderTiles();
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
    btn.textContent = `Показать ещё ${Math.min(200, remaining)} (осталось ${remaining.toLocaleString('ru-RU')})`;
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
    renderTiles();
    renderExplorerList();
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setOrbReadout({ sub: 'ЧТЕНИЕ', line: 'Обработка загруженных файлов...', mode: 'active' });

    const descriptors = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        text: await f.text(),
      }))
    );

    const { data, warnings } = core.parseImportedFiles(descriptors);
    if (!hasAnyData(data)) {
      renderTiles();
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
    if (orb) orb.pulse(0.7);
    renderTiles();
    if (!els.modalExplorer.classList.contains('hidden')) {
      renderExplorerList();
    }

    const totalVideos = data.playlists.reduce((acc, pl) => acc + pl.items.length, 0);
    if (warnings.length > 0) {
      showAlert(`Файлы загружены с замечаниями: ${warnings.join(' ')}`, 'warn');
    } else {
      showAlert(
        `Загружено: подписок ${data.subscriptions.length.toLocaleString('ru-RU')}, плейлистов ${data.playlists.length} (${totalVideos.toLocaleString('ru-RU')} видео), лайков ${data.likedVideos.length.toLocaleString('ru-RU')}.`,
        'ok'
      );
    }
  }

  async function handleLoadSourceOAuth() {
    hideAlert();
    try {
      els.btnLoadSourceOAuth.disabled = true;
      setOrbReadout({ pct: '···', sub: 'ЭКСПОРТ', line: 'Авторизация в Google...', mode: 'active' });

      const token = await requestGoogleToken(SCOPES.read);
      const client = core.createYouTubeClient({ accessToken: token });

      let pulseCounter = 0;
      const exported = await core.exportFromYouTube(client, {
        includeSubscriptions: els.optExportSubs.checked,
        includePlaylists: els.optExportPlaylists.checked,
        includeLiked: els.optExportLiked.checked,
        onProgress: ({ stage, current, total, message }) => {
          let pctText = '···';
          if (total > 0 && current > 0) {
            pctText = `${Math.min(99, Math.round((current / total) * 100))}%`;
          }
          setOrbReadout({ pct: pctText, sub: stage === 'channel' ? 'ПОИСК' : 'ЭКСПОРТ', line: message });
          pulseCounter++;
          if (orb && pulseCounter % 3 === 0) orb.pulse(0.35);
        },
      });

      state.portData = exported;
      await savePortDataDB(state.portData);
      if (orb) orb.pulse(0.8);
      renderTiles();
      showAlert('Экспорт из источника завершён. Можете скачать JSON-бэкап или сразу начать перенос.', 'ok');
    } catch (err) {
      renderTiles();
      showAlert(err.message || 'Ошибка загрузки из YouTube.', 'err');
    } finally {
      els.btnLoadSourceOAuth.disabled = false;
    }
  }

  async function handleConnectTarget() {
    hideAlert();
    try {
      els.btnConnectTarget.disabled = true;
      const token = await requestGoogleToken(SCOPES.write);
      const client = core.createYouTubeClient({ accessToken: token });
      const channel = await client.getMyChannel();
      if (!channel) {
        throw new Error(
          'У выбранного аккаунта нет канала YouTube. Откройте youtube.com, создайте канал и попробуйте снова.'
        );
      }
      state.targetToken = token;
      state.targetChannel = channel;
      if (orb) orb.pulse(0.5);
      renderTiles();
    } catch (err) {
      showAlert(err.message || 'Не удалось подключить аккаунт-получатель.', 'err');
    } finally {
      els.btnConnectTarget.disabled = false;
    }
  }

  async function handleStartTransfer() {
    if (state.isRunning || !state.targetToken) return;
    hideAlert();

    state.isRunning = true;
    state.abortController = new AbortController();
    els.btnStartTransfer.disabled = true;
    els.btnConnectTarget.disabled = true;
    els.btnPauseTransfer.classList.remove('hidden');
    els.progressTrack.classList.remove('hidden');

    const overallBefore = computeOverallProgress();
    const totalGoal = overallBefore.totalSelected;
    let opsDoneInRun = 0;

    setOrbReadout({
      pct: `${overallBefore.pct}%`,
      sub: 'ПЕРЕНОС',
      line: 'Подготовка к переносу...',
      mode: 'active',
    });

    const client = core.createYouTubeClient({ accessToken: state.targetToken });
    const maxOps = Math.max(0, parseInt(els.optMaxOpsPerRun.value || '0', 10) || 0);

    appendLog(
      maxOps > 0
        ? `Старт пакетного переноса (лимит пакета: ${maxOps} операций)...`
        : 'Старт переноса данных в аккаунт-получатель...',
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
          setOrbReadout({ pct: `${pct}%`, sub: 'ПЕРЕНОС', line: message });
        },
        onLog: (msg, level) => {
          appendLog(msg, level);
        },
        onCheckpoint: async (updatedData) => {
          await savePortDataDB(updatedData);
        },
      });

      await savePortDataDB(state.portData);

      if (summary.stoppedReason === 'quotaExceeded') {
        showAlert(
          'Дневная квота YouTube API исчерпана. Прогресс сохранён в IndexedDB — можете переключить OAuth Client ID в ⓘ или продолжить завтра с этого же места.',
          'warn'
        );
      } else if (summary.stoppedReason === 'maxOpsReached') {
        appendLog(`Достигнут лимит пакета (${maxOps} операций). Прогресс сохранён.`, 'warn');
        showAlert(`Пакет из ${maxOps} операций выполнен и сохранён. Нажмите «Продолжить перенос» для следующего пакета.`, 'ok');
      } else if (summary.stoppedReason === 'aborted') {
        appendLog('Перенос поставлен на паузу пользователем.', 'warn');
      } else {
        const msg = `Перенос завершён: подписок +${summary.subscribed} (пропущено ${summary.subscriptionsSkipped}), плейлистов +${summary.playlistsCreated}, видео +${summary.videosAdded}, лайков +${summary.likedRated}, ошибок ${summary.errors}.`;
        appendLog(msg, 'success');
        showAlert(msg, summary.errors > 0 ? 'warn' : 'ok');
      }
    } catch (err) {
      appendLog(`Ошибка: ${err.message}`, 'error');
      showAlert(err.message || 'Ошибка при переносе.', 'err');
    } finally {
      state.isRunning = false;
      state.abortController = null;
      els.btnPauseTransfer.classList.add('hidden');
      els.btnConnectTarget.disabled = false;
      renderTiles();
    }
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  function openExplorer(tab) {
    state.activeTab = tab;
    state.visibleLimit = PAGE_SIZE;
    renderExplorerList();
    openModal(els.modalExplorer);
  }

  async function init() {
    if (window.location.protocol === 'file:') {
      els.fileProtocolBanner.classList.remove('hidden');
      els.currentOriginCode.textContent = 'http://localhost:8080';
    } else {
      els.currentOriginCode.textContent = window.location.origin;
    }

    state.clientId = localStorage.getItem(STORAGE_KEYS.clientId) || '';
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEYS.clientIds) || '[]');
      if (Array.isArray(list)) state.clientIds = list;
    } catch (_) {}
    if (state.clientId && !state.clientIds.includes(state.clientId)) {
      state.clientIds.unshift(state.clientId);
    }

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

    // Modal handlers
    els.btnOpenOAuthModal.addEventListener('click', () => {
      renderSavedClients();
      openModal(els.modalOAuth);
    });
    els.btnCloseOAuthModal.addEventListener('click', () => closeModal(els.modalOAuth));
    els.modalOAuth.addEventListener('click', (e) => {
      if (e.target === els.modalOAuth) closeModal(els.modalOAuth);
    });

    els.btnOpenMenuModal.addEventListener('click', () => openModal(els.modalMenu));
    els.btnCloseMenu.addEventListener('click', () => closeModal(els.modalMenu));
    els.modalMenu.addEventListener('click', (e) => {
      if (e.target === els.modalMenu) closeModal(els.modalMenu);
    });

    els.btnCloseExplorer.addEventListener('click', () => closeModal(els.modalExplorer));
    els.modalExplorer.addEventListener('click', (e) => {
      if (e.target === els.modalExplorer) closeModal(els.modalExplorer);
    });

    els.tileSubs.addEventListener('click', () => openExplorer('subs'));
    els.tileSubs.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openExplorer('subs');
      }
    });
    els.tilePlaylists.addEventListener('click', () => openExplorer('playlists'));
    els.tilePlaylists.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openExplorer('playlists');
      }
    });

    els.btnCloseAlert.addEventListener('click', hideAlert);

    els.btnSaveClientId.addEventListener('click', () => {
      const val = els.oauthClientIdInput.value.trim();
      if (!val) return;
      state.clientId = val;
      if (!state.clientIds.includes(val)) {
        state.clientIds.unshift(val);
      }
      localStorage.setItem(STORAGE_KEYS.clientId, val);
      localStorage.setItem(STORAGE_KEYS.clientIds, JSON.stringify(state.clientIds));
      els.oauthClientIdInput.value = '';
      renderSavedClients();
      renderTiles();
      showAlert('OAuth Client ID добавлен и активирован.', 'ok');
    });

    els.btnCopyOrigin.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(els.currentOriginCode.textContent);
        els.btnCopyOrigin.textContent = 'Скопировано!';
        setTimeout(() => {
          els.btnCopyOrigin.textContent = 'Копировать';
        }, 1600);
      } catch (_) {}
    });

    els.btnLoadSourceOAuth.addEventListener('click', handleLoadSourceOAuth);
    els.btnConnectTarget.addEventListener('click', handleConnectTarget);
    els.btnStartTransfer.addEventListener('click', handleStartTransfer);
    els.btnPauseTransfer.addEventListener('click', () => {
      if (state.abortController) state.abortController.abort();
    });

    els.btnSaveProgress.addEventListener('click', () => downloadJsonBackup('port-progress'));
    els.btnDownloadJsonMenu.addEventListener('click', () => downloadJsonBackup('port-backup'));

    els.btnToggleLog.addEventListener('click', () => {
      els.logBox.classList.toggle('hidden');
    });

    els.btnResetAll.addEventListener('click', async () => {
      if (state.isRunning) return;
      state.portData = core.createEmptyPortData();
      state.targetToken = '';
      state.targetChannel = null;
      state.logs = [];
      state.expandedPlaylists.clear();
      state.playlistItemLimits.clear();
      els.logBox.innerHTML = '';
      els.logBox.classList.add('hidden');
      els.btnToggleLog.classList.add('hidden');
      await clearPortDataDB();
      hideAlert();
      closeModal(els.modalMenu);
      renderTiles();
    });

    // Explorer tabs & search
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
        renderTiles();
      });
    });

    // File picker & drag-and-drop directly on Source tile
    els.btnPickFiles.addEventListener('click', () => els.fileInput.click());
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

    renderTiles();
  }

  init();
})();

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.YTPortCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

  const QUOTA_COSTS = {
    list: 1,
    subscribe: 50,
    createPlaylist: 50,
    insertPlaylistItem: 50,
    rateVideo: 50,
    dailyLimit: 10000,
  };

  const QUOTA_ERROR_REASONS = new Set([
    'quotaExceeded',
    'dailyLimitExceeded',
    'dailyLimitExceededUnreg',
  ]);

  const RATE_LIMIT_REASONS = new Set([
    'rateLimitExceeded',
    'userRateLimitExceeded',
    'backendError',
  ]);

  function sleep(ms) {
    if (!ms || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * RFC-4180 compliant CSV parser supporting quoted fields, escaped quotes (""),
   * CRLF/LF, and UTF-8 BOM.
   */
  function parseCsv(text) {
    if (!text || typeof text !== 'string') return [];
    const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        if (clean[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
    }

    return rows;
  }

  function extractChannelIdFromCell(value) {
    if (!value) return '';
    const trimmed = String(value).trim();
    if (/^UC[A-Za-z0-9_-]{20,}$/.test(trimmed)) return trimmed;
    const match = trimmed.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,})/);
    return match ? match[1] : '';
  }

  function extractVideoIdFromCell(value) {
    if (!value) return '';
    const trimmed = String(value).trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const shortMatch = trimmed.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
    if (shortMatch) return shortMatch[1];
    const urlMatch = trimmed.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    return urlMatch ? urlMatch[1] : '';
  }

  function derivePlaylistTitleFromFilename(filename) {
    const base = String(filename || 'Playlist')
      .split(/[\\/]/)
      .pop()
      .replace(/\.(csv|json)$/i, '')
      .replace(/-videos$/i, '')
      .replace(/_/g, ' ')
      .trim();
    return base || 'Импортированный плейлист';
  }

  function createEmptyPortData() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceChannel: null,
      subscriptions: [],
      playlists: [],
      likedVideos: [],
    };
  }

  function normalizeSubscription(raw, idx = 0) {
    const channelId = extractChannelIdFromCell(raw.channelId || raw.id || raw.url || '');
    if (!channelId) return null;
    return {
      channelId,
      title: String(raw.title || raw.channelTitle || channelId).trim(),
      thumbnail: raw.thumbnail || '',
      selected: raw.selected !== false,
      status: raw.status || 'pending', // pending | done | skipped | error
      error: raw.error || '',
      order: typeof raw.order === 'number' ? raw.order : idx,
    };
  }

  function normalizePlaylistItem(raw, idx = 0) {
    const videoId = extractVideoIdFromCell(raw.videoId || raw.id || raw.url || '');
    if (!videoId) return null;
    return {
      videoId,
      title: String(raw.title || videoId).trim(),
      channelTitle: String(raw.channelTitle || '').trim(),
      thumbnail: raw.thumbnail || '',
      selected: raw.selected !== false,
      status: raw.status || 'pending',
      error: raw.error || '',
      position: typeof raw.position === 'number' ? raw.position : idx,
    };
  }

  function normalizePlaylist(raw, idx = 0) {
    const items = Array.isArray(raw.items)
      ? raw.items.map((item, itemIdx) => normalizePlaylistItem(item, itemIdx)).filter(Boolean)
      : [];
    const privacy = ['private', 'unlisted', 'public'].includes(raw.privacyStatus)
      ? raw.privacyStatus
      : 'private';
    return {
      sourceId: raw.sourceId || raw.id || `local-${idx}`,
      targetId: raw.targetId || '',
      title: String(raw.title || `Плейлист ${idx + 1}`).trim(),
      description: String(raw.description || '').trim(),
      privacyStatus: privacy,
      selected: raw.selected !== false,
      status: raw.status || 'pending',
      error: raw.error || '',
      items,
    };
  }

  function normalizePortData(raw) {
    const base = createEmptyPortData();
    if (!raw || typeof raw !== 'object') return base;

    base.version = raw.version || 1;
    base.exportedAt = raw.exportedAt || base.exportedAt;
    base.sourceChannel = raw.sourceChannel || null;
    if (raw.likedTargetPlaylistId) {
      base.likedTargetPlaylistId = raw.likedTargetPlaylistId;
    }

    if (Array.isArray(raw.subscriptions)) {
      const seen = new Set();
      for (let i = 0; i < raw.subscriptions.length; i++) {
        const sub = normalizeSubscription(raw.subscriptions[i], i);
        if (sub && !seen.has(sub.channelId)) {
          seen.add(sub.channelId);
          base.subscriptions.push(sub);
        }
      }
    }

    if (Array.isArray(raw.playlists)) {
      base.playlists = raw.playlists.map((pl, idx) => normalizePlaylist(pl, idx));
    }

    if (Array.isArray(raw.likedVideos)) {
      const seen = new Set();
      for (let i = 0; i < raw.likedVideos.length; i++) {
        const item = normalizePlaylistItem(raw.likedVideos[i], i);
        if (item && !seen.has(item.videoId)) {
          seen.add(item.videoId);
          base.likedVideos.push(item);
        }
      }
    }

    return base;
  }

  /**
   * Parse an array of uploaded file descriptors: [{ name, text }]
   * Supports YT Port JSON, Google Takeout subscriptions CSV, and Takeout playlist CSVs.
   */
  function parseImportedFiles(files) {
    const merged = createEmptyPortData();
    const subIds = new Set();
    const likedIds = new Set();
    const warnings = [];

    for (const file of files || []) {
      const name = String(file.name || '');
      const text = String(file.text || '');
      const lower = name.toLowerCase();

      if (lower.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const normalized = normalizePortData(parsed);
            if (!merged.sourceChannel && normalized.sourceChannel) {
              merged.sourceChannel = normalized.sourceChannel;
            }
            if (!merged.likedTargetPlaylistId && normalized.likedTargetPlaylistId) {
              merged.likedTargetPlaylistId = normalized.likedTargetPlaylistId;
            }
            for (const sub of normalized.subscriptions) {
              if (!subIds.has(sub.channelId)) {
                subIds.add(sub.channelId);
                merged.subscriptions.push(sub);
              }
            }
            for (const pl of normalized.playlists) {
              merged.playlists.push(pl);
            }
            for (const liked of normalized.likedVideos) {
              if (!likedIds.has(liked.videoId)) {
                likedIds.add(liked.videoId);
                merged.likedVideos.push(liked);
              }
            }
            continue;
          }
          if (Array.isArray(parsed)) {
            let added = 0;
            for (let i = 0; i < parsed.length; i++) {
              const entry = parsed[i];
              const sub = normalizeSubscription(
                {
                  channelId:
                    entry?.snippet?.resourceId?.channelId ||
                    entry?.channelId ||
                    entry?.id ||
                    entry?.url,
                  title: entry?.snippet?.title || entry?.title || entry?.name,
                },
                merged.subscriptions.length
              );
              if (sub && !subIds.has(sub.channelId)) {
                subIds.add(sub.channelId);
                merged.subscriptions.push(sub);
                added++;
              }
            }
            if (added === 0) {
              warnings.push(`Файл «${name}»: не найдены поддерживаемые записи.`);
            }
            continue;
          }
        } catch (err) {
          warnings.push(`Файл «${name}»: ошибка чтения JSON (${err.message}).`);
          continue;
        }
      }

      if (lower.endsWith('.csv')) {
        const rows = parseCsv(text);
        if (rows.length === 0) {
          warnings.push(`Файл «${name}» пустой.`);
          continue;
        }

        const header = rows[0].map((h) => h.toLowerCase());
        const looksLikeSubscriptions =
          lower.includes('subscription') ||
          lower.includes('подписк') ||
          header.some((h) => h.includes('channel id') || h.includes('идентификатор канала')) ||
          rows.slice(0, 5).some((r) => r.some((cell) => extractChannelIdFromCell(cell)));

        if (looksLikeSubscriptions) {
          const idCol = header.findIndex((h) => h.includes('channel id') || h.includes('идентификатор канала'));
          const urlCol = header.findIndex((h) => h.includes('channel url') || h.includes('url канала'));
          const titleCol = header.findIndex(
            (h) => h.includes('channel title') || h.includes('название канала') || h === 'title'
          );

          let added = 0;
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            let channelId = '';
            if (idCol >= 0 && row[idCol]) channelId = extractChannelIdFromCell(row[idCol]);
            if (!channelId && urlCol >= 0 && row[urlCol]) channelId = extractChannelIdFromCell(row[urlCol]);
            if (!channelId) {
              for (const cell of row) {
                const candidate = extractChannelIdFromCell(cell);
                if (candidate) {
                  channelId = candidate;
                  break;
                }
              }
            }
            if (!channelId) continue;

            const title =
              (titleCol >= 0 && row[titleCol]) ||
              row.find((cell, idx) => idx !== idCol && idx !== urlCol && !extractChannelIdFromCell(cell)) ||
              channelId;

            if (!subIds.has(channelId)) {
              subIds.add(channelId);
              merged.subscriptions.push(
                normalizeSubscription({ channelId, title }, merged.subscriptions.length)
              );
              added++;
            }
          }
          if (added === 0) {
            warnings.push(`Файл «${name}»: не найдено ни одной подписки.`);
          }
          continue;
        }

        const isPlaylistsIndex =
          (lower === 'playlists.csv' || lower.endsWith('/playlists.csv')) &&
          header.some((h) => h.includes('playlist id'));
        if (isPlaylistsIndex) {
          warnings.push(
            `Файл «${name}» содержит только метаданные плейлистов; загрузите файлы *-videos.csv со списками видео.`
          );
          continue;
        }

        const videoCol = header.findIndex(
          (h) => h.includes('video id') || h.includes('идентификатор видео')
        );
        const titleCol = header.findIndex(
          (h) => h === 'title' || h.includes('video title') || h.includes('название')
        );
        const items = [];
        const seenVideos = new Set();

        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          let videoId = '';
          if (videoCol >= 0 && row[videoCol]) {
            videoId = extractVideoIdFromCell(row[videoCol]);
          } else {
            for (const cell of row) {
              const candidate = extractVideoIdFromCell(cell);
              if (candidate) {
                videoId = candidate;
                break;
              }
            }
          }
          if (!videoId || seenVideos.has(videoId)) continue;
          seenVideos.add(videoId);
          items.push(
            normalizePlaylistItem(
              {
                videoId,
                title: titleCol >= 0 && row[titleCol] ? row[titleCol] : videoId,
              },
              items.length
            )
          );
        }

        if (items.length > 0) {
          const plTitle = derivePlaylistTitleFromFilename(name);
          if (lower.includes('liked') || lower.includes('понравивш')) {
            for (const item of items) {
              if (!likedIds.has(item.videoId)) {
                likedIds.add(item.videoId);
                merged.likedVideos.push(item);
              }
            }
          } else {
            merged.playlists.push(
              normalizePlaylist(
                {
                  title: plTitle,
                  privacyStatus: 'private',
                  items,
                },
                merged.playlists.length
              )
            );
          }
        } else {
          warnings.push(`Файл «${name}»: видео не найдены.`);
        }
        continue;
      }

      warnings.push(`Файл «${name}» пропущен (поддерживаются .json и .csv).`);
    }

    return { data: merged, warnings };
  }

  /**
   * Estimate YouTube Data API v3 quota units required for pending selected items.
   */
  function estimateQuota(data, options = {}) {
    const subsPending = (data.subscriptions || []).filter(
      (s) => s.selected !== false && s.status === 'pending'
    ).length;

    let playlistsToCreate = 0;
    let playlistItemsPending = 0;
    for (const pl of data.playlists || []) {
      if (pl.selected === false) continue;
      const pendingItems = (pl.items || []).filter(
        (it) => it.selected !== false && it.status === 'pending'
      ).length;
      if (pendingItems === 0 && pl.status !== 'pending') continue;
      if (pl.status === 'pending' && !pl.targetId) {
        playlistsToCreate++;
      }
      playlistItemsPending += pendingItems;
    }

    const likedPending = (data.likedVideos || []).filter(
      (v) => v.selected !== false && v.status === 'pending'
    ).length;
    const likedMode = options.likedMode || 'playlist';
    const likedPlaylistCreate =
      likedMode === 'playlist' && likedPending > 0 && !data.likedTargetPlaylistId ? 1 : 0;

    const writeOps =
      subsPending + playlistsToCreate + playlistItemsPending + likedPending + likedPlaylistCreate;
    const writeUnits = writeOps * QUOTA_COSTS.subscribe;
    const estimatedReadUnits = writeOps > 0 ? Math.max(15, Math.ceil((subsPending + playlistItemsPending) / 50)) : 0;
    const totalUnits = writeUnits + estimatedReadUnits;

    return {
      subsPending,
      playlistsToCreate,
      playlistItemsPending,
      likedPending,
      writeOps,
      totalUnits,
      dailyLimit: QUOTA_COSTS.dailyLimit,
      daysNeeded: totalUnits === 0 ? 0 : Math.ceil(totalUnits / QUOTA_COSTS.dailyLimit),
    };
  }

  class YouTubeApiError extends Error {
    constructor(message, { status = 0, reason = '', details = null } = {}) {
      super(message);
      this.name = 'YouTubeApiError';
      this.status = status;
      this.reason = reason;
      this.details = details;
    }

    get isQuotaExceeded() {
      return this.status === 403 && QUOTA_ERROR_REASONS.has(this.reason);
    }

    get isRateLimit() {
      return (
        this.status === 429 ||
        this.status >= 500 ||
        (this.status === 403 && RATE_LIMIT_REASONS.has(this.reason))
      );
    }

    get isUnauthorized() {
      return this.status === 401;
    }
  }

  function createYouTubeClient({ accessToken, fetchImpl = globalThis.fetch } = {}) {
    if (!accessToken) {
      throw new Error('Отсутствует OAuth access token.');
    }
    if (typeof fetchImpl !== 'function') {
      throw new Error('fetch API недоступен.');
    }

    async function request(path, { method = 'GET', params = {}, body = null, retries = 4 } = {}) {
      const url = new URL(`${YT_API_BASE}/${path}`);
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          url.searchParams.set(key, String(val));
        }
      }

      const headers = {
        Authorization: `Bearer ${accessToken}`,
      };
      if (body !== null) {
        headers['Content-Type'] = 'application/json';
      }

      let attempt = 0;
      while (true) {
        const res = await fetchImpl(url.toString(), {
          method,
          headers,
          body: body !== null ? JSON.stringify(body) : undefined,
        });

        if (res.status === 204) {
          return null;
        }

        const text = await res.text();
        let json = null;
        if (text) {
          try {
            json = JSON.parse(text);
          } catch (_) {
            json = null;
          }
        }

        if (res.ok) {
          return json;
        }

        const apiErr = json?.error;
        const reason = apiErr?.errors?.[0]?.reason || '';
        const rawMessage = apiErr?.message || `HTTP ${res.status}`;
        const message = String(rawMessage).replace(/<[^>]*>/g, '').trim();
        const err = new YouTubeApiError(message, {
          status: res.status,
          reason,
          details: apiErr,
        });

        if (err.isRateLimit && attempt < retries) {
          attempt++;
          const backoffMs = Math.min(4000, 350 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 150);
          await sleep(backoffMs);
          continue;
        }

        throw err;
      }
    }

    async function paginate(path, params, onPage) {
      let pageToken = '';
      const all = [];
      do {
        const res = await request(path, {
          params: { ...params, maxResults: 50, pageToken },
        });
        const items = Array.isArray(res?.items) ? res.items : [];
        all.push(...items);
        if (typeof onPage === 'function') {
          onPage(all.length, res?.pageInfo?.totalResults || null);
        }
        pageToken = res?.nextPageToken || '';
      } while (pageToken);
      return all;
    }

    return {
      request,
      paginate,

      async getMyChannel() {
        const res = await request('channels', {
          params: { part: 'snippet,contentDetails', mine: 'true' },
        });
        const ch = res?.items?.[0];
        if (!ch) return null;
        return {
          id: ch.id,
          title: ch.snippet?.title || 'YouTube Channel',
          thumbnail: ch.snippet?.thumbnails?.default?.url || '',
          likesPlaylistId: ch.contentDetails?.relatedPlaylists?.likes || '',
        };
      },

      async listMySubscriptions(onPage) {
        const items = await paginate(
          'subscriptions',
          { part: 'snippet', mine: 'true', order: 'alphabetical' },
          onPage
        );
        return items
          .map((item, idx) =>
            normalizeSubscription(
              {
                channelId: item.snippet?.resourceId?.channelId,
                title: item.snippet?.title,
                thumbnail: item.snippet?.thumbnails?.default?.url,
              },
              idx
            )
          )
          .filter(Boolean);
      },

      async listMyPlaylists(onPage) {
        const items = await paginate(
          'playlists',
          { part: 'snippet,status,contentDetails', mine: 'true' },
          onPage
        );
        return items.map((item, idx) =>
          normalizePlaylist(
            {
              sourceId: item.id,
              title: item.snippet?.title,
              description: item.snippet?.description,
              privacyStatus: item.status?.privacyStatus || 'private',
              items: [],
            },
            idx
          )
        );
      },

      async listPlaylistItems(playlistId, onPage) {
        const items = await paginate(
          'playlistItems',
          { part: 'snippet,contentDetails', playlistId },
          onPage
        );
        return items
          .map((item, idx) =>
            normalizePlaylistItem(
              {
                videoId: item.contentDetails?.videoId || item.snippet?.resourceId?.videoId,
                title: item.snippet?.title,
                channelTitle: item.snippet?.videoOwnerChannelTitle || '',
                thumbnail: item.snippet?.thumbnails?.default?.url,
                position: item.snippet?.position ?? idx,
              },
              idx
            )
          )
          .filter(Boolean);
      },

      async listLikedVideos(onPage) {
        const items = await paginate(
          'videos',
          { part: 'snippet', myRating: 'like' },
          onPage
        );
        return items
          .map((item, idx) =>
            normalizePlaylistItem(
              {
                videoId: item.id,
                title: item.snippet?.title,
                channelTitle: item.snippet?.channelTitle || '',
                thumbnail: item.snippet?.thumbnails?.default?.url,
              },
              idx
            )
          )
          .filter(Boolean);
      },

      async subscribeToChannel(channelId) {
        return request('subscriptions', {
          method: 'POST',
          params: { part: 'snippet' },
          body: {
            snippet: {
              resourceId: {
                kind: 'youtube#channel',
                channelId,
              },
            },
          },
        });
      },

      async createPlaylist({ title, description = '', privacyStatus = 'private' }) {
        return request('playlists', {
          method: 'POST',
          params: { part: 'snippet,status' },
          body: {
            snippet: {
              title: String(title || 'Без названия').slice(0, 150),
              description: String(description || '').slice(0, 5000),
            },
            status: {
              privacyStatus: ['private', 'unlisted', 'public'].includes(privacyStatus)
                ? privacyStatus
                : 'private',
            },
          },
        });
      },

      async insertPlaylistItem(playlistId, videoId) {
        return request('playlistItems', {
          method: 'POST',
          params: { part: 'snippet' },
          body: {
            snippet: {
              playlistId,
              resourceId: {
                kind: 'youtube#video',
                videoId,
              },
            },
          },
        });
      },

      async rateVideoLike(videoId) {
        return request('videos/rate', {
          method: 'POST',
          params: { id: videoId, rating: 'like' },
        });
      },
    };
  }

  /**
   * Export subscriptions, playlists (+ thousands of videos), and optionally liked videos
   * from an authenticated YouTube account.
   */
  async function exportFromYouTube(client, options = {}) {
    const {
      includeSubscriptions = true,
      includePlaylists = true,
      includeLiked = true,
      onProgress = () => {},
    } = options;

    onProgress({ stage: 'channel', current: 0, total: 0, message: 'Проверка канала источника...' });
    const channel = await client.getMyChannel();
    if (!channel) {
      throw new Error(
        'У этого Google-аккаунта нет канала YouTube. Откройте youtube.com, создайте канал и попробуйте снова.'
      );
    }

    const result = createEmptyPortData();
    result.sourceChannel = channel;

    if (includeSubscriptions) {
      onProgress({ stage: 'subscriptions', current: 0, total: 0, message: 'Загрузка подписок...' });
      result.subscriptions = await client.listMySubscriptions((count, total) => {
        onProgress({
          stage: 'subscriptions',
          current: count,
          total: total || count,
          message: total ? `Подписки: ${count} / ${total}` : `Загружено подписок: ${count}`,
        });
      });
    }

    if (includePlaylists) {
      onProgress({ stage: 'playlists', current: 0, total: 0, message: 'Загрузка списка плейлистов...' });
      const playlists = await client.listMyPlaylists((count, total) => {
        onProgress({
          stage: 'playlists',
          current: count,
          total: total || count,
          message: `Найдено плейлистов: ${count}`,
        });
      });
      for (let i = 0; i < playlists.length; i++) {
        const pl = playlists[i];
        pl.items = await client.listPlaylistItems(pl.sourceId, (count, total) => {
          onProgress({
            stage: 'playlistItems',
            current: i + 1,
            total: playlists.length,
            message: `Плейлист ${i + 1}/${playlists.length} «${pl.title}»: ${count}${total ? ' / ' + total : ''} видео`,
          });
        });
        if (pl.items.length === 0) {
          onProgress({
            stage: 'playlistItems',
            current: i + 1,
            total: playlists.length,
            message: `Плейлист ${i + 1}/${playlists.length} «${pl.title}»: 0 видео`,
          });
        }
      }
      result.playlists = playlists;
    }

    if (includeLiked) {
      onProgress({ stage: 'liked', current: 0, total: 0, message: 'Загрузка понравившихся видео...' });
      result.likedVideos = await client.listLikedVideos((count, total) => {
        onProgress({
          stage: 'liked',
          current: count,
          total: total || count,
          message: total ? `Лайки: ${count} / ${total}` : `Загружено лайков: ${count}`,
        });
      });
    }

    result.exportedAt = new Date().toISOString();
    return result;
  }

  /**
   * Import selected pending items from PortData into the target YouTube account.
   * Built for large libraries (thousands of videos & ~1000 subscriptions) with batched checkpoints,
   * duplicate avoidance, maxOpsPerRun option, and clean quotaExceeded / pause recovery.
   */
  async function importToYouTube(client, data, options = {}) {
    const {
      skipExistingSubscriptions = true,
      mergePlaylistsByTitle = true,
      forcePrivatePlaylists = false,
      likedMode = 'playlist', // 'playlist' | 'rate'
      likedPlaylistTitle = 'Понравившиеся (перенос)',
      delayMs = 90,
      maxOpsPerRun = 0, // 0 = unlimited until quota or completion
      checkpointInterval = 10,
      signal = null,
      onProgress = () => {},
      onLog = () => {},
      onCheckpoint = async () => {},
    } = options;

    const summary = {
      subscribed: 0,
      subscriptionsSkipped: 0,
      playlistsCreated: 0,
      videosAdded: 0,
      videosSkipped: 0,
      likedRated: 0,
      errors: 0,
      opsExecuted: 0,
      stoppedReason: null, // null | 'aborted' | 'quotaExceeded' | 'maxOpsReached'
    };

    const isAborted = () => Boolean(signal && signal.aborted);
    let opsSinceCheckpoint = 0;

    async function maybeCheckpoint(force = false) {
      if (force || opsSinceCheckpoint >= checkpointInterval) {
        opsSinceCheckpoint = 0;
        await onCheckpoint(data, summary);
      }
    }

    function checkBatchCap() {
      if (maxOpsPerRun > 0 && summary.opsExecuted >= maxOpsPerRun) {
        summary.stoppedReason = 'maxOpsReached';
        return true;
      }
      return false;
    }

    onProgress({ phase: 'init', message: 'Проверка канала получателя...' });
    let targetChannel = null;
    try {
      targetChannel = await client.getMyChannel();
    } catch (err) {
      if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
        summary.stoppedReason = 'quotaExceeded';
        onLog('Дневная квота YouTube API исчерпана. Прогресс сохранён.', 'warn');
        await maybeCheckpoint(true);
        return { targetChannel: null, summary };
      }
      throw err;
    }
    if (!targetChannel) {
      throw new Error(
        'У аккаунта-получателя ещё нет канала YouTube. Откройте youtube.com в этом аккаунте, создайте канал и повторите попытку.'
      );
    }

    // 1. Pre-fetch existing subscriptions for deduplication
    const existingSubIds = new Set();
    const pendingSubs = (data.subscriptions || []).filter(
      (s) => s.selected !== false && s.status === 'pending'
    );

    if (pendingSubs.length > 0 && skipExistingSubscriptions) {
      onProgress({ phase: 'preflight', message: 'Индексация текущих подписок получателя...' });
      try {
        const existing = await client.listMySubscriptions((count) => {
          onProgress({ phase: 'preflight', message: `Проверка подписок получателя: ${count}...` });
        });
        for (const s of existing) existingSubIds.add(s.channelId);
        onLog(`В получателе уже есть подписок: ${existingSubIds.size}`, 'info');
      } catch (err) {
        if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
          summary.stoppedReason = 'quotaExceeded';
          onLog('Дневная квота YouTube API исчерпана. Прогресс сохранён.', 'warn');
          await maybeCheckpoint(true);
          return { targetChannel, summary };
        }
        throw err;
      }
    }

    // 2. Import subscriptions
    for (let i = 0; i < pendingSubs.length; i++) {
      if (isAborted()) {
        summary.stoppedReason = 'aborted';
        await maybeCheckpoint(true);
        return { targetChannel, summary };
      }
      if (checkBatchCap()) {
        await maybeCheckpoint(true);
        return { targetChannel, summary };
      }

      const sub = pendingSubs[i];
      onProgress({
        phase: 'subscriptions',
        current: i + 1,
        total: pendingSubs.length,
        message: `Подписка ${i + 1}/${pendingSubs.length}: ${sub.title}`,
      });

      if (skipExistingSubscriptions && existingSubIds.has(sub.channelId)) {
        sub.status = 'skipped';
        summary.subscriptionsSkipped++;
        opsSinceCheckpoint++;
        await maybeCheckpoint(false);
        continue;
      }

      try {
        await client.subscribeToChannel(sub.channelId);
        sub.status = 'done';
        sub.error = '';
        existingSubIds.add(sub.channelId);
        summary.subscribed++;
        summary.opsExecuted++;
        opsSinceCheckpoint++;
        if (summary.subscribed % 25 === 0 || pendingSubs.length <= 30) {
          onLog(`Подписка оформлена (${summary.subscribed}): ${sub.title}`, 'success');
        }
      } catch (err) {
        if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
          summary.stoppedReason = 'quotaExceeded';
          onLog('Достигнута дневная квота YouTube API. Прогресс сохранён.', 'warn');
          await maybeCheckpoint(true);
          return { targetChannel, summary };
        }
        if (err instanceof YouTubeApiError && err.isUnauthorized) {
          await maybeCheckpoint(true);
          throw new Error('Срок действия OAuth-токена истёк. Войдите в получателя повторно и нажмите «Продолжить».');
        }
        if (err instanceof YouTubeApiError && err.reason === 'subscriptionDuplicate') {
          sub.status = 'skipped';
          existingSubIds.add(sub.channelId);
          summary.subscriptionsSkipped++;
        } else {
          sub.status = 'error';
          sub.error = err.message || 'Ошибка подписки';
          summary.errors++;
          summary.opsExecuted++;
          onLog(`Ошибка подписки (${sub.title}): ${sub.error}`, 'error');
        }
        opsSinceCheckpoint++;
      }

      await maybeCheckpoint(false);
      await sleep(delayMs);
    }

    // 3. Pre-fetch existing playlists if merging
    const existingPlaylistsByTitle = new Map();
    const activePlaylists = (data.playlists || []).filter(
      (pl) =>
        pl.selected !== false &&
        (pl.items || []).some((it) => it.selected !== false && it.status === 'pending')
    );

    if (activePlaylists.length > 0 && mergePlaylistsByTitle) {
      onProgress({ phase: 'preflight', message: 'Проверка существующих плейлистов получателя...' });
      try {
        const existingPls = await client.listMyPlaylists();
        for (const pl of existingPls) {
          const key = pl.title.trim().toLowerCase();
          if (!existingPlaylistsByTitle.has(key)) {
            existingPlaylistsByTitle.set(key, pl.sourceId);
          }
        }
      } catch (err) {
        if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
          summary.stoppedReason = 'quotaExceeded';
          onLog('Дневная квота YouTube API исчерпана. Прогресс сохранён.', 'warn');
          await maybeCheckpoint(true);
          return { targetChannel, summary };
        }
        throw err;
      }
    }

    // 4. Import playlists and videos
    for (let p = 0; p < activePlaylists.length; p++) {
      if (isAborted()) {
        summary.stoppedReason = 'aborted';
        await maybeCheckpoint(true);
        return { targetChannel, summary };
      }
      if (checkBatchCap()) {
        await maybeCheckpoint(true);
        return { targetChannel, summary };
      }

      const pl = activePlaylists[p];
      let targetPlaylistId = pl.targetId || '';

      if (!targetPlaylistId && mergePlaylistsByTitle) {
        const matchedId = existingPlaylistsByTitle.get(pl.title.trim().toLowerCase());
        if (matchedId) {
          targetPlaylistId = matchedId;
          pl.targetId = matchedId;
          pl.status = 'done';
          onLog(`Используется существующий плейлист: «${pl.title}»`, 'info');
        }
      }

      if (!targetPlaylistId) {
        onProgress({
          phase: 'playlists',
          message: `Создание плейлиста «${pl.title}»...`,
        });
        try {
          const created = await client.createPlaylist({
            title: pl.title,
            description: pl.description,
            privacyStatus: forcePrivatePlaylists ? 'private' : pl.privacyStatus,
          });
          targetPlaylistId = created.id;
          pl.targetId = targetPlaylistId;
          pl.status = 'done';
          summary.playlistsCreated++;
          summary.opsExecuted++;
          opsSinceCheckpoint++;
          existingPlaylistsByTitle.set(pl.title.trim().toLowerCase(), targetPlaylistId);
          onLog(`Создан плейлист: «${pl.title}»`, 'success');
          await maybeCheckpoint(true);
          await sleep(delayMs);
        } catch (err) {
          if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
            summary.stoppedReason = 'quotaExceeded';
            onLog('Достигнута дневная квота YouTube API при создании плейлиста.', 'warn');
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          if (err instanceof YouTubeApiError && err.isUnauthorized) {
            await maybeCheckpoint(true);
            throw new Error('Срок действия OAuth-токена истёк. Войдите в получателя повторно и нажмите «Продолжить».');
          }
          pl.status = 'error';
          pl.error = err.message || 'Ошибка создания плейлиста';
          summary.errors++;
          onLog(`Ошибка создания плейлиста «${pl.title}»: ${pl.error}`, 'error');
          await maybeCheckpoint(true);
          continue;
        }
      }

      const existingVideoIds = new Set();
      if (mergePlaylistsByTitle && targetPlaylistId) {
        try {
          onProgress({
            phase: 'preflight',
            message: `Индексация видео в плейлисте «${pl.title}»...`,
          });
          const existingItems = await client.listPlaylistItems(targetPlaylistId);
          for (const item of existingItems) existingVideoIds.add(item.videoId);
        } catch (_) {}
      }

      const pendingItems = (pl.items || []).filter(
        (it) => it.selected !== false && it.status === 'pending'
      );

      for (let v = 0; v < pendingItems.length; v++) {
        if (isAborted()) {
          summary.stoppedReason = 'aborted';
          await maybeCheckpoint(true);
          return { targetChannel, summary };
        }
        if (checkBatchCap()) {
          await maybeCheckpoint(true);
          return { targetChannel, summary };
        }

        const item = pendingItems[v];
        onProgress({
          phase: 'playlistItems',
          current: v + 1,
          total: pendingItems.length,
          message: `«${pl.title}» (${v + 1}/${pendingItems.length}): ${item.title}`,
        });

        if (existingVideoIds.has(item.videoId)) {
          item.status = 'skipped';
          summary.videosSkipped++;
          opsSinceCheckpoint++;
          await maybeCheckpoint(false);
          continue;
        }

        try {
          await client.insertPlaylistItem(targetPlaylistId, item.videoId);
          item.status = 'done';
          item.error = '';
          existingVideoIds.add(item.videoId);
          summary.videosAdded++;
          summary.opsExecuted++;
          opsSinceCheckpoint++;
          if (summary.videosAdded % 50 === 0) {
            onLog(`«${pl.title}»: добавлено ${summary.videosAdded} видео...`, 'success');
          }
        } catch (err) {
          if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
            summary.stoppedReason = 'quotaExceeded';
            onLog('Достигнута дневная квота YouTube API. Прогресс сохранён.', 'warn');
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          if (err instanceof YouTubeApiError && err.isUnauthorized) {
            await maybeCheckpoint(true);
            throw new Error('Срок действия OAuth-токена истёк. Войдите в получателя повторно и нажмите «Продолжить».');
          }
          item.status = 'error';
          item.error = err.message || 'Видео недоступно';
          summary.errors++;
          summary.opsExecuted++;
          opsSinceCheckpoint++;
          onLog(`Пропущено (${item.title}): ${item.error}`, 'error');
        }

        await maybeCheckpoint(false);
        await sleep(delayMs);
      }
    }

    // 5. Import Liked Videos
    const pendingLiked = (data.likedVideos || []).filter(
      (v) => v.selected !== false && v.status === 'pending'
    );

    if (pendingLiked.length > 0) {
      if (likedMode === 'playlist') {
        let likedPlId = data.likedTargetPlaylistId || '';
        if (!likedPlId && mergePlaylistsByTitle) {
          if (existingPlaylistsByTitle.size === 0) {
            const existingPls = await client.listMyPlaylists();
            for (const pl of existingPls) {
              existingPlaylistsByTitle.set(pl.title.trim().toLowerCase(), pl.sourceId);
            }
          }
          likedPlId = existingPlaylistsByTitle.get(likedPlaylistTitle.trim().toLowerCase()) || '';
          if (likedPlId) data.likedTargetPlaylistId = likedPlId;
        }

        if (!likedPlId) {
          if (checkBatchCap()) {
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          onProgress({ phase: 'liked', message: `Создание плейлиста «${likedPlaylistTitle}»...` });
          try {
            const created = await client.createPlaylist({
              title: likedPlaylistTitle,
              description: 'Перенесено из понравившихся видео через Port',
              privacyStatus: 'private',
            });
            likedPlId = created.id;
            data.likedTargetPlaylistId = likedPlId;
            summary.playlistsCreated++;
            summary.opsExecuted++;
            opsSinceCheckpoint++;
            onLog(`Создан плейлист: «${likedPlaylistTitle}»`, 'success');
            await maybeCheckpoint(true);
            await sleep(delayMs);
          } catch (err) {
            if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
              summary.stoppedReason = 'quotaExceeded';
              onLog('Достигнута дневная квота YouTube API.', 'warn');
              await maybeCheckpoint(true);
              return { targetChannel, summary };
            }
            summary.errors++;
            onLog(`Ошибка создания плейлиста для понравившихся: ${err.message}`, 'error');
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
        }

        const existingLikedInPl = new Set();
        try {
          const items = await client.listPlaylistItems(likedPlId);
          for (const it of items) existingLikedInPl.add(it.videoId);
        } catch (_) {}

        for (let i = 0; i < pendingLiked.length; i++) {
          if (isAborted()) {
            summary.stoppedReason = 'aborted';
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          if (checkBatchCap()) {
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          const item = pendingLiked[i];
          onProgress({
            phase: 'liked',
            current: i + 1,
            total: pendingLiked.length,
            message: `Понравившиеся (${i + 1}/${pendingLiked.length}): ${item.title}`,
          });

          if (existingLikedInPl.has(item.videoId)) {
            item.status = 'skipped';
            summary.videosSkipped++;
            opsSinceCheckpoint++;
            await maybeCheckpoint(false);
            continue;
          }

          try {
            await client.insertPlaylistItem(likedPlId, item.videoId);
            item.status = 'done';
            item.error = '';
            existingLikedInPl.add(item.videoId);
            summary.videosAdded++;
            summary.opsExecuted++;
            opsSinceCheckpoint++;
          } catch (err) {
            if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
              summary.stoppedReason = 'quotaExceeded';
              onLog('Достигнута дневная квота YouTube API. Прогресс сохранён.', 'warn');
              await maybeCheckpoint(true);
              return { targetChannel, summary };
            }
            item.status = 'error';
            item.error = err.message || 'Видео недоступно';
            summary.errors++;
            summary.opsExecuted++;
            opsSinceCheckpoint++;
            onLog(`Пропущено лайкнутое видео (${item.title}): ${item.error}`, 'error');
          }

          await maybeCheckpoint(false);
          await sleep(delayMs);
        }
      } else {
        for (let i = 0; i < pendingLiked.length; i++) {
          if (isAborted()) {
            summary.stoppedReason = 'aborted';
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          if (checkBatchCap()) {
            await maybeCheckpoint(true);
            return { targetChannel, summary };
          }
          const item = pendingLiked[i];
          onProgress({
            phase: 'liked',
            current: i + 1,
            total: pendingLiked.length,
            message: `Лайк (${i + 1}/${pendingLiked.length}): ${item.title}`,
          });

          try {
            await client.rateVideoLike(item.videoId);
            item.status = 'done';
            item.error = '';
            summary.likedRated++;
            summary.opsExecuted++;
            opsSinceCheckpoint++;
          } catch (err) {
            if (err instanceof YouTubeApiError && err.isQuotaExceeded) {
              summary.stoppedReason = 'quotaExceeded';
              onLog('Достигнута дневная квота YouTube API. Прогресс сохранён.', 'warn');
              await maybeCheckpoint(true);
              return { targetChannel, summary };
            }
            item.status = 'error';
            item.error = err.message || 'Ошибка оценки видео';
            summary.errors++;
            summary.opsExecuted++;
            opsSinceCheckpoint++;
            onLog(`Ошибка лайка (${item.title}): ${item.error}`, 'error');
          }

          await maybeCheckpoint(false);
          await sleep(delayMs);
        }
      }
    }

    await maybeCheckpoint(true);
    return { targetChannel, summary };
  }

  return {
    QUOTA_COSTS,
    YouTubeApiError,
    parseCsv,
    extractChannelIdFromCell,
    extractVideoIdFromCell,
    derivePlaylistTitleFromFilename,
    createEmptyPortData,
    normalizePortData,
    parseImportedFiles,
    estimateQuota,
    createYouTubeClient,
    exportFromYouTube,
    importToYouTube,
  };
});

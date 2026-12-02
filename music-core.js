(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PortMusicCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize';
  const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
  const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

  const SPOTIFY_SCOPES = [
    'user-read-private',
    'playlist-read-private',
    'playlist-read-collaborative',
    'playlist-modify-private',
    'playlist-modify-public',
    'user-library-read',
    'user-library-modify',
  ].join(' ');

  function sleep(ms) {
    if (!ms || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function createEmptyMusicData(sourceService = 'yandex') {
    return {
      version: 1,
      type: 'music',
      sourceService,
      exportedAt: new Date().toISOString(),
      sourceUser: null,
      playlists: [],
      likedTracks: [],
    };
  }

  function normalizeTrack(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || raw.name || raw.track || '').trim();
    const artist = String(raw.artist || raw.artists || raw.author || '').trim();
    if (!title) return null;
    return {
      id: raw.id || '',
      uri: raw.uri || (raw.id && /^[A-Za-z0-9]{22}$/.test(raw.id) ? `spotify:track:${raw.id}` : ''),
      title,
      artist,
      album: String(raw.album || '').trim(),
      selected: raw.selected !== false,
      status: raw.status || 'pending', // pending | done | not_found | error
      error: raw.error || '',
      order: typeof raw.order === 'number' ? raw.order : idx,
    };
  }

  function normalizePlaylist(raw, idx = 0) {
    const tracks = Array.isArray(raw.tracks || raw.items)
      ? (raw.tracks || raw.items).map((t, i) => normalizeTrack(t, i)).filter(Boolean)
      : [];
    return {
      sourceId: raw.sourceId || raw.id || `music-pl-${idx}`,
      targetId: raw.targetId || '',
      title: String(raw.title || raw.name || `Плейлист ${idx + 1}`).trim(),
      description: String(raw.description || '').trim(),
      isPublic: Boolean(raw.isPublic),
      selected: raw.selected !== false,
      status: raw.status || 'pending',
      error: raw.error || '',
      tracks,
    };
  }

  function normalizeMusicData(raw) {
    const base = createEmptyMusicData(raw?.sourceService || 'yandex');
    if (!raw || typeof raw !== 'object') return base;
    base.exportedAt = raw.exportedAt || base.exportedAt;
    base.sourceUser = raw.sourceUser || null;
    if (Array.isArray(raw.playlists)) {
      base.playlists = raw.playlists.map((pl, idx) => normalizePlaylist(pl, idx));
    }
    if (Array.isArray(raw.likedTracks)) {
      base.likedTracks = raw.likedTracks.map((t, idx) => normalizeTrack(t, idx)).filter(Boolean);
    }
    return base;
  }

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

  function extractYandexPlaylistUrl(text) {
    const match = String(text || '').match(
      /https?:\/\/music\.yandex\.(?:ru|com|by|kz|uz)\/(?:users\/[^/\s]+\/playlists\/\d+|playlists\/[A-Za-z0-9._-]+)[^\s]*/i
    );
    return match ? match[0] : '';
  }

  function stripDurationAndNoise(line) {
    return String(line || '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/^\s*(?:\d+[.)]\s*|[•·▪▫◦–—-]\s+)/, '')
      .replace(/\s+\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Smart parser for plain text, Yandex Music share text, numbered lists,
   * tab-separated lines, and multi-line track blocks (Title / Artist / 3:45).
   */
  function parsePlainTrackList(text, defaultPlaylistTitle = 'Импорт треков') {
    const rawLines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const playlists = [];
    let current = {
      title: defaultPlaylistTitle,
      tracks: [],
    };

    const pushCurrent = () => {
      if (current.tracks.length > 0) {
        playlists.push(normalizePlaylist(current, playlists.length));
      }
    };

    // Detect multi-line Yandex Music web UI copy-paste pattern (contains standalone duration lines like "3:45")
    const durationOnlyRe = /^\d{1,2}:\d{2}(?::\d{2})?$/;
    const hasStandaloneDurations = rawLines.some((l) => durationOnlyRe.test(l));

    if (hasStandaloneDurations) {
      let buffer = [];
      const flushBuffer = () => {
        const cleaned = buffer
          .filter((l) => !/^\d+$/.test(l) && !durationOnlyRe.test(l) && !/^https?:\/\//i.test(l))
          .map(stripDurationAndNoise)
          .filter(Boolean);
        if (cleaned.length >= 2) {
          current.tracks.push(
            normalizeTrack(
              { title: cleaned[0], artist: cleaned[1], album: cleaned[2] || '' },
              current.tracks.length
            )
          );
        } else if (cleaned.length === 1) {
          const sep = cleaned[0].match(/^(.+?)\s+[—–-]\s+(.+)$/);
          if (sep) {
            current.tracks.push(
              normalizeTrack({ artist: sep[1], title: sep[2] }, current.tracks.length)
            );
          }
        }
        buffer = [];
      };

      for (const line of rawLines) {
        if (line.startsWith('#')) {
          flushBuffer();
          pushCurrent();
          current = {
            title: line.replace(/^#+\s*/, '').trim() || defaultPlaylistTitle,
            tracks: [],
          };
          continue;
        }
        if (durationOnlyRe.test(line)) {
          flushBuffer();
          continue;
        }
        buffer.push(line);
      }
      flushBuffer();
      pushCurrent();
      if (playlists.length > 0) return playlists;
      current = { title: defaultPlaylistTitle, tracks: [] };
    }

    for (const rawLine of rawLines) {
      if (rawLine.startsWith('#')) {
        pushCurrent();
        current = {
          title: rawLine.replace(/^#+\s*/, '').trim() || defaultPlaylistTitle,
          tracks: [],
        };
        continue;
      }

      // Skip standalone URLs or pure index numbers
      if (/^https?:\/\/\S+$/i.test(rawLine) || /^\d+$/.test(rawLine)) {
        continue;
      }

      // Yandex Mobile "Share" format: Послушай «Title» — Artist на Яндекс Музыке: https://...
      const shareMatch = rawLine.match(/«([^»]+)»\s*[—–-]\s*(.+?)(?:\s+на\s+Яндекс|\s+https?:|$)/i);
      if (shareMatch) {
        current.tracks.push(
          normalizeTrack(
            { title: shareMatch[1].trim(), artist: stripDurationAndNoise(shareMatch[2]) },
            current.tracks.length
          )
        );
        continue;
      }

      // Tab-separated (e.g. Artist \t Title)
      if (rawLine.includes('\t')) {
        const parts = rawLine
          .split('\t')
          .map((p) => stripDurationAndNoise(p))
          .filter(Boolean);
        if (parts.length >= 2) {
          current.tracks.push(
            normalizeTrack(
              { artist: parts[0], title: parts[1], album: parts[2] || '' },
              current.tracks.length
            )
          );
          continue;
        }
      }

      const line = stripDurationAndNoise(rawLine);
      if (!line) continue;

      // Split on " — ", " – ", or " - "
      const sepMatch = line.match(/^(.+?)\s+[—–-]\s+(.+)$/);
      if (sepMatch) {
        current.tracks.push(
          normalizeTrack(
            { artist: sepMatch[1].trim(), title: sepMatch[2].trim() },
            current.tracks.length
          )
        );
      } else {
        current.tracks.push(
          normalizeTrack({ artist: '', title: line }, current.tracks.length)
        );
      }
    }

    pushCurrent();
    return playlists;
  }

  function parseSmartMusicInput(text, defaultTitle = 'Яндекс Музыка') {
    const trimmed = String(text || '').trim();
    if (!trimmed) return { playlists: [], likedTracks: [], yandexUrl: '' };

    const yandexUrl = extractYandexPlaylistUrl(trimmed);

    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const { data } = parseMusicFiles([{ name: 'pasted.json', text: trimmed }], 'yandex');
      if (data.playlists.length > 0 || data.likedTracks.length > 0) {
        return { playlists: data.playlists, likedTracks: data.likedTracks, yandexUrl };
      }
    }

    // Check if CSV header
    const firstLine = trimmed.split(/\r?\n/)[0].toLowerCase();
    if (
      firstLine.includes(',') &&
      (firstLine.includes('track') || firstLine.includes('artist') || firstLine.includes('название'))
    ) {
      const { data } = parseMusicFiles([{ name: 'pasted.csv', text: trimmed }], 'yandex');
      if (data.playlists.length > 0 || data.likedTracks.length > 0) {
        return { playlists: data.playlists, likedTracks: data.likedTracks, yandexUrl };
      }
    }

    const playlists = parsePlainTrackList(trimmed, defaultTitle);
    return { playlists, likedTracks: [], yandexUrl };
  }

  function parseMusicFiles(files, sourceService = 'yandex') {
    const merged = createEmptyMusicData(sourceService);
    const warnings = [];

    for (const file of files || []) {
      const name = String(file.name || '');
      const text = String(file.text || '');
      const lower = name.toLowerCase();

      if (lower.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const norm = normalizeMusicData(parsed);
            if (!merged.sourceUser && norm.sourceUser) merged.sourceUser = norm.sourceUser;
            merged.playlists.push(...norm.playlists);
            merged.likedTracks.push(...norm.likedTracks);
            continue;
          }
          if (Array.isArray(parsed)) {
            const tracks = parsed
              .map((t, idx) =>
                normalizeTrack(
                  {
                    title: t.title || t.name,
                    artist:
                      t.artist ||
                      (Array.isArray(t.artists)
                        ? t.artists.map((a) => a.name || a).join(', ')
                        : ''),
                    album: t.album?.title || t.album || '',
                  },
                  idx
                )
              )
              .filter(Boolean);
            if (tracks.length > 0) {
              if (lower.includes('like') || lower.includes('мне нрав')) {
                merged.likedTracks.push(...tracks);
              } else {
                merged.playlists.push(
                  normalizePlaylist(
                    {
                      title: name.replace(/\.json$/i, ''),
                      tracks,
                    },
                    merged.playlists.length
                  )
                );
              }
            } else {
              warnings.push(`Файл «${name}»: треки не найдены.`);
            }
            continue;
          }
        } catch (err) {
          warnings.push(`Файл «${name}»: ошибка JSON (${err.message}).`);
          continue;
        }
      }

      if (lower.endsWith('.csv')) {
        const rows = parseCsv(text);
        if (rows.length < 2) {
          warnings.push(`Файл «${name}» пуст.`);
          continue;
        }
        const header = rows[0].map((h) => h.toLowerCase());
        const titleCol = header.findIndex(
          (h) => h === 'title' || h.includes('track name') || h.includes('название') || h === 'track'
        );
        const artistCol = header.findIndex(
          (h) => h.includes('artist') || h.includes('исполнитель') || h.includes('автор')
        );
        const albumCol = header.findIndex((h) => h.includes('album') || h.includes('альбом'));
        const uriCol = header.findIndex((h) => h.includes('track uri') || h === 'uri');

        const tracks = [];
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r];
          const title = titleCol >= 0 ? row[titleCol] : row[0];
          const artist = artistCol >= 0 ? row[artistCol] : row[1] || '';
          const album = albumCol >= 0 ? row[albumCol] : '';
          const uri = uriCol >= 0 ? row[uriCol] : '';
          const tr = normalizeTrack({ title, artist, album, uri }, tracks.length);
          if (tr) tracks.push(tr);
        }

        if (tracks.length > 0) {
          if (lower.includes('liked') || lower.includes('понрав')) {
            merged.likedTracks.push(...tracks);
          } else {
            merged.playlists.push(
              normalizePlaylist(
                { title: name.replace(/\.csv$/i, '').replace(/_/g, ' '), tracks },
                merged.playlists.length
              )
            );
          }
        } else {
          warnings.push(`Файл «${name}»: не удалось распознать колонки треков.`);
        }
        continue;
      }

      if (lower.endsWith('.txt') || !name.includes('.')) {
        const pls = parsePlainTrackList(
          text,
          name ? name.replace(/\.txt$/i, '').replace(/_/g, ' ') : 'Список треков'
        );
        if (pls.length > 0) {
          merged.playlists.push(...pls);
        } else {
          warnings.push(`Файл «${name || 'текст'}»: треки не найдены.`);
        }
        continue;
      }

      warnings.push(`Файл «${name}» пропущен (поддерживаются .json, .csv, .txt).`);
    }

    return { data: merged, warnings };
  }

  function exportMusicToText(data) {
    const lines = [];
    if (data.likedTracks && data.likedTracks.length > 0) {
      lines.push('# Понравившиеся треки');
      for (const t of data.likedTracks) {
        if (t.selected === false) continue;
        lines.push(t.artist ? `${t.artist} - ${t.title}` : t.title);
      }
      lines.push('');
    }
    for (const pl of data.playlists || []) {
      if (pl.selected === false) continue;
      lines.push(`# ${pl.title}`);
      for (const t of pl.tracks || []) {
        if (t.selected === false) continue;
        lines.push(t.artist ? `${t.artist} - ${t.title}` : t.title);
      }
      lines.push('');
    }
    return lines.join('\n').trim();
  }

  function exportMusicToCsv(data) {
    const esc = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = ['Playlist,Artist,Title,Album'];
    for (const t of data.likedTracks || []) {
      if (t.selected === false) continue;
      rows.push([esc('Понравившиеся'), esc(t.artist), esc(t.title), esc(t.album)].join(','));
    }
    for (const pl of data.playlists || []) {
      if (pl.selected === false) continue;
      for (const t of pl.tracks || []) {
        if (t.selected === false) continue;
        rows.push([esc(pl.title), esc(t.artist), esc(t.title), esc(t.album)].join(','));
      }
    }
    return '\uFEFF' + rows.join('\n');
  }

  /* --- Spotify PKCE Helpers --- */
  function base64UrlEncode(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function createPkcePair() {
    const random = new Uint8Array(48);
    globalThis.crypto.getRandomValues(random);
    const verifier = base64UrlEncode(random);
    const data = new TextEncoder().encode(verifier);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    const challenge = base64UrlEncode(new Uint8Array(digest));
    return { verifier, challenge };
  }

  function buildSpotifyAuthUrl({ clientId, redirectUri, codeChallenge, stateToken }) {
    const url = new URL(SPOTIFY_AUTH_URL);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', SPOTIFY_SCOPES);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('code_challenge', codeChallenge);
    if (stateToken) url.searchParams.set('state', stateToken);
    url.searchParams.set('show_dialog', 'true');
    return url.toString();
  }

  async function exchangeSpotifyCode({ clientId, code, redirectUri, codeVerifier, fetchImpl = globalThis.fetch }) {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });
    const res = await fetchImpl(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json?.error_description || json?.error || `Spotify OAuth HTTP ${res.status}`);
    }
    return json;
  }

  /* --- Spotify Web API Client --- */
  function createSpotifyClient({ accessToken, fetchImpl = globalThis.fetch } = {}) {
    if (!accessToken) throw new Error('Отсутствует Spotify access token.');

    async function request(pathOrUrl, { method = 'GET', params = {}, body = null, retries = 4 } = {}) {
      const url = pathOrUrl.startsWith('http')
        ? new URL(pathOrUrl)
        : new URL(`${SPOTIFY_API_BASE}/${pathOrUrl}`);
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }

      const headers = { Authorization: `Bearer ${accessToken}` };
      if (body !== null) headers['Content-Type'] = 'application/json';

      let attempt = 0;
      while (true) {
        const res = await fetchImpl(url.toString(), {
          method,
          headers,
          body: body !== null ? JSON.stringify(body) : undefined,
        });

        if (res.status === 204 || res.status === 200 && res.headers.get('content-length') === '0') {
          return null;
        }

        if (res.status === 429 && attempt < retries) {
          attempt++;
          const retryAfter = parseInt(res.headers.get('Retry-After') || '1', 10) || 1;
          await sleep(Math.min(10000, retryAfter * 1000 + 150));
          continue;
        }

        const text = await res.text();
        let json = null;
        if (text) {
          try {
            json = JSON.parse(text);
          } catch (_) {}
        }

        if (res.ok) return json;

        if (res.status >= 500 && attempt < retries) {
          attempt++;
          await sleep(400 * attempt);
          continue;
        }

        const msg = json?.error?.message || `Spotify HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
    }

    async function paginate(initialPath, params = {}, onPage) {
      let nextUrl = initialPath;
      let first = true;
      const items = [];
      while (nextUrl) {
        const res = await request(nextUrl, first ? { params } : {});
        first = false;
        const pageItems = Array.isArray(res?.items) ? res.items : [];
        items.push(...pageItems);
        if (typeof onPage === 'function') onPage(items.length, res?.total || null);
        nextUrl = res?.next || null;
      }
      return items;
    }

    return {
      async getMe() {
        const me = await request('me');
        return {
          id: me.id,
          title: me.display_name || me.id,
          thumbnail: me.images?.[0]?.url || '',
        };
      },

      async listMyPlaylists(onPage) {
        const raw = await paginate('me/playlists', { limit: 50 }, onPage);
        return raw.map((pl, idx) =>
          normalizePlaylist(
            {
              sourceId: pl.id,
              title: pl.name,
              description: pl.description,
              isPublic: pl.public,
              tracks: [],
            },
            idx
          )
        );
      },

      async listPlaylistTracks(playlistId, onPage) {
        const raw = await paginate(
          `playlists/${playlistId}/tracks`,
          { limit: 100, fields: 'items(track(id,uri,name,artists(name),album(name))),next,total' },
          onPage
        );
        return raw
          .map((item, idx) => {
            const tr = item?.track;
            if (!tr || !tr.name) return null;
            return normalizeTrack(
              {
                id: tr.id,
                uri: tr.uri,
                title: tr.name,
                artist: (tr.artists || []).map((a) => a.name).join(', '),
                album: tr.album?.name || '',
              },
              idx
            );
          })
          .filter(Boolean);
      },

      async listLikedTracks(onPage) {
        const raw = await paginate('me/tracks', { limit: 50 }, onPage);
        return raw
          .map((item, idx) => {
            const tr = item?.track;
            if (!tr || !tr.name) return null;
            return normalizeTrack(
              {
                id: tr.id,
                uri: tr.uri,
                title: tr.name,
                artist: (tr.artists || []).map((a) => a.name).join(', '),
                album: tr.album?.name || '',
              },
              idx
            );
          })
          .filter(Boolean);
      },

      async searchTrack(artist, title) {
        const cleanTitle = String(title || '').replace(/\(feat\.[^)]+\)/gi, '').trim();
        const q = artist ? `track:${cleanTitle} artist:${artist}` : cleanTitle;
        let res = await request('search', { params: { q, type: 'track', limit: 3 } });
        let hit = res?.tracks?.items?.[0];
        if (!hit && artist) {
          // Broader fallback query without field qualifiers
          res = await request('search', {
            params: { q: `${artist} ${cleanTitle}`, type: 'track', limit: 3 },
          });
          hit = res?.tracks?.items?.[0];
        }
        return hit ? { id: hit.id, uri: hit.uri } : null;
      },

      async createPlaylist(userId, { title, description = '', isPublic = false }) {
        return request(`users/${encodeURIComponent(userId)}/playlists`, {
          method: 'POST',
          body: {
            name: String(title || 'Port Playlist').slice(0, 100),
            description: String(description || 'Перенесено через Port').slice(0, 300),
            public: Boolean(isPublic),
          },
        });
      },

      async addTracksToPlaylist(playlistId, uris) {
        return request(`playlists/${playlistId}/tracks`, {
          method: 'POST',
          body: { uris },
        });
      },

      async saveLikedTracks(ids) {
        return request('me/tracks', {
          method: 'PUT',
          body: { ids },
        });
      },
    };
  }

  async function exportFromSpotify(client, options = {}) {
    const { onProgress = () => {} } = options;
    onProgress({ message: 'Загрузка профиля Spotify...' });
    const me = await client.getMe();
    const result = createEmptyMusicData('spotify');
    result.sourceUser = me;

    onProgress({ message: 'Загрузка списка плейлистов Spotify...' });
    const playlists = await client.listMyPlaylists((count) => {
      onProgress({ message: `Найдено плейлистов: ${count}` });
    });

    for (let i = 0; i < playlists.length; i++) {
      const pl = playlists[i];
      pl.tracks = await client.listPlaylistTracks(pl.sourceId, (count, total) => {
        onProgress({
          current: i + 1,
          total: playlists.length,
          message: `Плейлист ${i + 1}/${playlists.length} «${pl.title}»: ${count}${total ? '/' + total : ''}`,
        });
      });
    }
    result.playlists = playlists;

    onProgress({ message: 'Загрузка любимых треков Spotify...' });
    result.likedTracks = await client.listLikedTracks((count, total) => {
      onProgress({
        message: total ? `Любимые треки: ${count}/${total}` : `Любимые треки: ${count}`,
      });
    });

    result.exportedAt = new Date().toISOString();
    return result;
  }

  async function importToSpotify(client, data, options = {}) {
    const {
      delayMs = 50,
      signal = null,
      onProgress = () => {},
      onLog = () => {},
      onCheckpoint = async () => {},
    } = options;

    const summary = {
      playlistsCreated: 0,
      tracksAdded: 0,
      likedSaved: 0,
      notFound: 0,
      errors: 0,
      stoppedReason: null,
    };

    const isAborted = () => Boolean(signal && signal.aborted);

    onProgress({ message: 'Проверка профиля Spotify...' });
    const me = await client.getMe();

    // 1. Liked tracks
    const pendingLiked = (data.likedTracks || []).filter(
      (t) => t.selected !== false && t.status === 'pending'
    );
    const likedIdsBatch = [];

    for (let i = 0; i < pendingLiked.length; i++) {
      if (isAborted()) {
        summary.stoppedReason = 'aborted';
        await onCheckpoint(data);
        return { targetUser: me, summary };
      }
      const tr = pendingLiked[i];
      onProgress({
        current: i + 1,
        total: pendingLiked.length,
        message: `Поиск лайка ${i + 1}/${pendingLiked.length}: ${tr.artist ? tr.artist + ' - ' : ''}${tr.title}`,
      });

      try {
        let trackId = tr.id;
        if (!trackId) {
          const found = await client.searchTrack(tr.artist, tr.title);
          if (found) {
            trackId = found.id;
            tr.id = found.id;
            tr.uri = found.uri;
          }
        }
        if (!trackId) {
          tr.status = 'not_found';
          summary.notFound++;
          onLog(`Не найден в Spotify: ${tr.artist ? tr.artist + ' - ' : ''}${tr.title}`, 'warn');
        } else {
          likedIdsBatch.push({ tr, id: trackId });
        }
      } catch (err) {
        tr.status = 'error';
        tr.error = err.message;
        summary.errors++;
      }

      if (likedIdsBatch.length >= 50 || (i === pendingLiked.length - 1 && likedIdsBatch.length > 0)) {
        const batch = likedIdsBatch.splice(0, 50);
        try {
          await client.saveLikedTracks(batch.map((b) => b.id));
          for (const b of batch) b.tr.status = 'done';
          summary.likedSaved += batch.length;
        } catch (err) {
          for (const b of batch) {
            b.tr.status = 'error';
            b.tr.error = err.message;
          }
          summary.errors += batch.length;
        }
        await onCheckpoint(data);
      }

      await sleep(delayMs);
    }

    // 2. Playlists
    const activePlaylists = (data.playlists || []).filter(
      (pl) =>
        pl.selected !== false &&
        (pl.tracks || []).some((t) => t.selected !== false && t.status === 'pending')
    );

    for (const pl of activePlaylists) {
      if (isAborted()) {
        summary.stoppedReason = 'aborted';
        await onCheckpoint(data);
        return { targetUser: me, summary };
      }

      let targetId = pl.targetId;
      if (!targetId) {
        onProgress({ message: `Создание плейлиста «${pl.title}»...` });
        const created = await client.createPlaylist(me.id, {
          title: pl.title,
          description: pl.description,
          isPublic: pl.isPublic,
        });
        targetId = created.id;
        pl.targetId = targetId;
        pl.status = 'done';
        summary.playlistsCreated++;
        onLog(`Создан плейлист Spotify: «${pl.title}»`, 'success');
      }

      const pendingTracks = (pl.tracks || []).filter(
        (t) => t.selected !== false && t.status === 'pending'
      );
      const uriBatch = [];

      for (let i = 0; i < pendingTracks.length; i++) {
        if (isAborted()) {
          summary.stoppedReason = 'aborted';
          await onCheckpoint(data);
          return { targetUser: me, summary };
        }
        const tr = pendingTracks[i];
        onProgress({
          current: i + 1,
          total: pendingTracks.length,
          message: `«${pl.title}» (${i + 1}/${pendingTracks.length}): ${tr.title}`,
        });

        try {
          let uri = tr.uri;
          if (!uri) {
            const found = await client.searchTrack(tr.artist, tr.title);
            if (found) {
              uri = found.uri;
              tr.id = found.id;
              tr.uri = found.uri;
            }
          }
          if (!uri) {
            tr.status = 'not_found';
            summary.notFound++;
            onLog(`Не найден: ${tr.artist ? tr.artist + ' - ' : ''}${tr.title}`, 'warn');
          } else {
            uriBatch.push({ tr, uri });
          }
        } catch (err) {
          tr.status = 'error';
          tr.error = err.message;
          summary.errors++;
        }

        if (uriBatch.length >= 100 || (i === pendingTracks.length - 1 && uriBatch.length > 0)) {
          const batch = uriBatch.splice(0, 100);
          try {
            await client.addTracksToPlaylist(
              targetId,
              batch.map((b) => b.uri)
            );
            for (const b of batch) b.tr.status = 'done';
            summary.tracksAdded += batch.length;
          } catch (err) {
            for (const b of batch) {
              b.tr.status = 'error';
              b.tr.error = err.message;
            }
            summary.errors += batch.length;
          }
          await onCheckpoint(data);
        }

        await sleep(delayMs);
      }
    }

    await onCheckpoint(data);
    return { targetUser: me, summary };
  }

  return {
    createEmptyMusicData,
    normalizeMusicData,
    extractYandexPlaylistUrl,
    parsePlainTrackList,
    parseSmartMusicInput,
    parseMusicFiles,
    exportMusicToText,
    exportMusicToCsv,
    createPkcePair,
    buildSpotifyAuthUrl,
    exchangeSpotifyCode,
    createSpotifyClient,
    exportFromSpotify,
    importToSpotify,
  };
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const music = require('../music-core.js');

test('parsePlainTrackList parses sections and Artist - Track lines', () => {
  const txt = [
    '# Рок подборка',
    'Кино - Группа крови',
    'Земфира — Искала',
    '# Электроника',
    'Daft Punk - Harder, Better, Faster, Stronger',
  ].join('\n');

  const pls = music.parsePlainTrackList(txt);
  assert.equal(pls.length, 2);
  assert.equal(pls[0].title, 'Рок подборка');
  assert.equal(pls[0].tracks.length, 2);
  assert.equal(pls[0].tracks[0].artist, 'Кино');
  assert.equal(pls[0].tracks[0].title, 'Группа крови');
  assert.equal(pls[0].tracks[1].artist, 'Земфира');
  assert.equal(pls[1].title, 'Электроника');
  assert.equal(pls[1].tracks[0].artist, 'Daft Punk');
});

test('parseMusicFiles parses CSV and JSON and exports back to TXT and CSV', () => {
  const csv = [
    'Track Name,Artist Name(s),Album Name',
    '"Blinding Lights","The Weeknd","After Hours"',
    '"Starboy","The Weeknd","Starboy"',
  ].join('\n');

  const { data, warnings } = music.parseMusicFiles([
    { name: 'My_Vibes.csv', text: csv },
  ]);

  assert.equal(warnings.length, 0);
  assert.equal(data.playlists.length, 1);
  assert.equal(data.playlists[0].title, 'My Vibes');
  assert.equal(data.playlists[0].tracks[0].artist, 'The Weeknd');
  assert.equal(data.playlists[0].tracks[0].title, 'Blinding Lights');

  const txtOut = music.exportMusicToText(data);
  assert.match(txtOut, /# My Vibes/);
  assert.match(txtOut, /The Weeknd - Blinding Lights/);

  const csvOut = music.exportMusicToCsv(data);
  assert.match(csvOut, /"My Vibes","The Weeknd","Blinding Lights","After Hours"/);
});

test('importToSpotify searches tracks, handles not-found, creates playlist, and adds in batch', async () => {
  const calls = [];
  const mockFetch = async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const path = url.pathname.replace('/v1/', '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method, body });

    if (path === 'me') {
      return new Response(JSON.stringify({ id: 'sp_user_1', display_name: 'Pavel' }), { status: 200 });
    }
    if (path === 'search') {
      const q = url.searchParams.get('q') || '';
      if (q.includes('Unknown')) {
        return new Response(JSON.stringify({ tracks: { items: [] } }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          tracks: { items: [{ id: 'tr123', uri: 'spotify:track:tr123' }] },
        }),
        { status: 200 }
      );
    }
    if (path === 'users/sp_user_1/playlists' && method === 'POST') {
      return new Response(JSON.stringify({ id: 'pl_sp_1' }), { status: 200 });
    }
    if (path === 'playlists/pl_sp_1/tracks' && method === 'POST') {
      return new Response(JSON.stringify({ snapshot_id: 'snap1' }), { status: 200 });
    }
    if (path === 'me/tracks' && method === 'PUT') {
      return new Response(null, { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  const client = music.createSpotifyClient({ accessToken: 'sp_tok', fetchImpl: mockFetch });
  const data = music.normalizeMusicData({
    sourceService: 'yandex',
    likedTracks: [{ artist: 'Daft Punk', title: 'Get Lucky' }],
    playlists: [
      {
        title: 'Yandex Export',
        tracks: [
          { artist: 'Кино', title: 'Звезда по имени Солнце' },
          { artist: 'Nobody', title: 'Unknown Track' },
        ],
      },
    ],
  });

  const { targetUser, summary } = await music.importToSpotify(client, data, { delayMs: 0 });
  assert.equal(targetUser.id, 'sp_user_1');
  assert.equal(summary.likedSaved, 1);
  assert.equal(summary.playlistsCreated, 1);
  assert.equal(summary.tracksAdded, 1);
  assert.equal(summary.notFound, 1);
  assert.equal(data.likedTracks[0].status, 'done');
  assert.equal(data.playlists[0].tracks[0].status, 'done');
  assert.equal(data.playlists[0].tracks[1].status, 'not_found');
});

test('parseSmartMusicInput recognizes numbered lists, durations, share text, multi-line web copy, and Yandex URLs', () => {
  const numbered = [
    '1. Кино - Группа крови 4:45',
    '2) Земфира — Искала (03:32)',
    'Послушай «Кукушка» — Кино на Яндекс Музыке: https://music.yandex.ru/album/123/track/456',
  ].join('\n');

  const res1 = music.parseSmartMusicInput(numbered, 'Мой микс');
  assert.equal(res1.playlists.length, 1);
  assert.equal(res1.playlists[0].tracks.length, 3);
  assert.equal(res1.playlists[0].tracks[0].artist, 'Кино');
  assert.equal(res1.playlists[0].tracks[0].title, 'Группа крови');
  assert.equal(res1.playlists[0].tracks[1].artist, 'Земфира');
  assert.equal(res1.playlists[0].tracks[2].title, 'Кукушка');
  assert.equal(res1.playlists[0].tracks[2].artist, 'Кино');

  const multilineWeb = [
    '1',
    'Blinding Lights',
    'The Weeknd',
    '3:20',
    '2',
    'Starboy',
    'The Weeknd',
    '3:50',
  ].join('\n');

  const res2 = music.parseSmartMusicInput(multilineWeb);
  assert.equal(res2.playlists[0].tracks.length, 2);
  assert.equal(res2.playlists[0].tracks[0].title, 'Blinding Lights');
  assert.equal(res2.playlists[0].tracks[0].artist, 'The Weeknd');

  const urlRes = music.parseSmartMusicInput('https://music.yandex.ru/users/pavel/playlists/1003');
  assert.equal(urlRes.yandexUrl, 'https://music.yandex.ru/users/pavel/playlists/1003');
});


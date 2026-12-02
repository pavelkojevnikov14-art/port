import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../core.js');

test('parseCsv handles quotes, commas inside fields, CRLF, and BOM', () => {
  const csv = '\uFEFFChannel Id,Channel Url,Channel Title\r\nUC1234567890123456789012,https://www.youtube.com/channel/UC1234567890123456789012,"Tech, News & ""More"""\r\n';
  const rows = core.parseCsv(csv);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1], [
    'UC1234567890123456789012',
    'https://www.youtube.com/channel/UC1234567890123456789012',
    'Tech, News & "More"',
  ]);
});

test('parseImportedFiles parses Google Takeout subscriptions CSV and playlist CSVs', () => {
  const subsCsv = [
    'Идентификатор канала,URL канала,Название канала',
    'UC_x5XG1OV2P6uZZ5FSM9Ttw,http://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw,Google for Developers',
    'UCBJycsmduvYEL83R_U4JriQ,http://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ,MKBHD',
  ].join('\n');

  const playlistCsv = [
    'Video ID,Playlist Video Creation Timestamp',
    'dQw4w9WgXcQ,2024-01-01T00:00:00Z',
    '9bZkp7q19f0,2024-01-02T00:00:00Z',
  ].join('\n');

  const { data, warnings } = core.parseImportedFiles([
    { name: 'подписки.csv', text: subsCsv },
    { name: 'My_Favorites-videos.csv', text: playlistCsv },
  ]);

  assert.equal(warnings.length, 0);
  assert.equal(data.subscriptions.length, 2);
  assert.equal(data.subscriptions[0].channelId, 'UC_x5XG1OV2P6uZZ5FSM9Ttw');
  assert.equal(data.subscriptions[0].title, 'Google for Developers');
  assert.equal(data.playlists.length, 1);
  assert.equal(data.playlists[0].title, 'My Favorites');
  assert.deepEqual(
    data.playlists[0].items.map((v) => v.videoId),
    ['dQw4w9WgXcQ', '9bZkp7q19f0']
  );
});

test('parseImportedFiles supports YT Port JSON backup and preserves status', () => {
  const backup = {
    version: 1,
    sourceChannel: { id: 'UC_SOURCE', title: 'Old Channel' },
    subscriptions: [
      { channelId: 'UC1111111111111111111111', title: 'Done Channel', status: 'done' },
      { channelId: 'UC2222222222222222222222', title: 'Pending Channel', status: 'pending' },
    ],
    playlists: [],
    likedVideos: [{ videoId: 'dQw4w9WgXcQ', title: 'Video 1', status: 'pending' }],
  };

  const { data, warnings } = core.parseImportedFiles([
    { name: 'yt-port-backup.json', text: JSON.stringify(backup) },
  ]);

  assert.equal(warnings.length, 0);
  assert.equal(data.subscriptions.length, 2);
  assert.equal(data.subscriptions[0].status, 'done');
  assert.equal(data.subscriptions[1].status, 'pending');
  assert.equal(data.likedVideos.length, 1);
});

test('estimateQuota computes expected write costs', () => {
  const data = core.normalizePortData({
    subscriptions: [
      { channelId: 'UC1111111111111111111111', title: 'A', status: 'pending' },
      { channelId: 'UC2222222222222222222222', title: 'B', status: 'done' },
    ],
    playlists: [
      {
        title: 'PL1',
        status: 'pending',
        items: [
          { videoId: 'dQw4w9WgXcQ', title: 'V1', status: 'pending' },
          { videoId: '9bZkp7q19f0', title: 'V2', status: 'pending' },
        ],
      },
    ],
    likedVideos: [{ videoId: 'abcdefghijk', title: 'L1', status: 'pending' }],
  });

  const est = core.estimateQuota(data, { likedMode: 'playlist' });
  assert.equal(est.subsPending, 1);
  assert.equal(est.playlistsToCreate, 1);
  assert.equal(est.playlistItemsPending, 2);
  assert.equal(est.likedPending, 1);
  // 1 sub + 1 pl + 2 items + 1 liked pl + 1 liked item = 6 write ops * 50 + 15 read = 315
  assert.equal(est.writeOps, 6);
  assert.equal(est.totalUnits, 315);
  assert.equal(est.daysNeeded, 1);
});

test('importToYouTube deduplicates existing subscriptions, merges playlists, and stops cleanly on quotaExceeded', async () => {
  const calls = [];
  const mockFetch = async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const path = url.pathname.replace('/youtube/v3/', '');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method, params: Object.fromEntries(url.searchParams), body });

    if (path === 'channels' && method === 'GET') {
      return new Response(
        JSON.stringify({
          items: [{ id: 'UC_TARGET', snippet: { title: 'Target Channel' } }],
        }),
        { status: 200 }
      );
    }

    if (path === 'subscriptions' && method === 'GET') {
      return new Response(
        JSON.stringify({
          items: [
            {
              snippet: {
                resourceId: { channelId: 'UC1111111111111111111111' },
                title: 'Already Subscribed',
              },
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (path === 'subscriptions' && method === 'POST') {
      return new Response(JSON.stringify({ id: 'sub_new' }), { status: 200 });
    }

    if (path === 'playlists' && method === 'GET') {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'PL_EXISTING',
              snippet: { title: 'Music', description: '' },
              status: { privacyStatus: 'private' },
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (path === 'playlistItems' && method === 'GET') {
      return new Response(
        JSON.stringify({
          items: [
            {
              contentDetails: { videoId: 'dQw4w9WgXcQ' },
              snippet: { title: 'Existing Video' },
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (path === 'playlistItems' && method === 'POST') {
      if (body?.snippet?.resourceId?.videoId === 'QUOTA_TRIGG') {
        return new Response(
          JSON.stringify({
            error: {
              code: 403,
              message: 'The request cannot be completed because you have exceeded your quota.',
              errors: [{ reason: 'quotaExceeded' }],
            },
          }),
          { status: 403 }
        );
      }
      return new Response(JSON.stringify({ id: 'pli_new' }), { status: 200 });
    }

    return new Response(JSON.stringify({}), { status: 200 });
  };

  const client = core.createYouTubeClient({
    accessToken: 'fake-token',
    fetchImpl: mockFetch,
  });

  const data = core.normalizePortData({
    subscriptions: [
      { channelId: 'UC1111111111111111111111', title: 'Already Subscribed' },
      { channelId: 'UC2222222222222222222222', title: 'New Channel' },
    ],
    playlists: [
      {
        title: 'Music',
        items: [
          { videoId: 'dQw4w9WgXcQ', title: 'Existing Video' },
          { videoId: '9bZkp7q19f0', title: 'New Video' },
          { videoId: 'QUOTA_TRIGG', title: 'Quota Video' },
        ],
      },
    ],
  });

  const { targetChannel, summary } = await core.importToYouTube(client, data, {
    delayMs: 0,
    mergePlaylistsByTitle: true,
    skipExistingSubscriptions: true,
  });

  assert.equal(targetChannel.id, 'UC_TARGET');
  assert.equal(summary.subscriptionsSkipped, 1);
  assert.equal(summary.subscribed, 1);
  assert.equal(summary.videosSkipped, 1);
  assert.equal(summary.videosAdded, 1);
  assert.equal(summary.stoppedReason, 'quotaExceeded');

  assert.equal(data.subscriptions[0].status, 'skipped');
  assert.equal(data.subscriptions[1].status, 'done');
  assert.equal(data.playlists[0].items[0].status, 'skipped');
  assert.equal(data.playlists[0].items[1].status, 'done');
  assert.equal(data.playlists[0].items[2].status, 'pending');
});

test('handles 1000 subscriptions and 3500 playlist videos with batched checkpoints and resume', async () => {
  const subs = Array.from({ length: 1000 }, (_, i) => ({
    channelId: `UC${String(i).padStart(22, '0')}`,
    title: `Channel ${i}`,
  }));
  const videos = Array.from({ length: 3500 }, (_, i) => ({
    videoId: `vid${String(i).padStart(8, '0')}`,
    title: `Video ${i}`,
  }));

  const data = core.normalizePortData({
    subscriptions: subs,
    playlists: [{ title: 'Mega Playlist', items: videos }],
  });

  assert.equal(data.subscriptions.length, 1000);
  assert.equal(data.playlists[0].items.length, 3500);

  const est = core.estimateQuota(data);
  assert.equal(est.writeOps, 4501);
  assert.ok(est.daysNeeded >= 22);

  let createdSubCalls = 0;
  const mockFetch = async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const path = url.pathname.replace('/youtube/v3/', '');
    const method = init.method || 'GET';

    if (path === 'channels') {
      return new Response(JSON.stringify({ items: [{ id: 'UC_TARGET', snippet: { title: 'Target' } }] }), { status: 200 });
    }
    if (path === 'subscriptions' && method === 'GET') {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (path === 'subscriptions' && method === 'POST') {
      createdSubCalls++;
      return new Response(JSON.stringify({ id: `s_${createdSubCalls}` }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  };

  const client = core.createYouTubeClient({ accessToken: 'tok', fetchImpl: mockFetch });
  let checkpoints = 0;

  // Run 1: stop after 150 operations
  const run1 = await core.importToYouTube(client, data, {
    delayMs: 0,
    maxOpsPerRun: 150,
    checkpointInterval: 25,
    onCheckpoint: async () => {
      checkpoints++;
    },
  });

  assert.equal(run1.summary.stoppedReason, 'maxOpsReached');
  assert.equal(run1.summary.subscribed, 150);
  assert.ok(checkpoints >= 6);
  assert.equal(data.subscriptions.filter((s) => s.status === 'done').length, 150);
  assert.equal(data.subscriptions.filter((s) => s.status === 'pending').length, 850);

  // Run 2: resume for another 100 operations without duplicating first 150
  const run2 = await core.importToYouTube(client, data, {
    delayMs: 0,
    maxOpsPerRun: 100,
    checkpointInterval: 25,
  });

  assert.equal(run2.summary.stoppedReason, 'maxOpsReached');
  assert.equal(run2.summary.subscribed, 100);
  assert.equal(createdSubCalls, 250);
  assert.equal(data.subscriptions.filter((s) => s.status === 'done').length, 250);
});


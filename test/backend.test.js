'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { once } = require('node:events');
const test = require('node:test');

const scrypt = promisify(crypto.scrypt);

test('Connect persists accounts, posts, reactions, saves, and follows', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sebei-connect-test-'));
  const portServer = net.createServer();
  portServer.listen(0, '127.0.0.1');
  await once(portServer, 'listening');
  const port = portServer.address().port;
  await new Promise(resolve => portServer.close(resolve));

  let youtubeFeedRequests = 0;
  let newsFeedRequests = 0;
  let sportsFixtureRequests = 0;
  let sportsProviderUnavailable = false;
  let liveFeedTitle = 'Community funding update';
  let liveFeedUrl = 'https://example.test/funding';
  const youtubeServer = http.createServer((request, response) => {
    if (request.url === '/news-feed') {
      newsFeedRequests += 1;
      response.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
      response.end(`<rss><channel><item><title>${liveFeedTitle}</title><link>${liveFeedUrl}</link><description><![CDATA[Local funding announced for schools.]]></description><pubDate>Wed, 09 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`);
      return;
    }
    if (request.url.startsWith('/currency')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ time_last_update_utc: '2026-12-10', rates: { USD: 0.00028 } }));
      return;
    }
    if (request.url.startsWith('/holidays')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify([{ date: '2026-01-26', name: 'Test Holiday', localName: 'Test Holiday', types: ['Public'] }]));
      return;
    }
    if (request.url.startsWith('/fixtures')) {
      sportsFixtureRequests += 1;
      if (sportsProviderUnavailable) {
        response.writeHead(503, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: 'temporarily unavailable' }));
        return;
      }
      const fixtureUrl = new URL(request.url, 'http://localhost');
      const completed = fixtureUrl.searchParams.get('date') === '2026-12-12';
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ response: [{
        fixture: {
          id: completed ? 2 : 1,
          date: completed ? '2026-12-12T13:00:00Z' : '2026-12-11T13:00:00Z',
          status: completed ? { long: 'Match Finished', short: 'FT', elapsed: null } : { long: 'Match Live', short: '1H', elapsed: 22 }
        },
        league: { id: 1, name: 'Test League', country: 'Uganda', round: 'Round 1' },
        teams: { home: { id: 10, name: 'Test Home' }, away: { id: 20, name: 'Test Away' } },
        goals: { home: 1, away: 0 },
        score: { halftime: { home: 1, away: 0 }, fulltime: { home: 1, away: 0 } }
      }] }));
      return;
    }
    if (request.url.startsWith('/leagues')) {
      const leagueId = new URL(request.url, 'http://localhost').searchParams.get('id');
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ response: [{ league: { id: Number(leagueId), name: `Test League ${leagueId}` }, country: { name: 'Uganda' } }] }));
      return;
    }
    if (request.url.startsWith('/standings')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ response: [{ league: { standings: [[{
        rank: 1, team: { name: 'Test Home' }, all: { played: 3, win: 2, draw: 1, lose: 0 }, points: 7, form: 'WWD'
      }]] } }] }));
      return;
    }
    youtubeFeedRequests += 1;
    response.writeHead(200, { 'Content-Type': 'application/atom+xml; charset=utf-8' });
    response.end('<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>SEBEI 360 MEDIA</title><entry><yt:videoId>oShSOTI5CwA</yt:videoId><title>Latest &amp; Greatest</title><published>2026-12-09T10:00:00+00:00</published></entry></feed>');
  });
  youtubeServer.listen(0, '127.0.0.1');
  await once(youtubeServer, 'listening');
  const youtubeFeedUrl = `http://127.0.0.1:${youtubeServer.address().port}/feed`;
  const currencyApiUrl = `http://127.0.0.1:${youtubeServer.address().port}/currency`;
  const holidaysApiUrl = `http://127.0.0.1:${youtubeServer.address().port}/holidays`;
  const sportsApiUrl = `http://127.0.0.1:${youtubeServer.address().port}`;
  let musicCatalogRequests = 0;
  const musicServer = http.createServer((request, response) => {
    musicCatalogRequests += 1;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
      results: [
        {
          trackId: 321,
          trackName: 'Test Gospel Song',
          artistName: 'Test Artist',
          collectionName: 'Test Album',
          previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview125/v4/test.m4a',
          trackViewUrl: 'https://music.apple.com/ug/album/test/123',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/test/100x100bb.jpg',
          primaryGenreName: 'Gospel',
          trackTimeMillis: 30000
        },
        {
          trackId: 322,
          trackName: 'Unlicensed preview',
          artistName: 'Test Artist',
          previewUrl: 'https://example.test/unlicensed.mp3'
        },
        {
          trackId: 323,
          trackName: 'Missing preview',
          artistName: 'Test Artist'
        }
      ]
    }));
  });
  musicServer.listen(0, '127.0.0.1');
  await once(musicServer, 'listening');
  const musicCatalogUrl = `http://127.0.0.1:${musicServer.address().port}/music-search`;
  const controlPassword = 'temporary-control-room-password';
  const controlSalt = crypto.randomBytes(16).toString('hex');
  const controlHash = await scrypt(controlPassword, controlSalt, 64);

  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      GEMINI_API_KEY: '',
      PORT: String(port),
      CONNECT_DB_PATH: path.join(directory, 'connect.sqlite'),
      NEWS_REFRESH_DISABLED: '1',
      NEWS_DEFAULT_SOURCES_DISABLED: '1',
      YOUTUBE_FEED_URL: youtubeFeedUrl,
      AI_API_URL: 'http://api.example.test/v1/chat/completions',
      AI_API_KEY: 'test-only-placeholder-not-a-credential',
      AI_MODEL: 'test-model',
      CURRENCY_API_URL: currencyApiUrl,
      HOLIDAYS_API_URL: holidaysApiUrl,
      SPORTS_API_URL: sportsApiUrl,
      SPORTS_API_KEY: 'test-sports-key',
      SPORTS_API_LEAGUE_ID: '1',
      SPORTS_API_SEASON: '2026',
      SPORTS_REFRESH_DISABLED: '1',
      MUSIC_CATALOG_SEARCH_URL: musicCatalogUrl,
      CONTROL_ROOM_NAME: 'Test Administrator',
      CONTROL_ROOM_EMAIL: 'admin@example.test',
      CONTROL_ROOM_PASSWORD_HASH: `${controlSalt}:${controlHash.toString('hex')}`,
      CONTROL_ROOM_MUST_CHANGE_PASSWORD: 'true'
    },
    stdio: 'ignore'
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const cookies = new Map();
  async function request(url, options = {}, cookieJar = cookies) {
    const response = await fetch(baseUrl + url, {
      ...options,
      headers: {
        ...(cookieJar.size ? { Cookie: [...cookieJar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
        ...(options.headers || {})
      }
    });
    const data = await response.json();
    const cookie = response.headers.get('set-cookie');
    if (cookie) {
      const [pair, ...attributes] = cookie.split(';');
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator), value = pair.slice(separator + 1);
      if (attributes.some(attribute => attribute.trim().toLowerCase() === 'max-age=0')) cookieJar.delete(name);
      else cookieJar.set(name, value);
    }
    return { response, data };
  }
  const socketClosers = [];
  async function connectRealtime(cookieJar) {
    const cookieHeader = [...cookieJar].map(([name, value]) => `${name}=${value}`).join('; ');
    const endpoint = `${baseUrl}/socket.io/?EIO=4&transport=polling&t=${Date.now()}`;
    const handshake = await fetch(endpoint, { headers: { Cookie: cookieHeader } });
    assert.equal(handshake.status, 200);
    const openPacket = await handshake.text();
    assert.equal(openPacket[0], '0');
    const socketId = JSON.parse(openPacket.slice(1)).sid;
    const sessionUrl = `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(socketId)}`;
    const connect = await fetch(sessionUrl, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'text/plain;charset=UTF-8' },
      body: '40'
    });
    assert.equal(connect.status, 200);
    const acknowledgement = await fetch(sessionUrl, { headers: { Cookie: cookieHeader } });
    assert.match(await acknowledgement.text(), /^40/);
    const sendPacket = async packet => {
      const response = await fetch(sessionUrl, {
        method: 'POST',
        headers: { Cookie: cookieHeader, 'Content-Type': 'text/plain;charset=UTF-8' },
        body: packet
      });
      assert.equal(response.status, 200);
    };
    const poll = async () => {
      const response = await fetch(sessionUrl, { headers: { Cookie: cookieHeader } });
      assert.equal(response.status, 200);
      return response.text();
    };
    const close = async () => {
      await fetch(sessionUrl, {
        method: 'POST',
        headers: { Cookie: cookieHeader, 'Content-Type': 'text/plain;charset=UTF-8' },
        body: '41'
      });
    };
    socketClosers.push(close);
    return { socketId, sendPacket, poll };
  }
  async function pollForSocketEvent(socket, eventName) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const payload = await socket.poll();
      if (payload.includes(eventName)) return payload;
    }
    throw new Error(`Socket.IO did not deliver ${eventName}.`);
  }

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (child.exitCode !== null) throw new Error(`Backend exited with code ${child.exitCode}`);
      try {
        const response = await fetch(baseUrl + '/api/feed');
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, 'backend should start and serve the feed');
    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.match(homeHtml, /SEBEI Chat/);
    const appNavigation = homeHtml.match(/<nav id="mainNav" class="app-nav" aria-label="Applications">([\s\S]*?)<\/nav>/);
    assert.ok(appNavigation, 'home should expose the single compact application navigation');
    const navigationLabels = [...appNavigation[1].matchAll(/<span>([^<]+)<\/span><\/a>/g)].map(match => match[1]);
    assert.deepEqual(navigationLabels, [
      'Home', 'Discover', 'News', 'Sports', 'Watch', 'Chat', 'Learning', 'Business',
      'Calendar', 'SEBEI MEDIA PLAYER', 'Bible', 'SEBEI 360 AI', 'Calculator',
      'Files', 'Office', 'Tools', 'Control Room'
    ]);
    assert.doesNotMatch(homeHtml, /workspace-dock|data-dock-app/, 'the duplicate application dock should be removed');
    assert.doesNotMatch(homeHtml, /chatOverlay|chatForm/, 'the obsolete duplicate AI chat drawer should be removed');
    assert.match(homeHtml, /homeWatchTitle/, 'the dashboard should include the real Watch preview');
    assert.match(home.headers.get('content-security-policy'), /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
    assert.match(home.headers.get('content-security-policy'), /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
    assert.match(home.headers.get('content-security-policy'), /media-src[^;]*blob:/);
    assert.match(home.headers.get('content-security-policy'), /frame-src[^;]*https:\/\/www.openstreetmap.org/);
    assert.match(home.headers.get('content-security-policy'), /connect-src[^;]*https:\/\/nominatim.openstreetmap.org[^;]*https:\/\/router.project-osrm.org/);
    const mobileConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'capacitor.config.json'), 'utf8'));
    assert.equal(mobileConfig.server.url, '', 'mobile builds must not ship a stale private server URL');
    const health = await fetch(baseUrl + '/api/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
    const manifestResponse = await fetch(baseUrl + '/manifest.webmanifest');
    assert.equal(manifestResponse.status, 200);
    assert.equal((await manifestResponse.json()).display, 'standalone');
    assert.equal((await fetch(baseUrl + '/service-worker.js')).status, 200);
    const appDownloads = await request('/api/downloads');
    assert.equal(appDownloads.response.status, 200);
    assert.ok(appDownloads.data.downloads.some(download => download.platform === 'Android'));
    assert.ok(appDownloads.data.downloads.every(download => download.sizeBytes > 0));
    for (const download of appDownloads.data.downloads) {
      const head = await fetch(baseUrl + download.url, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('content-disposition'), `attachment; filename="${download.fileName}"`);
      assert.equal(Number(head.headers.get('content-length')), download.sizeBytes);
      assert.equal(await head.text(), '');
    }
    const apk = await fetch(baseUrl + '/downloads/SEBEI-360-MEDIA.apk');
    assert.equal(apk.status, 200);
    assert.match(apk.headers.get('content-type'), /vnd\.android\.package-archive/);
    assert.match(apk.headers.get('content-disposition'), /attachment; filename="SEBEI-360-MEDIA\.apk"/);
    const apkBytes = Buffer.from(await apk.arrayBuffer());
    assert.ok(apkBytes.length > 1024);
    assert.equal(apkBytes.subarray(0, 4).toString('hex'), '504b0304');
    assert.equal(Number(apk.headers.get('content-length')), apkBytes.length);
    const workspaceScript = await fetch(baseUrl + '/workspace.js');
    assert.equal(workspaceScript.status, 200);
    assert.match(await workspaceScript.text(), /sebei360-workspace/);
    const socketClientScript = await fetch(baseUrl + '/socket.io/socket.io.js');
    assert.equal(socketClientScript.status, 200);
    assert.match(await socketClientScript.text(), /Socket.IO/);
    const serviceWorkerResponse = await fetch(baseUrl + '/service-worker.js');
    assert.equal(serviceWorkerResponse.status, 200);
    const serviceWorkerSource = await serviceWorkerResponse.text();
    const appShellMatch = serviceWorkerSource.match(/const APP_SHELL = \[([\s\S]*?)\];/);
    assert.ok(appShellMatch, 'service worker should declare an app shell');
    const appShellPaths = [...appShellMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
    assert.ok(appShellPaths.includes('/socket.io/socket.io.js'));
    for (const appShellPath of appShellPaths) {
      const appShellAsset = await fetch(baseUrl + appShellPath);
      assert.equal(appShellAsset.status, 200, `App shell asset ${appShellPath} should be servable`);
    }
    const musicScript = await fetch(baseUrl + '/music.js');
    assert.equal(musicScript.status, 200);
    const musicSource = await musicScript.text();
    assert.match(musicSource, /musicMiniPlayer/);
    assert.match(musicSource, /musicVideoFullscreen/);
    const offlineScript = await fetch(baseUrl + '/offline-library.js');
    assert.equal(offlineScript.status, 200);
    assert.match(await offlineScript.text(), /Offline Centre/);
    const offlineResources = await request('/api/offline/resources');
    assert.equal(offlineResources.response.status, 200);
    assert.equal(offlineResources.data.resources.length, 9);
    const bibleResource = await request('/api/offline/resources/bible-kjv');
    assert.equal(bibleResource.response.status, 200);
    assert.equal(bibleResource.data.books.length, 66);
    assert.equal(bibleResource.data.books[0].name, 'Genesis');
    const bibleResources = await request('/api/offline/resources');
    assert.deepEqual(
      bibleResources.data.resources.filter(resource => resource.type === 'Bible').map(resource => resource.id).sort(),
      ['asv', 'bbe', 'bsb', 'darby', 'dra', 'kjv', 'web', 'webbe']
    );
    assert.ok(bibleResources.data.resources.filter(resource => resource.type === 'Bible')
      .every(resource => /public domain/i.test(resource.license)));
    const toolsScript = await fetch(baseUrl + '/tools.js');
    assert.equal(toolsScript.status, 200);
    const toolsSource = await toolsScript.text();
    assert.match(toolsSource, /Smart Calendar/);
    assert.match(toolsSource, /Maps & Local/);
    assert.match(toolsSource, /SEBEI Translator/);
    const mathLibrary = await fetch(baseUrl + '/vendor/mathjs.js');
    assert.equal(mathLibrary.status, 200);
    assert.match(await mathLibrary.text(), /mathjs/);
    for (const vendor of ['xlsx.full.min.js', 'jspdf.umd.min.js', 'pptxgen.min.js', 'docx.iife.js', 'jszip.min.js', 'mammoth.browser.min.js']) {
      const response = await fetch(`${baseUrl}/vendor/${vendor}`);
      assert.equal(response.status, 200);
    }
    const currency = await request('/api/tools/currency?from=UGX&to=USD&amount=100000');
    assert.equal(currency.response.status, 200);
    assert.equal(currency.data.rate, 0.00028);
    assert.ok(Math.abs(currency.data.converted - 28) < 1e-10);
    const holidays = await request('/api/tools/holidays?country=UG&year=2026');
    assert.equal(holidays.response.status, 200);
    assert.equal(holidays.data.holidays[0].name, 'Test Holiday');
    const sports = await request('/api/sports?refresh=1');
    assert.equal(sports.response.status, 200);
    assert.equal(sports.data.live, true);
    assert.equal(sports.data.fixtures[0].home, 'Test Home');
    assert.equal(sports.data.fixtures[0].isLive, true);
    assert.equal(sports.data.fixtures[0].source, 'API-Football');
    assert.equal(sports.data.standings[0].points, 7);
    const refreshedFixtureCalls = sportsFixtureRequests;
    const throttledSports = await request('/api/sports?refresh=1');
    assert.equal(throttledSports.data.rateLimited, true);
    assert.equal(sportsFixtureRequests, refreshedFixtureCalls, 'recent provider refreshes should be reused');
    const filteredFixtures = await request('/api/sports/fixtures?date=2026-12-11&league=1');
    assert.equal(filteredFixtures.response.status, 200);
    assert.equal(filteredFixtures.data.fixtures[0].competitionId, 1);
    assert.equal(filteredFixtures.data.fixtures[0].halftimeHomeScore, 1);
    const completedFixtures = await request('/api/sports/fixtures?date=2026-12-12');
    assert.equal(completedFixtures.data.fixtures[0].isFinished, true);
    assert.equal(completedFixtures.data.fixtures[0].isLive, false);
    assert.equal((await request('/api/sports/fixtures?date=2026-02-30')).response.status, 400);
    assert.equal((await request('/api/sports/fixtures?date=2026-12-11&team=bad')).response.status, 400);
    sportsProviderUnavailable = true;
    assert.equal((await request('/api/sports/fixtures?date=2026-12-10')).response.status, 502);
    sportsProviderUnavailable = false;
    const matchDetails = await request('/api/sports/matches/1');
    assert.equal(matchDetails.response.status, 200);
    assert.equal(matchDetails.data.fixture.home, 'Test Home');
    assert.ok(Array.isArray(matchDetails.data.playerStatistics));
    assert.equal((await request('/api/sports/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:'Explain the match'})})).response.status, 401);
    assert.equal((await request('/api/control-room/sports/competitions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({leagueId:'1',season:'2026'})})).response.status, 401);
    const gospel = await request('/api/gospel');
    assert.equal(gospel.response.status, 200);
    assert.ok(Array.isArray(gospel.data.items));
    const musicSearch = await request('/api/music/search?q=gospel');
    assert.equal(musicSearch.response.status, 200);
    assert.equal(musicSearch.data.tracks.length, 1, 'only catalog results with approved Apple Music links should be returned');
    assert.equal(musicSearch.data.tracks[0].title, 'Test Gospel Song');
    assert.equal(musicSearch.data.tracks[0].providerUrl, 'https://music.apple.com/ug/album/test/123');
    assert.match(musicSearch.data.tracks[0].artworkUrl, /300x300bb/);
    assert.equal('previewUrl' in musicSearch.data.tracks[0], false);
    assert.match(musicSearch.data.notice, /does not play preview clips/i);
    await request('/api/music/search?q=Gospel');
    assert.equal(musicCatalogRequests, 1, 'music catalog searches should use the short-lived cache');
    assert.equal((await request('/api/music/search?q=x')).response.status, 400);
    assert.equal((await request('/api/music/search?q=gospel&genre=not-a-genre')).response.status, 400);
    const emptyMusicLibrary = await request('/api/music/tracks');
    assert.equal(emptyMusicLibrary.response.status, 200);
    assert.deepEqual(emptyMusicLibrary.data.tracks, []);
    assert.equal((await request('/api/control-room/music')).response.status, 401);
    const anonymousMusicUpload = await fetch(baseUrl + '/api/control-room/music/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: Buffer.from('not authorized')
    });
    assert.equal(anonymousMusicUpload.status, 401);
    const appIcon = await fetch(baseUrl + '/icons/icon-192.png');
    assert.equal(appIcon.status, 200);
    assert.match(appIcon.headers.get('content-type'), /image\/png/);
    assert.equal((await fetch(baseUrl + '/offline.html')).status, 200);
    assert.equal((await fetch(baseUrl + '/control-room')).status, 200);
    assert.equal((await fetch(baseUrl + '/data/connect.sqlite')).status, 404);
    assert.equal((await fetch(baseUrl + '/.env')).status, 404);
    const featured = await request('/api/featured-slides');
    assert.equal(featured.response.status, 200);
    assert.ok(Array.isArray(featured.data.slides));
    const advertisements = await request('/api/advertisements?position=top');
    assert.equal(advertisements.response.status, 200);
    assert.ok(Array.isArray(advertisements.data.advertisements));
    const liveDiscoverNews = await request('/api/news');
    assert.equal(liveDiscoverNews.response.status, 200);
    assert.ok(Array.isArray(liveDiscoverNews.data.items));
    if (liveDiscoverNews.data.items.length) {
      const articleId = liveDiscoverNews.data.items[0].id;
      const article = await request(`/api/news/${encodeURIComponent(articleId)}`);
      assert.equal(article.response.status, 200);
      assert.equal(article.data.article.title, liveDiscoverNews.data.items[0].title);
      assert.ok(Array.isArray(article.data.related));
    }
    const youtube = await request('/api/youtube/videos');
    assert.equal(youtube.response.status, 200);
    assert.equal(youtube.data.videos[0].title, 'Latest & Greatest');
    assert.equal(youtube.data.videos[0].embedUrl, 'https://www.youtube-nocookie.com/embed/oShSOTI5CwA');
    assert.equal(youtube.data.videos[0].watchUrl, 'https://www.youtube.com/watch?v=oShSOTI5CwA');
    assert.equal(youtube.data.videos[0].channelTitle, 'SEBEI 360 MEDIA');
    assert.ok(Array.isArray(youtube.data.videos[0].tags));
    assert.equal(youtube.data.uploadsPlaylistId, 'UUn0HxwYQkch-XNv_MDg0U3w');
    await request('/api/youtube/videos');
    assert.equal(youtubeFeedRequests, 1, 'channel video results should be cached');

    const memberLoginWithAdminCredentials = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: 'admin@example.test', password: controlPassword })
    });
    assert.equal(memberLoginWithAdminCredentials.response.status, 401);
    const adminLogin = await request('/api/control-room/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.test', password: controlPassword })
    });
    assert.equal(adminLogin.response.status, 200);
    assert.equal(adminLogin.data.mustChangePassword, true);
    assert.equal((await request('/api/posts', { method: 'POST', body: JSON.stringify({ body: 'Admin session is not a member session' }) })).response.status, 401);
    assert.equal((await request('/api/control-room/sources')).response.status, 403);
    const changePassword = await request('/api/control-room/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: controlPassword, newPassword: 'a-new-strong-control-password' })
    });
    assert.equal(changePassword.response.status, 200);
    const automationStatus = await request('/api/control-room/automation');
    assert.equal(automationStatus.response.status, 200);
    assert.equal(automationStatus.data.sportsProvider.provider, 'API-Football');
    assert.equal(automationStatus.data.sportsProvider.configured, true);
    assert.equal(automationStatus.data.sportsProvider.competitions[0].leagueId, '1');
    assert.equal('apiKey' in automationStatus.data.sportsProvider, false);
    const addedCompetition = await request('/api/control-room/sports/competitions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leagueId: '2', season: '2026' })
    });
    assert.equal(addedCompetition.response.status, 201);
    assert.equal(addedCompetition.data.competition.label, 'Test League 2 · Uganda');
    const updatedCompetition = await request('/api/control-room/sports/competitions/2', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false, season: '2027' })
    });
    assert.equal(updatedCompetition.response.status, 200);
    assert.equal(updatedCompetition.data.competition.enabled, false);
    assert.equal(updatedCompetition.data.competition.season, '2027');
    assert.equal((await request('/api/control-room/sports/competitions/2', { method: 'DELETE' })).response.status, 200);
    const waveBytes = Buffer.alloc(48);
    waveBytes.write('RIFF', 0);waveBytes.writeUInt32LE(40, 4);waveBytes.write('WAVE', 8);
    waveBytes.write('fmt ', 12);waveBytes.writeUInt32LE(16, 16);waveBytes.writeUInt16LE(1, 20);
    waveBytes.writeUInt16LE(1, 22);waveBytes.writeUInt32LE(8000, 24);waveBytes.writeUInt32LE(16000, 28);
    waveBytes.writeUInt16LE(2, 32);waveBytes.writeUInt16LE(16, 34);waveBytes.write('data', 36);
    waveBytes.writeUInt32LE(4, 40);
    const uploadParams = new URLSearchParams({
      title: 'Authorized Test Song', artist: 'Test Artist', album: 'Test Album',
      fileName: 'authorized-test.wav', duration: '1', rightsConfirmed: '1'
    });
    const upload = await fetch(`${baseUrl}/api/control-room/music/upload?${uploadParams}`, {
      method: 'POST',
      headers: {
        Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        'Content-Type': 'audio/wav'
      },
      body: waveBytes
    });
    assert.equal(upload.status, 201);
    const uploadedTrack = (await upload.json()).track;
    assert.equal(uploadedTrack.duration, 1);
    assert.equal((await request('/api/music/tracks?q=Authorized')).data.tracks[0].title, 'Authorized Test Song');
    const audioRange = await fetch(baseUrl + uploadedTrack.audioUrl, { headers: { Range: 'bytes=0-3' } });
    assert.equal(audioRange.status, 206);
    assert.equal(audioRange.headers.get('content-range'), `bytes 0-3/${waveBytes.length}`);
    assert.equal(Buffer.from(await audioRange.arrayBuffer()).toString(), 'RIFF');
    const audioHead = await fetch(baseUrl + uploadedTrack.audioUrl, { method: 'HEAD' });
    assert.equal(audioHead.status, 200);
    assert.equal(Number(audioHead.headers.get('content-length')), waveBytes.length);
    const audioDownload = await fetch(baseUrl + uploadedTrack.audioUrl + '?download=1');
    assert.equal(audioDownload.status, 200);
    assert.match(audioDownload.headers.get('content-disposition'), /^attachment; filename="Authorized-Test-Song-Test-Artist\.wav"$/);
    assert.equal((await request('/api/control-room/music')).data.tracks[0].id, uploadedTrack.id);
    const deleteAuthorizedTrack = await request('/api/control-room/music/' + uploadedTrack.id, { method: 'DELETE' });
    assert.equal(deleteAuthorizedTrack.response.status, 200);
    assert.equal((await fetch(baseUrl + uploadedTrack.audioUrl)).status, 404);
    const sources = await request('/api/control-room/sources');
    assert.equal(sources.response.status, 200);
    assert.ok(sources.data.sources.length >= 50);
    const editorial = await request('/api/control-room/content', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Control Room story',
        category: 'Uganda & Africa',
        summary: 'A locally published update for the community.',
        url: 'https://example.test/story'
      })
    });
    assert.equal(editorial.response.status, 201);
    assert.ok((await request('/api/news?category=Uganda%20%26%20Africa')).data.items.some(item => item.title === 'Control Room story'));
    const addedSource = await request('/api/control-room/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test RSS source',
        category: 'World News',
        siteUrl: `http://127.0.0.1:${youtubeServer.address().port}`,
        feedUrl: ''
      })
    });
    assert.equal(addedSource.response.status, 201);
    const enabledSource = await request('/api/control-room/sources/' + addedSource.data.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedUrl: youtubeFeedUrl.replace('/feed','/news-feed'), enabled: true })
    });
    assert.equal(enabledSource.response.status, 200);
    const refresh = await request('/api/control-room/refresh', { method: 'POST', body: '{}' });
    assert.equal(refresh.data.checked, 1);
    assert.equal(refresh.data.newItems, 1);
    assert.equal((await request('/api/discover?q=x')).response.status, 400);
    assert.equal(newsFeedRequests, 1);
    liveFeedTitle = 'Live search result from approved feed';
    liveFeedUrl = 'https://example.test/live-search';
    const liveDiscover = await request('/api/discover?q=live+search&topic=world');
    assert.ok(liveDiscover.data.results.some(item =>
      item.title === liveFeedTitle && item.url === liveFeedUrl
    ));
    assert.equal(liveDiscover.data.liveSearch.provider, 'Administrator-approved RSS feeds');
    assert.equal(liveDiscover.data.liveSearch.checked, 1);
    assert.equal(liveDiscover.data.liveSearch.failedSources, 0);
    assert.equal(liveDiscover.data.liveSearch.refreshState, 'refreshed');
    assert.equal(newsFeedRequests, 2);
    const latestNews = await request('/api/news?category=World%20News');
    assert.ok(latestNews.data.items.some(item =>
      item.title === 'Community funding update' && item.summary === 'Local funding announced for schools.'
    ));
    const discoverNews = await request('/api/discover?q=funding&topic=world');
    assert.equal(discoverNews.response.status, 200);
    assert.equal(discoverNews.data.liveSearch.refreshState, 'cached');
    assert.equal(newsFeedRequests, 2);
    assert.ok(discoverNews.data.results.some(item =>
      item.title === 'Community funding update' && item.sourceName === 'Test RSS source'
    ));
    const discoverCommunity = await request('/api/discover?q=clean-up&topic=community');
    assert.ok(discoverCommunity.data.results.some(item =>
      item.type === 'community' && item.url === '#connect-seed-post-sarah'
    ));
    assert.equal((await request('/api/discover?q=x')).response.status, 400);
    assert.equal((await request('/api/discover?q=funding&topic=unknown')).response.status, 400);
    assert.equal((await request('/api/control-room/logout', { method: 'POST', body: '{}' })).response.status, 200);
    assert.equal((await request('/api/control-room/sources')).response.status, 401);
    assert.equal((await request('/api/control-room/music/' + uploadedTrack.id, { method: 'DELETE' })).response.status, 401);

    const anonymousPost = await request('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'Unauthenticated post' })
    });
    assert.equal(anonymousPost.response.status, 401);

    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const username = `test_${suffix}`.slice(0, 24);
    const registration = await request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `test-${suffix}@example.test`,
        username,
        displayName: 'Test Member',
        password: 'a-secure-test-password'
      })
    });
    assert.equal(registration.response.status, 200);
    assert.equal(registration.data.user.displayName, 'Test Member');

    const secondCookies = new Map();
    const secondRegistration = await request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `second-${suffix}@example.test`,
        username: `second_${suffix}`.slice(0, 24),
        displayName: 'Second Test Member',
        phoneNumber: '0770123456',
        password: 'a-secure-test-password'
      })
    }, secondCookies);
    assert.equal(secondRegistration.response.status, 200);
    const phoneLookup = await request('/api/people/lookup?phone=0770123456');
    assert.equal(phoneLookup.response.status, 200);
    assert.equal(phoneLookup.data.person.id, secondRegistration.data.user.id);
    const directByPhone = await request('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: '+256770123456', body: 'Phone-first message.' })
    });
    assert.equal(directByPhone.response.status, 201);
    assert.equal(directByPhone.data.message.status, 'sent');
    assert.equal(directByPhone.data.message.messageId, directByPhone.data.message.id);
    assert.ok(directByPhone.data.message.conversationId);
    const secondSocket = await connectRealtime(secondCookies);
    const deliveredByReconnect = await request(
      '/api/messages?with=' + encodeURIComponent(secondRegistration.data.user.id)
    );
    const reconnectReceipt = deliveredByReconnect.data.messages.find(item =>
      item.messageId === directByPhone.data.message.messageId
    );
    assert.equal(reconnectReceipt.status, 'delivered');
    assert.ok(reconnectReceipt.deliveredAt);
    const firstSocket = await connectRealtime(cookies);
    await firstSocket.sendPacket(`42${JSON.stringify(['typing:start', { recipientId: secondRegistration.data.user.id }])}`);
    assert.match(await pollForSocketEvent(secondSocket, 'typing:start'), /typing:start/);
    await firstSocket.sendPacket(`42${JSON.stringify(['typing:stop', { recipientId: secondRegistration.data.user.id }])}`);
    assert.match(await pollForSocketEvent(secondSocket, 'typing:stop'), /typing:stop/);
    const phoneInboxList = await request('/api/messages', {}, secondCookies);
    const phoneConversation = phoneInboxList.data.conversations.find(item => item.id === registration.data.user.id);
    assert.equal(phoneConversation.messageRequest, true);
    const receivedByPhone = await request('/api/messages?with=' + encodeURIComponent(registration.data.user.id), {}, secondCookies);
    const phoneMessage = receivedByPhone.data.messages.find(item => item.messageId === directByPhone.data.message.messageId);
    assert.equal(phoneMessage.status, 'seen');
    assert.ok(phoneMessage.deliveredAt);
    assert.ok(phoneMessage.seenAt);
    const acceptedMessageRequest = await request(
      `/api/messages/${encodeURIComponent(registration.data.user.id)}/request/accept`,
      { method: 'POST', body: '{}' },
      secondCookies
    );
    assert.equal(acceptedMessageRequest.data.status, 'accepted');
    const acceptedInboxList = await request('/api/messages', {}, secondCookies);
    assert.equal(acceptedInboxList.data.conversations.find(item =>
      item.id === registration.data.user.id
    ).messageRequest, false);

    const friendRequest = await request('/api/friends/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipientId: secondRegistration.data.user.id })
    });
    assert.equal(friendRequest.response.status, 201);
    assert.equal((await request('/api/friends/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipientId: secondRegistration.data.user.id })
    })).response.status, 409);
    const discovery = await request('/api/friends/discover?q=0770123456');
    assert.equal(discovery.response.status, 200);
    assert.equal(discovery.data.people[0].outgoingRequestId, friendRequest.data.requestId);
    assert.equal((await request('/api/friends/discover')).response.status, 200);
    assert.equal((await request('/api/friends/discover?q=%25_%3F')).response.status, 200);
    assert.equal((await request('/api/friends/requests')).data.outgoing.length, 1);
    const suggestedPeople = await request('/api/people');
    assert.equal(suggestedPeople.response.status, 200, JSON.stringify(suggestedPeople.data));
    assert.equal(suggestedPeople.data.people.some(person =>
      person.id === secondRegistration.data.user.id
    ), false);
    const secondInbox = await request('/api/friends/requests', {}, secondCookies);
    assert.equal(secondInbox.data.incoming[0].id, friendRequest.data.requestId);
    assert.equal((await request('/api/friends/requests/' + friendRequest.data.requestId + '/accept', {
      method: 'POST',
      body: '{}'
    })).response.status, 403);
    assert.equal((await request('/api/friends/requests/' + friendRequest.data.requestId + '/accept', {
      method: 'POST',
      body: '{}'
    }, secondCookies)).data.status, 'accepted');
    assert.ok((await request('/api/friends')).data.friends.some(friend =>
      friend.id === secondRegistration.data.user.id
    ));
    assert.equal((await request('/api/people')).data.people.some(person =>
      person.id === secondRegistration.data.user.id
    ), false);
    const blockResult = await request('/api/people/' + registration.data.user.id + '/block', {
      method: 'POST',
      body: '{}'
    }, secondCookies);
    assert.equal(blockResult.response.status, 200, JSON.stringify(blockResult.data));
    assert.equal(blockResult.data.blocked, true);
    assert.equal((await request('/api/messages?with=' + encodeURIComponent(secondRegistration.data.user.id))).response.status, 403);
    assert.equal((await request('/api/people/' + registration.data.user.id + '/block', {
      method: 'DELETE'
    }, secondCookies)).data.blocked, false);

    const videoId = 'oShSOTI5CwA';
    const watchSave = await request('/api/watch/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId, title: 'Test channel video' })
    });
    assert.equal(watchSave.response.status, 201);
    assert.equal((await request('/api/watch/history')).data.videos[0].videoId, videoId);
    assert.equal((await request('/api/watch/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId: 'invalid', title: 'Invalid video' })
    })).response.status, 400);
    assert.equal((await request('/api/watch/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId, title: 'Test channel video' })
    })).response.status, 201);
    assert.equal((await request('/api/watch/watchlist')).data.videos[0].title, 'Test channel video');
    assert.equal((await request('/api/watch/watchlist/' + videoId, { method: 'DELETE' })).data.saved, false);
    assert.equal((await request('/api/watch/videos/' + videoId + '/like', {
      method: 'POST',
      body: '{}'
    })).data.likeCount, 1);
    assert.equal((await request('/api/watch/videos/' + videoId + '/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'A real test comment.' })
    })).response.status, 201);
    assert.equal((await request('/api/watch/videos/' + videoId + '/comments')).data.comments[0].body, 'A real test comment.');
    assert.equal((await request('/api/watch/history', {}, new Map())).response.status, 401);

    const created = await request('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'A persistent community post' })
    });
    assert.equal(created.response.status, 201);
    const postId = created.data.post.id;

    const liked = await request('/api/posts/seed-post-sarah/like', { method: 'POST', body: '{}' });
    assert.equal(liked.data.active, true);
    const saved = await request('/api/posts/seed-post-sarah/save', { method: 'POST', body: '{}' });
    assert.equal(saved.data.active, true);
    const comment = await request('/api/posts/seed-post-sarah/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'Great work, everyone!' })
    });
    assert.equal(comment.response.status, 201);
    const shared = await request('/api/posts/seed-post-sarah/share', { method: 'POST', body: '{}' });
    assert.equal(shared.data.shareCount, 1);
    const sharedAgain = await request('/api/posts/seed-post-sarah/share', { method: 'POST', body: '{}' });
    assert.equal(sharedAgain.data.shareCount, 1);
    const followed = await request('/api/people/seed-naomi/follow', { method: 'POST', body: '{}' });
    assert.equal(followed.data.following, true);

    const feed = await request('/api/feed');
    const seededPost = feed.data.posts.find(post => post.id === 'seed-post-sarah');
    assert.equal(seededPost.liked, true);
    assert.equal(seededPost.saved, true);
    assert.equal(seededPost.reactionCount, 1);
    assert.equal(seededPost.commentCount, 1);
    assert.equal(seededPost.shareCount, 1);
    assert.ok(feed.data.posts.some(post => post.id === postId));
    const comments = await request('/api/posts/seed-post-sarah/comments');
    assert.equal(comments.data.comments[0].body, 'Great work, everyone!');
    const people = await request('/api/people');
    assert.equal(people.response.status, 200, JSON.stringify(people.data));
    assert.equal(people.data.people.find(person => person.id === 'seed-naomi')?.following, true, JSON.stringify(people.data));

    const aiStatus = await request('/api/ai/status');
    assert.equal(aiStatus.response.status, 200);
    assert.equal(aiStatus.data.configured, false);
    assert.equal(aiStatus.data.provider, null);
    assert.equal((await request('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] })
    })).response.status, 503);

    const cloudUpload = await request('/api/cloud/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'test-note.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('SEBEI 360 cloud test').toString('base64')
      })
    });
    assert.equal(cloudUpload.response.status, 201);
    assert.equal(cloudUpload.data.file.name, 'test-note.txt');
    assert.equal((await request('/api/cloud/files')).data.files.some(file =>
      file.id === cloudUpload.data.file.id
    ), true);
    const cloudUpdate = await request('/api/cloud/files/' + cloudUpload.data.file.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'edited-note.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('Updated offline draft').toString('base64')
      })
    });
    assert.equal(cloudUpdate.response.status, 200);
    assert.equal(cloudUpdate.data.file.name, 'edited-note.txt');
    assert.equal((await request('/api/cloud/files')).data.files.some(file =>
      file.id === cloudUpload.data.file.id && file.name === 'edited-note.txt'
    ), true);
    assert.equal((await request('/api/cloud/files/' + cloudUpload.data.file.id, {
      method: 'DELETE',
      body: '{}'
    })).response.status, 200);

    const message = await request('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipientId: 'seed-naomi', body: 'Hello from the ecosystem test.' })
    });
    assert.equal(message.response.status, 201);
    const conversation = await request('/api/messages?with=seed-naomi');
    assert.equal(conversation.response.status, 200);
    assert.ok(conversation.data.messages.some(item => item.id === message.data.message.id));

    const logout = await request('/api/auth/logout', { method: 'POST', body: '{}' });
    assert.equal(logout.response.status, 200);
    assert.equal((await request('/api/me')).data.user, null);
    assert.ok((await request('/api/feed')).data.posts.some(post => post.id === postId));
    const login = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: username, password: 'a-secure-test-password' })
    });
    assert.equal(login.response.status, 200);
    assert.equal(login.data.user.username, username);
    const offlineSync = await request('/api/offline/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        records: [{
          id: 'bible:John:3:16',
          recordType: 'bookmark',
          updatedAt: new Date().toISOString(),
          payload: { reference: 'John 3:16', text: 'Offline test bookmark' }
        }]
      })
    });
    assert.equal(offlineSync.response.status, 200);
    assert.equal(offlineSync.data.saved, 1);
    const synchronized = await request('/api/offline/sync');
    assert.equal(synchronized.response.status, 200);
    assert.equal(synchronized.data.records[0].payload.reference, 'John 3:16');
  } finally {
    for (const closeSocket of socketClosers) {
      try { await closeSocket(); } catch {}
    }
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await once(child, 'exit');
    }
    await new Promise(resolve => youtubeServer.close(resolve));
    await new Promise(resolve => musicServer.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

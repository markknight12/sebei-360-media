'use strict';

require('dotenv').config({ path: require('node:path').join(__dirname, '.env') });
console.info('GEMINI_API_KEY configured:', Boolean(process.env.GEMINI_API_KEY));

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const { Server: SocketIOServer } = require('socket.io');
const { createGeminiBackend } = require('./gemini-backend');

const scrypt = promisify(crypto.scrypt);
const allowInsecureLocal = process.env.ALLOW_INSECURE_LOCAL === '1';
const root = __dirname;
const shopifyApiKey = process.env.SHOPIFY_API_KEY || '';
const shopifyApiSecret = process.env.SHOPIFY_API_SECRET || '';
const shopifyScopes = process.env.SCOPES || '';
const publicUrl = process.env.PUBLIC_URL || process.env.PUBLIC_HOST || process.env.HOST || '';

const databasePath = path.resolve(process.env.CONNECT_DB_PATH || path.join(root, 'data', 'connect.sqlite'));
const mediaFilesDirectory = path.resolve(process.env.MEDIA_FILES_PATH ||
  path.join(path.dirname(databasePath), 'authorized-media'));
const youtubeChannelId = process.env.YOUTUBE_CHANNEL_ID || 'UCn0HxwYQkch-XNv_MDg0U3w';
const youtubeApiKey = process.env.YOUTUBE_API_KEY || '';
const youtubeFeedUrl = process.env.YOUTUBE_FEED_URL ||
  `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(youtubeChannelId)}`;
const sessionLifetime = 30 * 24 * 60 * 60;
const controlSessionLifetime = 8 * 60 * 60;
const passwordMinLength = 10;
const controlPasswordMinLength = 12;
const controlRoomName = process.env.CONTROL_ROOM_NAME || '';
const controlRoomEmail = (process.env.CONTROL_ROOM_EMAIL || '').toLowerCase();
const controlRoomPasswordHash = process.env.CONTROL_ROOM_PASSWORD_HASH || '';
const authAttempts = new Map();
const actionAttempts = new Map();
const aiRequestsByUser = new Map();
const aiRequestLimit = 12;
const aiRateWindowMilliseconds = 60 * 1000;
const newsCategories = [
  'World News', 'Uganda & Africa', 'Sports', 'Science & Technology',
  'Education', 'Business & Economics', 'Entertainment & Media', 'Research & Discoveries',
  'Gospel & Christian'
];
const databaseDir = path.dirname(databasePath);
const youtubeCacheMilliseconds = 5 * 60 * 1000;
const newsRefreshMilliseconds = 15 * 60 * 1000;
const discoverRefreshCacheMilliseconds = 5 * 60 * 1000;
let youtubeCache = null;
let youtubeCacheExpiresAt = 0;
let youtubeFetchInProgress = null;
let newsRefreshInProgress = null;
let discoverRefreshInProgress = null;
let discoverRefreshCompletedAt = 0;
let discoverRefreshResult = null;
const aiApiUrl = process.env.AI_API_URL || '';
const aiApiKey = process.env.AI_API_KEY || '';
const aiModel = process.env.AI_MODEL || 'gpt-4o-mini';
const geminiBackend = createGeminiBackend({
  apiKey: process.env.GEMINI_API_KEY || '',
  model: 'gemini-2.5-flash'
});
const musicCatalogSearchUrl = process.env.MUSIC_CATALOG_SEARCH_URL || 'https://itunes.apple.com/search';
const musicCatalogCache = new Map();
const authorizedAudioFormats = {
  '.aac': { mimeType: 'audio/aac', acceptedTypes: ['audio/aac', 'audio/x-aac', 'application/octet-stream'] },
  '.flac': { mimeType: 'audio/flac', acceptedTypes: ['audio/flac', 'audio/x-flac', 'application/octet-stream'] },
  '.m4a': { mimeType: 'audio/mp4', acceptedTypes: ['audio/mp4', 'audio/x-m4a', 'application/octet-stream'] },
  '.mp3': { mimeType: 'audio/mpeg', acceptedTypes: ['audio/mpeg', 'audio/mp3', 'application/octet-stream'] },
  '.ogg': { mimeType: 'audio/ogg', acceptedTypes: ['audio/ogg', 'application/ogg', 'application/octet-stream'] },
  '.opus': { mimeType: 'audio/ogg', acceptedTypes: ['audio/ogg', 'audio/opus', 'application/octet-stream'] },
  '.wav': { mimeType: 'audio/wav', acceptedTypes: ['audio/wav', 'audio/x-wav', 'audio/wave', 'application/octet-stream'] }
};
const maximumAuthorizedAudioBytes = 250 * 1024 * 1024;
const providerCache = new Map();
const currencyApiUrl = process.env.CURRENCY_API_URL || 'https://open.er-api.com/v6/latest';
const holidaysApiUrl = process.env.HOLIDAYS_API_URL || 'https://date.nager.at/api/v3/publicholidays';
const sportsApiUrl = process.env.SPORTS_API_URL || 'https://v3.football.api-sports.io';
const sportsApiKey = process.env.SPORTS_API_KEY || '';
const publicDomainBibleTranslations = [
  { id: 'asv', name: 'American Standard Version (1901)', fileName: 'eng-asv.zefania.xml', format: 'zefania' },
  { id: 'bbe', name: 'Bible in Basic English', fileName: 'eng-bbe.usfx.xml', format: 'usfx' },
  { id: 'bsb', name: 'Berean Standard Bible', fileName: 'eng-bsb.usfx.xml', format: 'usfx' },
  { id: 'darby', name: 'Darby Bible', fileName: 'eng-darby.zefania.xml', format: 'zefania' },
  { id: 'dra', name: 'Douay-Rheims 1899 American Edition', fileName: 'eng-dra.usfx.xml', format: 'usfx' },
  { id: 'webbe', name: 'World English Bible, British Edition', fileName: 'eng-gb-webbe.usfx.xml', format: 'usfx' },
  { id: 'web', name: 'World English Bible', fileName: 'eng-web.usfx.xml', format: 'usfx' }
];
const sportsLeagueId = process.env.SPORTS_API_LEAGUE_ID || '';
const sportsSeason = process.env.SPORTS_API_SEASON || String(new Date().getFullYear());
const sportsMinimumRefreshMilliseconds = Math.max(
  60,
  Number(process.env.SPORTS_MIN_REFRESH_SECONDS) || 900
) * 1000;
const sportsProviderUsage = { requestsLimit: null, requestsRemaining: null, dailyLimit: null, dailyRemaining: null, checkedAt: null };
const cloudFilesDirectory = path.resolve(process.env.CLOUD_FILES_PATH ||
  path.join(databaseDir, 'cloud-files'));
const downloadableApps = [
  {
    platform: 'Android',
    name: 'SEBEI 360 MEDIA for Android',
    fileName: 'SEBEI-360-MEDIA.apk',
    contentType: 'application/vnd.android.package-archive',
    filePath: process.env.SEBEI360_ANDROID_DOWNLOAD || path.join(root, 'downloads', 'SEBEI-360-MEDIA.apk')
  },
  {
    platform: 'Windows',
    name: 'SEBEI 360 MEDIA for Windows',
    fileName: 'SEBEI-360-MEDIA-Setup.exe',
    contentType: 'application/vnd.microsoft.portable-executable',
    filePath: process.env.SEBEI360_WINDOWS_DOWNLOAD || path.join(root, 'downloads', 'SEBEI-360-MEDIA-Setup.exe')
  }
];
const messageClients = new Map();
const presenceSockets = new Map();
const typingTimers = new Map();
let io = null;
fs.mkdirSync(cloudFilesDirectory, { recursive: true });
fs.mkdirSync(mediaFilesDirectory, { recursive: true });

fs.mkdirSync(databaseDir, { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE COLLATE NOCASE,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT,
    avatar_url TEXT NOT NULL DEFAULT '',
    phone_e164 TEXT UNIQUE,
    last_seen_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS shopify_shops (
    shop TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    installed_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS control_room_admins (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS control_room_sessions (
    token_hash TEXT PRIMARY KEY,
    admin_email TEXT NOT NULL REFERENCES control_room_admins(email) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS news_sources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    site_url TEXT NOT NULL,
    feed_url TEXT,
    enabled INTEGER NOT NULL DEFAULT 0,
    last_checked_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS news_items (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES news_sources(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    article_url TEXT NOT NULL UNIQUE,
    published_at TEXT,
    fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS control_room_content (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    summary TEXT NOT NULL,
    article_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS featured_slides (
    id TEXT PRIMARY KEY,
    headline TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    image_url TEXT NOT NULL DEFAULT '',
    target_url TEXT NOT NULL DEFAULT '',
    sponsored INTEGER NOT NULL DEFAULT 0,
    sponsor_name TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    priority INTEGER NOT NULL DEFAULT 100,
    starts_at TEXT,
    ends_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS advertisements (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    headline TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    target_url TEXT NOT NULL DEFAULT '',
    position TEXT NOT NULL DEFAULT 'top',
    category TEXT NOT NULL DEFAULT '',
    sponsor_name TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    priority INTEGER NOT NULL DEFAULT 100,
    starts_at TEXT,
    ends_at TEXT,
    impressions INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS automation_jobs (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    interval_seconds INTEGER NOT NULL DEFAULT 900,
    last_started_at TEXT,
    last_completed_at TEXT,
    last_error TEXT,
    next_run_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS automation_events (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES automation_jobs(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('success', 'warning', 'error')),
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS automation_cache (
    key TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    source TEXT NOT NULL,
    retrieved_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sports_competitions (
    league_id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    season TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS offline_sync_records (
    id TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    record_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (owner_id, id)
  );
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    image_url TEXT,
    audience TEXT NOT NULL DEFAULT 'public' CHECK (audience IN ('public', 'friends', 'private')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS reactions (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, post_id)
  );
  CREATE TABLE IF NOT EXISTS saved_posts (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, post_id)
  );
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS shares (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, post_id)
  );
  CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followed_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (follower_id, followed_id),
    CHECK (follower_id != followed_id)
  );
  CREATE TABLE IF NOT EXISTS friend_requests (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (requester_id, recipient_id),
    CHECK (requester_id != recipient_id)
  );
  CREATE TABLE IF NOT EXISTS friendships (
    user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_a_id, user_b_id),
    CHECK (user_a_id < user_b_id)
  );
  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id != blocked_id)
  );
  CREATE TABLE IF NOT EXISTS watch_history (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    title TEXT NOT NULL,
    watched_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, video_id)
  );
  CREATE TABLE IF NOT EXISTS watchlists (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, video_id)
  );
  CREATE TABLE IF NOT EXISTS watch_likes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, video_id)
  );
  CREATE TABLE IF NOT EXISTS watch_comments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS friend_requests_recipient_status ON friend_requests(recipient_id, status);
  CREATE INDEX IF NOT EXISTS watch_history_recent ON watch_history(user_id, watched_at DESC);
  CREATE INDEX IF NOT EXISTS watch_comments_video_date ON watch_comments(video_id, created_at);
  CREATE TABLE IF NOT EXISTS direct_messages (
    id TEXT PRIMARY KEY,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    read_at TEXT,
    message_id TEXT,
    conversation_id TEXT,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'seen')),
    delivered_at TEXT,
    seen_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (sender_id != recipient_id)
  );
  CREATE TABLE IF NOT EXISTS message_request_decisions (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('accepted')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, peer_id),
    CHECK (user_id <> peer_id)
  );
  CREATE TABLE IF NOT EXISTS cloud_files (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    storage_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS authorized_music (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL DEFAULT '',
    artwork_url TEXT NOT NULL DEFAULT '',
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    duration_seconds REAL NOT NULL,
    storage_name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

function migrateChatSchema() {
  const userColumns = new Set(db.prepare('PRAGMA table_info(users)').all().map(column => column.name));
  if (!userColumns.has('phone_e164')) db.exec('ALTER TABLE users ADD COLUMN phone_e164 TEXT');
  if (!userColumns.has('last_seen_at')) db.exec('ALTER TABLE users ADD COLUMN last_seen_at TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_phone_e164_unique ON users(phone_e164) WHERE phone_e164 IS NOT NULL');

  const messageColumns = new Set(db.prepare('PRAGMA table_info(direct_messages)').all().map(column => column.name));
  for (const [name, type] of [
    ['message_id', 'TEXT'],
    ['conversation_id', 'TEXT'],
    ['status', "TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'delivered', 'seen'))"],
    ['delivered_at', 'TEXT'],
    ['seen_at', 'TEXT']
  ]) {
    if (!messageColumns.has(name)) db.exec(`ALTER TABLE direct_messages ADD COLUMN ${name} ${type}`);
  }
  const oldMessages = db.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId, read_at AS readAt
    FROM direct_messages WHERE message_id IS NULL OR conversation_id IS NULL
  `).all();
  const updateMessage = db.prepare(`
    UPDATE direct_messages
    SET message_id = ?, conversation_id = ?, status = ?,
        delivered_at = COALESCE(delivered_at, read_at), seen_at = COALESCE(seen_at, read_at)
    WHERE id = ?
  `);
  for (const message of oldMessages) {
    const participants = [message.senderId, message.recipientId].sort();
    const conversationId = participants.join(':');
    updateMessage.run(message.id, conversationId, message.readAt ? 'seen' : 'sent', message.id);
  }
  db.exec('CREATE INDEX IF NOT EXISTS direct_messages_conversation_date ON direct_messages(conversation_id, created_at, message_id)');

  const friendshipColumns = new Set(db.prepare('PRAGMA table_info(friendships)').all().map(column => column.name));
  if (friendshipColumns.has('user_a_id')) {
    db.exec(`
      ALTER TABLE friendships RENAME TO friendships_legacy_accepted;
      CREATE TABLE friendships (
        id TEXT PRIMARY KEY,
        requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'blocked')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK (requester_id <> recipient_id)
      );
      CREATE UNIQUE INDEX friendships_unique_pair
        ON friendships(min(requester_id, recipient_id), max(requester_id, recipient_id));
      CREATE INDEX friendships_recipient_status ON friendships(recipient_id, status);
    `);
    const acceptedRows = db.prepare('SELECT user_a_id, user_b_id, created_at FROM friendships_legacy_accepted').all();
    const insertRelationship = db.prepare(`
      INSERT OR IGNORE INTO friendships (id, requester_id, recipient_id, status, created_at, updated_at)
      VALUES (?, ?, ?, 'accepted', ?, ?)
    `);
    for (const row of acceptedRows) {
      insertRelationship.run(crypto.randomUUID(), row.user_a_id, row.user_b_id, row.created_at, row.created_at);
    }
    const oldRequests = db.prepare(`
      SELECT id, requester_id AS requesterId, recipient_id AS recipientId, status, created_at AS createdAt,
        updated_at AS updatedAt FROM friend_requests
      WHERE status IN ('pending', 'accepted', 'rejected')
    `).all();
    const insertRequest = db.prepare(`
      INSERT OR IGNORE INTO friendships (id, requester_id, recipient_id, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const row of oldRequests) {
      insertRequest.run(row.id, row.requesterId, row.recipientId,
        row.status === 'rejected' ? 'declined' : row.status, row.createdAt, row.updatedAt);
    }
  }
}

migrateChatSchema();

function seedControlRoomAdmin() {
  if (!controlRoomName || !controlRoomEmail || !controlRoomPasswordHash) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(controlRoomEmail)) {
    throw new Error('CONTROL_ROOM_EMAIL must be a valid email address.');
  }
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(controlRoomPasswordHash)) {
    throw new Error('CONTROL_ROOM_PASSWORD_HASH is missing or invalid.');
  }
  const mustChangePassword = process.env.CONTROL_ROOM_MUST_CHANGE_PASSWORD === 'true' ? 1 : 0;
  db.prepare(`
    INSERT OR IGNORE INTO control_room_admins (email, display_name, password_hash, must_change_password)
    VALUES (?, ?, ?, ?)
  `).run(controlRoomEmail, controlRoomName, controlRoomPasswordHash, mustChangePassword);
}

seedControlRoomAdmin();

function seedDemoContent() {
  const users = [
    ['seed-sarah', 'sarah-chebet', 'Sarah Chebet', 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=100&q=85'],
    ['seed-peter', 'peter-kissa', 'Peter Kissa', 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=100&q=85'],
    ['seed-naomi', 'naomi-cherop', 'Naomi Cherop', 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?auto=format&fit=crop&w=100&q=85'],
    ['seed-daniel', 'daniel-wepukhulu', 'Daniel Wepukhulu', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=100&q=85'],
    ['seed-grace', 'grace-chepkoech', 'Grace Chepkoech', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=100&q=85']
  ];
  const addUser = db.prepare(`
    INSERT OR IGNORE INTO users (id, username, display_name, avatar_url)
    VALUES (?, ?, ?, ?)
  `);
  for (const user of users) addUser.run(...user);

  const addPost = db.prepare(`
    INSERT OR IGNORE INTO posts (id, user_id, body, image_url, created_at)
    VALUES (?, ?, ?, ?, datetime('now', ?))
  `);
  addPost.run(
    'seed-post-sarah',
    'seed-sarah',
    "Great progress at today's community clean-up in Kapsowar. Thank you to every volunteer who showed up and made the village brighter for everyone.",
    'https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=900&q=85',
    '-22 minutes'
  );
  addPost.run(
    'seed-post-peter',
    'seed-peter',
    "Who is attending the Bukwo sports forum this Saturday? Let's connect and support young talent in the region.",
    null,
    '-1 hour'
  );
}

function seedNewsSources() {
  const sources = [
    ['reuters', 'Reuters', 'World News', 'https://www.reuters.com/', null],
    ['bbc-news', 'BBC News', 'World News', 'https://www.bbc.com/news', 'https://feeds.bbci.co.uk/news/rss.xml'],
    ['ap-news', 'Associated Press', 'World News', 'https://apnews.com/', null],
    ['al-jazeera', 'Al Jazeera', 'World News', 'https://www.aljazeera.com/', 'https://www.aljazeera.com/xml/rss/all.xml'],
    ['france-24', 'France 24', 'World News', 'https://www.france24.com/', 'https://www.france24.com/en/rss'],
    ['the-guardian', 'The Guardian', 'World News', 'https://www.theguardian.com/', 'https://www.theguardian.com/world/rss'],
    ['dw-news', 'Deutsche Welle', 'World News', 'https://www.dw.com/', 'https://rss.dw.com/rdf/rss-en-all'],
    ['new-vision', 'New Vision', 'Uganda & Africa', 'https://www.newvision.co.ug/', null],
    ['daily-monitor', 'Daily Monitor', 'Uganda & Africa', 'https://www.monitor.co.ug/', null],
    ['ntv-uganda', 'NTV Uganda', 'Uganda & Africa', 'https://www.ntv.co.ug/', null],
    ['uganda-radio-network', 'Uganda Radio Network', 'Uganda & Africa', 'https://www.ugandaradionetwork.net/', null],
    ['allafrica', 'AllAfrica', 'Uganda & Africa', 'https://allafrica.com/', 'https://allafrica.com/tools/headlines/rdf/latest/headlines.rdf'],
    ['parliament-uganda', 'Parliament of Uganda', 'Uganda & Africa', 'https://www.parliament.go.ug/', null],
    ['ubos', 'Uganda Bureau of Statistics', 'Uganda & Africa', 'https://www.ubos.org/', null],
    ['espn', 'ESPN', 'Sports', 'https://www.espn.com/', 'https://www.espn.com/espn/rss/news'],
    ['bbc-sport', 'BBC Sport', 'Sports', 'https://www.bbc.com/sport', 'https://feeds.bbci.co.uk/sport/rss.xml'],
    ['christianity-today', 'Christianity Today', 'Gospel & Christian', 'https://www.christianitytoday.com/', 'https://www.christianitytoday.com/ct/rss.xml'],
    ['vatican-news', 'Vatican News', 'Gospel & Christian', 'https://www.vaticannews.va/', 'https://www.vaticannews.va/en.rss.xml'],
    ['supersport', 'SuperSport', 'Sports', 'https://supersport.com/', null],
    ['fifa', 'FIFA', 'Sports', 'https://www.fifa.com/', null],
    ['caf', 'CAF', 'Sports', 'https://www.cafonline.com/', null],
    ['olympics', 'Olympics.com', 'Sports', 'https://olympics.com/', null],
    ['the-analyst', 'The Analyst', 'Sports', 'https://theanalyst.com/', null],
    ['stats-perform', 'Stats Perform', 'Sports', 'https://www.statsperform.com/', null],
    ['nature', 'Nature', 'Science & Technology', 'https://www.nature.com/', null],
    ['science', 'Science', 'Science & Technology', 'https://www.science.org/', null],
    ['scientific-american', 'Scientific American', 'Science & Technology', 'https://www.scientificamerican.com/', null],
    ['new-scientist', 'New Scientist', 'Science & Technology', 'https://www.newscientist.com/', null],
    ['mit-technology-review', 'MIT Technology Review', 'Science & Technology', 'https://www.technologyreview.com/', null],
    ['wired', 'WIRED', 'Science & Technology', 'https://www.wired.com/', 'https://www.wired.com/feed/rss'],
    ['nasa', 'NASA', 'Science & Technology', 'https://www.nasa.gov/', 'https://www.nasa.gov/rss/dyn/breaking_news.rss'],
    ['ieee-spectrum', 'IEEE Spectrum', 'Science & Technology', 'https://spectrum.ieee.org/', null],
    ['khan-academy', 'Khan Academy', 'Education', 'https://www.khanacademy.org/', null],
    ['mit-ocw', 'MIT OpenCourseWare', 'Education', 'https://ocw.mit.edu/', null],
    ['coursera', 'Coursera', 'Education', 'https://www.coursera.org/', null],
    ['edx', 'edX', 'Education', 'https://www.edx.org/', null],
    ['unesco', 'UNESCO', 'Education', 'https://www.unesco.org/', null],
    ['unicef', 'UNICEF', 'Education', 'https://www.unicef.org/', null],
    ['uganda-education', 'Ministry of Education Uganda', 'Education', 'https://www.education.go.ug/', null],
    ['bloomberg', 'Bloomberg', 'Business & Economics', 'https://www.bloomberg.com/', null],
    ['financial-times', 'Financial Times', 'Business & Economics', 'https://www.ft.com/', null],
    ['forbes', 'Forbes', 'Business & Economics', 'https://www.forbes.com/', null],
    ['cnbc', 'CNBC', 'Business & Economics', 'https://www.cnbc.com/', null],
    ['the-economist', 'The Economist', 'Business & Economics', 'https://www.economist.com/', null],
    ['world-bank', 'World Bank', 'Business & Economics', 'https://www.worldbank.org/', null],
    ['imf', 'International Monetary Fund', 'Business & Economics', 'https://www.imf.org/', null],
    ['bank-of-uganda', 'Bank of Uganda', 'Business & Economics', 'https://www.bou.or.ug/', null],
    ['variety', 'Variety', 'Entertainment & Media', 'https://variety.com/', 'https://variety.com/feed/'],
    ['billboard', 'Billboard', 'Entertainment & Media', 'https://www.billboard.com/', 'https://www.billboard.com/feed/'],
    ['hollywood-reporter', 'The Hollywood Reporter', 'Entertainment & Media', 'https://www.hollywoodreporter.com/', null],
    ['rolling-stone', 'Rolling Stone', 'Entertainment & Media', 'https://www.rollingstone.com/', null],
    ['music-business-worldwide', 'Music Business Worldwide', 'Entertainment & Media', 'https://www.musicbusinessworldwide.com/', null],
    ['spotify-newsroom', 'Spotify Newsroom', 'Entertainment & Media', 'https://newsroom.spotify.com/', null],
    ['google-scholar', 'Google Scholar', 'Research & Discoveries', 'https://scholar.google.com/', null],
    ['pubmed', 'PubMed', 'Research & Discoveries', 'https://pubmed.ncbi.nlm.nih.gov/', null],
    ['arxiv', 'arXiv', 'Research & Discoveries', 'https://arxiv.org/', null],
    ['crossref', 'Crossref', 'Research & Discoveries', 'https://www.crossref.org/', null],
    ['openalex', 'OpenAlex', 'Research & Discoveries', 'https://openalex.org/', null],
    ['researchgate', 'ResearchGate', 'Research & Discoveries', 'https://www.researchgate.net/', null],
    ['doaj', 'Directory of Open Access Journals', 'Research & Discoveries', 'https://doaj.org/', null],
    ['world-bank-data', 'World Bank Open Data', 'Research & Discoveries', 'https://data.worldbank.org/', null]
  ];
  const insert = db.prepare(`
    INSERT OR IGNORE INTO news_sources (id, name, category, site_url, feed_url, enabled)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const [id, name, category, siteUrl, feedUrl] of sources) {
    const enabled = feedUrl && process.env.NEWS_DEFAULT_SOURCES_DISABLED !== '1' ? 1 : 0;
    insert.run(id, name, category, siteUrl, feedUrl, enabled);
  }

}

function seedAutomationJobs() {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO automation_jobs (id, label, interval_seconds, enabled)
    VALUES (?, ?, ?, 1)
  `);
  [
    ['news', 'Global news', 900],
    ['sports', 'Sports intelligence', 900],
    ['gospel', 'Gospel & Christian information', 900],
    ['currency', 'Currency rates', 3600],
    ['holidays', 'Public holidays', 86400],
    ['youtube', 'YouTube channel', 300]
  ].forEach(job => insert.run(...job));
}

if (sportsLeagueId) {
  db.prepare(`
    INSERT OR IGNORE INTO sports_competitions (league_id, label, season, enabled)
    VALUES (?, ?, ?, 1)
  `).run(sportsLeagueId, `League ${sportsLeagueId}`, sportsSeason);
}

if (process.env.NODE_ENV === 'test') seedDemoContent();
seedNewsSources();
seedAutomationJobs();

function json(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(body);
}

function shopifyShop(value) {
  const shop = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) ? shop : '';
}

function shopifyStateCookie(state) {
  const secure = process.env.NODE_ENV === 'production' && !allowInsecureLocal ? '; Secure' : '';
  return `shopify_state=${encodeURIComponent(state)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${secure}`;
}

function shopifyCallbackUrl(req) {
  try {
    const configuredValue = String(publicUrl).trim();
    if (configuredValue) {
      const configured = new URL(/^https?:\/\//i.test(configuredValue)
        ? configuredValue
        : `https://${configuredValue}`);
      if ((configured.protocol === 'https:' || configured.protocol === 'http:') &&
          !['localhost', '127.0.0.1', '::1'].includes(configured.hostname)) {
        return `${configured.origin.replace(/\/$/, '')}/api/auth/callback`;
      }
      if (configured.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '::1'].includes(configured.hostname)) {
        return `${configured.origin.replace(/\/$/, '')}/api/auth/callback`;
      }
    }
  } catch {}
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const protocol = forwardedProto === 'https' ? 'https' : 'http';
  return `${protocol}://${req.headers.host || 'localhost'}/api/auth/callback`;
}

function shopifyHmac(value) {
  return crypto.createHmac('sha256', shopifyApiSecret).update(value).digest('hex');
}

function verifyShopifyHmac(query) {
  const entries = [...query.entries()]
    .filter(([key]) => key !== 'hmac' && key !== 'signature')
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey === rightKey ? leftValue.localeCompare(rightValue) : leftKey.localeCompare(rightKey));
  const message = entries.map(([key, value]) => `${key}=${value}`).join('&');
  const provided = String(query.get('hmac') || '');
  const expected = shopifyHmac(message);
  return provided.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

function verifyShopifyWebhook(rawBody, hmac) {
  if (!hmac) return false;
  const expected = crypto.createHmac('sha256', shopifyApiSecret).update(rawBody).digest('base64');
  return hmac.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected));
}

function readRawBody(req, maximumBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maximumBytes) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function privacyPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy Policy | SEBEI 360 MEDIA</title><style>body{margin:0;font:16px/1.7 Arial,sans-serif;color:#152238;background:#f4f7fb}main{max-width:850px;margin:40px auto;padding:32px;background:#fff;border-radius:10px;box-shadow:0 10px 30px rgba(7,24,47,.08)}h1,h2{color:#07182f}a{color:#1678eb}</style></head><body><main><h1>Privacy Policy</h1><p>SEBEI 360 MEDIA respects privacy and processes only information needed to provide the app and its connected Shopify features.</p><h2>Shopify data</h2><p>When you install the app, Shopify authorizes our app to access the scopes selected during installation. We store the Shopify shop domain and offline access token securely in our application database so the app can operate for that store. We do not sell Shopify store data.</p><h2>Compliance requests</h2><p>We process mandatory Shopify privacy webhooks for customer data requests, customer erasure, shop erasure, and app uninstall. When a shop uninstalls the app, its stored access token is removed. Customer data requests are handled according to the information available to this app and applicable law.</p><h2>Contact</h2><p>For privacy questions or requests, contact the app owner through the support details shown on the Shopify app listing.</p><h2>Changes</h2><p>This policy may be updated as the app and its integrations change. The latest version is available at this URL.</p></main></body></html>`;
}

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const point = parseInt(code, 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/&#(\d+);/g, (_, code) => {
      const point = Number(code);
      return point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlTag(xml, tag) {
  const escapedTag = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp(`<${escapedTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapedTag}>`));
  return match ? decodeXml(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()) : '';
}

function classifyYoutubeVideo(title, description = '') {
  const text = `${title} ${description}`.toLowerCase();
  if (/\b(football|soccer|sports|match|league|highlight|goal)\b/i.test(text)) return 'Sports';
  if (/\b(gospel|church|prayer|christian|worship|sermon|bible)\b/i.test(text)) return 'Gospel';
  if (/\b(news|current affairs|breaking|report|uganda)\b/i.test(text)) return 'News';
  if (/\b(music|song|album|artist|concert|audio)\b/i.test(text)) return 'Music';
  if (/\b(science|technology|research|discovery|innovation|engineering)\b/i.test(text)) return 'Science & Technology';
  if (/\b(education|school|learning|lesson|study|mathematics)\b/i.test(text)) return 'Education';
  if (/\b(business|finance|market|enterprise|economy)\b/i.test(text)) return 'Business';
  if (/\b(documentary|history|geography)\b/i.test(text)) return 'Documentary';
  if (/\b(film|movie|entertainment|celebrity|comedy)\b/i.test(text)) return 'Entertainment';
  return 'Featured';
}

function formatYouTubeDuration(isoDuration) {
  if (!isoDuration) return null;
  const match = String(isoDuration).match(/P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return null;
  const days = Number(match[1] || 0), hours = Number(match[2] || 0), minutes = Number(match[3] || 0), seconds = Number(match[4] || 0);
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  if (!total) return '0:00';
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function parseYoutubeFeed(xml) {
  const channelTitle = xmlTag(xml, 'title') || 'SEBEI 360 MEDIA';
  const videos = [...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)]
    .map(([, entry]) => {
      const id = xmlTag(entry, 'yt:videoId');
      const title = xmlTag(entry, 'title');
      const published = xmlTag(entry, 'published');
      if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !title) return null;
      return {
        id,
        title,
        published: Number.isNaN(Date.parse(published)) ? null : published,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        watchUrl: `https://www.youtube.com/watch?v=${id}`,
        channelTitle: channelTitle,
        channelThumbnailUrl: '',
        description: '',
        duration: null,
        viewCount: null,
        category: classifyYoutubeVideo(title),
        tags: []
      };
    })
    .filter(Boolean);
  return { channelTitle, videos };
}

async function getYoutubeVideos() {
  if (youtubeCache && Date.now() < youtubeCacheExpiresAt) return youtubeCache;
  if (youtubeFetchInProgress) return youtubeFetchInProgress;
  youtubeFetchInProgress = (async () => {
    if (youtubeApiKey) {
      const channelUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
      channelUrl.searchParams.set('part', 'contentDetails,snippet');
      channelUrl.searchParams.set('id', youtubeChannelId);
      channelUrl.searchParams.set('key', youtubeApiKey);
      const channelResponse = await fetch(channelUrl, { signal: AbortSignal.timeout(10000) });
      if (!channelResponse.ok) throw new Error(`YouTube API returned HTTP ${channelResponse.status}`);
      const channelItem = (await channelResponse.json()).items?.[0];
      if (!channelItem) throw new Error('The configured YouTube channel was not found.');
      const uploadsPlaylistId = channelItem.contentDetails?.relatedPlaylists?.uploads;
      if (!uploadsPlaylistId) throw new Error('The YouTube uploads playlist is unavailable.');
      const videosUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
      videosUrl.searchParams.set('part', 'snippet,contentDetails');
      videosUrl.searchParams.set('playlistId', uploadsPlaylistId);
      videosUrl.searchParams.set('maxResults', '50');
      videosUrl.searchParams.set('key', youtubeApiKey);
      const videosResponse = await fetch(videosUrl, { signal: AbortSignal.timeout(10000) });
      if (!videosResponse.ok) throw new Error(`YouTube playlist API returned HTTP ${videosResponse.status}`);
      const videosData = await videosResponse.json();
      const videoIds = (videosData.items || [])
        .map(item => item.contentDetails?.videoId || item.snippet?.resourceId?.videoId)
        .filter(Boolean);
      let videoDetails = new Map();
      if (videoIds.length) {
        const detailsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
        detailsUrl.searchParams.set('part', 'snippet,contentDetails,statistics');
        detailsUrl.searchParams.set('id', videoIds.join(','));
        detailsUrl.searchParams.set('key', youtubeApiKey);
        const detailsResponse = await fetch(detailsUrl, { signal: AbortSignal.timeout(10000) });
        if (detailsResponse.ok) {
          const detailsData = await detailsResponse.json();
          videoDetails = new Map((detailsData.items || []).map(item => [item.id, item]));
        }
      }
      const channelThumbnailUrl = channelItem.snippet?.thumbnails?.high?.url ||
        channelItem.snippet?.thumbnails?.medium?.url || '';
      const videos = (videosData.items || []).map(item => {
        const id = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
        const details = videoDetails.get(id);
        return {
          id,
          title: item.snippet?.title || 'Untitled video',
          description: details?.snippet?.description || item.snippet?.description || '',
          published: item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt,
          thumbnailUrl: item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url || '',
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
          watchUrl: `https://www.youtube.com/watch?v=${id}`,
          channelTitle: channelItem.snippet?.title || 'SEBEI 360 MEDIA',
          channelThumbnailUrl,
          duration: formatYouTubeDuration(details?.contentDetails?.duration),
          viewCount: details?.statistics?.viewCount ? Number(details.statistics.viewCount) : null,
          category: classifyYoutubeVideo(item.snippet?.title || '', details?.snippet?.description || item.snippet?.description || ''),
          tags: Array.isArray(details?.snippet?.tags) ? details.snippet.tags.slice(0, 8) : []
        };
      }).filter(video => video.id);
      youtubeCache = {
        channelTitle: channelItem.snippet?.title || 'SEBEI 360 MEDIA',
        channelDescription: channelItem.snippet?.description || '',
        videos,
        source: 'YouTube Data API v3',
        refreshedAt: new Date().toISOString()
      };
      youtubeCacheExpiresAt = Date.now() + youtubeCacheMilliseconds;
      return youtubeCache;
    }
    const response = await fetch(youtubeFeedUrl, {
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(`YouTube feed returned HTTP ${response.status}`);
    const xml = await response.text();
    const result = parseYoutubeFeed(xml);
    if (!result.videos.length) throw new Error('YouTube feed contained no valid videos');
    youtubeCache = {
      ...result,
      source: 'YouTube public channel feed',
      refreshedAt: new Date().toISOString()
    };
    youtubeCacheExpiresAt = Date.now() + youtubeCacheMilliseconds;
    return result;
  })();
  try {
    return await youtubeFetchInProgress;
  } finally {
    youtubeFetchInProgress = null;
  }
}

function cleanFeedText(value) {
  return decodeXml(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 360);
}

function parseNewsFeed(xml, baseUrl) {
  const entries = [
    ...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi),
    ...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)
  ];
  const base = new URL(baseUrl);
  return entries.map(([, entry]) => {
    const title = cleanFeedText(xmlTag(entry, 'title'));
    const summary = cleanFeedText(
      xmlTag(entry, 'description') || xmlTag(entry, 'summary') ||
      xmlTag(entry, 'content:encoded') || xmlTag(entry, 'content')
    );
    const linkText = xmlTag(entry, 'link');
    const linkAttribute = entry.match(/<link\b[^>]*\bhref=["']([^"']+)["']/i);
    const rawLink = linkText || (linkAttribute ? decodeXml(linkAttribute[1]) : '');
    let articleUrl = '';
    try {
      const link = new URL(rawLink, base);
      if (link.protocol === 'https:' || link.protocol === 'http:') articleUrl = link.href;
    } catch {}
    const rawDate = xmlTag(entry, 'pubDate') || xmlTag(entry, 'published') ||
      xmlTag(entry, 'updated') || xmlTag(entry, 'dc:date') || xmlTag(entry, 'date');
    const publishedAt = Number.isNaN(Date.parse(rawDate)) ? null : new Date(rawDate).toISOString();
    return title && articleUrl ? { title, summary, articleUrl, publishedAt } : null;
  }).filter(Boolean).slice(0, 30);
}

async function refreshNewsFeeds() {
  if (newsRefreshInProgress) return newsRefreshInProgress;
  newsRefreshInProgress = (async () => {
    const sources = db.prepare(`
      SELECT id, name, feed_url AS feedUrl FROM news_sources
      WHERE enabled = 1 AND feed_url IS NOT NULL AND feed_url != ''
    `).all();
    let newItems = 0;
    let failedSources = 0;
    const addItem = db.prepare(`
      INSERT OR IGNORE INTO news_items (id, source_id, title, summary, article_url, published_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const updateSource = db.prepare(`
      UPDATE news_sources SET last_checked_at = ?, last_error = ? WHERE id = ?
    `);

    await Promise.all(sources.map(async source => {
      try {
        const feedUrl = new URL(source.feedUrl);
        const localTestFeed = process.env.NODE_ENV === 'test' &&
          ['localhost', '127.0.0.1'].includes(feedUrl.hostname) && feedUrl.protocol === 'http:';
        if (feedUrl.protocol !== 'https:' && !localTestFeed) throw new Error('RSS feeds must use HTTPS.');
        const response = await fetch(feedUrl, {
          headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(10000),
          redirect: 'error'
        });
        if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
        const xml = await response.text();
        const items = parseNewsFeed(xml, source.feedUrl);
        if (!items.length) throw new Error('Feed did not contain usable headlines.');
        for (const item of items) {
          const result = addItem.run(
            crypto.randomUUID(), source.id, item.title, item.summary, item.articleUrl, item.publishedAt
          );
          newItems += Number(result.changes);
        }

        updateSource.run(new Date().toISOString(), null, source.id);
      } catch (error) {
        failedSources += 1;
        updateSource.run(new Date().toISOString(), String(error.message).slice(0, 240), source.id);
      }
    }));
    return { checked: sources.length, newItems, failedSources };
  })();
  try {
    return await newsRefreshInProgress;
  } finally {
    newsRefreshInProgress = null;
  }
}

async function refreshDiscoverNewsFeeds() {
  if (discoverRefreshInProgress) {
    return { ...await discoverRefreshInProgress, refreshState: 'coalesced' };
  }
  if (discoverRefreshResult &&
    Date.now() - discoverRefreshCompletedAt < discoverRefreshCacheMilliseconds) {
    return { ...discoverRefreshResult, refreshState: 'cached' };
  }

  discoverRefreshInProgress = (async () => {
    const result = await refreshNewsFeeds();
    discoverRefreshCompletedAt = Date.now();
    discoverRefreshResult = {
      ...result,
      refreshedAt: new Date(discoverRefreshCompletedAt).toISOString()
    };
    return discoverRefreshResult;
  })();
  try {
    return { ...await discoverRefreshInProgress, refreshState: 'refreshed' };
  } finally {
    discoverRefreshInProgress = null;
  }
}

function automationCache(key) {
  const row = db.prepare(`
    SELECT payload, source, retrieved_at AS retrievedAt, expires_at AS expiresAt
    FROM automation_cache WHERE key = ?
  `).get(key);
  if (!row) return null;
  try {
    return { ...JSON.parse(row.payload), source: row.source, retrievedAt: row.retrievedAt, expiresAt: row.expiresAt };
  } catch (error) {
    console.error(`Automation cache ${key} is invalid:`, error);
    return null;
  }
}

function saveAutomationCache(key, payload, source, lifetimeSeconds) {
  const retrievedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + lifetimeSeconds * 1000).toISOString();
  db.prepare(`
    INSERT INTO automation_cache (key, payload, source, retrieved_at, expires_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, source = excluded.source,
      retrieved_at = excluded.retrieved_at, expires_at = excluded.expires_at,
      updated_at = datetime('now')
  `).run(key, JSON.stringify(payload), source, retrievedAt, expiresAt);
  return { ...payload, source, retrievedAt, expiresAt };
}

function recordAutomation(jobId, status, message) {
  const completedAt = new Date().toISOString();
  const job = db.prepare('SELECT interval_seconds AS intervalSeconds FROM automation_jobs WHERE id = ?').get(jobId);
  db.prepare(`
    UPDATE automation_jobs SET last_completed_at = ?, last_error = ?, next_run_at = ?,
      updated_at = datetime('now') WHERE id = ?
  `).run(completedAt, status === 'error' ? message : null,
    new Date(Date.now() + (job?.intervalSeconds || 900) * 1000).toISOString(), jobId);
  db.prepare(`
    INSERT INTO automation_events (id, job_id, status, message) VALUES (?, ?, ?, ?)
  `).run(crypto.randomUUID(), jobId, status, message.slice(0, 1000));
  db.prepare(`
    DELETE FROM automation_events WHERE job_id = ? AND id NOT IN (
      SELECT id FROM automation_events WHERE job_id = ? ORDER BY created_at DESC LIMIT 50
    )
  `).run(jobId, jobId);
}

const sportsLiveStatusCodes = new Set(['1H', '2H', 'HT', 'ET', 'P', 'LIVE', 'BT']);
const sportsFinishedStatusCodes = new Set(['FT', 'AET', 'PEN']);
const sportsFixtureRefreshes = new Map();

function getKampalaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kampala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function mapSportsFixture(match) {
  const fixtureId = Number(match?.fixture?.id);
  const kickoff = match?.fixture?.date;
  const home = String(match?.teams?.home?.name || '').trim();
  const away = String(match?.teams?.away?.name || '').trim();
  if (!Number.isSafeInteger(fixtureId) || fixtureId <= 0 ||
    !kickoff || Number.isNaN(Date.parse(kickoff)) || !home || !away) return null;

  const statusShort = String(match.fixture.status?.short || '').toUpperCase();
  const score = value => Number.isFinite(value) ? value : null;
  return {
    id: fixtureId,
    status: String(match.fixture.status?.long || statusShort || 'Scheduled'),
    statusShort,
    minute: Number.isFinite(match.fixture.status?.elapsed) ? match.fixture.status.elapsed : null,
    date: new Date(kickoff).toISOString(),
    season: String(match.league?.season || ''),
    league: String(match.league?.name || 'Competition'),
    country: String(match.league?.country || ''),
    competitionId: Number.isSafeInteger(Number(match.league?.id)) ? Number(match.league.id) : null,
    round: String(match.league?.round || ''),
    home,
    away,
    homeTeamId: Number.isSafeInteger(Number(match.teams?.home?.id)) ? Number(match.teams.home.id) : null,
    awayTeamId: Number.isSafeInteger(Number(match.teams?.away?.id)) ? Number(match.teams.away.id) : null,
    homeLogo: isHttpsUrl(match.teams?.home?.logo) ? match.teams.home.logo : '',
    awayLogo: isHttpsUrl(match.teams?.away?.logo) ? match.teams.away.logo : '',
    homeScore: score(match.goals?.home),
    awayScore: score(match.goals?.away),
    halftimeHomeScore: score(match.score?.halftime?.home),
    halftimeAwayScore: score(match.score?.halftime?.away),
    isLive: sportsLiveStatusCodes.has(statusShort),
    isFinished: sportsFinishedStatusCodes.has(statusShort),
    source: 'API-Football'
  };
}

function getSportsCompetitions(enabledOnly = false) {
  const rows = db.prepare(`
    SELECT league_id AS leagueId, label, season, enabled,
      updated_at AS updatedAt
    FROM sports_competitions
    ${enabledOnly ? 'WHERE enabled = 1' : ''}
    ORDER BY label COLLATE NOCASE
  `).all();
  return rows.map(competition => ({ ...competition, enabled: Boolean(competition.enabled) }));
}

async function requestSportsApi(endpoint, parameters = {}) {
  if (!isHttpsUrl(sportsApiUrl)) throw new Error('Sports API URL must use HTTPS.');
  const target = new URL(endpoint, sportsApiUrl);
  for (const [key, value] of Object.entries(parameters)) {
    if (value !== undefined && value !== null && value !== '') target.searchParams.set(key, String(value));
  }
  const response = await fetch(target, {
    headers: { 'x-apisports-key': sportsApiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`Sports provider returned HTTP ${response.status}`);
  const numericHeader = name => {
    const value = Number(response.headers.get(name));
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  sportsProviderUsage.requestsLimit = numericHeader('x-ratelimit-requests-limit');
  sportsProviderUsage.requestsRemaining = numericHeader('x-ratelimit-requests-remaining');
  sportsProviderUsage.dailyLimit = numericHeader('x-ratelimit-days-limit');
  sportsProviderUsage.dailyRemaining = numericHeader('x-ratelimit-days-remaining');
  sportsProviderUsage.checkedAt = new Date().toISOString();
  const data = await response.json();
  if (!data || !Array.isArray(data.response) || (data.errors && Object.keys(data.errors).length)) {
    throw new Error('Sports provider returned an invalid response.');
  }
  return data.response;
}

async function getSportsStandings(competitions) {
  const grouped = await Promise.all(competitions.map(async competition => {
    const cacheKey = `sports:standings:${competition.leagueId}:${competition.season}`;
    const cached = automationCache(cacheKey);
    if (cached && Date.parse(cached.expiresAt) > Date.now()) return cached.standings || [];
    const data = await requestSportsApi('/standings', {
      league: competition.leagueId,
      season: competition.season
    });
    const rows = (data[0]?.league?.standings?.[0] || [])
      .filter(team => Number.isSafeInteger(Number(team.rank)) && Number(team.rank) > 0 && team.team?.name)
      .map(team => ({
        competitionId: Number(competition.leagueId),
        competition: competition.label,
        season: competition.season,
        position: Number(team.rank),
        team: String(team.team.name),
        logo: isHttpsUrl(team.team?.logo) ? team.team.logo : '',
        played: Number.isFinite(team.all?.played) ? team.all.played : null,
        won: Number.isFinite(team.all?.win) ? team.all.win : null,
        drawn: Number.isFinite(team.all?.draw) ? team.all.draw : null,
        lost: Number.isFinite(team.all?.lose) ? team.all.lose : null,
        points: Number.isFinite(team.points) ? team.points : null,
        form: String(team.form || '')
      }));
    saveAutomationCache(cacheKey, { standings: rows }, 'API-Football', 21600);
    return rows;
  }));
  return grouped.flat();
}

async function getSportsFixtures({ date, league, team } = {}) {
  const selectedDate = date || getKampalaDate();
  const cacheKey = `sports:fixtures:${selectedDate}:${league || ''}:${team || ''}`;
  const cached = automationCache(cacheKey);
  if (cached && Date.parse(cached.expiresAt) > Date.now()) {
    return { ...cached, delayed: false };
  }
  if (sportsFixtureRefreshes.has(cacheKey)) return sportsFixtureRefreshes.get(cacheKey);
  const refresh = (async () => {
    const response = await requestSportsApi('/fixtures', {
      date: selectedDate,
      league,
      team,
      timezone: 'Africa/Kampala'
    });
    const fixtures = response.map(mapSportsFixture).filter(Boolean);
    const result = saveAutomationCache(cacheKey, { fixtures, date: selectedDate }, 'API-Football', 300);
    return { ...result, delayed: false };
  })();
  sportsFixtureRefreshes.set(cacheKey, refresh);
  try {
    return await refresh;
  } catch (error) {
    if (cached) return { ...cached, delayed: true, message: 'Provider unavailable; showing the last verified update.' };
    throw error;
  } finally {
    sportsFixtureRefreshes.delete(cacheKey);
  }
}

async function getSportsMatchDetails(fixtureId) {
  const cacheKey = `sports:match:${fixtureId}`;
  const cached = automationCache(cacheKey);
  if (cached && Date.parse(cached.expiresAt) > Date.now()) return cached;
  try {
    const fixtureRows = await requestSportsApi('/fixtures', { id: fixtureId, timezone: 'Africa/Kampala' });
    const fixture = mapSportsFixture(fixtureRows[0]);
    if (!fixture) return null;
    const sections = [
      ['events', '/fixtures/events', { fixture: fixtureId }],
      ['statistics', '/fixtures/statistics', { fixture: fixtureId }],
      ['lineups', '/fixtures/lineups', { fixture: fixtureId }],
      ['playerStatistics', '/fixtures/players', { fixture: fixtureId }]
    ];
    if (fixture.homeTeamId && fixture.awayTeamId) {
      sections.push(
        ['homeRecent', '/fixtures', { team: fixture.homeTeamId, last: 5, timezone: 'Africa/Kampala' }],
        ['awayRecent', '/fixtures', { team: fixture.awayTeamId, last: 5, timezone: 'Africa/Kampala' }],
        ['headToHead', '/fixtures/headtohead', {
          h2h: `${fixture.homeTeamId}-${fixture.awayTeamId}`,
          last: 5,
          timezone: 'Africa/Kampala'
        }]
      );
      if (fixture.competitionId && fixture.season) {
        sections.push(
          ['homeTeamStatistics', '/teams/statistics', {
            league: fixture.competitionId,
            season: fixture.season,
            team: fixture.homeTeamId
          }],
          ['awayTeamStatistics', '/teams/statistics', {
            league: fixture.competitionId,
            season: fixture.season,
            team: fixture.awayTeamId
          }]
        );
      }
    }
    const entries = await Promise.all(sections.map(async ([name, endpoint, parameters]) => {
      try {
        return [name, await requestSportsApi(endpoint, parameters), null];
      } catch {
        return [name, [], 'Provider did not return this data.'];
      }
    }));
    const detailSections = Object.fromEntries(entries.map(([name, value]) => [name, value]));
    const unavailableSections = Object.fromEntries(entries
      .filter(([, , error]) => error)
      .map(([name, , error]) => [name, error]));
    return saveAutomationCache(cacheKey, {
      fixture,
      ...detailSections,
      unavailableSections,
      sources: ['API-Football'],
      timezone: 'Africa/Kampala'
    }, 'API-Football', 300);
  } catch (error) {
    if (cached) return { ...cached, delayed: true, message: 'Provider unavailable; showing the last verified match detail.' };
    throw error;
  }
}

let sportsRefreshInProgress = null;
async function refreshSports() {
  if (sportsRefreshInProgress) return sportsRefreshInProgress;
  const recentCache = automationCache('sports:fixtures');
  if (sportsApiKey && recentCache &&
    Date.now() - Date.parse(recentCache.retrievedAt) < sportsMinimumRefreshMilliseconds) {
    return {
      configured: true,
      live: false,
      delayed: false,
      rateLimited: true,
      ...recentCache,
      message: `Recently updated. Provider refresh is limited to once every ${sportsMinimumRefreshMilliseconds / 1000} seconds.`
    };
  }
  sportsRefreshInProgress = (async () => {
    db.prepare('UPDATE automation_jobs SET last_started_at = ? WHERE id = ?')
      .run(new Date().toISOString(), 'sports');
    if (!sportsApiKey) {
      const cached = automationCache('sports:fixtures');
      const message = 'SPORTS_API_KEY is not configured. Live scores are unavailable.';
      recordAutomation('sports', 'warning', message);
      return {
        configured: false,
        live: false,
        delayed: Boolean(cached),
        fixtures: cached?.fixtures || [],
        standings: cached?.standings || [],
        source: cached?.source || 'Not configured',
        retrievedAt: cached?.retrievedAt || null,
        message
      };
    }
    try {
      if (!isHttpsUrl(sportsApiUrl)) throw new Error('Sports API URL must use HTTPS.');
      const todaysMatches = await requestSportsApi('/fixtures', {
        date: getKampalaDate(),
        timezone: 'Africa/Kampala'
      });
      const fixturesById = new Map();
      for (const match of todaysMatches) {
        const fixture = mapSportsFixture(match);
        if (fixture) fixturesById.set(fixture.id, fixture);
      }
      const fixtures = [...fixturesById.values()].sort((first, second) =>
        first.date.localeCompare(second.date));
      const competitionConfigs = getSportsCompetitions(true);
      const standings = await getSportsStandings(competitionConfigs);
      const result = saveAutomationCache('sports:fixtures', {
        fixtures,
        standings,
        timezone: 'Africa/Kampala'
      }, 'API-Football', sportsMinimumRefreshMilliseconds / 1000);
      recordAutomation('sports', 'success', `Retrieved ${fixtures.length} live fixtures${standings.length ? ` and ${standings.length} standings` : ''}.`);
      return { configured: true, live: true, delayed: false, ...result };
    } catch (error) {
      const cached = automationCache('sports:fixtures');
      recordAutomation('sports', 'error', error.message);
      console.error('Sports refresh failed:', error);
      return {
        configured: true,
        live: false,
        delayed: Boolean(cached),
        fixtures: cached?.fixtures || [],
        standings: cached?.standings || [],
        source: cached?.source || 'API-Football',
        retrievedAt: cached?.retrievedAt || null,
        message: 'Live sports data is unavailable. Showing the last successful update when available.'
      };
    }
  })();
  try {
    return await sportsRefreshInProgress;
  } finally {
    sportsRefreshInProgress = null;
  }
}

function getNews(category = '') {
  const normalizedCategory = category.trim();
  const feedItems = db.prepare(`
    SELECT news_items.id, news_items.title, news_items.summary,
      news_items.article_url AS url, news_items.published_at AS publishedAt,
      news_sources.name AS sourceName, news_sources.category, 'source' AS kind
    FROM news_items JOIN news_sources ON news_sources.id = news_items.source_id
    WHERE news_sources.enabled = 1 AND (? = '' OR news_sources.category = ?)
    ORDER BY COALESCE(news_items.published_at, news_items.fetched_at) DESC
    LIMIT 100
  `).all(normalizedCategory, normalizedCategory);
  const editorialItems = db.prepare(`
    SELECT id, title, summary, article_url AS url, created_at AS publishedAt,
      'SEBEI 360 MEDIA' AS sourceName, category, 'editorial' AS kind
    FROM control_room_content
    WHERE (? = '' OR category = ?)
    ORDER BY created_at DESC
    LIMIT 100
  `).all(normalizedCategory, normalizedCategory);
  const items = [...feedItems, ...editorialItems]
    .sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0))
    .slice(0, 40);
  const lastUpdated = db.prepare('SELECT MAX(last_checked_at) AS value FROM news_sources').get().value;
  return { items, lastUpdated };
}

const discoverTopics = {
  world: ['World News'],
  uganda: ['Uganda & Africa'],
  sebei: ['Uganda & Africa', 'World News'],
  bukwo: ['Uganda & Africa', 'World News'],
  africa: ['Uganda & Africa', 'World News'],
  politics: ['World News', 'Uganda & Africa'],
  gospel: ['Gospel & Christian'],
  environment: ['Science & Technology', 'World News'],
  health: ['Science & Technology', 'World News'],
  jobs: ['Business & Economics', 'Education'],
  sports: ['Sports'],
  learning: ['Education'],
  science: ['Science & Technology', 'Research & Discoveries'],
  technology: ['Science & Technology'],
  business: ['Business & Economics'],
  agriculture: [],
  health: [],
  weather: [],
  jobs: [],
  entertainment: ['Entertainment & Media'],
  travel: [],
  community: [],
  knowledge: ['Research & Discoveries'],
  creativity: [],
  shopping: [],
  languages: [],
  mathematics: [],
  history: []
};

function validateDiscoverSearch(query, topic = '') {
  const searchTerm = query.trim();
  if (searchTerm.length < 2 || searchTerm.length > 100) {
    throw Object.assign(new Error('Search must be between 2 and 100 characters.'), { status: 400 });
  }
  if (topic && !Object.prototype.hasOwnProperty.call(discoverTopics, topic)) {
    throw Object.assign(new Error('Choose a supported Discover department.'), { status: 400 });
  }
  return searchTerm;
}

function searchDiscover(query, topic = '') {
  const searchTerm = validateDiscoverSearch(query, topic);

  const matchingCategories = topic ? discoverTopics[topic] : null;
  const articles = matchingCategories && matchingCategories.length === 0 ? [] : db.prepare(`
    SELECT id, title, summary, article_url AS url, published_at AS publishedAt,
      source_name AS sourceName, category, 'news' AS type
    FROM (
      SELECT news_items.id, news_items.title, news_items.summary,
        news_items.article_url, news_items.published_at, news_sources.name AS source_name,
        news_sources.category
      FROM news_items JOIN news_sources ON news_sources.id = news_items.source_id
      WHERE news_sources.enabled = 1
      UNION ALL
      SELECT id, title, summary, article_url, created_at,
        'SEBEI 360 MEDIA', category
      FROM control_room_content
    )
    WHERE instr(lower(title || ' ' || summary), lower(?)) > 0
      AND (? = '' OR category IN (${matchingCategories && matchingCategories.length
        ? matchingCategories.map(() => '?').join(', ')
        : "''"}))
    ORDER BY publishedAt DESC
    LIMIT 12
  `).all(searchTerm, matchingCategories ? 'filtered' : '', ...(matchingCategories || []));

  const posts = db.prepare(`
    SELECT posts.id, posts.body AS summary, posts.created_at AS publishedAt,
      users.display_name AS sourceName, users.username
    FROM posts JOIN users ON users.id = posts.user_id
    WHERE posts.audience = 'public' AND instr(lower(posts.body), lower(?)) > 0
      AND (? = 1 OR users.id NOT LIKE 'seed-%')
    ORDER BY posts.created_at DESC
    LIMIT 8
  `).all(searchTerm, process.env.NODE_ENV === 'test' ? 1 : 0).map(post => ({
    id: post.id,
    title: `Post by ${post.sourceName}`,
    summary: post.summary,
    publishedAt: post.publishedAt,
    sourceName: `@${post.username}`,
    category: 'Social Community',
    type: 'community',
    url: `#connect-${post.id}`
  }));

  const people = topic && topic !== 'community' ? [] : db.prepare(`
    SELECT id, username, display_name AS displayName, avatar_url AS avatarUrl
    FROM users
    WHERE instr(lower(username || ' ' || display_name), lower(?)) > 0
      AND (? = 1 OR id NOT LIKE 'seed-%')
    ORDER BY display_name COLLATE NOCASE
    LIMIT 8
  `).all(searchTerm, process.env.NODE_ENV === 'test' ? 1 : 0).map(person => ({
    id: person.id,
    title: person.displayName,
    summary: `SEBEI 360 member · @${person.username}`,
    sourceName: 'SEBEI 360 Connect',
    category: 'Social Community',
    type: 'member',
    url: '#connect'
  }));

  return {
    query: searchTerm,
    topic,
    results: [...articles, ...posts, ...people]
      .sort((a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0)
        || a.title.localeCompare(b.title))
      .slice(0, 24),
    coverage: ['Approved news feeds', 'SEBEI 360 editorial stories', 'Public community posts', 'Member profiles']
  };
}

function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    const localTestUrl = process.env.NODE_ENV === 'test' &&
      ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
    const securePublicUrl = url.protocol === 'https:' &&
      url.hostname !== 'localhost' && !url.hostname.endsWith('.localhost');
    return (securePublicUrl || localTestUrl) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isSecureAiEndpoint(value) {
  if (!isHttpsUrl(value)) return false;
  const url = new URL(value);
  return !url.search && !url.hash;
}

function cookieValue(req, name) {
  const cookie = (req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(`${name}=`));
  return cookie ? cookie.slice(name.length + 1) : '';
}

function sessionCookie(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' && !allowInsecureLocal ? '; Secure' : '';
  return `s360_session=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

function controlSessionCookie(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' && !allowInsecureLocal ? '; Secure' : '';
  return `s360_control=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/api/control-room; Max-Age=${maxAge}${secure}`;
}

function getControlAdmin(req) {
  const token = cookieValue(req, 's360_control');
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  return db.prepare(`
    SELECT admins.email, admins.display_name AS displayName,
      admins.must_change_password AS mustChangePassword
    FROM control_room_sessions AS sessions
    JOIN control_room_admins AS admins ON admins.email = sessions.admin_email
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(tokenHash, Math.floor(Date.now() / 1000)) || null;
}

function requireControlAdmin(admin, allowPasswordChange = false) {
  if (!admin) throw Object.assign(new Error('Control Room sign-in is required.'), { status: 401 });
  if (admin.mustChangePassword && !allowPasswordChange) {
    throw Object.assign(new Error('Change your temporary password to continue.'), { status: 403 });
  }
  return admin;
}

async function passwordHashRecord(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

async function verifyPassword(password, record) {
  const [salt, storedHash] = record.split(':');
  const expected = Buffer.from(storedHash, 'hex');
  const candidate = await scrypt(password, salt, 64);
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function getUser(req) {
  const token = cookieValue(req, 's360_session');
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const session = db.prepare(`
    SELECT users.id, users.username, users.display_name AS displayName,
      users.avatar_url AS avatarUrl
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).get(tokenHash, Math.floor(Date.now() / 1000));
  return session || null;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 32 * 1024) {
        if (!tooLarge) reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          reject(Object.assign(new Error('Request body must be a JSON object.'), { status: 400 }));
          return;
        }
        resolve(value);
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });
    req.on('error', reject);
    let tooLarge = false;
  });
}

function writeAuthorizedMusicUpload(req, destination, maximumBytes) {
  const declaredBytes = Number(req.headers['content-length'] || 0);
  if (declaredBytes > maximumBytes) {
    req.resume();
    throw Object.assign(new Error('Audio uploads must be 250 MB or smaller.'), { status: 413 });
  }
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(destination, { flags: 'wx', mode: 0o600 });
    let sizeBytes = 0;
    let tooLarge = false;
    let writeError = null;
    output.on('error', error => { writeError = error; });
    req.on('data', chunk => {
      sizeBytes += chunk.length;
      if (tooLarge || writeError) return;
      if (sizeBytes > maximumBytes) {
        tooLarge = true;
        output.destroy();
        return;
      }
      if (!output.write(chunk)) {
        req.pause();
        output.once('drain', () => req.resume());
      }
    });
    req.on('error', reject);
    req.on('end', () => {
      if (tooLarge) {
        reject(Object.assign(new Error('Audio uploads must be 250 MB or smaller.'), { status: 413 }));
        return;
      }
      if (writeError) {
        reject(writeError);
        return;
      }
      output.once('error', reject);
      output.end(() => resolve(sizeBytes));
    });
  });
}

function authRateLimited(req) {
  const key = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = (authAttempts.get(key) || []).filter(time => now - time < 60_000);
  if (attempts.length >= 10) return true;
  attempts.push(now);
  authAttempts.set(key, attempts);
  return false;
}

function actionRateLimited(req, user, action, limit = 30) {
  const identity = user?.id || req.socket.remoteAddress || 'unknown';
  const key = `${action}:${identity}`;
  const now = Date.now();
  const attempts = (actionAttempts.get(key) || []).filter(time => now - time < 60_000);
  if (attempts.length >= limit) return true;
  attempts.push(now);
  actionAttempts.set(key, attempts);
  return false;
}

function requireUser(user) {
  if (!user) throw Object.assign(new Error('Sign in to do that.'), { status: 401 });
  return user;
}

function normalizePhoneNumber(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const compact = raw.replace(/[()\s.-]/g, '');
  let normalized;
  if (/^\+2560\d{9}$/.test(compact)) normalized = `+256${compact.slice(5)}`;
  else if (/^\+[1-9]\d{7,14}$/.test(compact)) normalized = compact;
  else if (/^00[1-9]\d{7,14}$/.test(compact)) normalized = `+${compact.slice(2)}`;
  else if (/^0\d{8,10}$/.test(compact)) normalized = `+256${compact.slice(1)}`;
  else if (/^\d{9}$/.test(compact)) normalized = `+256${compact}`;
  else if (/^256\d{9}$/.test(compact)) normalized = `+${compact}`;
  else throw Object.assign(new Error('Enter a valid phone number in international format or a Uganda number.'), { status: 400 });
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw Object.assign(new Error('Enter a valid phone number in international format or a Uganda number.'), { status: 400 });
  }
  return normalized;
}

function conversationIdFor(userA, userB) {
  return [userA, userB].sort().join(':');
}

function emitToUser(userId, event, payload) {
  io?.to(`user:${userId}`).emit(event, payload);
}

function setMessageStatus(messageId, status) {
  // Receipt transitions are monotonic: a later delivery event never downgrades "seen".
  db.prepare(`
    UPDATE direct_messages
    SET status = ?,
        delivered_at = CASE WHEN ? IN ('delivered', 'seen') THEN COALESCE(delivered_at, datetime('now')) ELSE delivered_at END,
        seen_at = CASE WHEN ? = 'seen' THEN COALESCE(seen_at, datetime('now')) ELSE seen_at END,
        read_at = CASE WHEN ? = 'seen' THEN COALESCE(read_at, datetime('now')) ELSE read_at END
    WHERE message_id = ? AND status != 'seen'
  `).run(status, status, status, status, messageId);
  const message = db.prepare(`
    SELECT message_id AS messageId, conversation_id AS conversationId, sender_id AS senderId,
      recipient_id AS recipientId, status, delivered_at AS deliveredAt, seen_at AS seenAt
    FROM direct_messages WHERE message_id = ?
  `).get(messageId);
  if (message) {
    emitToUser(message.senderId, 'message:status', message);
    emitToUser(message.recipientId, 'message:status', message);
  }
  return message;
}

function markRecipientMessagesDelivered(userId) {
  const pending = db.prepare(`
    SELECT message_id AS messageId FROM direct_messages
    WHERE recipient_id = ? AND status = 'sent'
  `).all(userId);
  for (const message of pending) setMessageStatus(message.messageId, 'delivered');
}

function markConversationSeen(userId, peerId) {
  const unread = db.prepare(`
    SELECT message_id AS messageId FROM direct_messages
    WHERE sender_id = ? AND recipient_id = ? AND status != 'seen'
  `).all(peerId, userId);
  for (const message of unread) setMessageStatus(message.messageId, 'seen');
}

function validateOrigin(req) {
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host === req.headers.host) return;
    } catch {}
    throw Object.assign(new Error('Request origin is not allowed.'), { status: 403 });
  }
}

async function handleApi(req, res, url) {
  const user = getUser(req);
  const controlAdmin = getControlAdmin(req);

  if (req.method === 'POST' && url.pathname === '/api/webhooks') {
    let rawBody;
    try {
      rawBody = await readRawBody(req, 1024 * 1024);
    } catch (error) {
      if (error.status) return json(res, error.status, { error: error.message });
      throw error;
    }
    if (!verifyShopifyWebhook(rawBody, String(req.headers['x-shopify-hmac-sha256'] || ''))) {
      return json(res, 401, { error: 'Invalid Shopify webhook HMAC.' });
    }
    const topic = String(req.headers['x-shopify-topic'] || '').toLowerCase();
    const shop = shopifyShop(req.headers['x-shopify-shop-domain']);
    if (topic === 'app/uninstalled' && shop) {
      db.prepare('DELETE FROM shopify_shops WHERE shop = ?').run(shop);
    } else if (topic === 'shop/redact' && shop) {
      db.prepare('DELETE FROM shopify_shops WHERE shop = ?').run(shop);
    }
    if (!['customers/data_request', 'customers/redact', 'shop/redact', 'app/uninstalled'].includes(topic)) {
      return json(res, 200, { ok: true });
    }
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return json(res, 200, {
      ok: true,
      service: 'sebei-360-media',
      database: fs.existsSync(databasePath) ? 'ready' : 'initializing',
      timestamp: new Date().toISOString()
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/downloads') {
    const downloads = downloadableApps
      .filter(app => fs.existsSync(app.filePath) && fs.statSync(app.filePath).isFile())
      .map(app => ({
        platform: app.platform,
        name: app.name,
        fileName: app.fileName,
        url: `/downloads/${encodeURIComponent(app.fileName)}`,
        sizeBytes: fs.statSync(app.filePath).size
      }));
    return json(res, 200, { downloads });
  }

  const articleRoute = url.pathname.match(/^\/api\/news\/([0-9a-f-]+)$/i);
  if (articleRoute && req.method === 'GET') {
    const sourceItem = db.prepare(`
      SELECT news_items.id, news_items.title, news_items.summary,
        news_items.article_url AS url, news_items.published_at AS publishedAt,
        news_sources.name AS sourceName, news_sources.category,
        'source' AS kind
      FROM news_items JOIN news_sources ON news_sources.id = news_items.source_id
      WHERE news_items.id = ? AND news_sources.enabled = 1
    `).get(articleRoute[1]);
    const editorialItem = db.prepare(`
      SELECT id, title, summary, article_url AS url, created_at AS publishedAt,
        'SEBEI 360 MEDIA' AS sourceName, category, 'editorial' AS kind
      FROM control_room_content WHERE id = ?
    `).get(articleRoute[1]);
    const article = sourceItem || editorialItem;
    if (!article) return json(res, 404, { error: 'Story not found.' });
    const related = db.prepare(`
      SELECT news_items.id, news_items.title, news_items.summary,
        news_items.article_url AS url, news_items.published_at AS publishedAt,
        news_sources.name AS sourceName, news_sources.category
      FROM news_items JOIN news_sources ON news_sources.id = news_items.source_id
      WHERE news_sources.enabled = 1 AND news_sources.category = ? AND news_items.id != ?
      ORDER BY COALESCE(news_items.published_at, news_items.fetched_at) DESC LIMIT 6
    `).all(article.category, articleRoute[1]);
    return json(res, 200, { article, related });
  }

  if (req.method === 'GET' && url.pathname === '/api/news') {
    if (newsRefreshInProgress) await newsRefreshInProgress;
    return json(res, 200, getNews(url.searchParams.get('category') || ''));
  }

  if (req.method === 'GET' && url.pathname === '/api/sports/fixtures') {
    if (!sportsApiKey) return json(res, 503, { error: 'SPORTS_API_KEY is not configured.' });
    const date = url.searchParams.get('date') || getKampalaDate();
    const dateValue = new Date(`${date}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(dateValue.getTime()) ||
      dateValue.toISOString().slice(0, 10) !== date) {
      return json(res, 400, { error: 'Date must be a valid YYYY-MM-DD date.' });
    }
    const league = url.searchParams.get('league') || '';
    const team = url.searchParams.get('team') || '';
    if ((league && !/^\d{1,10}$/.test(league)) || (team && !/^\d{1,10}$/.test(team))) {
      return json(res, 400, { error: 'League and team filters must be numeric provider IDs.' });
    }
    try {
      return json(res, 200, await getSportsFixtures({ date, league, team }));
    } catch (error) {
      console.error('Sports fixture query failed:', error.message);
      return json(res, 502, { error: 'Unable to retrieve fixtures from the sports provider.' });
    }
  }

  const sportsMatchRoute = url.pathname.match(/^\/api\/sports\/matches\/(\d+)$/);
  if (req.method === 'GET' && sportsMatchRoute) {
    if (!sportsApiKey) return json(res, 503, { error: 'SPORTS_API_KEY is not configured.' });
    const fixtureId = Number(sportsMatchRoute[1]);
    if (!Number.isSafeInteger(fixtureId) || fixtureId <= 0) {
      return json(res, 400, { error: 'Match ID must be a positive numeric provider ID.' });
    }
    try {
      const result = await getSportsMatchDetails(fixtureId);
      if (!result) return json(res, 404, { error: 'The provider has no verified fixture with that ID.' });
      return json(res, 200, result);
    } catch (error) {
      console.error('Sports match detail query failed:', error.message);
      return json(res, 502, { error: 'Unable to retrieve verified match details from the sports provider.' });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/sports/ai') {
    requireUser(user);
    if (!geminiBackend.configured) {
      return json(res, 503, { error: 'SEBEI SPORTS AI requires server-side GEMINI_API_KEY configuration.' });
    }
    const input = await readJson(req);
    const question = String(input.question || '').trim().slice(0, 1200);
    if (!question) return json(res, 400, { error: 'Ask a sports question to continue.' });
    const matchId = input.matchId ? String(input.matchId) : '';
    if (matchId && !/^\d{1,15}$/.test(matchId)) {
      return json(res, 400, { error: 'Match ID must be a numeric provider ID.' });
    }
    const now = Date.now();
    const recentRequests = (aiRequestsByUser.get(user.id) || [])
      .filter(timestamp => timestamp > now - aiRateWindowMilliseconds);
    if (recentRequests.length >= aiRequestLimit) {
      return json(res, 429, { error: 'AI request limit reached. Wait a minute before trying again.' });
    }
    recentRequests.push(now);
    aiRequestsByUser.set(user.id, recentRequests);

    let verifiedData;
    if (matchId) {
      const cached = automationCache(`sports:match:${Number(matchId)}`);
      if (cached && Date.parse(cached.expiresAt) > Date.now()) {
        verifiedData = cached;
      } else if (sportsApiKey) {
        let fixture;
        try {
          fixture = await getSportsMatchDetails(Number(matchId));
        } catch (error) {
          console.error('Sports AI match data retrieval failed:', error.message);
          return json(res, 502, { error: 'Unable to retrieve verified match data for analysis.' });
        }
        if (!fixture) return json(res, 404, { error: 'The provider has no verified fixture with that ID.' });
        verifiedData = fixture;
      } else {
        return json(res, 503, { error: 'Sports data is not configured.' });
      }
    } else {
      let cached = automationCache('sports:fixtures');
      if ((!cached || Date.now() - Date.parse(cached.retrievedAt) > 120000) && sportsApiKey) {
        cached = await refreshSports();
      }
      if (!cached?.fixtures || !cached.retrievedAt) {
        return json(res, 503, { error: 'No verified sports data is currently available.' });
      }
      verifiedData = {
        fixtures: cached.fixtures,
        standings: cached.standings,
        source: cached.source,
        retrievedAt: cached.retrievedAt,
        delayed: Boolean(cached.delayed) || Date.parse(cached.expiresAt) <= Date.now()
      };
    }

    const messages = [
      {
        role: 'system',
        content: 'You are SEBEI 360 SPORTS AI. Use the attached provider data as the only source for match scores, schedules, standings, team and player statistics. Do not invent missing facts. Distinguish current information, historical results, and predictions. Label every prediction as an uncertain AI estimate, never as a result or guarantee. If the user asks for current facts that are absent, state that the available verified data is incomplete. You may use Google Search for current news or competition context; cite only sources provided by Google Search grounding.'
      },
      {
        role: 'user',
        content: `Question: ${question}\n\nVerified sports data from ${verifiedData.source || 'API-Football'}, retrieved ${verifiedData.retrievedAt || 'at an unknown time'}, delayed=${Boolean(verifiedData.delayed)}:\n${JSON.stringify(verifiedData).slice(0, 30000)}`
      }
    ];
    try {
      const result = await geminiBackend.generateGroundedReply(messages, 900);
      return json(res, 200, {
        ...result,
        dataSource: verifiedData.source || 'API-Football',
        dataRetrievedAt: verifiedData.retrievedAt || null,
        delayed: Boolean(verifiedData.delayed)
      });
    } catch (error) {
      console.error('Sports AI request failed:', error.name || 'Unknown error');
      return json(res, error.name === 'APIConnectionTimeoutError' ? 504 : 502, {
        error: error.name === 'APIConnectionTimeoutError'
          ? 'SEBEI SPORTS AI timed out.'
          : 'Unable to get an analysis from Gemini.'
      });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/sports') {
    const refresh = url.searchParams.get('refresh') === '1';
    const data = refresh || !automationCache('sports:fixtures')
      ? await refreshSports()
      : {
        configured: Boolean(sportsApiKey),
        live: false,
        delayed: Date.parse(automationCache('sports:fixtures').expiresAt) <= Date.now(),
        ...automationCache('sports:fixtures')
      };
    return json(res, 200, data);
  }

  if (req.method === 'GET' && url.pathname === '/api/gospel') {
    const result = getNews('Gospel & Christian');
    return json(res, 200, {
      ...result,
      sourceStatus: 'Attribution links point to the original publishers.',
      live: Boolean(result.items.length)
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/offline/resources') {
    return json(res, 200, {
      resources: [
        {
          id: 'kjv',
          name: 'King James Version Bible',
          language: 'English',
          type: 'Bible',
          license: 'Public domain text',
          source: 'bible-kjv package',
          version: '1.1.3',
          sizeBytes: fs.statSync(path.join(root, 'resources', 'bible-kjv.json')).size,
          downloadUrl: '/api/offline/resources/bible-kjv',
          format: 'json'
        },
        ...publicDomainBibleTranslations.map(translation => ({
          id: translation.id,
          name: translation.name,
          language: 'English',
          type: 'Bible',
          license: 'Public domain',
          source: 'seven1m/open-bibles',
          version: '3c3298f',
          sizeBytes: 0,
          downloadUrl: `https://raw.githubusercontent.com/seven1m/open-bibles/3c3298f0e12b14f279c3080851e07745d8403d0a/${translation.fileName}`,
          format: translation.format
        })),
        {
          id: 'wordnet-en',
          name: 'English WordNet Dictionary',
          language: 'English',
          type: 'Dictionary',
          license: 'Princeton WordNet 3.1 license',
          source: 'WordNet 3.1 via wordnet-db',
          version: '3.1',
          sizeBytes: fs.statSync(path.join(root, 'resources', 'dictionary-en.json')).size,
          downloadUrl: '/api/offline/resources/dictionary-en',
          format: 'json'
        }
      ]
    });
  }

  const offlineResourceRoute = url.pathname.match(/^\/api\/offline\/resources\/(bible-kjv|dictionary-en)$/);
  if (req.method === 'GET' && offlineResourceRoute) {
    const resource = offlineResourceRoute[1];
    const filePath = path.join(root, 'resources', `${resource}.json`);
    if (!fs.existsSync(filePath)) return json(res, 404, { error: 'Offline resource not found.' });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': fs.statSync(filePath).size,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/offline/sync') {
    requireUser(user);
    const records = db.prepare(`
      SELECT id, record_type AS recordType, payload, updated_at AS updatedAt
      FROM offline_sync_records WHERE owner_id = ? ORDER BY updated_at DESC
    `).all(user.id).map(record => ({ ...record, payload: JSON.parse(record.payload) }));
    return json(res, 200, { records });
  }

  if (req.method === 'POST' && url.pathname === '/api/offline/sync') {
    requireUser(user);
    const input = await readJson(req);
    if (!Array.isArray(input.records) || input.records.length > 100) {
      return json(res, 400, { error: 'Send between 1 and 100 offline records.' });
    }
    const upsert = db.prepare(`
      INSERT INTO offline_sync_records (id, owner_id, record_type, payload, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(owner_id, id) DO UPDATE SET record_type = excluded.record_type,
        payload = excluded.payload, updated_at = excluded.updated_at
      WHERE excluded.updated_at >= offline_sync_records.updated_at
    `);
    let saved = 0;
    for (const record of input.records) {
      const id = String(record.id || '').trim();
      const recordType = String(record.recordType || '').trim();
      const updatedAt = String(record.updatedAt || '').trim();
      if (!id || id.length > 160 || !['bookmark', 'note', 'preference', 'dictionary-favorite'].includes(recordType) ||
        !/^\d{4}-\d{2}-\d{2}T/.test(updatedAt)) {
        return json(res, 400, { error: 'An offline record has an invalid id, type or update timestamp.' });
      }
      if (record.deleted) {
        const deleted = db.prepare(`
          DELETE FROM offline_sync_records
          WHERE owner_id = ? AND id = ? AND updated_at <= ?
        `).run(user.id, id, updatedAt);
        saved += Number(deleted.changes);
        continue;
      }
      const payload = JSON.stringify(record.payload || {});
      if (payload.length > 100_000) return json(res, 413, { error: 'An offline record is too large.' });
      saved += Number(upsert.run(id, user.id, recordType, payload, updatedAt).changes);
    }
    return json(res, 200, { saved, synchronizedAt: new Date().toISOString() });
  }

  if (req.method === 'GET' && url.pathname === '/api/automation/status') {
    const jobs = db.prepare(`
      SELECT id, label, enabled, interval_seconds AS intervalSeconds,
        last_started_at AS lastStartedAt, last_completed_at AS lastCompletedAt,
        last_error AS lastError, next_run_at AS nextRunAt
      FROM automation_jobs ORDER BY label
    `).all();
    const events = db.prepare(`
      SELECT job_id AS jobId, status, message, created_at AS createdAt
      FROM automation_events ORDER BY created_at DESC LIMIT 100
    `).all();
    return json(res, 200, { jobs, events, serverTime: new Date().toISOString() });
  }

  if (req.method === 'GET' && url.pathname === '/api/discover') {
    const query = url.searchParams.get('q') || '';
    const topic = url.searchParams.get('topic') || '';
    validateDiscoverSearch(query, topic);
    const liveSearch = await refreshDiscoverNewsFeeds();
    const search = searchDiscover(query, topic);
    return json(res, 200, {
      ...search,
      liveSearch: {
        provider: 'Administrator-approved RSS feeds',
        checked: liveSearch.checked,
        failedSources: liveSearch.failedSources,
        refreshedAt: liveSearch.refreshedAt,
        refreshState: liveSearch.refreshState
      }
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/control-room/me') {
    return json(res, 200, {
      configured: Boolean(db.prepare('SELECT 1 FROM control_room_admins LIMIT 1').get()),
      admin: controlAdmin,
      mustChangePassword: Boolean(controlAdmin && controlAdmin.mustChangePassword)
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/login') {
    if (authRateLimited(req)) return json(res, 429, { error: 'Too many sign-in attempts. Try again in a minute.' });
    const input = await readJson(req);
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    const account = db.prepare(`
      SELECT email, display_name AS displayName, password_hash AS passwordHash,
        must_change_password AS mustChangePassword
      FROM control_room_admins WHERE email = ?
    `).get(email);
    if (!account || !(await verifyPassword(password, account.passwordHash))) {
      return json(res, 401, { error: 'Control Room email or password is incorrect.' });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = Math.floor(Date.now() / 1000) + controlSessionLifetime;
    db.prepare(`
      INSERT INTO control_room_sessions (token_hash, admin_email, expires_at) VALUES (?, ?, ?)
    `).run(tokenHash, account.email, expiresAt);
    db.prepare('DELETE FROM control_room_sessions WHERE expires_at <= ?').run(Math.floor(Date.now() / 1000));
    return json(res, 200, {
      admin: { email: account.email, displayName: account.displayName },
      mustChangePassword: Boolean(account.mustChangePassword)
    }, { 'Set-Cookie': controlSessionCookie(token, controlSessionLifetime) });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/logout') {
    const token = cookieValue(req, 's360_control');
    if (token) {
      db.prepare('DELETE FROM control_room_sessions WHERE token_hash = ?')
        .run(crypto.createHash('sha256').update(token).digest('hex'));
    }
    return json(res, 200, { ok: true }, { 'Set-Cookie': controlSessionCookie('', 0) });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/password') {
    requireControlAdmin(controlAdmin, true);
    const input = await readJson(req);
    const currentPassword = String(input.currentPassword || '');
    const newPassword = String(input.newPassword || '');
    const record = db.prepare('SELECT password_hash FROM control_room_admins WHERE email = ?')
      .get(controlAdmin.email);
    if (!(await verifyPassword(currentPassword, record.password_hash))) {
      return json(res, 400, { error: 'Current password is incorrect.' });
    }
    if (newPassword.length < controlPasswordMinLength || newPassword.length > 128) {
      return json(res, 400, { error: `New password must be ${controlPasswordMinLength}–128 characters.` });
    }
    if (await verifyPassword(newPassword, record.password_hash)) {
      return json(res, 400, { error: 'Choose a password different from the temporary password.' });
    }
    db.prepare(`
      UPDATE control_room_admins SET password_hash = ?, must_change_password = 0 WHERE email = ?
    `).run(await passwordHashRecord(newPassword), controlAdmin.email);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/advertisements') {
    const position = url.searchParams.get('position') || 'top';
    const now = new Date().toISOString();
    const ads = db.prepare(`
      SELECT id, name, headline, image_url AS imageUrl, target_url AS targetUrl,
        position, category, sponsor_name AS sponsorName, priority
      FROM advertisements
      WHERE enabled = 1 AND position = ?
        AND (starts_at IS NULL OR starts_at <= ?)
        AND (ends_at IS NULL OR ends_at >= ?)
      ORDER BY priority ASC, created_at DESC LIMIT 10
    `).all(position, now, now);
    for (const ad of ads) {
      db.prepare('UPDATE advertisements SET impressions = impressions + 1 WHERE id = ?').run(ad.id);
    }
    return json(res, 200, { advertisements: ads });
  }

  const adClickRoute = url.pathname.match(/^\/api\/advertisements\/([0-9a-f-]+)\/click$/i);
  if (adClickRoute && req.method === 'POST') {
    db.prepare('UPDATE advertisements SET clicks = clicks + 1 WHERE id = ?').run(adClickRoute[1]);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/control-room/advertisements') {
    requireControlAdmin(controlAdmin);
    const advertisements = db.prepare(`
      SELECT id, name, headline, image_url AS imageUrl, target_url AS targetUrl,
        position, category, sponsor_name AS sponsorName, enabled, priority,
        starts_at AS startsAt, ends_at AS endsAt, impressions, clicks
      FROM advertisements ORDER BY priority ASC, created_at DESC
    `).all();
    return json(res, 200, { advertisements });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/advertisements') {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const name = String(input.name || '').trim();
    const headline = String(input.headline || '').trim();
    const imageUrl = String(input.imageUrl || '').trim();
    const targetUrl = String(input.targetUrl || '').trim();
    if (name.length < 2) return json(res, 400, { error: 'Advertiser name is required.' });
    if (imageUrl && !isHttpsUrl(imageUrl)) return json(res, 400, { error: 'Advertisement image must use HTTPS.' });
    if (targetUrl && !isHttpsUrl(targetUrl)) return json(res, 400, { error: 'Advertisement destination must use HTTPS.' });
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO advertisements
        (id, name, headline, image_url, target_url, position, category, sponsor_name, enabled, priority, starts_at, ends_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, name, headline, imageUrl, targetUrl,
      String(input.position || 'top'), String(input.category || ''),
      String(input.sponsorName || name), input.enabled === false ? 0 : 1,
      Number.isFinite(Number(input.priority)) ? Number(input.priority) : 100,
      String(input.startsAt || '').trim() || null, String(input.endsAt || '').trim() || null);
    return json(res, 201, { id });
  }

  const advertisementRoute = url.pathname.match(/^\/api\/control-room\/advertisements\/([0-9a-f-]+)$/i);
  if (advertisementRoute && req.method === 'PATCH') {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const current = db.prepare('SELECT id FROM advertisements WHERE id = ?').get(advertisementRoute[1]);
    if (!current) return json(res, 404, { error: 'Advertisement not found.' });
    db.prepare(`
      UPDATE advertisements SET enabled = ?, priority = ?, starts_at = ?, ends_at = ? WHERE id = ?
    `).run(input.enabled === false ? 0 : 1,
      Number.isFinite(Number(input.priority)) ? Number(input.priority) : 100,
      String(input.startsAt || '').trim() || null,
      String(input.endsAt || '').trim() || null, advertisementRoute[1]);
    return json(res, 200, { ok: true });
  }
  if (advertisementRoute && req.method === 'DELETE') {
    requireControlAdmin(controlAdmin);
    const result = db.prepare('DELETE FROM advertisements WHERE id = ?').run(advertisementRoute[1]);
    if (!result.changes) return json(res, 404, { error: 'Advertisement not found.' });
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/featured-slides') {
    const now = new Date().toISOString();
    const slides = db.prepare(`
      SELECT id, headline, summary, category, image_url AS imageUrl, target_url AS targetUrl,
        sponsored, sponsor_name AS sponsorName, priority, starts_at AS startsAt, ends_at AS endsAt
      FROM featured_slides
      WHERE enabled = 1
        AND (starts_at IS NULL OR starts_at <= ?)
        AND (ends_at IS NULL OR ends_at >= ?)
      ORDER BY priority ASC, created_at DESC
    `).all(now, now);
    return json(res, 200, { slides });
  }

  if (req.method === 'GET' && url.pathname === '/api/control-room/slides') {
    requireControlAdmin(controlAdmin);
    const slides = db.prepare(`
      SELECT id, headline, summary, category, image_url AS imageUrl, target_url AS targetUrl,
        sponsored, sponsor_name AS sponsorName, enabled, priority, starts_at AS startsAt,
        ends_at AS endsAt, created_at AS createdAt
      FROM featured_slides ORDER BY priority ASC, created_at DESC
    `).all();
    return json(res, 200, { slides });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/slides') {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const headline = String(input.headline || '').trim();
    const summary = String(input.summary || '').trim();
    const category = String(input.category || '').trim();
    const imageUrl = String(input.imageUrl || '').trim();
    const targetUrl = String(input.targetUrl || '').trim();
    if (headline.length < 3 || headline.length > 180) return json(res, 400, { error: 'Headline must be 3–180 characters.' });
    if (!category) return json(res, 400, { error: 'A category is required.' });
    if (imageUrl && !isHttpsUrl(imageUrl)) return json(res, 400, { error: 'Slide image must use HTTPS.' });
    if (targetUrl && !isHttpsUrl(targetUrl)) return json(res, 400, { error: 'Slide link must use HTTPS.' });
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO featured_slides
        (id, headline, summary, category, image_url, target_url, sponsored, sponsor_name, enabled, priority, starts_at, ends_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, headline, summary, category, imageUrl, targetUrl,
      input.sponsored ? 1 : 0, String(input.sponsorName || '').trim(),
      input.enabled === false ? 0 : 1, Number.isFinite(Number(input.priority)) ? Number(input.priority) : 100,
      String(input.startsAt || '').trim() || null, String(input.endsAt || '').trim() || null);
    return json(res, 201, { id });
  }

  const slideRoute = url.pathname.match(/^\/api\/control-room\/slides\/([0-9a-f-]+)$/i);
  if (slideRoute && req.method === 'PATCH') {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const current = db.prepare('SELECT id FROM featured_slides WHERE id = ?').get(slideRoute[1]);
    if (!current) return json(res, 404, { error: 'Featured slide not found.' });
    db.prepare(`
      UPDATE featured_slides SET enabled = ?, priority = ?, starts_at = ?, ends_at = ? WHERE id = ?
    `).run(input.enabled === false ? 0 : 1,
      Number.isFinite(Number(input.priority)) ? Number(input.priority) : 100,
      String(input.startsAt || '').trim() || null,
      String(input.endsAt || '').trim() || null, slideRoute[1]);
    return json(res, 200, { ok: true });
  }
  if (slideRoute && req.method === 'DELETE') {
    requireControlAdmin(controlAdmin);
    const result = db.prepare('DELETE FROM featured_slides WHERE id = ?').run(slideRoute[1]);
    if (!result.changes) return json(res, 404, { error: 'Featured slide not found.' });
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/control-room/sources') {
    requireControlAdmin(controlAdmin);
    const sources = db.prepare(`
      SELECT id, name, category, site_url AS siteUrl, feed_url AS feedUrl,
        enabled, last_checked_at AS lastCheckedAt, last_error AS lastError
      FROM news_sources ORDER BY category, name
    `).all();
    return json(res, 200, { sources });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/sources') {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const name = String(input.name || '').trim();
    const category = String(input.category || '').trim();
    const siteUrl = String(input.siteUrl || '').trim();
    const feedUrl = String(input.feedUrl || '').trim();
    if (name.length < 2 || name.length > 100) return json(res, 400, { error: 'Source name must be 2–100 characters.' });
    if (!newsCategories.includes(category)) return json(res, 400, { error: 'Choose a supported source category.' });
    if (!isHttpsUrl(siteUrl) || (feedUrl && !isHttpsUrl(feedUrl))) {
      return json(res, 400, { error: 'Website and RSS feed URLs must be valid HTTPS links.' });
    }
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO news_sources (id, name, category, site_url, feed_url, enabled)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, name, category, siteUrl, feedUrl || null, feedUrl ? 1 : 0);
    return json(res, 201, { id });
  }

  const sourceRoute = url.pathname.match(/^\/api\/control-room\/sources\/([a-z0-9-]+)$/i);
  if (req.method === 'PATCH' && sourceRoute) {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const current = db.prepare('SELECT id FROM news_sources WHERE id = ?').get(sourceRoute[1]);
    if (!current) return json(res, 404, { error: 'News source not found.' });
    const feedUrl = String(input.feedUrl || '').trim();
    const enabled = Boolean(input.enabled);
    if (feedUrl && !isHttpsUrl(feedUrl)) return json(res, 400, { error: 'RSS feed URL must be a valid HTTPS link.' });
    if (enabled && !feedUrl) return json(res, 400, { error: 'Add an RSS feed URL before enabling this source.' });
    db.prepare(`
      UPDATE news_sources SET feed_url = ?, enabled = ?, last_error = NULL WHERE id = ?
    `).run(feedUrl || null, enabled ? 1 : 0, current.id);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/refresh') {
    requireControlAdmin(controlAdmin);
    return json(res, 200, await refreshNewsFeeds());
  }

  const automationJobRoute = url.pathname.match(/^\/api\/control-room\/automation\/([a-z-]+)$/i);
  if (req.method === 'GET' && url.pathname === '/api/control-room/automation') {
    requireControlAdmin(controlAdmin);
    const sportsCache = automationCache('sports:fixtures');
    const jobs = db.prepare(`
      SELECT id, label, enabled, interval_seconds AS intervalSeconds,
        last_started_at AS lastStartedAt, last_completed_at AS lastCompletedAt,
        last_error AS lastError, next_run_at AS nextRunAt
      FROM automation_jobs ORDER BY label
    `).all();
    const events = db.prepare(`
      SELECT job_id AS jobId, status, message, created_at AS createdAt
      FROM automation_events ORDER BY created_at DESC LIMIT 100
    `).all();
    return json(res, 200, {
      jobs,
      events,
      sportsProvider: {
        provider: sportsApiKey ? 'API-Football' : 'Not configured',
        configured: Boolean(sportsApiKey),
        competitionConfigured: getSportsCompetitions(true).length > 0,
        minimumRefreshSeconds: sportsMinimumRefreshMilliseconds / 1000,
        competitions: getSportsCompetitions(),
        lastSuccessfulUpdate: sportsCache?.retrievedAt || null,
        delayed: Boolean(sportsCache && Date.parse(sportsCache.expiresAt) <= Date.now()),
        usage: { ...sportsProviderUsage }
      }
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/sports/competitions') {
    requireControlAdmin(controlAdmin);
    if (!sportsApiKey) return json(res, 503, { error: 'Configure SPORTS_API_KEY in the server environment before adding competitions.' });
    const input = await readJson(req);
    const leagueId = String(input.leagueId || '').trim();
    const season = String(input.season || '').trim();
    if (!/^\d{1,10}$/.test(leagueId)) return json(res, 400, { error: 'Enter the numeric API-Football league ID.' });
    if (!/^(19|20)\d{2}$/.test(season)) return json(res, 400, { error: 'Season must be a four-digit year.' });
    if (db.prepare('SELECT league_id FROM sports_competitions WHERE league_id = ?').get(leagueId)) {
      return json(res, 409, { error: 'That competition is already configured.' });
    }
    if (getSportsCompetitions(true).length >= 10) {
      return json(res, 400, { error: 'A maximum of 10 active competitions can be refreshed.' });
    }
    try {
      const results = await requestSportsApi('/leagues', { id: leagueId, season });
      const verified = results.find(item => String(item.league?.id) === leagueId && item.league?.name);
      if (!verified) return json(res, 404, { error: 'The provider could not verify that league and season.' });
      const label = `${String(verified.league.name).slice(0, 100)}${verified.country?.name ? ` · ${String(verified.country.name).slice(0, 80)}` : ''}`;
      db.prepare(`
        INSERT INTO sports_competitions (league_id, label, season)
        VALUES (?, ?, ?)
      `).run(leagueId, label, season);
      return json(res, 201, { competition: getSportsCompetitions().find(item => item.leagueId === leagueId) });
    } catch (error) {
      console.error('Sports competition verification failed:', error.message);
      return json(res, 502, { error: 'Unable to verify this competition with API-Football.' });
    }
  }

  const sportsCompetitionRoute = url.pathname.match(/^\/api\/control-room\/sports\/competitions\/(\d{1,10})$/);
  if (req.method === 'PATCH' && sportsCompetitionRoute) {
    requireControlAdmin(controlAdmin);
    const current = db.prepare('SELECT league_id FROM sports_competitions WHERE league_id = ?')
      .get(sportsCompetitionRoute[1]);
    if (!current) return json(res, 404, { error: 'Sports competition not found.' });
    const input = await readJson(req);
    const enabled = Boolean(input.enabled);
    const season = String(input.season || '').trim();
    if (!/^(19|20)\d{2}$/.test(season)) return json(res, 400, { error: 'Season must be a four-digit year.' });
    if (enabled && getSportsCompetitions(true).length >= 10 &&
      !getSportsCompetitions(true).some(item => item.leagueId === current.league_id)) {
      return json(res, 400, { error: 'A maximum of 10 competitions can be active.' });
    }
    db.prepare(`
      UPDATE sports_competitions SET enabled = ?, season = ?, updated_at = datetime('now')
      WHERE league_id = ?
    `).run(enabled ? 1 : 0, season, current.league_id);
    return json(res, 200, { competition: getSportsCompetitions().find(item => item.leagueId === current.league_id) });
  }

  if (req.method === 'DELETE' && sportsCompetitionRoute) {
    requireControlAdmin(controlAdmin);
    const result = db.prepare('DELETE FROM sports_competitions WHERE league_id = ?')
      .run(sportsCompetitionRoute[1]);
    if (!result.changes) return json(res, 404, { error: 'Sports competition not found.' });
    return json(res, 200, { ok: true });
  }

  if (req.method === 'PATCH' && automationJobRoute) {
    requireControlAdmin(controlAdmin);
    const job = db.prepare('SELECT id FROM automation_jobs WHERE id = ?').get(automationJobRoute[1]);
    if (!job) return json(res, 404, { error: 'Automation job not found.' });
    const input = await readJson(req);
    const enabled = Boolean(input.enabled);
    const intervalSeconds = Number(input.intervalSeconds);
    if (!Number.isInteger(intervalSeconds) || intervalSeconds < 60 || intervalSeconds > 86400) {
      return json(res, 400, { error: 'Interval must be between 60 seconds and 24 hours.' });
    }
    db.prepare(`
      UPDATE automation_jobs SET enabled = ?, interval_seconds = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(enabled ? 1 : 0, intervalSeconds, job.id);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && automationJobRoute) {
    requireControlAdmin(controlAdmin);
    if (automationJobRoute[1] !== 'sports') return json(res, 400, { error: 'This automation job cannot be run manually yet.' });
    return json(res, 200, await refreshSports());
  }

  if (req.method === 'GET' && url.pathname === '/api/control-room/content') {
    requireControlAdmin(controlAdmin);
    return json(res, 200, {
      items: db.prepare(`
        SELECT id, title, category, summary, article_url AS url, created_at AS createdAt
        FROM control_room_content ORDER BY created_at DESC LIMIT 100
      `).all()
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/content') {
    requireControlAdmin(controlAdmin);
    const input = await readJson(req);
    const title = String(input.title || '').trim();
    const summary = String(input.summary || '').trim();
    const category = String(input.category || '').trim();
    const articleUrl = String(input.url || '').trim();
    if (title.length < 3 || title.length > 180) return json(res, 400, { error: 'Title must be 3–180 characters.' });
    if (!newsCategories.includes(category)) return json(res, 400, { error: 'Choose a supported content category.' });
    if (summary.length < 10 || summary.length > 1200) return json(res, 400, { error: 'Summary must be 10–1200 characters.' });
    if (articleUrl && !isHttpsUrl(articleUrl)) return json(res, 400, { error: 'Story link must be a valid HTTPS URL.' });
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO control_room_content (id, title, category, summary, article_url)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, title, category, summary, articleUrl || null);
    return json(res, 201, { id });
  }

  const contentRoute = url.pathname.match(/^\/api\/control-room\/content\/([0-9a-f-]+)$/i);
  if (req.method === 'DELETE' && contentRoute) {
    requireControlAdmin(controlAdmin);
    const result = db.prepare('DELETE FROM control_room_content WHERE id = ?').run(contentRoute[1]);
    if (!result.changes) return json(res, 404, { error: 'Control Room story not found.' });
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/me') {
    return json(res, 200, { user });
  }

  if (req.method === 'GET' && url.pathname === '/api/ai/status') {
    const compatibleApiConfigured = Boolean(aiApiKey && isSecureAiEndpoint(aiApiUrl));
    const configured = geminiBackend.configured || compatibleApiConfigured;
    return json(res, 200, {
      configured,
      model: geminiBackend.configured ? geminiBackend.model : compatibleApiConfigured ? aiModel : null,
      provider: geminiBackend.configured ? 'Google Gemini' : compatibleApiConfigured ? 'OpenAI-compatible API' : null
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/music/tracks') {
    const query = String(url.searchParams.get('q') || '').trim();
    if (query.length > 100) return json(res, 400, { error: 'Music search must be 100 characters or fewer.' });
    const tracks = query
      ? db.prepare(`SELECT id, title, artist, album, artwork_url AS artworkUrl,
          duration_seconds AS duration, size_bytes AS sizeBytes, created_at AS createdAt
        FROM authorized_music
        WHERE title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\' OR album LIKE ? ESCAPE '\\'
        ORDER BY created_at DESC LIMIT 200`).all(
          `%${query.replace(/[\\%_]/g, '\\$&')}%`,
          `%${query.replace(/[\\%_]/g, '\\$&')}%`,
          `%${query.replace(/[\\%_]/g, '\\$&')}%`)
      : db.prepare(`SELECT id, title, artist, album, artwork_url AS artworkUrl,
          duration_seconds AS duration, size_bytes AS sizeBytes, created_at AS createdAt
        FROM authorized_music ORDER BY created_at DESC LIMIT 200`).all();
    return json(res, 200, {
      source: 'SEBEI 360 MEDIA authorized uploads',
      tracks: tracks.map(track => ({ ...track, source: 'owned', audioUrl: `/api/music/tracks/${track.id}/audio` }))
    });
  }

  const musicAudioRoute = url.pathname.match(/^\/api\/music\/tracks\/([0-9a-f-]{36})\/audio$/i);
  if (musicAudioRoute && ['GET', 'HEAD'].includes(req.method)) {
    const track = db.prepare(`SELECT title, artist, mime_type AS mimeType, size_bytes AS sizeBytes, storage_name AS storageName
      FROM authorized_music WHERE id = ?`).get(musicAudioRoute[1]);
    if (!track) return json(res, 404, { error: 'This authorized track is no longer available.' });
    const filePath = path.resolve(mediaFilesDirectory, track.storageName);
    if (!filePath.startsWith(mediaFilesDirectory + path.sep) || !fs.existsSync(filePath)) {
      return json(res, 404, { error: 'The authorized audio file is unavailable.' });
    }
    const fileSize = fs.statSync(filePath).size;
    const range = req.headers.range;
    let start = 0, end = fileSize - 1, status = 200;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2]) || fileSize === 0) {
        return json(res, 416, { error: 'The requested audio range is not valid.' }, { 'Content-Range': `bytes */${fileSize}` });
      }
      if (!match[1]) {
        const suffixLength = Number(match[2]);
        if (!suffixLength) return json(res, 416, { error: 'The requested audio range is not valid.' }, { 'Content-Range': `bytes */${fileSize}` });
        start = Math.max(0, fileSize - suffixLength);
      } else {
        start = Number(match[1]);
        if (match[2]) end = Number(match[2]);
      }
      if (start >= fileSize || end < start) {
        return json(res, 416, { error: 'The requested audio range is not valid.' }, { 'Content-Range': `bytes */${fileSize}` });
      }
      end = Math.min(end, fileSize - 1);
      status = 206;
    }
    const downloadName = `${`${track.title} - ${track.artist}`.replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '') || 'authorized-audio'}${path.extname(track.storageName)}`;
    const headers = {
      'Content-Type': track.mimeType,
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600',
      'Content-Disposition': url.searchParams.get('download') === '1'
        ? `attachment; filename="${downloadName}"`
        : 'inline',
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${fileSize}` } : {})
    };
    res.writeHead(status, headers);
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', error => {
      console.error(`Authorized audio stream failed (${musicAudioRoute[1]}):`, error);
      if (res.headersSent) res.destroy();
      else json(res, 500, { error: 'The authorized audio stream could not be read.' });
    });
    stream.pipe(res);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/control-room/music') {
    requireControlAdmin(controlAdmin);
    const tracks = db.prepare(`SELECT id, title, artist, album, artwork_url AS artworkUrl,
      duration_seconds AS duration, size_bytes AS sizeBytes, created_at AS createdAt
      FROM authorized_music ORDER BY created_at DESC`).all();
    return json(res, 200, { tracks });
  }

  if (req.method === 'POST' && url.pathname === '/api/control-room/music/upload') {
    requireControlAdmin(controlAdmin);
    const title = String(url.searchParams.get('title') || '').trim();
    const artist = String(url.searchParams.get('artist') || '').trim();
    const album = String(url.searchParams.get('album') || '').trim();
    const artworkUrl = String(url.searchParams.get('artworkUrl') || '').trim();
    const duration = Number(url.searchParams.get('duration'));
    const rightsConfirmed = url.searchParams.get('rightsConfirmed') === '1';
    const fileName = String(url.searchParams.get('fileName') || '');
    const extension = path.extname(fileName).toLowerCase();
    const format = authorizedAudioFormats[extension];
    const contentType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
    if (!rightsConfirmed) return json(res, 400, { error: 'Confirm that SEBEI 360 MEDIA owns or is authorized to stream this recording.' });
    if (!title || title.length > 200 || !artist || artist.length > 160 || album.length > 180) {
      return json(res, 400, { error: 'Enter a title (1–200 characters), artist (1–160 characters), and album (up to 180 characters).' });
    }
    if (!format || !format.acceptedTypes.includes(contentType)) {
      return json(res, 415, { error: 'Upload an MP3, M4A, AAC, WAV, FLAC, OGG, or Opus audio file.' });
    }
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) {
      return json(res, 400, { error: 'The selected audio file must have a readable duration of 24 hours or less.' });
    }
    if (artworkUrl && (!isHttpsUrl(artworkUrl) || artworkUrl.length > 2048)) {
      return json(res, 400, { error: 'Artwork must use a valid HTTPS URL.' });
    }
    const id = crypto.randomUUID();
    const storageName = `${id}${extension}`;
    const temporaryPath = path.join(mediaFilesDirectory, `.${id}.upload`);
    const finalPath = path.join(mediaFilesDirectory, storageName);
    try {
      const sizeBytes = await writeAuthorizedMusicUpload(req, temporaryPath, maximumAuthorizedAudioBytes);
      if (!sizeBytes) throw Object.assign(new Error('The selected audio file is empty.'), { status: 400 });
      fs.renameSync(temporaryPath, finalPath);
      db.prepare(`INSERT INTO authorized_music
        (id, title, artist, album, artwork_url, mime_type, size_bytes, duration_seconds, storage_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, title, artist, album, artworkUrl, format.mimeType, sizeBytes, duration, storageName);
      return json(res, 201, { track: {
        id, title, artist, album, artworkUrl, mimeType: format.mimeType,
        sizeBytes, duration, audioUrl: `/api/music/tracks/${id}/audio`
      } });
    } catch (error) {
      for (const file of [temporaryPath, finalPath]) {
        if (fs.existsSync(file)) {
          try {
            fs.unlinkSync(file);
          } catch (cleanupError) {
            console.error('Unable to remove an incomplete authorized audio upload:', cleanupError);
          }
        }
      }
      throw error;
    }
  }

  const controlMusicDeleteRoute = url.pathname.match(/^\/api\/control-room\/music\/([0-9a-f-]{36})$/i);
  if (req.method === 'DELETE' && controlMusicDeleteRoute) {
    requireControlAdmin(controlAdmin);
    const track = db.prepare('SELECT storage_name AS storageName FROM authorized_music WHERE id = ?')
      .get(controlMusicDeleteRoute[1]);
    if (!track) return json(res, 404, { error: 'Authorized track not found.' });
    const filePath = path.resolve(mediaFilesDirectory, track.storageName);
    if (!filePath.startsWith(mediaFilesDirectory + path.sep)) {
      console.error('Authorized audio path failed its storage boundary check.');
      return json(res, 500, { error: 'The authorized track could not be removed.' });
    }
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare('DELETE FROM authorized_music WHERE id = ?').run(controlMusicDeleteRoute[1]);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/music/search') {
    const query = String(url.searchParams.get('q') || '').trim();
    const genre = String(url.searchParams.get('genre') || '').trim();
    const genres = new Set([
      'Afrobeats', 'Afro-Pop', 'Gospel', 'Reggae', 'Hip-Hop/Rap', 'R&B/Soul',
      'Classical', 'African', 'Pop', 'Rock', 'Jazz', 'Country'
    ]);
    if (query.length < 2 || query.length > 100) {
      return json(res, 400, { error: 'Music search must be between 2 and 100 characters.' });
    }
    if (genre && !genres.has(genre)) return json(res, 400, { error: 'Choose a supported music genre.' });
    const cacheKey = `${query.toLowerCase()}|${genre.toLowerCase()}`;
    const cached = musicCatalogCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return json(res, 200, cached.data);
    if (!isHttpsUrl(musicCatalogSearchUrl) &&
      !(process.env.NODE_ENV === 'test' && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/music-search$/.test(musicCatalogSearchUrl))) {
      console.error('Music catalog URL must be a trusted HTTPS endpoint.');
      return json(res, 503, { error: 'The music catalog is not configured for secure access.' });
    }
    const catalogUrl = new URL(musicCatalogSearchUrl);
    const term = genre && query.toLowerCase() === genre.toLowerCase() ? query : [query, genre].filter(Boolean).join(' ');
    catalogUrl.searchParams.set('term', term);
    catalogUrl.searchParams.set('entity', 'song');
    catalogUrl.searchParams.set('limit', '25');
    catalogUrl.searchParams.set('country', 'UG');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(catalogUrl, {
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      if (!response.ok) {
        console.error(`Music catalog returned HTTP ${response.status}.`);
        return json(res, 502, { error: 'Music search is temporarily unavailable.' });
      }
      const catalog = await response.json();
      const results = Array.isArray(catalog.results) ? catalog.results : [];
      const tracks = results.filter(track => {
        return Number.isSafeInteger(track.trackId) && Boolean(track.trackName) &&
          Boolean(track.artistName) && /^https:\/\/music\.apple\.com\//.test(track.trackViewUrl || '');
      }).slice(0, 25).map(track => ({
        id: `apple-${track.trackId}`,
        title: String(track.trackName).slice(0, 200),
        artist: String(track.artistName).slice(0, 160),
        album: String(track.collectionName || '').slice(0, 200),
        artworkUrl: /^https:\/\/is\d+(?:-ssl)?\.mzstatic\.com\//.test(track.artworkUrl100 || '')
          ? String(track.artworkUrl100).replace(/100x100bb/, '300x300bb')
          : '',
        providerUrl: track.trackViewUrl,
        genre: String(track.primaryGenreName || '').slice(0, 80),
        durationMilliseconds: Number(track.trackTimeMillis) || 0,
        source: 'Apple Music catalog'
      }));
      const data = {
        query,
        genre,
        tracks,
        provider: 'Apple Search API',
        notice: 'Provider metadata only; SEBEI 360 MEDIA does not play preview clips. Full-track availability is controlled by Apple Music licensing and region.'
      };
      if (musicCatalogCache.size >= 100) musicCatalogCache.delete(musicCatalogCache.keys().next().value);
      musicCatalogCache.set(cacheKey, { data, expiresAt: Date.now() + 5 * 60 * 1000 });
      return json(res, 200, data);
    } catch (error) {
      if (error.name === 'AbortError') return json(res, 504, { error: 'Music search timed out. Please try again.' });
      console.error('Music catalog request failed:', error);
      return json(res, 502, { error: 'Unable to reach the music catalog right now.' });
    } finally {
      clearTimeout(timeout);
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/ai/chat') {
    requireUser(user);
    const compatibleApiConfigured = Boolean(aiApiKey && isSecureAiEndpoint(aiApiUrl));
    if (!geminiBackend.configured && !compatibleApiConfigured) {
      return json(res, 503, { error: 'SEBEI 360 AI requires GEMINI_API_KEY or a valid HTTPS AI_API_URL and server-side AI_API_KEY.' });
    }
    const input = await readJson(req);
    const messages = Array.isArray(input.messages) ? input.messages.slice(-20).map(message => ({
      role: ['system', 'user', 'assistant'].includes(message.role) ? message.role : 'user',
      content: String(message.content || '').trim().slice(0, 4000)
    })).filter(message => message.content) : [];
    if (!messages.length) return json(res, 400, { error: 'Add at least one message.' });
    const maxTokens = Math.max(1, Math.min(2048, Number(input.maxTokens) || 700));
    const now = Date.now();
    const recentRequests = (aiRequestsByUser.get(user.id) || [])
      .filter(timestamp => timestamp > now - aiRateWindowMilliseconds);
    if (recentRequests.length >= aiRequestLimit) {
      return json(res, 429, { error: 'AI request limit reached. Wait a minute before trying again.' });
    }
    recentRequests.push(now);
    aiRequestsByUser.set(user.id, recentRequests);
    if (geminiBackend.configured) {
      try {
        const result = await geminiBackend.generateReply(messages, maxTokens);
        return json(res, 200, result);
      } catch (error) {
        console.error('Gemini interaction failed:', error.name || 'Unknown error');
        return json(res, error.name === 'APIConnectionTimeoutError' ? 504 : 502, {
          error: error.name === 'APIConnectionTimeoutError'
            ? 'The Gemini provider timed out.'
            : 'Unable to get a response from Gemini.'
        });
      }
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(aiApiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${aiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: aiModel,
          messages,
          temperature: Number.isFinite(Number(input.temperature)) ? Math.max(0, Math.min(2, Number(input.temperature))) : 0.2,
          max_tokens: maxTokens
        }),
        signal: controller.signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        console.error(`AI provider returned HTTP ${response.status}.`);
        return json(res, 502, { error: 'The AI provider rejected the request. Check the server-side URL, model, and credentials.' });
      }
      const reply = data && data.choices && data.choices[0] && data.choices[0].message
        ? String(data.choices[0].message.content || '').trim()
        : '';
      if (!reply) return json(res, 502, { error: 'The AI provider returned no readable response.' });
      return json(res, 200, { reply, model: data.model || aiModel });
    } catch (error) {
      if (error.name === 'AbortError') return json(res, 504, { error: 'The AI provider timed out.' });
      console.error('AI provider request failed:', error);
      return json(res, 502, { error: 'Unable to contact the AI provider.' });
    } finally {
      clearTimeout(timeout);
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/cloud/files') {
    requireUser(user);
    const files = db.prepare(`
      SELECT id, name, mime_type AS mimeType, size_bytes AS sizeBytes, created_at AS createdAt
      FROM cloud_files WHERE owner_id = ? ORDER BY created_at DESC LIMIT 500
    `).all(user.id);
    return json(res, 200, { files });
  }

  if (req.method === 'POST' && url.pathname === '/api/cloud/files') {
    requireUser(user);
    const input = await readJson(req);
    const name = String(input.name || '').trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').slice(0, 180);
    const mimeType = String(input.mimeType || 'application/octet-stream').slice(0, 200);
    const contentBase64 = String(input.contentBase64 || '');
    if (!name || !contentBase64) return json(res, 400, { error: 'A file name and file content are required.' });
    if (contentBase64.length > 7 * 1024 * 1024) return json(res, 413, { error: 'The file is too large. Use files smaller than 5 MB.' });
    let content;
    try {
      content = Buffer.from(contentBase64, 'base64');
    } catch {
      return json(res, 400, { error: 'The file content is not valid base64 data.' });
    }
    if (!content.length || content.length > 5 * 1024 * 1024) return json(res, 413, { error: 'Use files larger than 0 bytes and smaller than 5 MB.' });
    const id = crypto.randomUUID();
    const storageName = `${id}-${crypto.randomBytes(8).toString('hex')}`;
    fs.writeFileSync(path.join(cloudFilesDirectory, storageName), content, { flag: 'wx', mode: 0o600 });
    db.prepare(`
      INSERT INTO cloud_files (id, owner_id, name, mime_type, size_bytes, storage_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, user.id, name, mimeType, content.length, storageName);
    return json(res, 201, { file: {
      id, name, mimeType, sizeBytes: content.length,
      createdAt: new Date().toISOString()
    } });
  }

  const cloudDownloadRoute = url.pathname.match(/^\/api\/cloud\/files\/([0-9a-f-]+)\/download$/i);
  if (req.method === 'GET' && cloudDownloadRoute) {
    requireUser(user);
    const file = db.prepare(`
      SELECT name, mime_type AS mimeType, storage_name AS storageName
      FROM cloud_files WHERE id = ? AND owner_id = ?
    `).get(cloudDownloadRoute[1], user.id);
    if (!file) return json(res, 404, { error: 'Cloud file not found.' });
    const filePath = path.resolve(cloudFilesDirectory, file.storageName);
    if (!filePath.startsWith(cloudFilesDirectory + path.sep) || !fs.existsSync(filePath)) {
      return json(res, 404, { error: 'Stored file not found.' });
    }
    res.writeHead(200, {
      'Content-Type': file.mimeType,
      'Content-Disposition': `attachment; filename="${file.name.replace(/["\\]/g, '_')}"`
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const cloudDeleteRoute = url.pathname.match(/^\/api\/cloud\/files\/([0-9a-f-]+)$/i);
  if (req.method === 'PATCH' && cloudDeleteRoute) {
    requireUser(user);
    const file = db.prepare(`
      SELECT storage_name AS storageName FROM cloud_files WHERE id = ? AND owner_id = ?
    `).get(cloudDeleteRoute[1], user.id);
    if (!file) return json(res, 404, { error: 'Cloud file not found.' });
    const input = await readJson(req);
    const name = String(input.name || '').trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').slice(0, 180);
    const mimeType = String(input.mimeType || 'application/octet-stream').slice(0, 200);
    const contentBase64 = String(input.contentBase64 || '');
    if (!name || !contentBase64) return json(res, 400, { error: 'A file name and file content are required.' });
    if (contentBase64.length > 7 * 1024 * 1024) return json(res, 413, { error: 'The file is too large. Use files smaller than 5 MB.' });
    const content = Buffer.from(contentBase64, 'base64');
    if (!content.length || content.length > 5 * 1024 * 1024) return json(res, 413, { error: 'Use files larger than 0 bytes and smaller than 5 MB.' });
    const filePath = path.resolve(cloudFilesDirectory, file.storageName);
    if (!filePath.startsWith(cloudFilesDirectory + path.sep)) return json(res, 404, { error: 'Stored file not found.' });
    fs.writeFileSync(filePath, content, { mode: 0o600 });
    db.prepare(`
      UPDATE cloud_files SET name = ?, mime_type = ?, size_bytes = ?, created_at = datetime('now')
      WHERE id = ? AND owner_id = ?
    `).run(name, mimeType, content.length, cloudDeleteRoute[1], user.id);
    return json(res, 200, { ok: true, file: { id: cloudDeleteRoute[1], name, mimeType, sizeBytes: content.length } });
  }
  if (req.method === 'DELETE' && cloudDeleteRoute) {
    requireUser(user);
    const file = db.prepare(`
      SELECT storage_name AS storageName FROM cloud_files WHERE id = ? AND owner_id = ?
    `).get(cloudDeleteRoute[1], user.id);
    if (!file) return json(res, 404, { error: 'Cloud file not found.' });
    const filePath = path.resolve(cloudFilesDirectory, file.storageName);
    if (filePath.startsWith(cloudFilesDirectory + path.sep) && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    db.prepare('DELETE FROM cloud_files WHERE id = ? AND owner_id = ?').run(cloudDeleteRoute[1], user.id);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/messages') {
    requireUser(user);
    const withUser = String(url.searchParams.get('with') || '').trim();
    if (!withUser) {
      const conversations = db.prepare(`
        SELECT users.id, users.display_name AS displayName, users.username, users.avatar_url AS avatarUrl,
          users.last_seen_at AS lastSeenAt,
          (SELECT status FROM direct_messages WHERE
            (sender_id = users.id AND recipient_id = ?) OR (sender_id = ? AND recipient_id = users.id)
            ORDER BY created_at DESC, id DESC LIMIT 1) AS lastMessageStatus,
          (SELECT message_id FROM direct_messages WHERE
            (sender_id = users.id AND recipient_id = ?) OR (sender_id = ? AND recipient_id = users.id)
            ORDER BY created_at DESC, id DESC LIMIT 1) AS lastMessageId,
          (SELECT sender_id FROM direct_messages WHERE
            (sender_id = users.id AND recipient_id = ?) OR (sender_id = ? AND recipient_id = users.id)
            ORDER BY created_at DESC, id DESC LIMIT 1) AS lastMessageSenderId,
          EXISTS(SELECT 1 FROM message_request_decisions WHERE user_id = ? AND peer_id = users.id) AS messageRequestAccepted,
          EXISTS(SELECT 1 FROM direct_messages WHERE sender_id = users.id AND recipient_id = ?) AS hasIncomingMessage,
          (SELECT direct_messages.body FROM direct_messages
           WHERE (direct_messages.sender_id = users.id AND direct_messages.recipient_id = ?)
              OR (direct_messages.sender_id = ? AND direct_messages.recipient_id = users.id)
           ORDER BY direct_messages.created_at DESC, direct_messages.id DESC LIMIT 1) AS lastMessage,
          (SELECT COUNT(*) FROM direct_messages
           WHERE direct_messages.sender_id = users.id AND direct_messages.recipient_id = ? AND direct_messages.status != 'seen') AS unreadCount,
          EXISTS(SELECT 1 FROM friendships WHERE status = 'accepted' AND
            ((requester_id = ? AND recipient_id = users.id) OR (requester_id = users.id AND recipient_id = ?))) AS isFriend,
          (SELECT status FROM friendships WHERE status = 'pending' AND
            ((requester_id = users.id AND recipient_id = ?) OR (requester_id = ? AND recipient_id = users.id))
            LIMIT 1) AS requestStatus,
          (SELECT requester_id FROM friendships WHERE status = 'pending' AND
            ((requester_id = users.id AND recipient_id = ?) OR (requester_id = ? AND recipient_id = users.id))
            LIMIT 1) AS requestRequesterId
        FROM users
        WHERE users.id != ? AND EXISTS (
          SELECT 1 FROM direct_messages
          WHERE (direct_messages.sender_id = users.id AND direct_messages.recipient_id = ?)
             OR (direct_messages.sender_id = ? AND direct_messages.recipient_id = users.id)
        )
          AND NOT EXISTS(SELECT 1 FROM blocks WHERE
            (blocker_id = ? AND blocked_id = users.id) OR (blocker_id = users.id AND blocked_id = ?))
        ORDER BY users.display_name COLLATE NOCASE
        LIMIT 100
      `).all(user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id,
      user.id, user.id, user.id, user.id, user.id, user.id, user.id, user.id,
      user.id, user.id, user.id, user.id);
      for (const conversation of conversations) {
        conversation.conversationId = conversationIdFor(user.id, conversation.id);
        conversation.isFriend = Boolean(conversation.isFriend);
        conversation.online = presenceSockets.has(conversation.id);
        conversation.messageRequest = !conversation.isFriend &&
          conversation.hasIncomingMessage && !conversation.messageRequestAccepted;
      }
      return json(res, 200, { conversations });
    }
    const peer = db.prepare('SELECT id FROM users WHERE id = ?').get(withUser);
    if (!peer) return json(res, 404, { error: 'Conversation member not found.' });
    if (db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(user.id, withUser, withUser, user.id)) return json(res, 403, { error: 'This conversation is unavailable.' });
    markConversationSeen(user.id, withUser);
    const messages = db.prepare(`
      SELECT id, message_id AS messageId, conversation_id AS conversationId,
        sender_id AS senderId, recipient_id AS recipientId, body, status, read_at AS readAt,
        created_at AS createdAt, delivered_at AS deliveredAt, seen_at AS seenAt
      FROM direct_messages
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
      ORDER BY created_at ASC, id ASC LIMIT 200
    `).all(user.id, withUser, withUser, user.id);
    emitToUser(withUser, 'conversation:seen', { conversationId: conversationIdFor(user.id, withUser), userId: user.id });
    return json(res, 200, { messages });
  }

  if (req.method === 'POST' && url.pathname === '/api/messages') {
    requireUser(user);
    if (actionRateLimited(req, user, 'direct-message', 60)) return json(res, 429, { error: 'Message limit reached. Try again in a minute.' });
    const input = await readJson(req);
    let recipientId = String(input.recipientId || '').trim();
    if (!recipientId && input.phoneNumber) {
      const phone = normalizePhoneNumber(input.phoneNumber);
      recipientId = db.prepare('SELECT id FROM users WHERE phone_e164 = ?').get(phone)?.id || '';
      if (!recipientId) return json(res, 404, { error: 'No SEBEI member is registered with that phone number.' });
    }
    const body = String(input.body || '').trim();
    if (!recipientId) return json(res, 400, { error: 'Choose a recipient.' });
    if (recipientId === user.id) return json(res, 400, { error: 'Choose another member as recipient.' });
    if (!body || body.length > 2000) return json(res, 400, { error: 'Message must be 1–2000 characters.' });
    const recipient = db.prepare('SELECT id FROM users WHERE id = ?').get(recipientId);
    if (!recipient) return json(res, 404, { error: 'Recipient not found.' });
    if (db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(user.id, recipientId, recipientId, user.id)) return json(res, 403, { error: 'This member is not available for messaging.' });
    const id = crypto.randomUUID();
    const conversationId = conversationIdFor(user.id, recipientId);
    db.prepare(`
      INSERT INTO direct_messages
        (id, message_id, conversation_id, sender_id, recipient_id, body, status)
      VALUES (?, ?, ?, ?, ?, ?, 'sent')
    `).run(id, id, conversationId, user.id, recipientId, body);
    const message = db.prepare(`
      SELECT id, message_id AS messageId, conversation_id AS conversationId,
        sender_id AS senderId, recipient_id AS recipientId, body, status,
        read_at AS readAt, created_at AS createdAt, delivered_at AS deliveredAt, seen_at AS seenAt
      FROM direct_messages WHERE id = ?
    `).get(id);
    emitToUser(recipientId, 'message:new', message);
    emitToUser(user.id, 'message:new', message);
    for (const client of messageClients.get(recipientId) || []) {
      client.write(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
    }
    if (presenceSockets.has(recipientId)) message.status = setMessageStatus(id, 'delivered').status;
    return json(res, 201, { message });
  }

  const acceptMessageRequest = url.pathname.match(/^\/api\/messages\/([^/]+)\/request\/accept$/);
  if (req.method === 'POST' && acceptMessageRequest) {
    requireUser(user);
    const peerId = decodeURIComponent(acceptMessageRequest[1]);
    if (!db.prepare('SELECT 1 FROM direct_messages WHERE sender_id = ? AND recipient_id = ? LIMIT 1').get(peerId, user.id)) {
      return json(res, 404, { error: 'Message request not found.' });
    }
    db.prepare(`
      INSERT INTO message_request_decisions (user_id, peer_id, status)
      VALUES (?, ?, 'accepted')
      ON CONFLICT(user_id, peer_id) DO UPDATE SET status = 'accepted', updated_at = datetime('now')
    `).run(user.id, peerId);
    emitToUser(peerId, 'message:request-updated', { userId: user.id });
    return json(res, 200, { status: 'accepted' });
  }

  if (req.method === 'GET' && url.pathname === '/api/messages/events') {
    requireUser(user);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    res.write(': connected\n\n');
    if (!messageClients.has(user.id)) messageClients.set(user.id, new Set());
    messageClients.get(user.id).add(res);
    req.on('close', () => {
      const clients = messageClients.get(user.id);
      if (!clients) return;
      clients.delete(res);
      if (!clients.size) messageClients.delete(user.id);
    });
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 25000);
    req.on('close', () => clearInterval(keepAlive));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/youtube/videos') {
    try {
      const channel = await getYoutubeVideos();
      return json(res, 200, {
        ...channel,
        uploadsPlaylistId: youtubeChannelId.replace(/^UC/, 'UU'),
        apiConfigured: Boolean(youtubeApiKey)
      });
    } catch (error) {
      console.error('Unable to load the YouTube channel feed:', error.message);
      return json(res, 502, { error: 'Unable to load videos from YouTube right now.' });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/tools/currency') {
      const from = (url.searchParams.get('from') || 'UGX').toUpperCase();
      const to = (url.searchParams.get('to') || 'USD').toUpperCase();
      const amount = Number(url.searchParams.get('amount') || 1);
      if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) ||
        !Number.isFinite(amount) || amount < 0 || amount > 1e15) {
        return json(res, 400, { error: 'Enter valid currency codes and a non-negative amount.' });
      }
      const cacheKey = `currency:${from}:${to}`;
      const cached = providerCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) return json(res, 200, cached.data);
      if (!isHttpsUrl(currencyApiUrl)) {
        console.error('Currency provider URL must use HTTPS.');
        return json(res, 503, { error: 'The currency provider is not configured securely.' });
      }
      try {
        const providerUrl = new URL(currencyApiUrl);
        providerUrl.pathname = `${providerUrl.pathname.replace(/\/$/, '')}/${from}`;
        const response = await fetch(providerUrl, { signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error(`Exchange-rate provider returned HTTP ${response.status}`);
        const data = await response.json();
        const rate = Number(data.rates?.[to]);
        if (!Number.isFinite(rate) || rate <= 0) throw new Error('The provider did not return a usable exchange rate.');
        const result = {
          from,
          to,
          amount,
          rate,
          converted: amount * rate,
          date: data.time_last_update_utc || null,
          retrievedAt: new Date().toISOString(),
          source: 'ExchangeRate-API open rates'
        };
        providerCache.set(cacheKey, { data: result, expiresAt: Date.now() + 60 * 60 * 1000 });
        return json(res, 200, result);
      } catch (error) {
        console.error('Currency conversion request failed:', error);
        return json(res, 502, { error: 'Live exchange rates are unavailable. Use the latest saved rate offline.' });
      }
  }

  if (req.method === 'GET' && url.pathname === '/api/tools/holidays') {
      const year = Number(url.searchParams.get('year') || new Date().getFullYear());
      const country = (url.searchParams.get('country') || 'UG').toUpperCase();
      if (!Number.isInteger(year) || year < 1900 || year > 2100 || !/^[A-Z]{2}$/.test(country)) {
        return json(res, 400, { error: 'Choose a valid year and two-letter country code.' });
      }
      const cacheKey = `holidays:${country}:${year}`;
      const cached = providerCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) return json(res, 200, cached.data);
      if (!isHttpsUrl(holidaysApiUrl)) {
        console.error('Holiday provider URL must use HTTPS.');
        return json(res, 503, { error: 'The holiday provider is not configured securely.' });
      }
      try {
        const holidaysUrl = new URL(holidaysApiUrl);
        holidaysUrl.pathname = `${holidaysUrl.pathname.replace(/\/$/, '')}/${year}/${country}`;
        const response = await fetch(holidaysUrl, {
          signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error(`Holiday provider returned HTTP ${response.status}`);
        const holidays = await response.json();
        const data = {
          country,
          year,
          holidays: Array.isArray(holidays) ? holidays.map(holiday => ({
            date: holiday.date,
            name: holiday.name,
            localName: holiday.localName,
            description: holiday.description || '',
            types: Array.isArray(holiday.types) ? holiday.types : []
          })) : [],
          retrievedAt: new Date().toISOString(),
          source: 'Nager.Date'
        };
        providerCache.set(cacheKey, { data, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
        return json(res, 200, data);
      } catch (error) {
        console.error('Holiday request failed:', error);
        return json(res, 502, { error: 'Public holidays are unavailable right now. Cached holidays remain available offline.' });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/feed') {
    const posts = db.prepare(`
      SELECT posts.id, posts.body, posts.image_url AS imageUrl, posts.audience,
        posts.created_at AS createdAt, users.id AS userId, users.display_name AS displayName,
        users.username, users.avatar_url AS avatarUrl,
        (SELECT COUNT(*) FROM reactions WHERE reactions.post_id = posts.id) AS reactionCount,
        (SELECT COUNT(*) FROM comments WHERE comments.post_id = posts.id) AS commentCount,
        (SELECT COUNT(*) FROM shares WHERE shares.post_id = posts.id) AS shareCount,
        (SELECT COUNT(*) FROM saved_posts WHERE saved_posts.post_id = posts.id AND saved_posts.user_id = ?) AS saved
      FROM posts JOIN users ON users.id = posts.user_id
      WHERE posts.audience = 'public' AND (? = 1 OR users.id NOT LIKE 'seed-%')
      ORDER BY posts.created_at DESC, posts.id DESC
      LIMIT 50
    `).all(user ? user.id : '', process.env.NODE_ENV === 'test' ? 1 : 0);
    const likedIds = user
      ? new Set(db.prepare('SELECT post_id FROM reactions WHERE user_id = ?').all(user.id).map(row => row.post_id))
      : new Set();
    return json(res, 200, {
      posts: posts.map(post => ({
        ...post,
        liked: likedIds.has(post.id),
        saved: Boolean(post.saved)
      }))
    });
  }

  const commentsRoute = url.pathname.match(/^\/api\/posts\/([^/]+)\/comments$/);
  if (req.method === 'GET' && commentsRoute) {
    const post = db.prepare('SELECT id FROM posts WHERE id = ? AND audience = ?').get(commentsRoute[1], 'public');
    if (!post) return json(res, 404, { error: 'Post not found.' });
    const comments = db.prepare(`
      SELECT comments.id, comments.body, comments.created_at AS createdAt,
        users.display_name AS displayName, users.username, users.avatar_url AS avatarUrl
      FROM comments JOIN users ON users.id = comments.user_id
      WHERE comments.post_id = ?
      ORDER BY comments.created_at, comments.id
      LIMIT 100
    `).all(post.id);
    return json(res, 200, { comments });
  }

  if (req.method === 'POST' && commentsRoute) {
    requireUser(user);
    const post = db.prepare('SELECT id FROM posts WHERE id = ? AND audience = ?').get(commentsRoute[1], 'public');
    if (!post) return json(res, 404, { error: 'Post not found.' });
    const input = await readJson(req);
    const body = String(input.body || '').trim();
    if (!body || body.length > 1000) return json(res, 400, { error: 'Comment must be 1–1000 characters.' });
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO comments (id, post_id, user_id, body) VALUES (?, ?, ?, ?)').run(id, post.id, user.id, body);
    return json(res, 201, { comment: db.prepare(`
      SELECT comments.id, comments.body, comments.created_at AS createdAt,
        users.display_name AS displayName, users.username, users.avatar_url AS avatarUrl
      FROM comments JOIN users ON users.id = comments.user_id WHERE comments.id = ?
    `).get(id) });
  }

  if (req.method === 'GET' && url.pathname === '/api/friends') {
    requireUser(user);
    const friends = db.prepare(`
      SELECT users.id, users.username, users.display_name AS displayName,
        users.avatar_url AS avatarUrl, friendships.created_at AS friendsSince,
        users.last_seen_at AS lastSeenAt
      FROM friendships JOIN users
        ON users.id = CASE WHEN friendships.requester_id = ? THEN friendships.recipient_id ELSE friendships.requester_id END
      WHERE friendships.status = 'accepted' AND (friendships.requester_id = ? OR friendships.recipient_id = ?)
      ORDER BY users.display_name COLLATE NOCASE
    `).all(user.id, user.id, user.id);
    friends.forEach(friend => { friend.online = presenceSockets.has(friend.id); });
    return json(res, 200, { friends });
  }

  if (req.method === 'GET' && url.pathname === '/api/friends/requests') {
    requireUser(user);
    const requests = db.prepare(`
      SELECT friendships.id, friendships.status, friendships.created_at AS createdAt,
        friendships.requester_id AS requesterId, friendships.recipient_id AS recipientId,
        CASE WHEN friendships.requester_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction,
        users.id AS userId, users.username, users.display_name AS displayName,
        users.avatar_url AS avatarUrl
      FROM friendships
      JOIN users ON users.id = CASE WHEN friendships.requester_id = ? THEN friendships.recipient_id ELSE friendships.requester_id END
      WHERE (friendships.requester_id = ? OR friendships.recipient_id = ?)
        AND friendships.status = 'pending'
      ORDER BY friendships.created_at DESC
    `).all(user.id, user.id, user.id, user.id);
    return json(res, 200, {
      incoming: requests.filter(request => request.direction === 'incoming'),
      outgoing: requests.filter(request => request.direction === 'outgoing')
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/friends/requests') {
    requireUser(user);
    if (actionRateLimited(req, user, 'friend-request', 20)) return json(res, 429, { error: 'Friend request limit reached. Try again in a minute.' });
    const input = await readJson(req);
    const recipientId = String(input.recipientId || '').trim();
    if (!recipientId || recipientId === user.id) return json(res, 400, { error: 'Choose another registered member.' });
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(recipientId)) return json(res, 404, { error: 'Member not found.' });
    if (db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(user.id, recipientId, recipientId, user.id)) return json(res, 403, { error: 'This member is not available for a friend request.' });
    const [pairLow, pairHigh] = [user.id, recipientId].sort();
    const existing = db.prepare(`SELECT id, status, requester_id AS requesterId FROM friendships
      WHERE min(requester_id, recipient_id) = ? AND max(requester_id, recipient_id) = ?`)
      .get(pairLow, pairHigh);
    if (existing?.status === 'accepted') return json(res, 409, { error: 'You are already friends.' });
    if (existing?.status === 'blocked') return json(res, 403, { error: 'This member is not available for a friend request.' });
    if (existing?.status === 'pending' && existing.requesterId === recipientId) {
      db.prepare(`UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`).run(existing.id);
      emitToUser(recipientId, 'friend:requests', { changed: true });
      emitToUser(user.id, 'friend:requests', { changed: true });
      return json(res, 200, { requestId: existing.id, status: 'accepted' });
    }
    if (existing?.status === 'pending') return json(res, 409, { error: 'A friend request is already pending.' });
    const id = existing?.id || crypto.randomUUID();
    if (existing) {
      db.prepare(`UPDATE friendships SET requester_id = ?, recipient_id = ?, status = 'pending',
        created_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
        .run(user.id, recipientId, id);
    } else {
      db.prepare(`INSERT INTO friendships (id, requester_id, recipient_id, status)
        VALUES (?, ?, ?, 'pending')`).run(id, user.id, recipientId);
    }
    emitToUser(recipientId, 'friend:requests', { changed: true });
    return json(res, 201, { requestId: id, status: 'pending' });
  }

  const friendRequestAction = url.pathname.match(/^\/api\/friends\/requests\/([0-9a-f-]+)\/(accept|decline|reject|cancel)$/i);
  if (req.method === 'POST' && friendRequestAction) {
    requireUser(user);
    const [, requestId, action] = friendRequestAction;
    const request = db.prepare('SELECT * FROM friendships WHERE id = ?').get(requestId);
    if (!request || request.status !== 'pending') return json(res, 404, { error: 'Pending friend request not found.' });
    if (action === 'cancel') {
      if (request.requester_id !== user.id) return json(res, 403, { error: 'Only the sender can cancel this request.' });
      db.prepare('DELETE FROM friendships WHERE id = ?').run(requestId);
      emitToUser(request.recipient_id, 'friend:requests', { changed: true });
      return json(res, 200, { status: 'cancelled' });
    }
    if (request.recipient_id !== user.id) return json(res, 403, { error: 'Only the recipient can respond to this request.' });
    if (action === 'reject' || action === 'decline') {
      db.prepare(`UPDATE friendships SET status = 'declined', updated_at = datetime('now') WHERE id = ?`).run(requestId);
      emitToUser(request.requester_id, 'friend:requests', { changed: true });
      return json(res, 200, { status: 'declined' });
    }
    db.prepare(`UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`).run(requestId);
    emitToUser(request.requester_id, 'friend:requests', { changed: true });
    return json(res, 200, { status: 'accepted' });
  }

  const removeFriendRoute = url.pathname.match(/^\/api\/friends\/([^/]+)$/);
  if (req.method === 'DELETE' && removeFriendRoute) {
    requireUser(user);
    const [pairLow, pairHigh] = [user.id, removeFriendRoute[1]].sort();
    const result = db.prepare(`DELETE FROM friendships
      WHERE status = 'accepted' AND min(requester_id, recipient_id) = ? AND max(requester_id, recipient_id) = ?`)
      .run(pairLow, pairHigh);
    if (!result.changes) return json(res, 404, { error: 'Friendship not found.' });
    return json(res, 200, { removed: true });
  }

  const blockRoute = url.pathname.match(/^\/api\/people\/([^/]+)\/block$/);
  if (blockRoute && ['POST', 'DELETE'].includes(req.method)) {
    requireUser(user);
    const targetId = blockRoute[1];
    if (targetId === user.id) return json(res, 400, { error: 'You cannot block your own profile.' });
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(targetId)) return json(res, 404, { error: 'Member not found.' });
    const [pairLow, pairHigh] = [user.id, targetId].sort();
    if (req.method === 'DELETE') {
      const result = db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(user.id, targetId);
      if (!result.changes) return json(res, 404, { error: 'Member was not blocked.' });
      db.prepare(`DELETE FROM friendships WHERE status = 'blocked'
        AND min(requester_id, recipient_id) = ? AND max(requester_id, recipient_id) = ?`).run(pairLow, pairHigh);
      return json(res, 200, { blocked: false });
    }
    db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(user.id, targetId);
    const relationship = db.prepare(`SELECT id FROM friendships
      WHERE min(requester_id, recipient_id) = ? AND max(requester_id, recipient_id) = ?`).get(pairLow, pairHigh);
    if (relationship) {
      db.prepare(`UPDATE friendships SET status = 'blocked', updated_at = datetime('now') WHERE id = ?`)
        .run(relationship.id);
    } else {
      db.prepare(`INSERT INTO friendships (id, requester_id, recipient_id, status)
        VALUES (?, ?, ?, 'blocked')`).run(crypto.randomUUID(), user.id, targetId);
    }
    return json(res, 200, { blocked: true });
  }

  const validVideoId = value => /^[A-Za-z0-9_-]{11}$/.test(value);
  const watchCollection = url.pathname.match(/^\/api\/watch\/(history|watchlist)$/);
  if (watchCollection && req.method === 'GET') {
    requireUser(user);
    const table = watchCollection[1] === 'history' ? 'watch_history' : 'watchlists';
    const dateColumn = watchCollection[1] === 'history' ? 'watched_at' : 'created_at';
    const videos = db.prepare(`SELECT video_id AS videoId, title, ${dateColumn} AS savedAt
      FROM ${table} WHERE user_id = ? ORDER BY ${dateColumn} DESC LIMIT 100`).all(user.id);
    return json(res, 200, { videos: videos.map(video => ({
      ...video,
      thumbnailUrl: `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
      watchUrl: `https://www.youtube.com/watch?v=${video.videoId}`
    })) });
  }

  if (watchCollection && req.method === 'POST') {
    requireUser(user);
    if (actionRateLimited(req, user, `watch-${watchCollection[1]}`, 120)) return json(res, 429, { error: 'Watch activity limit reached. Try again shortly.' });
    const input = await readJson(req);
    const videoId = String(input.videoId || '');
    const title = String(input.title || '').trim();
    if (!validVideoId(videoId)) return json(res, 400, { error: 'A valid YouTube video ID is required.' });
    if (!title || title.length > 200) return json(res, 400, { error: 'Video title must be 1–200 characters.' });
    const table = watchCollection[1] === 'history' ? 'watch_history' : 'watchlists';
    const dateColumn = watchCollection[1] === 'history' ? 'watched_at' : 'created_at';
    db.prepare(`INSERT INTO ${table} (user_id, video_id, title) VALUES (?, ?, ?)
      ON CONFLICT(user_id, video_id) DO UPDATE SET title = excluded.title, ${dateColumn} = datetime('now')`)
      .run(user.id, videoId, title);
    return json(res, 201, { saved: true, videoId });
  }

  const watchlistDelete = url.pathname.match(/^\/api\/watch\/watchlist\/([A-Za-z0-9_-]{11})$/);
  if (req.method === 'DELETE' && watchlistDelete) {
    requireUser(user);
    const result = db.prepare('DELETE FROM watchlists WHERE user_id = ? AND video_id = ?').run(user.id, watchlistDelete[1]);
    if (!result.changes) return json(res, 404, { error: 'Video was not in your Watch Later list.' });
    return json(res, 200, { saved: false });
  }

  const watchVideoRoute = url.pathname.match(/^\/api\/watch\/videos\/([A-Za-z0-9_-]{11})\/(like|comments)$/);
  if (watchVideoRoute && watchVideoRoute[2] === 'like' && req.method === 'GET') {
    const liked = user
      ? Boolean(db.prepare('SELECT 1 FROM watch_likes WHERE user_id = ? AND video_id = ?').get(user.id, watchVideoRoute[1]))
      : false;
    const likeCount = db.prepare('SELECT COUNT(*) AS count FROM watch_likes WHERE video_id = ?').get(watchVideoRoute[1]).count;
    return json(res, 200, { liked, likeCount });
  }
  if (watchVideoRoute && watchVideoRoute[2] === 'like' && req.method === 'POST') {
    requireUser(user);
    const [, videoId] = watchVideoRoute;
    const exists = db.prepare('SELECT 1 FROM watch_likes WHERE user_id = ? AND video_id = ?').get(user.id, videoId);
    if (exists) db.prepare('DELETE FROM watch_likes WHERE user_id = ? AND video_id = ?').run(user.id, videoId);
    else db.prepare('INSERT INTO watch_likes (user_id, video_id) VALUES (?, ?)').run(user.id, videoId);
    const likeCount = db.prepare('SELECT COUNT(*) AS count FROM watch_likes WHERE video_id = ?').get(videoId).count;
    return json(res, 200, { liked: !exists, likeCount });
  }
  if (watchVideoRoute && watchVideoRoute[2] === 'comments' && req.method === 'GET') {
    const comments = db.prepare(`SELECT watch_comments.id, watch_comments.body,
      watch_comments.created_at AS createdAt, users.display_name AS displayName
      FROM watch_comments JOIN users ON users.id = watch_comments.user_id
      WHERE watch_comments.video_id = ? ORDER BY watch_comments.created_at, watch_comments.id LIMIT 100`)
      .all(watchVideoRoute[1]);
    return json(res, 200, { comments });
  }
  if (watchVideoRoute && watchVideoRoute[2] === 'comments' && req.method === 'POST') {
    requireUser(user);
    if (actionRateLimited(req, user, 'watch-comment', 20)) return json(res, 429, { error: 'Comment limit reached. Try again in a minute.' });
    const input = await readJson(req);
    const body = String(input.body || '').trim();
    if (!body || body.length > 1000) return json(res, 400, { error: 'Comment must be 1–1000 characters.' });
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO watch_comments (id, user_id, video_id, body) VALUES (?, ?, ?, ?)')
      .run(id, user.id, watchVideoRoute[1], body);
    return json(res, 201, { comment: { id, body, displayName: user.displayName } });
  }

  if (req.method === 'GET' && url.pathname === '/api/people/lookup') {
    requireUser(user);
    const phone = normalizePhoneNumber(url.searchParams.get('phone'));
    if (!phone) return json(res, 400, { error: 'Enter a registered phone number.' });
    const person = db.prepare(`
      SELECT id, username, display_name AS displayName, avatar_url AS avatarUrl,
        last_seen_at AS lastSeenAt
      FROM users WHERE phone_e164 = ? AND id != ?
    `).get(phone, user.id);
    if (!person) return json(res, 404, { error: 'No SEBEI member is registered with that phone number.' });
    if (db.prepare(`SELECT 1 FROM blocks WHERE
      (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
      .get(user.id, person.id, person.id, user.id)) {
      return json(res, 403, { error: 'This member is not available for messaging.' });
    }
    person.online = presenceSockets.has(person.id);
    return json(res, 200, { person });
  }

  if (req.method === 'GET' && url.pathname === '/api/friends/discover') {
    requireUser(user);
    const search = String(url.searchParams.get('q') || '').trim().slice(0, 80);
    const normalizedPhone = search && /[\d+() .-]/.test(search)
      ? (() => { try { return normalizePhoneNumber(search); } catch { return null; } })()
      : null;
    const pattern = `%${search.replace(/[%_]/g, character => `\\${character}`)}%`;
    const people = db.prepare(`
      SELECT users.id, users.username, users.display_name AS displayName,
        users.avatar_url AS avatarUrl,
        (SELECT COUNT(*) FROM friendships mine
          JOIN friendships theirs ON theirs.status = 'accepted'
            AND (theirs.requester_id = users.id OR theirs.recipient_id = users.id)
          WHERE mine.status = 'accepted'
            AND (mine.requester_id = :userId OR mine.recipient_id = :userId)
            AND CASE WHEN mine.requester_id = :userId THEN mine.recipient_id ELSE mine.requester_id END
              = CASE WHEN theirs.requester_id = users.id THEN theirs.recipient_id ELSE theirs.requester_id END
            AND CASE WHEN theirs.requester_id = users.id THEN theirs.recipient_id ELSE theirs.requester_id END != users.id
            AND CASE WHEN theirs.requester_id = users.id THEN theirs.recipient_id ELSE theirs.requester_id END != :userId
        ) AS mutualFriendCount,
        (SELECT id FROM friendships WHERE status = 'pending'
          AND requester_id = :userId AND recipient_id = users.id LIMIT 1) AS outgoingRequestId,
        (SELECT id FROM friendships WHERE status = 'pending'
          AND requester_id = users.id AND recipient_id = :userId LIMIT 1) AS incomingRequestId,
        EXISTS(SELECT 1 FROM friendships WHERE status = 'accepted' AND
          ((requester_id = :userId AND recipient_id = users.id) OR (requester_id = users.id AND recipient_id = :userId))) AS isFriend
      FROM users
      WHERE users.id != :userId
        AND (:search = '' OR users.display_name LIKE :pattern ESCAPE '\\' COLLATE NOCASE
          OR users.username LIKE :pattern ESCAPE '\\' COLLATE NOCASE OR users.phone_e164 = :phone)
        AND NOT EXISTS(SELECT 1 FROM blocks WHERE
          (blocker_id = :userId AND blocked_id = users.id) OR (blocker_id = users.id AND blocked_id = :userId))
      ORDER BY mutualFriendCount DESC, users.display_name COLLATE NOCASE
      LIMIT 50
    `).all({
      ':userId': user.id,
      ':search': search,
      ':pattern': pattern,
      ':phone': normalizedPhone || ''
    });
    return json(res, 200, { people: people.map(person => ({ ...person, isFriend: Boolean(person.isFriend) })) });
  }

  if (req.method === 'GET' && url.pathname === '/api/people') {
    const people = db.prepare(`
      SELECT users.id, users.username, users.display_name AS displayName,
        users.avatar_url AS avatarUrl,
        (SELECT COUNT(*) FROM follows WHERE follows.followed_id = users.id) AS followerCount,
        EXISTS(SELECT 1 FROM follows WHERE follows.follower_id = ? AND follows.followed_id = users.id) AS following,
        (SELECT id FROM friendships WHERE requester_id = ? AND recipient_id = users.id AND status = 'pending') AS outgoingRequestId
      FROM users
      WHERE users.id != ?
        AND (? = 1 OR users.id NOT LIKE 'seed-%')
        AND NOT EXISTS(SELECT 1 FROM friendships WHERE status IN ('accepted', 'pending') AND
          ((requester_id = ? AND recipient_id = users.id) OR (requester_id = users.id AND recipient_id = ?)))
        AND NOT EXISTS(SELECT 1 FROM blocks WHERE
          (blocker_id = ? AND blocked_id = users.id) OR (blocker_id = users.id AND blocked_id = ?))
      ORDER BY followerCount DESC, users.display_name COLLATE NOCASE
      LIMIT 12
    `).all(user ? user.id : '', user ? user.id : '', user ? user.id : '',
      process.env.NODE_ENV === 'test' ? 1 : 0, user ? user.id : '', user ? user.id : '',
      user ? user.id : '', user ? user.id : '');
    return json(res, 200, { people: people.map(person => ({ ...person, following: Boolean(person.following) })) });
  }

  if (req.method === 'POST' && (url.pathname === '/api/auth/register' || url.pathname === '/api/auth/login')) {
    if (authRateLimited(req)) return json(res, 429, { error: 'Too many sign-in attempts. Try again in a minute.' });
    const input = await readJson(req);
    let signedInUser;

    if (url.pathname === '/api/auth/register') {
      const email = String(input.email || '').trim().toLowerCase();
      const username = String(input.username || '').trim().toLowerCase();
      const displayName = String(input.displayName || '').trim();
      const password = String(input.password || '');
      const phoneE164 = normalizePhoneNumber(input.phoneNumber);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        return json(res, 400, { error: 'Enter a valid email address.' });
      }
      if (!/^[a-z0-9_]{3,24}$/.test(username)) {
        return json(res, 400, { error: 'Username must be 3–24 letters, numbers, or underscores.' });
      }
      if (displayName.length < 2 || displayName.length > 80) {
        return json(res, 400, { error: 'Display name must be between 2 and 80 characters.' });
      }
      if (password.length < passwordMinLength || password.length > 128) {
        return json(res, 400, { error: `Password must be ${passwordMinLength}–128 characters.` });
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = await scrypt(password, salt, 64);
      const passwordHash = `${salt}:${hash.toString('hex')}`;
      const id = crypto.randomUUID();
      try {
        db.prepare(`
          INSERT INTO users (id, email, username, display_name, password_hash, phone_e164)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, email, username, displayName, passwordHash, phoneE164);
      } catch (error) {
        if (/UNIQUE constraint failed/.test(error.message)) {
          return json(res, 409, { error: 'That email, username, or phone number is already registered.' });
        }
        throw error;
      }
      signedInUser = db.prepare(`
        SELECT id, username, display_name AS displayName, avatar_url AS avatarUrl FROM users WHERE id = ?
      `).get(id);
    } else {
      const identity = String(input.identity || '').trim().toLowerCase();
      const account = db.prepare(`
        SELECT id, username, display_name AS displayName, avatar_url AS avatarUrl, password_hash AS passwordHash
        FROM users WHERE email = ? OR username = ? COLLATE NOCASE
      `).get(identity, identity);
      if (!account || !account.passwordHash) {
        return json(res, 401, { error: 'Email/username or password is incorrect.' });
      }
      const [salt, storedHash] = account.passwordHash.split(':');
      const candidate = await scrypt(String(input.password || ''), salt, 64);
      const expected = Buffer.from(storedHash, 'hex');
      if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
        return json(res, 401, { error: 'Email/username or password is incorrect.' });
      }
      signedInUser = account;
      delete signedInUser.passwordHash;
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = Math.floor(Date.now() / 1000) + sessionLifetime;
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, signedInUser.id, expiresAt);
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Math.floor(Date.now() / 1000));
    return json(res, 200, { user: signedInUser }, { 'Set-Cookie': sessionCookie(token, sessionLifetime) });
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    const token = cookieValue(req, 's360_session');
    if (token) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?')
        .run(crypto.createHash('sha256').update(token).digest('hex'));
    }
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }

  if (req.method === 'POST' && url.pathname === '/api/posts') {
    requireUser(user);
    const input = await readJson(req);
    const body = String(input.body || '').trim();
    if (!body || body.length > 2000) return json(res, 400, { error: 'Post text must be 1–2000 characters.' });
    const audience = ['public', 'friends', 'private'].includes(input.audience) ? input.audience : 'public';
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO posts (id, user_id, body, audience) VALUES (?, ?, ?, ?)').run(id, user.id, body, audience);
    return json(res, 201, { post: db.prepare(`
      SELECT posts.id, posts.body, posts.image_url AS imageUrl, posts.audience,
        posts.created_at AS createdAt, users.id AS userId, users.display_name AS displayName,
        users.username, users.avatar_url AS avatarUrl, 0 AS reactionCount,
        0 AS commentCount, 0 AS shareCount, 0 AS liked, 0 AS saved
      FROM posts JOIN users ON users.id = posts.user_id WHERE posts.id = ?
    `).get(id) });
  }

  const postAction = url.pathname.match(/^\/api\/posts\/([^/]+)\/(like|save|share)$/);
  if (req.method === 'POST' && postAction) {
    requireUser(user);
    const postId = postAction[1];
    if (!db.prepare('SELECT 1 FROM posts WHERE id = ? AND audience = ?').get(postId, 'public')) {
      return json(res, 404, { error: 'Post not found.' });
    }
    if (postAction[2] === 'share') {
      db.prepare('INSERT OR IGNORE INTO shares (user_id, post_id) VALUES (?, ?)').run(user.id, postId);
      const count = db.prepare('SELECT COUNT(*) AS count FROM shares WHERE post_id = ?').get(postId).count;
      return json(res, 200, { shared: true, shareCount: count });
    }
    const table = postAction[2] === 'like' ? 'reactions' : 'saved_posts';
    const exists = db.prepare(`SELECT 1 FROM ${table} WHERE user_id = ? AND post_id = ?`).get(user.id, postId);
    if (exists) db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND post_id = ?`).run(user.id, postId);
    else db.prepare(`INSERT INTO ${table} (user_id, post_id) VALUES (?, ?)`).run(user.id, postId);
    return json(res, 200, { active: !exists });
  }

  const followAction = url.pathname.match(/^\/api\/people\/([^/]+)\/follow$/);
  if (req.method === 'POST' && followAction) {
    requireUser(user);
    const targetId = followAction[1];
    if (targetId === user.id) return json(res, 400, { error: 'You cannot follow your own profile.' });
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(targetId)) return json(res, 404, { error: 'Profile not found.' });
    const exists = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = ?').get(user.id, targetId);
    if (exists) db.prepare('DELETE FROM follows WHERE follower_id = ? AND followed_id = ?').run(user.id, targetId);
    else db.prepare('INSERT INTO follows (follower_id, followed_id) VALUES (?, ?)').run(user.id, targetId);
    return json(res, 200, { following: !exists });
  }

  return json(res, 404, { error: 'API route not found.' });
}

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
};

function serveFile(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return json(res, 400, { error: 'Invalid URL path.' });
  }
  const requested = pathname === '/' ? 'index.html' :
    pathname === '/control-room' || pathname === '/control-room/' ? 'control-room.html' : pathname.slice(1);
  const filePath = path.resolve(root, requested);
  const allowedFiles = new Set([
    'index.html',
    'workspace.js',
    'music.js',
    'offline-library.js',
    'tools.js',
    'control-room.html',
    'offline.html',
    'vendor/xlsx.full.min.js',
    'vendor/jspdf.umd.min.js',
    'vendor/pptxgen.min.js',
    'vendor/docx.iife.js',
    'vendor/jszip.min.js',
    'vendor/mammoth.browser.min.js',
    'manifest.webmanifest',
    'service-worker.js',
    'icons/icon.svg',
    'icons/icon-180.png',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'branding/sebei-360-media-logo.svg',
    'branding/sebei-360-media-logo.png'
  ].map(file => path.join(root, file)));
  const download = downloadableApps.find(app => pathname === `/downloads/${app.fileName}`);
  if (download && fs.existsSync(download.filePath) && fs.statSync(download.filePath).isFile()) {
    const fileSize = fs.statSync(download.filePath).size;
    res.writeHead(200, {
      'Content-Type': download.contentType,
      'Content-Disposition': `attachment; filename="${download.fileName}"`,
      'Content-Length': fileSize,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(download.filePath);
    stream.on('error', error => {
      console.error(`App download failed (${download.fileName}):`, error);
      if (res.headersSent) res.destroy();
      else json(res, 500, { error: 'The app package could not be downloaded.' });
    });
    stream.pipe(res);
    return;
  }
  if (!allowedFiles.has(filePath) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return json(res, 404, { error: 'File not found.' });
  }
  res.writeHead(200, {
    'Content-Type': mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ['index.html', 'workspace.js', 'music.js', 'tools.js', 'offline-library.js', 'service-worker.js', 'manifest.webmanifest', 'offline.html'].includes(path.basename(filePath))
      ? 'no-cache'
      : 'public, max-age=3600'
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.removeHeader('X-Frame-Options');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const requestedShop = shopifyShop(requestUrl.searchParams.get('shop'));
  const frameAncestors = requestedShop
    ? `https://${requestedShop} https://admin.shopify.com`
    : 'https://*.myshopify.com https://admin.shopify.com';
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://www.openstreetmap.org; " +
    `frame-ancestors ${frameAncestors}; img-src 'self' data: https:; media-src 'self' https: blob:; ` +
    "script-src 'self' 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com data:; connect-src 'self' ws: wss: https://www.youtube.com https://youtubei.googleapis.com https://raw.githubusercontent.com https://nominatim.openstreetmap.org https://router.project-osrm.org; object-src 'none'");
  if (process.env.NODE_ENV === 'production' && !allowInsecureLocal) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  try {
    const url = requestUrl;
    if (req.method === 'GET' && (url.pathname === '/auth' || url.pathname === '/api/auth')) {
      const shop = shopifyShop(url.searchParams.get('shop'));
      if (!shop) return json(res, 400, { error: 'A valid shop parameter is required.' });
      if (!shopifyApiKey || !shopifyApiSecret || !shopifyScopes) {
        return json(res, 503, { error: 'Shopify OAuth configuration is incomplete.' });
      }
      const state = crypto.randomBytes(24).toString('hex');
      const authorize = new URL(`https://${shop}/admin/oauth/authorize`);
      authorize.searchParams.set('client_id', shopifyApiKey);
      authorize.searchParams.set('scope', shopifyScopes);
      authorize.searchParams.set('redirect_uri', shopifyCallbackUrl(req));
      authorize.searchParams.set('state', state);
      res.setHeader('Set-Cookie', shopifyStateCookie(state));
      return redirect(res, authorize.toString());
    }
    if (req.method === 'GET' && (url.pathname === '/auth/callback' || url.pathname === '/api/auth/callback')) {
      const shop = shopifyShop(url.searchParams.get('shop'));
      const code = String(url.searchParams.get('code') || '');
      const state = String(url.searchParams.get('state') || '');
      const expectedState = cookieValue(req, 'shopify_state');
      if (!shop || !code || !state || state !== expectedState || !verifyShopifyHmac(url.searchParams)) {
        return json(res, 400, { error: 'Invalid Shopify OAuth callback.' });
      }
      let tokenResponse;
      let tokenData;
      try {
        tokenResponse = await fetch(`https://${shop}/admin/oauth/access_token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_id: shopifyApiKey, client_secret: shopifyApiSecret, code })
        });
        tokenData = await tokenResponse.json();
      } catch (error) {
        console.error('Shopify OAuth token exchange request failed:', error);
        return json(res, 502, { error: 'Shopify OAuth token exchange failed.' });
      }
      if (!tokenResponse.ok || !tokenData.access_token) {
        console.error('Shopify OAuth token exchange failed:', tokenResponse.status, tokenData);
        return json(res, 502, { error: 'Shopify OAuth token exchange failed.' });
      }
      db.prepare(`
        INSERT INTO shopify_shops (shop, access_token, installed_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(shop) DO UPDATE SET access_token = excluded.access_token, installed_at = datetime('now')
      `).run(shop, tokenData.access_token);
      const host = String(url.searchParams.get('host') || '');
      res.setHeader('Set-Cookie', 'shopify_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
      return redirect(res, `/?shop=${encodeURIComponent(shop)}&host=${encodeURIComponent(host)}`);
    }
    if (req.method === 'GET' && url.pathname === '/privacy') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(privacyPage());
    }
    if (url.pathname.startsWith('/api/')) {
      if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(req.method)) {
        return json(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD, POST, PATCH, DELETE' });
      }
      if (!['GET', 'HEAD'].includes(req.method)) validateOrigin(req);
      return await handleApi(req, res, url);
    }
    if (req.method === 'GET' && url.pathname === '/vendor/mathjs.js') {
      const mathJsPath = path.join(root, 'node_modules', 'mathjs', 'lib', 'browser', 'math.js');
      if (!fs.existsSync(mathJsPath)) return json(res, 503, { error: 'The offline calculator library is unavailable.' });
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff'
      });
      fs.createReadStream(mathJsPath).pipe(res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
    }
    return serveFile(req, res, url);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    if (error.status) return json(res, error.status, { error: error.message });
    console.error('Request failed:', error);
    return json(res, 500, { error: 'The request could not be completed.' });
  }
});

io = new SocketIOServer(server, { serveClient: true });
io.use((socket, next) => {
  const origin = socket.handshake.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== socket.handshake.headers.host) return next(new Error('Request origin is not allowed.'));
    } catch {
      return next(new Error('Request origin is not allowed.'));
    }
  }
  const user = getUser(socket.request);
  if (!user) return next(new Error('Sign in to connect to chat.'));
  socket.data.user = user;
  next();
});

function getPresenceAudience(userId) {
  const friends = db.prepare(`
    SELECT CASE WHEN requester_id = ? THEN recipient_id ELSE requester_id END AS userId
    FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR recipient_id = ?)
  `).all(userId, userId, userId);
  const peers = db.prepare(`
    SELECT DISTINCT CASE WHEN sender_id = ? THEN recipient_id ELSE sender_id END AS userId
    FROM direct_messages WHERE sender_id = ? OR recipient_id = ?
  `).all(userId, userId, userId);
  const audience = [...new Set([...friends, ...peers].map(row => row.userId).filter(id => id !== userId))];
  return new Set(audience.filter(peerId => !db.prepare(`SELECT 1 FROM blocks WHERE
    (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
    .get(userId, peerId, peerId, userId)));
}

function publishPresence(userId, online) {
  for (const audienceId of getPresenceAudience(userId)) {
    emitToUser(audienceId, 'presence:update', {
      userId,
      online,
      lastSeenAt: online ? null : db.prepare('SELECT last_seen_at AS lastSeenAt FROM users WHERE id = ?').get(userId)?.lastSeenAt
    });
  }
}

io.on('connection', socket => {
  const user = socket.data.user;
  socket.join(`user:${user.id}`);
  if (!presenceSockets.has(user.id)) presenceSockets.set(user.id, new Set());
  const sockets = presenceSockets.get(user.id);
  const wasOffline = sockets.size === 0;
  sockets.add(socket.id);
  if (wasOffline) publishPresence(user.id, true);
  for (const peerId of getPresenceAudience(user.id)) {
    if (!presenceSockets.has(peerId)) continue;
    socket.emit('presence:update', { userId: peerId, online: true, lastSeenAt: null });
  }
  // A connected recipient device is the delivery boundary for queued messages.
  markRecipientMessagesDelivered(user.id);

  socket.on('typing:start', payload => {
    const recipientId = String(payload?.recipientId || '');
    if (!recipientId || recipientId === user.id) return;
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(recipientId)) return;
    if (db.prepare(`SELECT 1 FROM blocks WHERE
      (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
      .get(user.id, recipientId, recipientId, user.id)) return;
    const timerKey = `${user.id}:${recipientId}`;
    const existingTimer = typingTimers.get(timerKey);
    if (existingTimer) clearTimeout(existingTimer.timer);
    const timer = setTimeout(() => {
      typingTimers.delete(timerKey);
      emitToUser(recipientId, 'typing:stop', {
        userId: user.id,
        conversationId: conversationIdFor(user.id, recipientId)
      });
    }, 2500);
    timer.unref();
    typingTimers.set(timerKey, { timer, senderId: user.id, recipientId });
    emitToUser(recipientId, 'typing:start', {
      userId: user.id,
      displayName: user.displayName,
      conversationId: conversationIdFor(user.id, recipientId)
    });
  });

  socket.on('typing:stop', payload => {
    const recipientId = String(payload?.recipientId || '');
    if (!recipientId || recipientId === user.id) return;
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(recipientId)) return;
    if (db.prepare(`SELECT 1 FROM blocks WHERE
      (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
      .get(user.id, recipientId, recipientId, user.id)) return;
    const timerKey = `${user.id}:${recipientId}`;
    const existingTimer = typingTimers.get(timerKey);
    if (existingTimer) clearTimeout(existingTimer.timer);
    typingTimers.delete(timerKey);
    emitToUser(recipientId, 'typing:stop', {
      userId: user.id,
      conversationId: conversationIdFor(user.id, recipientId)
    });
  });

  socket.on('conversation:open', payload => {
    const peerId = String(payload?.peerId || '');
    if (!peerId || peerId === user.id) return;
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(peerId)) return;
    if (db.prepare(`SELECT 1 FROM blocks WHERE
      (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
      .get(user.id, peerId, peerId, user.id)) return;
    markConversationSeen(user.id, peerId);
  });

  socket.on('disconnect', () => {
    for (const [timerKey, typing] of typingTimers) {
      if (typing.senderId !== user.id) continue;
      clearTimeout(typing.timer);
      typingTimers.delete(timerKey);
      emitToUser(typing.recipientId, 'typing:stop', {
        userId: user.id,
        conversationId: conversationIdFor(user.id, typing.recipientId)
      });
    }
    const activeSockets = presenceSockets.get(user.id);
    if (!activeSockets) return;
    activeSockets.delete(socket.id);
    if (activeSockets.size) return;
    presenceSockets.delete(user.id);
    db.prepare(`UPDATE users SET last_seen_at = datetime('now') WHERE id = ?`).run(user.id);
    publishPresence(user.id, false);
  });
});

const port = Number(process.env.PORT || 3001);
const configuredHost = String(process.env.HOST || '').trim();
const bindHostCandidate = process.env.BIND_HOST ||
  (/^(?:https?:\/\/|[^./:\s]+(?:\.[^./:\s]+)+)/i.test(configuredHost) ? '' : configuredHost);
const host = bindHostCandidate || '0.0.0.0';
server.listen(port, host, () => {
  console.log(`SEBEI 360 MEDIA running at http://localhost:${port}`);
  if (host === '0.0.0.0') {
    for (const addresses of Object.values(os.networkInterfaces())) {
      for (const address of addresses || []) {
        if (address.family === 'IPv4' && !address.internal) {
          console.log(`On this Wi-Fi: http://${address.address}:${port}`);
        }
      }
    }
  }
  if (process.env.NEWS_REFRESH_DISABLED !== '1') {
    refreshNewsFeeds().then(result => {
      console.log(`News feeds checked: ${result.checked}; new headlines: ${result.newItems}; failed feeds: ${result.failedSources}`);
    }).catch(error => console.error('Automatic news refresh failed:', error));
    const refreshTimer = setInterval(() => {
      refreshNewsFeeds().then(result => {
        console.log(`News feeds checked: ${result.checked}; new headlines: ${result.newItems}; failed feeds: ${result.failedSources}`);
      }).catch(error => console.error('Automatic news refresh failed:', error));
    }, newsRefreshMilliseconds);
    refreshTimer.unref();
  }
  if (process.env.SPORTS_REFRESH_DISABLED !== '1') {
    const sportsJob = db.prepare('SELECT enabled, interval_seconds AS intervalSeconds FROM automation_jobs WHERE id = ?').get('sports');
    if (sportsJob?.enabled) {
      refreshSports().catch(error => console.error('Initial sports refresh failed:', error));
      const sportsTimer = setInterval(() => {
        const current = db.prepare('SELECT enabled FROM automation_jobs WHERE id = ?').get('sports');
        if (current?.enabled) refreshSports().catch(error => console.error('Scheduled sports refresh failed:', error));
      }, Math.max(60, sportsJob.intervalSeconds) * 1000);
      sportsTimer.unref();
    }
  }
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

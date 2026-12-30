# SEBEI 360 MEDIA

## Official brand identity

The coordinated visual identity uses a digital 360 globe, electric-blue navigation lines, metallic-gold orbit and deep-navy field:

- Standalone app icon: `icons\icon.svg` (with install-size PNG variants in `icons\`).
- Corporate logo: `branding\sebei-360-media-logo.svg` and `branding\sebei-360-media-logo.png`, including the official slogan and Sebei, Uganda origin.
- The new globe mark is used in the web header, desktop startup screen, Control Room and installable app icons. Android startup screens use the matching navy-and-gold identity.

## Run locally

Requires Node.js 22.13 or newer. No package installation is needed.

```powershell
npm.cmd start
```

Open [http://localhost:3001](http://localhost:3001). Serve the site through this server so SEBEI Chat can reach its API; opening `index.html` directly will not work for sign-in or saved data.

The SQLite database is created at `data/connect.sqlite`. Set `PORT` or `CONNECT_DB_PATH` to change the server port or database location. The `data` directory is ignored by Git.

The site is also a Progressive Web App (PWA): use the Install button in the header or your browser's install menu to add it to Windows or Android. The Offline Centre's **Download all for offline** action caches the app shell and downloads every listed Bible translation and the English dictionary. Browser-local files, notes, tasks, calendar data, and office drafts remain on that device. App updates are checked when the device reconnects and reload after activation. Posts, accounts, chat and friend discovery, live feeds, maps, AI, cloud sync, and YouTube playback still require a connection; caching cannot make remote services live offline.

The workspace provides compact responsive application navigation, movable/resizable desktop app windows, keyboard search (`Ctrl+K`), and a locally persisted dark/light theme. The Files app stores imported files and folders in IndexedDB for offline access, with search, sorting, previews, favorites, rename/move/copy, trash/restore, and Writer/Spreadsheet/Presentation handoff. Server sync is opt-in, requires sign-in and a connection, and the cloud file endpoint accepts files up to 5 MB. Office document drafts save locally; linked Writer, spreadsheet, and presentation files update their local File Manager copy. Notes, tasks, and calendar data are stored in browser IndexedDB; Office documents and workbooks use browser local storage drafts. SEBEI MEDIA PLAYER handles selected device audio/video, playlists, queue and recent history, plus full-length SEBEI 360 MEDIA audio recordings published by Control Room. Authorized SEBEI recordings can be downloaded from the player; Apple Search API results are discovery links only, and preview clips are never played or downloaded in the app. YouTube videos remain in the official 360 Watch integration; this app does not download third-party videos. Browser format support, full-screen video, and background audio depend on the browser and operating system.

The Offline Centre offers eight complete public-domain English Bible translations (KJV, ASV, BBE, BSB, Darby, Douay-Rheims, WEB, and WEB British Edition) and the English WordNet dictionary. Download individual items or all listed resources while online to read, search, bookmark, and make notes offline. The KJV data is bundled locally; the other editions are downloaded from the public-domain `seven1m/open-bibles` collection on GitHub and require an internet connection for the initial download. Use **Check for app updates** in the Offline Centre when you want to check immediately; automatic checks also run when the device reconnects.

Music uploads require the separate Control Room administrator session and an explicit rights confirmation. The server accepts MP3, M4A, AAC, WAV, FLAC, OGG, and Opus files up to 250 MB; it stores them outside the public web root, keeps duration metadata read from the selected file, and streams published recordings with HTTP byte-range seeking. Set `MEDIA_FILES_PATH` to a persistent private directory when the default `data\authorized-media` location is unsuitable. Only upload recordings SEBEI 360 MEDIA owns or has permission to stream.

360 Watch preserves the configured SEBEI 360 MEDIA YouTube channel integration and plays inside the app through YouTube's official IFrame Player API; its Browse YouTube button opens the official service for other creators and categories. Playback, ads, embedding restrictions, age limits, and availability remain controlled by YouTube and each video owner; the app does not download videos from third-party services. The AI and Personal Cloud studios remain provider-dependent; the Music Studio's tone generator is local-only. The AI chat requires server provider configuration. Offline mode supports the cached app shell, locally stored workspaces, and resources explicitly downloaded in the Offline Centre; music uploads, catalog searches, accounts, chat, news feeds, and YouTube video playback require a connection.

To preview the site on a phone on the same Wi-Fi, run the server and use the `On this Wi-Fi` address it prints. This private HTTP mode is for development only. Public access and PWA installation require a deployed HTTPS URL; `render.yaml` provides a Render service template, but deployment and domain setup must be completed in the hosting account.

## Control Room and news

Open `/control-room` for the separate administrator sign-in. It uses its own database table, HTTP-only session cookie, and password—not the member login. The initial local credential is temporary; the first sign-in requires a new password of at least 12 characters. The password is stored as a salted scrypt hash in the ignored local `.env` file and in SQLite, never in the browser or source files.

The Control Room can publish attributed app stories, add news sources, configure RSS/Atom feed URLs, enable or pause feeds, and refresh feeds immediately. Enabled feeds are polled every 15 minutes. The homepage refreshes its headline view every five minutes. It displays publisher headlines and short excerpts with attribution and a link to the original story; it does not republish full articles. Only sources with a public, accessible feed update automatically. Some listed outlets restrict feeds or do not expose one; add an official feed URL or leave that source paused.

For a fresh copy, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup-control-room.ps1` before the first server start to configure a new administrator password. The script prompts for the password without echoing it and writes only a scrypt hash to `.env`. Never commit `.env`; `.env.example` contains placeholders only.

## SEBEI Chat and network features

- Account registration, sign-in, sign-out, and persistent HTTP-only sessions.
- Passwords hashed with Node's scrypt; email and username uniqueness enforced by SQLite.
- Persistent public text posts, comments, likes, shares, saves, and follows.
- Public feed and people suggestions.
- Latest public uploads from the SEBEI 360 MEDIA YouTube channel, refreshed every five minutes and playable from the Watch section.
- Responsive Watch search and channel categories, the official YouTube embedded player and uploads playlist, and current YouTube metadata.
- A persistent full-length music player for device-selected files and Control Room-published authorized tracks, with seeking, queue, playlists, shuffle, repeat, volume, and optional recent history.
- Separate administrator Control Room and automatically refreshed, attributed news headlines.
- SEBEI 360 Discover refreshes administrator-approved RSS feeds on the first search and at most every five minutes, then searches their real published headlines alongside SEBEI editorial stories, public community posts, and member profiles through `GET /api/discover?q=...&topic=...`. Feed refresh status and unavailable sources are included in each response. Search terms stay on the SEBEI server; no third-party search provider is used.
- The home dashboard and single application navigation link to existing application sections and tools.
- Music discovery uses the official Apple Search API through `GET /api/music/search?q=...&genre=...`, with a short-lived server cache and HTTPS provider URLs. Results are not playable previews. `GET /api/music/tracks?q=...` lists and searches full-length SEBEI recordings; audio is served from `/api/music/tracks/:id/audio` with HTTP range support and an attachment download option. Uploads and deletion are restricted to authenticated Control Room administrators.

Discover searches approved RSS feeds and SEBEI 360 content. Its live-news coverage depends on administrators configuring usable feed URLs; it is not a general-purpose web search engine, and departments without relevant feeds may have limited results.

The workspace includes browser-local notes and tasks, text export and print/PDF output, a local image editor, local audio pattern playback, browser camera recording, authenticated server-backed file storage, and provider-compatible AI chat. Files and Tools are available from the main application navigation. The Tools app includes existing calendar, scientific calculator, currency, translation, and map features plus offline unit conversion, password generation, and word/character counting. SEBEI Chat persists messages through REST and uses Socket.IO for live delivery, sent/delivered/seen receipts, presence, and typing indicators. Members can start chats by registered E.164 phone number (Uganda `+256` is assumed when omitted), discover people by name, username, or phone, and manage message and friend requests. The SQLite schema upgrade is applied automatically at startup; its one-time SQL equivalent is in `migrations\20261217_chat_social.sql`.

The Intelligence Tools workspace includes OpenStreetMap place search and OSRM route estimates, plus an AI-backed translator with local translation history. Map search and routing require a connection and follow the public services' usage limits; location requests require device permission. Search terms and route coordinates go to OpenStreetMap/OSRM. Translation requires a signed-in account and a configured AI provider; entered text is sent to that provider and translation history is stored locally. No offline translation model is bundled; the existing English dictionary remains available through the Offline Centre.

To enable Gemini AI chat locally, set `GEMINI_API_KEY` in the root `.env` file; the server loads it with `dotenv` before initializing providers and logs only whether the key is configured. Hosting should supply the key through its private environment/secret manager. The Gemini backend uses `gemini-2.5-flash` with Google Search grounding through the Interactions API. The implementation is isolated in `gemini-backend.js`. The existing OpenAI-compatible backend remains available as a fallback when Gemini is not configured: set `AI_API_URL`, `AI_API_KEY`, and optionally `AI_MODEL`, with an HTTPS `/chat/completions` endpoint. Never put provider keys in browser code, Capacitor configuration, the APK, or source control. The status and chat APIs do not return keys. If a key has been pasted into a chat or other public place, revoke it and create a replacement before deployment.

Server-backed files are stored below `CLOUD_FILES_PATH` and are limited to 5 MB per upload. Mount the containing `/var/lib/sebei360` directory as persistent storage.

The included `supabase-schema.sql` is a schema/RLS starting point for a future Supabase migration; it does not replace or automatically migrate the existing SQLite data.

Do not deploy this local starter as a production service without HTTPS, database backups, antivirus-controlled file handling, malware scanning, operational monitoring, rate limits, and an appropriate production hosting setup.

Run the backend integration test with:

```powershell
npm.cmd test
```

## Hosting deployment

The included `Dockerfile` is suitable for a Node.js container host. It creates the data directory and runs the server on the host and port provided by the platform.

```powershell
docker build -t sebei360-media .
docker run --rm -p 3001:3001 -v sebei360-data:/var/lib/sebei360 sebei360-media
```

For a Linux host/container, use `/var/lib/sebei360/connect.sqlite` as the database path and mount `/var/lib/sebei360` as persistent storage. Example:

```bash
docker run --rm -p 3001:3001 \
  -e NODE_ENV=production \
  -e PORT=3001 \
  -e CONNECT_DB_PATH=/var/lib/sebei360/connect.sqlite \
  -e CONTROL_ROOM_NAME='Mark Kissa' \
  -e CONTROL_ROOM_EMAIL='<configured-email>' \
  -e CONTROL_ROOM_PASSWORD_HASH='<scrypt-salt-and-hash>' \
  -e CONTROL_ROOM_MUST_CHANGE_PASSWORD=true \
  -v sebei360-data:/var/lib/sebei360 \
  sebei360-media
```

The hosting platform must provide:

- HTTPS with a valid certificate.
- Persistent disk for `CONNECT_DB_PATH`; do not use ephemeral container storage.
- `PORT` and `HOST=0.0.0.0` environment variables, or accept the included defaults.
- `PUBLIC_URL` when Shopify OAuth callback links must use a public HTTPS origin.
- The four `CONTROL_ROOM_*` environment variables for administrator access.
- A backup process for the SQLite database and regular restore tests.
- `GEMINI_API_KEY` as a private environment value to enable Gemini AI with `gemini-2.5-flash`. Alternatively, configure the OpenAI-compatible `AI_API_URL` and `AI_API_KEY`; `AI_MODEL` defaults to `gpt-4o-mini`.

The `GET /api/health` endpoint is available for platform health checks. `render.yaml` provides an example Render deployment with a persistent disk.

## Installable desktop and mobile apps

The project includes three installation options:

- **Android APK:** `android\app\build\outputs\apk\debug\app-debug.apk`
- **Android download:** `downloads\SEBEI-360-MEDIA.apk` (refreshed after a successful mobile build).
- **Windows installer:** `downloads\SEBEI-360-MEDIA-Setup.exe` (published after a successful desktop build).
- **Browser/PWA:** use the Install button in the header on a supported HTTPS deployment or in a compatible Chromium browser.

The Android APK connects to the configured server URL instead of bundling the backend. For internet use, configure the APK with the deployed HTTPS URL, not a local/private IP address.

On Android, the Files workspace can browse shared storage after the user explicitly grants the special “All files access” permission in Android Settings. It lists files locally and does not scan on launch or upload them. Android still restricts system partitions and other apps’ private data; Google Play distribution also requires eligibility and a permission declaration. Browser and desktop builds keep their existing file-picker behavior.

The in-app **Install** button shows only native installer packages that exist on the server. Downloads are streamed as attachments: Android uses the system Download Manager, Electron saves them in the signed-in user's Downloads folder, and a regular browser uses its configured download folder. Android downloads appear in Android's Downloads collection and a completed APK still requires the user's installation confirmation. The Windows installer is published after `npm.cmd run desktop:build` succeeds. PWA installation adds the web app through the browser and does not download an APK or Windows installer.

The project is one integrated app with multiple workspaces; there are not separate installers for each workspace. The Windows app already installed on a device does not offer a copy of its own setup installer unless that installer has also been published by the server.

## Current Watch and Chat capabilities

Watch plays public videos from the configured SEBEI 360 YouTube channel inside the Watch page using YouTube's official IFrame Player API. Search filters the channel videos currently loaded by the configured feed or YouTube Data API. Signed-in users can save videos to Watch Later, record videos when YouTube reports playback, like videos, and comment. Playback restrictions and availability are determined by YouTube and the video owner.

SEBEI Chat uses registered accounts for text posts, reactions, comments, shares, saves, follows, private messages, member discovery, and friend requests with accept, decline, cancel, and remove actions. Suggestions exclude current users, friends, pending requests, blocked members, and legacy seeded sample accounts. Existing records are preserved; seeded sample content is created only in the isolated test environment.

Group conversations, direct media and voice messages, profile editing and pictures, stories, notification delivery, creator subscriptions, and engagement-based video recommendations are not implemented yet. Media composer controls remain disabled rather than implying those uploads work.

To build an internet-connected Android APK:

1. Deploy the backend to an HTTPS host and configure its AI provider secrets in the host's environment settings.
2. Set the APK's server URL to that public HTTPS address:

```powershell
.\configure-mobile-access.ps1 -ServerUrl 'https://<your-public-hostname>'
npm.cmd run mobile:sync
.\build-mobile.ps1
```

The source configuration intentionally contains no server URL. The build script refuses to produce an APK until an HTTPS backend has been configured, preventing an installer from silently targeting a stale private LAN address. For same-Wi-Fi development only, configure a private HTTP URL and run `.\build-mobile.ps1 -AllowLocalDevelopmentServer`. Do not distribute that development APK.

3. Install the generated APK on Android and sign in. HTTP configuration is rejected for public hosts; local/private HTTP is limited to explicit development use. HTTPS configuration does not open an inbound Windows firewall port.

Do not set `ALLOW_INSECURE_LOCAL=1` on a public deployment.

To rebuild the Windows installer, run `npm.cmd run desktop:build`. The installer stores application data in the Windows user profile and runs the backend locally on `127.0.0.1:4310`.

## Intelligence tools and external providers

The 360 Intelligence Tools app includes an offline IndexedDB calendar, world clock, Math.js scientific calculator, local prediction methods, cached exchange rates and cached public holidays. Live currency and holiday providers are used through server-side routes; the browser never receives provider credentials.

The official YouTube channel is available through the public channel feed without a key. To enable full YouTube Data API v3 metadata and channel playlist synchronization, create a Google API key with YouTube Data API v3 enabled and set `YOUTUBE_API_KEY` in the server environment. Do not place the key in browser code or commit it to `.env`.

The default live exchange-rate provider is ExchangeRate-API's open endpoint. The default public-holiday provider is Nager.Date. Their terms, availability and update schedules remain provider-controlled. Cached values are clearly labeled offline and are never presented as live.

## Sports and Gospel automation

360 SPORTS extends the existing Sports section and API-Football integration. The server validates and normalizes provider fixtures, displays live/in-progress status separately from completed results, supports date/league filters, renders league tables, and offers provider-backed match events, statistics, lineups, player statistics, recent form, head-to-head and team-statistics when the API plan returns them. Match details are fetched on demand and cached; unavailable provider data is identified rather than filled with estimates. Every result shows API-Football attribution and its provider update time. The default timezone is `Africa/Kampala`; the dashboard can display other supported timezones.

Set `SPORTS_API_KEY` in the server or hosting secret manager. Do not enter provider keys in the browser or commit them. The default automatic sports refresh floor is 900 seconds (`SPORTS_MIN_REFRESH_SECONDS`); adjust it only after confirming the API-Sports plan's request quotas. Provider calls are cached, in-flight fixture requests are coalesced, and the admin-only Control Room shows configured competitions, last update, and quota headers when supplied by API-Football. Administrators can add a competition by its API-Football ID; the server verifies the ID and season with the provider before saving it in SQLite. API credentials remain environment-managed and are never returned by status endpoints.

Use the authenticated Control Room to manage active competitions and seasons, refresh schedules and integration health. If the provider is unavailable, the dashboard clearly marks the last verified cache as delayed; it never relabels a previous result as live. `SPORTS_API_URL` must be HTTPS outside local integration tests. Without an API key the app reports that provider-backed data is unavailable and does not substitute sample fixtures.

SEBEI SPORTS AI uses the server-side Gemini integration and adds only provider-verified sports data to its analysis context. Configure `GEMINI_API_KEY`; the backend uses `gemini-2.5-flash`. Predictions are labeled as estimates; absent statistics are not invented. Google Search grounding is available for current news/context, and only citations returned by Gemini's grounding response are displayed. Sports news headlines use existing administrator-approved RSS/Atom feeds in the Sports category and retain their publisher links and publication dates. The AI endpoint requires a signed-in member and shares the existing per-user AI request limit.

Live scores and Gemini analysis require the corresponding server secrets and have not been verified by the isolated provider-mock tests. Those tests use only a local mock provider and do not represent real sports data.

Gospel & Christian items are sourced from configured RSS/Atom feeds and retain publisher attribution and original links. Add approved feeds in Control Room; no Bible passages, church announcements or Christian news are fabricated.

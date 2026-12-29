'use strict';

(() => {
  const musicDatabase = new Promise((resolve, reject) => {
    const request = indexedDB.open('sebei360-music-library', 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('tracks')) database.createObjectStore('tracks', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('playlists')) database.createObjectStore('playlists', { keyPath: 'id' });
      if (!database.objectStoreNames.contains('recent')) database.createObjectStore('recent', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open the local music library.'));
  });
  const audio = document.getElementById('musicAudio');
  const video = document.getElementById('musicVideo');
  let activeMedia = audio;
  const mini = document.getElementById('musicMiniPlayer');
  const sessionFiles = new Map();
  const objectUrls = new Map();
  let localTracks = [];
  let playlists = [];
  let recentTracks = [];
  let queue = [];
  let queueIndex = -1;
  let selectedPlaylistId = '';
  let currentTrack = null;
  let currentObjectUrl = null;
  let shuffleEnabled = false;
  let repeatMode = 'off';
  let mediaAppLoaded = false;
  let searchGeneration = 0;
  let activeTab = 'library';

  function storeRequest(storeName, mode, operation) {
    return musicDatabase.then(database => new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Unable to access local music data.'));
      transaction.onabort = () => reject(transaction.error || new Error('Local music storage operation was cancelled.'));
    }));
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }

  function isVideoFile(file) {
    return file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
  }

  function isVideoTrack(track) {
    return track.mediaType === 'video' || track.mimeType?.startsWith('video/') ||
      /\.(mp4|webm|mov|m4v|ogv)$/i.test(track.fileName || '');
  }

  function syncVideoPlayerVisibility() {
    const showVideo = Boolean(currentTrack && isVideoTrack(currentTrack));
    video.controls = showVideo;
    video.hidden = !showVideo;
    const slot = document.getElementById('musicVideoSlot');
    const fullscreenButton = document.getElementById('musicVideoFullscreen');
    if (showVideo && slot) slot.append(video);
    if (fullscreenButton) fullscreenButton.hidden = !showVideo;
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function updateMini() {
    if (!currentTrack) {
      mini.hidden = true;
      return;
    }
    mini.hidden = false;
    document.getElementById('musicMiniTitle').textContent = currentTrack.title;
    document.getElementById('musicMiniArtist').textContent =
      `${currentTrack.artist}${currentTrack.source === 'owned' ? ' · SEBEI 360 MEDIA' : ' · Device library'}`;
    document.getElementById('musicMiniArtwork').src = currentTrack.artworkUrl || '/icons/icon.svg';
    document.getElementById('musicMiniPlay').textContent = activeMedia.paused ? '▶' : 'Ⅱ';
    document.getElementById('musicMiniPlay').setAttribute('aria-label', activeMedia.paused ? 'Play' : 'Pause');
    document.getElementById('musicMiniCurrent').textContent = formatTime(activeMedia.currentTime);
    document.getElementById('musicMiniDuration').textContent = formatTime(activeMedia.duration || currentTrack.duration || 0);
    document.getElementById('musicMiniSeek').value = activeMedia.duration
      ? String(Math.round(activeMedia.currentTime / activeMedia.duration * 1000))
      : '0';
    document.getElementById('musicMiniShuffle').classList.toggle('active', shuffleEnabled);
    document.getElementById('musicMiniShuffle').setAttribute('aria-pressed', String(shuffleEnabled));
    document.getElementById('musicMiniRepeat').textContent =
      repeatMode === 'one' ? 'Repeat one' : repeatMode === 'all' ? 'Repeat all' : 'Repeat off';
  }

  function setStatus(message) {
    const status = document.getElementById('musicStatus');
    if (status) status.textContent = message;
    const miniStatus = document.getElementById('musicMiniStatus');
    if (miniStatus) miniStatus.textContent = message;
  }

  function updateNowPlaying() {
    if (!currentTrack) return;
    const title = document.getElementById('musicNowTitle');
    const artist = document.getElementById('musicNowArtist');
    const artwork = document.getElementById('musicNowArtwork');
    if (!title || !artist || !artwork) return;
    title.textContent = currentTrack.title;
    artist.textContent = `${currentTrack.artist}${currentTrack.source === 'owned' ? ' · SEBEI 360 MEDIA' : ' · Device library'}`;
    artwork.src = currentTrack.artworkUrl || '/icons/icon.svg';
    artwork.classList.toggle('playing-disc', !activeMedia.paused);
    syncVideoPlayerVisibility();
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'SEBEI 360 MEDIA',
        artwork: currentTrack.artworkUrl ? [{ src: currentTrack.artworkUrl, sizes: '300x300', type: 'image/jpeg' }] : []
      });
      navigator.mediaSession.setActionHandler('play', () => activeMedia.play().catch(error => setStatus(error.message)));
      navigator.mediaSession.setActionHandler('pause', () => activeMedia.pause());
      navigator.mediaSession.setActionHandler('nexttrack', playNext);
      navigator.mediaSession.setActionHandler('previoustrack', playPrevious);
      navigator.mediaSession.setActionHandler('seekto', details => {
        if (Number.isFinite(details.seekTime)) activeMedia.currentTime = details.seekTime;
      });
    } catch (error) {
      console.warn('Some operating-system media controls are unavailable:', error);
    }
  }

  async function rememberRecent(track) {
    if (!document.getElementById('musicRememberHistory')?.checked) {
      recentTracks = [{ ...track, playedAt: Date.now() }, ...recentTracks.filter(item => item.id !== track.id)].slice(0, 20);
      renderRecent();
      return;
    }
    const recent = { ...track, playedAt: Date.now() };
    delete recent.blob;
    try {
      await storeRequest('recent', 'readwrite', store => store.put(recent));
      recentTracks = await storeRequest('recent', 'readonly', store => store.getAll());
      recentTracks.sort((a, b) => b.playedAt - a.playedAt);
      renderRecent();
    } catch (error) {
      setStatus(`Could not save listening history: ${error.message}`);
      console.error('Unable to save music listening history:', error);
    }
  }

  function getCurrentTrack() {
    return queue[queueIndex] || null;
  }

  async function playTrack(index, trackQueue = queue) {
    if (!trackQueue.length || index < 0 || index >= trackQueue.length) return;
    queue = trackQueue;
    queueIndex = index;
    const track = getCurrentTrack();
    if (track.source === 'online') {
      setStatus('Catalog discovery is not playable here. Open the licensed provider to listen to its available full track.');
      return;
    }
    let sourceUrl = track.source === 'owned' ? track.audioUrl : '';
    if (track.source === 'local') {
      let file = sessionFiles.get(track.id);
      if (!file && track.blob instanceof Blob) file = track.blob;
      if (!file) {
        try {
          const stored = await storeRequest('tracks', 'readonly', store => store.get(track.id));
          if (stored) file = stored.blob;
        } catch (error) {
          setStatus(`Could not load saved music: ${error.message}`);
          console.error('Unable to load saved music file:', error);
          return;
        }
      }
      if (!file) {
        setStatus('This file was not saved on this device. Select it again to play.');
        return;
      }
      sourceUrl = objectUrls.get(track.id) || URL.createObjectURL(file);
      objectUrls.set(track.id, sourceUrl);
    }
    if (!sourceUrl) {
      setStatus('This track has no available full-length audio source.');
      return;
    }
    const nextMedia = isVideoTrack(track) ? video : audio;
    if (activeMedia !== nextMedia) activeMedia.pause();
    activeMedia = nextMedia;
    currentTrack = track;
    syncVideoPlayerVisibility();
    if (currentObjectUrl && currentObjectUrl !== sourceUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      for (const [id, url] of objectUrls) if (url === currentObjectUrl) objectUrls.delete(id);
    }
    currentObjectUrl = track.source === 'local' ? sourceUrl : null;
    activeMedia.src = sourceUrl;
    activeMedia.load();
    updateNowPlaying();
    updateMini();
    updateMediaSession();
    setStatus(track.source === 'owned'
      ? 'Loading the full authorized SEBEI 360 MEDIA recording…'
      : isVideoTrack(track)
        ? 'Loading the video file selected from this device…'
        : 'Loading the full audio file selected from this device…');
    rememberRecent(track);
    try {
      await activeMedia.play();
    } catch (error) {
      if (error.name === 'AbortError' && (activeMedia.paused || currentTrack?.id !== track.id)) {
        updateMini();
        return;
      }
      if (error.name === 'NotAllowedError') {
        setStatus('Your browser blocked automatic playback. Tap Play in the mini-player to begin.');
      } else {
        setStatus(`Unable to play this file in the browser: ${error.message}`);
        console.error('Music playback failed:', error);
      }
    }
  }

  function playPrevious() {
    if (!queue.length) return;
    if (activeMedia.currentTime > 3) {
      activeMedia.currentTime = 0;
      return;
    }
    playTrack(queueIndex > 0 ? queueIndex - 1 : repeatMode === 'all' ? queue.length - 1 : 0);
  }

  function playNext() {
    if (!queue.length) return;
    if (shuffleEnabled && queue.length > 1) {
      let next = queueIndex;
      while (next === queueIndex) next = Math.floor(Math.random() * queue.length);
      playTrack(next);
      return;
    }
    if (queueIndex + 1 < queue.length) return playTrack(queueIndex + 1);
    if (repeatMode === 'all') return playTrack(0);
    activeMedia.pause();
    activeMedia.currentTime = 0;
    updateMini();
  }

  function queueTrack(track, tracks) {
    const list = tracks || [track];
    const index = list.findIndex(item => item.id === track.id);
    playTrack(index < 0 ? 0 : index, list);
  }

  function renderTrackRows(container, tracks, sourceLabel) {
    container.replaceChildren();
    if (!tracks.length) {
      const empty = document.createElement('p');
      empty.className = 'music-empty';
      empty.textContent = sourceLabel;
      container.append(empty);
      return;
    }
    for (const track of tracks) {
      const row = document.createElement('article');
      row.className = 'music-track-row';
      row.dataset.musicTrackId = track.id;
      const artwork = document.createElement('img');
      artwork.src = track.artworkUrl || '/icons/icon.svg';
      artwork.alt = '';
      artwork.loading = 'lazy';
      artwork.addEventListener('error', () => { artwork.src = '/icons/icon.svg'; }, { once: true });
      const info = document.createElement('div');
      info.className = 'music-track-info';
      const title = document.createElement('strong');
      title.textContent = track.title;
      const artist = document.createElement('span');
      artist.textContent = `${track.artist || 'Unknown artist'}${track.album ? ` · ${track.album}` : ''}${track.duration ? ` · ${formatTime(track.duration)}` : ''}`;
      info.append(title, artist);
      const actions = document.createElement('div');
      actions.className = 'music-track-buttons';
      if (track.source !== 'online') {
        const play = document.createElement('button');
        play.type = 'button';
        play.textContent = 'Play';
        play.addEventListener('click', () => queueTrack(track, tracks));
        actions.append(play);
        const queueButton = document.createElement('button');
        queueButton.type = 'button';
        queueButton.textContent = 'Queue';
        queueButton.addEventListener('click', () => addToQueue(track));
        actions.append(queueButton);
      }
      if (track.source === 'online' && track.providerUrl) {
        const provider = document.createElement('a');
        provider.href = track.providerUrl;
        provider.target = '_blank';
        provider.rel = 'noopener noreferrer';
        provider.textContent = 'Open service';
        provider.className = 'music-action';
        actions.append(provider);
      }
      if (track.source === 'owned' && track.audioUrl) {
        const download = document.createElement('a');
        download.href = `${track.audioUrl}?download=1`;
        download.textContent = 'Download';
        download.className = 'music-action';
        actions.append(download);
      }
      if (track.source !== 'online') {
        const add = document.createElement('button');
        add.type = 'button';
        add.textContent = 'Add to playlist';
        add.addEventListener('click', () => addTrackToPlaylist(track));
        actions.append(add);
      }
      row.append(artwork, info, actions);
      container.append(row);
    }
  }

  function renderLocalTracks() {
    const search = document.getElementById('musicLocalSearch');
    const list = document.getElementById('musicLocalList');
    if (!search || !list) return;
    const term = search.value.trim().toLowerCase();
    const visible = localTracks.filter(track =>
      `${track.title} ${track.artist} ${track.album} ${track.fileName || ''}`.toLowerCase().includes(term));
    renderTrackRows(list, visible, 'Choose files from your device to build your private library. SEBEI 360 never scans local storage.');
    const selector = document.getElementById('musicPlaylistSelect');
    const selected = selector.value;
    selector.replaceChildren(new Option('Choose playlist…', ''));
    for (const playlist of playlists) selector.append(new Option(playlist.name, playlist.id));
    if (playlists.some(playlist => playlist.id === selected)) selector.value = selected;
    document.getElementById('musicLocalCount').textContent =
      `${visible.length} selected track${visible.length === 1 ? '' : 's'} · browser-supported formats`;
  }

  async function loadAuthorizedTracks(query = '') {
    const list = document.getElementById('musicOwnedList');
    const status = document.getElementById('musicOwnedStatus');
    if (!list || !status) return;
    status.textContent = query ? 'Searching SEBEI 360 MEDIA recordings…' : 'Loading authorized SEBEI 360 MEDIA recordings…';
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      const response = await fetch('/api/music/tracks' + (params.size ? `?${params}` : ''));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The SEBEI music library is unavailable.');
      renderTrackRows(list, data.tracks, 'No authorized full-length SEBEI 360 MEDIA recordings are published yet.');
      status.textContent = `${data.tracks.length} authorized full-length recording${data.tracks.length === 1 ? '' : 's'} available.`;
    } catch (error) {
      list.replaceChildren();
      status.textContent = error.message || 'The SEBEI music library is temporarily unavailable.';
      console.error('Unable to load authorized SEBEI music:', error);
    }
  }

  function addToQueue(track) {
    if (track.source === 'online') {
      setStatus('Only full-length authorized audio can be added to the playback queue.');
      return;
    }
    queue.push(track);
    if (queueIndex < 0 && !currentTrack) playTrack(0, queue);
    else renderQueue();
    setStatus(`Added “${track.title}” to the playback queue.`);
  }

  function renderRecent() {
    const container = document.getElementById('musicRecentList');
    if (!container) return;
    renderTrackRows(container, recentTracks.slice(0, 20),
      'Listening history is off. Turn on “Remember recent plays” to save history on this device.');
  }

  function renderPlaylists() {
    const container = document.getElementById('musicPlaylistList');
    if (!container) return;
    container.replaceChildren();
    if (!playlists.length) {
      container.append(createElement('p', 'music-empty', 'Create a playlist, then add selected songs from your device library.'));
      return;
    }
    for (const playlist of playlists) {
      const row = createElement('div', 'workspace-list-item music-playlist-item');
      const select = createElement('button', '', playlist.name);
      select.type = 'button';
      select.addEventListener('click', () => {
        selectedPlaylistId = playlist.id;
        document.getElementById('musicPlaylistSelect').value = playlist.id;
        const tracks = playlist.tracks || (playlist.trackIds || []).map(id => localTracks.find(track => track.id === id) ||
          recentTracks.find(track => track.id === id)).filter(Boolean);
        renderTrackRows(document.getElementById('musicPlaylistTracks'), tracks,
          'This playlist has no available tracks on this device. Some files may need to be selected again.');
      });
      const count = createElement('span', '', `${(playlist.tracks || playlist.trackIds || []).length} tracks`);
      const remove = createElement('button', '', 'Delete');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        try {
          await storeRequest('playlists', 'readwrite', store => store.delete(playlist.id));
          playlists = playlists.filter(item => item.id !== playlist.id);
          if (selectedPlaylistId === playlist.id) {
            selectedPlaylistId = '';
            document.getElementById('musicPlaylistTracks').replaceChildren();
          }
          renderPlaylists();
          renderLocalTracks();
        } catch (error) {
          setStatus(`Unable to delete playlist: ${error.message}`);
        }
      });
      row.append(select, count, remove);
      container.append(row);
    }
  }

  async function loadMusicData() {
    try {
      const [storedTracks, storedPlaylists, storedRecent] = await Promise.all([
        storeRequest('tracks', 'readonly', store => store.getAll()),
        storeRequest('playlists', 'readonly', store => store.getAll()),
        storeRequest('recent', 'readonly', store => store.getAll())
      ]);
      const sessionRecords = localTracks.filter(track => sessionFiles.has(track.id));
      localTracks = [...new Map([...storedTracks, ...sessionRecords].map(track => [track.id, track])).values()];
      playlists = storedPlaylists;
      recentTracks = storedRecent.sort((a, b) => b.playedAt - a.playedAt);
      renderLocalTracks();
      renderPlaylists();
      renderRecent();
      return true;
    } catch (error) {
      setStatus(`Local library unavailable: ${error.message}`);
      console.error('Unable to load music library:', error);
      return false;
    }
  }

  function addTrackToPlaylist(track) {
    const selector = document.getElementById('musicPlaylistSelect');
    const playlist = playlists.find(item => item.id === selector.value);
    if (!playlist) {
      setStatus('Choose a playlist, or create one first.');
      return;
    }
    playlist.tracks = playlist.tracks || [];
    if (playlist.tracks.some(item => item.id === track.id)) {
      setStatus('That track is already in this playlist.');
      return;
    }
    const savedTrack = { ...track };
    delete savedTrack.blob;
    delete savedTrack.file;
    playlist.tracks.push(savedTrack);
    playlist.trackIds = playlist.tracks.map(item => item.id);
    storeRequest('playlists', 'readwrite', store => store.put(playlist))
      .then(() => {
        setStatus(`Added “${track.title}” to ${playlist.name}.`);
        renderPlaylists();
      })
      .catch(error => {
        setStatus(`Unable to update playlist: ${error.message}`);
        console.error('Unable to update music playlist:', error);
      });
  }

  function filenameMetadata(file) {
    const name = file.name.replace(/\.[^.]+$/, '');
    const split = name.split(/\s+-\s+/, 2);
    return split.length === 2
      ? { artist: split[0].slice(0, 160), title: split[1].slice(0, 200) }
      : { artist: 'Unknown artist', title: name.slice(0, 200) || 'Untitled media' };
  }

  async function importFiles(fileList) {
    const remember = document.getElementById('musicRememberFiles').checked;
    const files = Array.from(fileList || []).filter(file =>
      file.type.startsWith('audio/') || /\.(mp3|wav|aac|flac|m4a|ogg|opus)$/i.test(file.name) || isVideoFile(file));
    if (!files.length) {
      setStatus('Select supported audio or video files from your device.');
      return;
    }
    for (const file of files) {
      const metadata = filenameMetadata(file);
      const track = {
        id: crypto.randomUUID(),
        source: 'local',
        mediaType: isVideoFile(file) ? 'video' : 'audio',
        fileName: file.name,
        title: metadata.title,
        artist: metadata.artist,
        album: '',
        artworkUrl: '',
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        duration: 0
      };
      sessionFiles.set(track.id, file);
      localTracks.unshift(track);
      if (remember) {
        try {
          await storeRequest('tracks', 'readwrite', store => store.put({ ...track, blob: file }));
        } catch (error) {
          setStatus(`“${file.name}” is available for this session, but could not be saved: ${error.message}`);
          console.error('Unable to persist selected media file:', error);
        }
      }
    }
    renderLocalTracks();
    setStatus(remember
      ? `${files.length} file${files.length === 1 ? '' : 's'} added. Files are stored only in this browser on this device.`
      : `${files.length} file${files.length === 1 ? '' : 's'} added for this session only. Choose “Remember selected files” to keep them on this device.`);
    document.getElementById('musicFilePicker').value = '';
  }

  async function searchCatalog(query, genre) {
    const list = document.getElementById('musicOnlineList');
    const status = document.getElementById('musicOnlineStatus');
    if (!list) return;
    const term = query.trim();
    if (term.length < 2) {
      status.textContent = 'Enter at least 2 characters to search provider metadata.';
      return;
    }
    const generation = ++searchGeneration;
    status.textContent = 'Searching Apple’s catalog for available music…';
    list.replaceChildren();
    try {
      const params = new URLSearchParams({ q: term });
      if (genre) params.set('genre', genre);
      const response = await fetch('/api/music/search?' + params.toString());
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Music search failed.');
      if (generation !== searchGeneration) return;
      const tracks = data.tracks.map(track => ({ ...track, source: 'online', duration: track.durationMilliseconds / 1000 }));
      renderTrackRows(list, tracks, 'No provider results matched this search. Try another artist or genre.');
      status.textContent = `${tracks.length} provider result${tracks.length === 1 ? '' : 's'} · ${data.notice}`;
    } catch (error) {
      if (generation !== searchGeneration) return;
      status.textContent = error.message || 'Music search is temporarily unavailable.';
      console.error('Music catalog search failed:', error);
    }
  }

  async function renderLibrary() {
    const root = document.getElementById('workspaceWindowContent');
    root.innerHTML = `
      <div class="music-app">
        <p class="music-empty">Play authorized SEBEI recordings and audio or video files selected from your device. Provider discovery never plays preview clips; online videos remain available in official 360 Watch.</p>
        <div class="workspace-inline"><button type="button" id="musicOpenWatch">OPEN 360 WATCH (YOUTUBE)</button></div>
        <div class="music-tabs" role="tablist" aria-label="Music library sections">
          <button type="button" class="music-tab active" data-music-tab="library" role="tab" aria-selected="true">Device library</button>
          <button type="button" class="music-tab" data-music-tab="sebei" role="tab" aria-selected="false">SEBEI music</button>
          <button type="button" class="music-tab" data-music-tab="discover" role="tab" aria-selected="false">Provider discovery</button>
          <button type="button" class="music-tab" data-music-tab="playlists" role="tab" aria-selected="false">Playlists & history</button>
          <button type="button" class="music-tab" data-music-tab="queue" role="tab" aria-selected="false">Queue</button>
        </div>
        <section data-music-panel="library">
          <h3 class="music-section-title">Your device media</h3>
          <form id="musicImportForm" class="workspace-form">
            <input id="musicFilePicker" type="file" accept="audio/*,video/mp4,video/webm,video/quicktime,video/x-m4v,.mp3,.wav,.aac,.flac,.m4a,.ogg,.opus,.mp4,.webm,.mov,.m4v,.ogv" multiple aria-label="Select audio or video files from this device">
            <label class="music-checkbox"><input type="checkbox" id="musicRememberFiles"> Remember selected files on this device</label>
            <label class="music-checkbox"><input type="checkbox" id="musicRememberHistory"> Remember recently played tracks on this device</label>
          </form>
          <p class="workspace-local-status" id="musicStatus" role="status">Supported formats depend on your browser and operating system. Imported files are never uploaded.</p>
          <div class="music-search"><input type="search" id="musicLocalSearch" placeholder="Search title, artist or album…" aria-label="Search device library"><button type="button" id="musicClearLibrary">CLEAR LIBRARY</button></div>
          <div class="workspace-inline"><span class="workspace-local-status" id="musicLocalCount"></span><select id="musicPlaylistSelect" aria-label="Choose playlist"><option value="">Choose playlist…</option></select></div>
          <div class="music-track-list" id="musicLocalList"></div>
          <h3 class="music-section-title">Now playing</h3>
          <div class="music-now-playing"><img id="musicNowArtwork" src="/icons/icon.svg" alt=""><div><strong id="musicNowTitle">Nothing playing</strong><span id="musicNowArtist">Choose device media or an authorized SEBEI recording.</span></div></div>
          <div class="music-video-slot" id="musicVideoSlot"></div>
          <button type="button" id="musicVideoFullscreen" hidden>FULL SCREEN VIDEO</button>
        </section>
        <section data-music-panel="sebei" hidden>
          <h3 class="music-section-title">SEBEI 360 MEDIA recordings</h3>
          <form class="music-search" id="musicOwnedSearchForm"><input type="search" id="musicOwnedSearch" maxlength="100" placeholder="Search songs and artists…" aria-label="Search SEBEI music"><button type="submit">SEARCH</button></form>
          <p class="workspace-local-status" id="musicOwnedStatus" role="status">Published, full-length authorized recordings only.</p>
          <div class="music-track-list" id="musicOwnedList"></div>
        </section>
        <section data-music-panel="discover" hidden>
          <h3 class="music-section-title">Online provider discovery</h3>
          <form class="music-search" id="musicSearchForm"><input type="search" id="musicSearchQuery" minlength="2" maxlength="100" placeholder="Search songs, artists and albums…" aria-label="Search online music"><button type="submit">SEARCH</button></form>
          <div class="music-genres" aria-label="Music genres">
            <button type="button" class="music-genre" data-music-genre="Afrobeats">Afrobeats</button>
            <button type="button" class="music-genre" data-music-genre="Afro-Pop">Afro-pop</button>
            <button type="button" class="music-genre" data-music-genre="Gospel">Gospel</button>
            <button type="button" class="music-genre" data-music-genre="Reggae">Reggae</button>
            <button type="button" class="music-genre" data-music-genre="Hip-Hop/Rap">Hip-hop</button>
            <button type="button" class="music-genre" data-music-genre="R&B/Soul">R&B</button>
            <button type="button" class="music-genre" data-music-genre="Classical">Classical</button>
            <button type="button" class="music-genre" data-music-genre="African">African</button>
            <button type="button" class="music-genre" data-music-genre="Pop">Pop</button>
          </div>
          <p class="workspace-local-status" id="musicOnlineStatus" role="status">Search provider metadata. Catalog previews are not played here; full playback follows the provider’s terms.</p>
          <div class="music-track-list" id="musicOnlineList"></div>
        </section>
        <section data-music-panel="playlists" hidden>
          <h3 class="music-section-title">Personal playlists</h3>
          <form class="music-search" id="musicPlaylistForm"><input type="text" id="musicPlaylistName" maxlength="80" placeholder="New playlist name…" aria-label="New playlist name" required><button type="submit">CREATE</button></form>
          <p class="workspace-local-status">Playlists are stored only on this device. Add device audio/video or authorized SEBEI recordings.</p>
          <div class="music-track-list" id="musicPlaylistList"></div>
          <div class="music-track-list" id="musicPlaylistTracks"></div>
          <h3 class="music-section-title">Recently played</h3>
          <div class="music-track-list" id="musicRecentList"></div>
        </section>
        <section data-music-panel="queue" hidden>
          <h3 class="music-section-title">Up next</h3>
          <div class="music-track-list" id="musicQueueList"></div>
        </section>
      </div>
    `;
    syncVideoPlayerVisibility();
    document.querySelectorAll('[data-music-tab]').forEach(button => button.addEventListener('click', () => selectTab(button.dataset.musicTab)));
    document.getElementById('musicOpenWatch').addEventListener('click', () => {
      document.getElementById('workspaceWindowClose').click();
      document.querySelector('.app-nav-link[href="#watch"]')?.click();
    });
    document.getElementById('musicVideoFullscreen').addEventListener('click', async () => {
      try {
        if (typeof video.requestFullscreen === 'function') await video.requestFullscreen();
        else if (typeof video.webkitEnterFullscreen === 'function') video.webkitEnterFullscreen();
        else setStatus('Full-screen video is not supported by this browser.');
      } catch (error) {
        setStatus(`Could not enter full screen: ${error.message}`);
      }
    });
    document.getElementById('musicImportForm').addEventListener('change', event => {
      if (event.target.id === 'musicFilePicker') importFiles(event.target.files);
    });
    document.getElementById('musicLocalSearch').addEventListener('input', renderLocalTracks);
    document.getElementById('musicClearLibrary').addEventListener('click', async () => {
      if (!window.confirm('Remove remembered music from this browser? Files will not be deleted from your device.')) return;
      try {
        await storeRequest('tracks', 'readwrite', store => store.clear());
        for (const [id, url] of objectUrls) {
          URL.revokeObjectURL(url);
          objectUrls.delete(id);
        }
        localTracks = localTracks.filter(track => sessionFiles.has(track.id));
        setStatus('Remembered music cleared from this browser. Original device files are unchanged.');
        renderLocalTracks();
      } catch (error) {
        setStatus(`Unable to clear local music: ${error.message}`);
      }
    });
    document.getElementById('musicSearchForm').addEventListener('submit', event => {
      event.preventDefault();
      const activeGenre = document.querySelector('.music-genre.active')?.dataset.musicGenre || '';
      searchCatalog(document.getElementById('musicSearchQuery').value, activeGenre);
    });
    document.getElementById('musicOwnedSearchForm').addEventListener('submit', event => {
      event.preventDefault();
      loadAuthorizedTracks(document.getElementById('musicOwnedSearch').value);
    });
    document.querySelectorAll('.music-genre').forEach(button => button.addEventListener('click', () => {
      document.querySelectorAll('.music-genre').forEach(genre => genre.classList.toggle('active', genre === button));
      document.getElementById('musicSearchQuery').value = button.dataset.musicGenre;
      searchCatalog(button.dataset.musicGenre, button.dataset.musicGenre);
    }));
    document.getElementById('musicPlaylistForm').addEventListener('submit', async event => {
      event.preventDefault();
      const input = document.getElementById('musicPlaylistName');
      const name = input.value.trim();
      if (!name) return;
      const playlist = { id: crypto.randomUUID(), name, trackIds: [], tracks: [], createdAt: Date.now() };
      try {
        await storeRequest('playlists', 'readwrite', store => store.put(playlist));
        playlists.push(playlist);
        input.value = '';
        renderPlaylists();
        renderLocalTracks();
        setStatus(`Playlist “${name}” created on this device.`);
      } catch (error) {
        setStatus(`Unable to create playlist: ${error.message}`);
      }
    });
    await loadMusicData();
    await loadAuthorizedTracks();
    if (!mediaAppLoaded) {
      mediaAppLoaded = true;
      try {
        const savedVolume = Number(localStorage.getItem('sebei360-music-volume') || 0.8);
        audio.volume = Number.isFinite(savedVolume) ? Math.max(0, Math.min(1, savedVolume)) : 0.8;
        video.volume = audio.volume;
        document.getElementById('musicMiniVolume').value = String(audio.volume);
      } catch (error) {
        console.warn('Music volume preference is unavailable:', error);
      }
    }
    selectTab(activeTab);
  }

  function selectTab(tab) {
    activeTab = tab;
    document.querySelectorAll('[data-music-tab]').forEach(button => {
      const selected = button.dataset.musicTab === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    document.querySelectorAll('[data-music-panel]').forEach(panel => {
      panel.hidden = panel.dataset.musicPanel !== tab;
    });
    if (tab === 'queue') renderQueue();
  }

  function renderQueue() {
    const container = document.getElementById('musicQueueList');
    if (!container) return;
    const display = queue.map((track, index) => ({ ...track, queueIndex: index }));
    renderTrackRows(container, display, 'Your queue is empty. Play full-length authorized recordings or selected device media.');
  }

  async function open() {
    if (!document.getElementById('musicImportForm')) await renderLibrary();
    else {
      await loadMusicData();
      selectTab(activeTab);
    }
    if (currentTrack) {
      updateNowPlaying();
      updateMini();
    }
  }

  function playFile(file) {
    const metadata = filenameMetadata(file);
    const track = {
      id: crypto.randomUUID(),
      source: 'local',
      mediaType: isVideoFile(file) ? 'video' : 'audio',
      fileName: file.name,
      title: metadata.title,
      artist: metadata.artist,
      album: '',
      artworkUrl: '',
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      duration: 0
    };
    sessionFiles.set(track.id, file);
    localTracks = [track, ...localTracks];
    if (document.getElementById('musicLocalList')) renderLocalTracks();
    queueTrack(track, [track]);
  }

  [audio, video].forEach(media => {
    media.addEventListener('timeupdate', () => {
      if (media === activeMedia) updateMini();
    });
    media.addEventListener('waiting', () => {
      if (media === activeMedia) setStatus('Buffering media…');
    });
    media.addEventListener('stalled', () => {
      if (media === activeMedia) setStatus('The media stream stalled. Waiting for the network…');
    });
    media.addEventListener('playing', () => {
      if (media !== activeMedia) return;
      updateMini();
      updateNowPlaying();
      if (currentTrack) setStatus(`Playing: ${currentTrack.title}.`);
    });
    media.addEventListener('loadedmetadata', () => {
      if (media !== activeMedia || !currentTrack || !Number.isFinite(media.duration)) return;
      currentTrack.duration = media.duration;
      updateNowPlaying();
      updateMini();
    });
    media.addEventListener('durationchange', () => {
      if (media !== activeMedia) return;
      if (currentTrack && Number.isFinite(media.duration)) {
        currentTrack.duration = media.duration;
        updateNowPlaying();
        if (currentTrack.source === 'local') {
          const track = localTracks.find(item => item.id === currentTrack.id);
          if (track) track.duration = media.duration;
          if (document.getElementById('musicLocalList')) renderLocalTracks();
          if (document.getElementById('musicRememberFiles')?.checked) {
            const stored = sessionFiles.get(currentTrack.id);
            if (stored) storeRequest('tracks', 'readwrite', store =>
              store.put({ ...currentTrack, fileName: stored.name, mimeType: stored.type, sizeBytes: stored.size, blob: stored })
            ).catch(error => console.error('Unable to save media duration metadata:', error));
          }
        }
      }
      updateMini();
    });
    media.addEventListener('play', () => {
      if (media === activeMedia) { updateMini(); updateNowPlaying(); }
    });
    media.addEventListener('pause', () => {
      if (media === activeMedia) { updateMini(); updateNowPlaying(); }
    });
    media.addEventListener('ended', () => {
      if (media !== activeMedia) return;
      if (repeatMode === 'one') {
        media.currentTime = 0;
        media.play().catch(error => {
          if (error.name !== 'AbortError' || !media.paused) setStatus(error.message);
        });
      } else playNext();
    });
    media.addEventListener('error', () => {
      if (media !== activeMedia || !currentTrack) return;
      const mediaName = isVideoTrack(currentTrack) ? 'video' : 'audio';
      const code = media.error?.code;
      const message = code === 2
        ? `A network error interrupted this ${mediaName} stream. Check your connection and try again.`
        : code === 3
          ? `This ${mediaName} file could not be decoded by the current browser.`
          : code === 4
            ? `This recording is unavailable or uses an unsupported ${mediaName} format.`
            : `${mediaName[0].toUpperCase()}${mediaName.slice(1)} playback failed. Check the connection and try again.`;
      setStatus(message);
    });
  });
  document.getElementById('musicMiniPlay').addEventListener('click', () => {
    if (!currentTrack) return;
    if (activeMedia.paused) activeMedia.play().catch(error => {
      if (error.name !== 'AbortError' || !activeMedia.paused) setStatus(error.message);
    });
    else activeMedia.pause();
  });
  document.getElementById('musicMiniPrevious').addEventListener('click', playPrevious);
  document.getElementById('musicMiniNext').addEventListener('click', playNext);
  document.getElementById('musicMiniShuffle').addEventListener('click', event => {
    shuffleEnabled = !shuffleEnabled;
    event.currentTarget.setAttribute('aria-pressed', String(shuffleEnabled));
    event.currentTarget.classList.toggle('active', shuffleEnabled);
  });
  document.getElementById('musicMiniRepeat').addEventListener('click', () => {
    repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    updateMini();
  });
  document.getElementById('musicMiniSeek').addEventListener('input', event => {
    if (Number.isFinite(activeMedia.duration) && activeMedia.duration > 0) {
      activeMedia.currentTime = activeMedia.duration * Number(event.currentTarget.value) / 1000;
    }
  });
  document.getElementById('musicMiniVolume').addEventListener('input', event => {
    audio.volume = Number(event.currentTarget.value);
    video.volume = audio.volume;
    try {
      localStorage.setItem('sebei360-music-volume', String(audio.volume));
    } catch (error) {
      console.warn('Music volume preference could not be saved:', error);
    }
  });
  document.getElementById('musicMiniOpen').addEventListener('click', () => {
    const musicShortcut = document.querySelector('[data-workspace-app="music-player"]');
    if (!musicShortcut) {
      console.error('Music player shortcut is unavailable.');
      return;
    }
    musicShortcut.click();
  });
  window.sebeiMusic = { open, playTrack: (track, tracks = [track]) => queueTrack(track, tracks), playFile };
})();

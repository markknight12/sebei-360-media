'use strict';

(() => {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('sebei360-offline-library', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('resources')) db.createObjectStore('resources', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('bibleNotes')) db.createObjectStore('bibleNotes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('dictionaryFavorites')) db.createObjectStore('dictionaryFavorites', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('syncQueue')) db.createObjectStore('syncQueue', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('preferences')) db.createObjectStore('preferences', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Offline library storage could not be opened.'));
  });

  const state = {
    tab: 'overview',
    resources: [],
    resourceMetadata: [],
    downloadingAll: false,
    bible: null,
    bibleId: 'kjv',
    dictionary: null,
    bibleBook: 0,
    bibleChapter: 1,
    notes: [],
    favorites: [],
    syncQueue: [],
    syncAt: null
  };

  function request(storeName, mode, operation) {
    return database.then(db => new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const result = operation(transaction.objectStore(storeName));
      result.onsuccess = () => resolve(result.result);
      result.onerror = () => reject(result.error || new Error(`Offline ${storeName} storage failed.`));
      transaction.onabort = () => reject(transaction.error || new Error(`Offline ${storeName} transaction was cancelled.`));
    }));
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    })[character]);
  }

  function setStatus(message, error = false) {
    const status = document.getElementById('offlineLibraryStatus');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  async function loadState() {
    const [resources, notes, favorites, queue, preference, metadataPreference] = await Promise.all([
      request('resources', 'readonly', store => store.getAll()),
      request('bibleNotes', 'readonly', store => store.getAll()),
      request('dictionaryFavorites', 'readonly', store => store.getAll()),
      request('syncQueue', 'readonly', store => store.getAll()),
      request('preferences', 'readonly', store => store.get('syncAt')),
      request('preferences', 'readonly', store => store.get('resourceMetadata'))
    ]);
    state.resources = resources;
    state.resourceMetadata = Array.isArray(metadataPreference?.value) ? metadataPreference.value : [];
    state.notes = notes;
    state.favorites = favorites;
    state.syncQueue = queue;
    state.syncAt = preference?.value || null;
    state.bibleId = localStorage.getItem('sebei360-bible-version') || 'kjv';
    const savedBible = resources.find(resource => resource.id === state.bibleId && resource.type === 'Bible' && resource.data) ||
      resources.find(resource => resource.id === 'kjv' && resource.data) ||
      resources.find(resource => resource.type === 'Bible' && resource.data);
    state.bibleId = savedBible?.id || 'kjv';
    state.bible = savedBible?.data || null;
    state.dictionary = resources.find(resource => resource.id === 'wordnet-en')?.data || null;
  }

  async function renderShell() {
    const root = document.getElementById('workspaceWindowContent');
    root.innerHTML = `
      <div class="offline-library">
        <div class="offline-head"><div><h3>Offline Centre</h3><p>Download verified learning resources once and use them without internet.</p></div><span id="offlineConnection" class="offline-pill">Checking…</span></div>
        <div class="offline-tabs" role="tablist">
          <button type="button" class="offline-tab active" data-offline-tab="overview" role="tab">Overview</button>
          <button type="button" class="offline-tab" data-offline-tab="bible" role="tab">Offline Bible</button>
          <button type="button" class="offline-tab" data-offline-tab="dictionary" role="tab">Dictionary</button>
          <button type="button" class="offline-tab" data-offline-tab="saved" role="tab">Saved Items</button>
          <button type="button" class="offline-tab" data-offline-tab="sync" role="tab">Sync & Storage</button>
        </div>
        <p id="offlineLibraryStatus" class="offline-status" role="status"></p>
        <section data-offline-panel="overview"></section>
        <section data-offline-panel="bible" hidden></section>
        <section data-offline-panel="dictionary" hidden></section>
        <section data-offline-panel="saved" hidden></section>
        <section data-offline-panel="sync" hidden></section>
      </div>
    `;
    document.querySelectorAll('[data-offline-tab]').forEach(button => {
      button.addEventListener('click', () => selectTab(button.dataset.offlineTab));
    });
    await loadResourceMetadata();
    renderOverview();
    renderBible();
    renderDictionary();
    renderSaved();
    renderSync();
    updateConnection();
  }

  function selectTab(tab) {
    state.tab = tab;
    document.querySelectorAll('[data-offline-tab]').forEach(button => {
      const selected = button.dataset.offlineTab === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    document.querySelectorAll('[data-offline-panel]').forEach(panel => {
      panel.hidden = panel.dataset.offlinePanel !== tab;
    });
  }

  function updateConnection() {
    const pill = document.getElementById('offlineConnection');
    if (!pill) return;
    pill.textContent = navigator.onLine ? 'Online · sync available' : 'Offline · local resources available';
    pill.classList.toggle('offline', !navigator.onLine);
  }

  async function loadResourceMetadata() {
    try {
      const response = await fetch('/api/offline/resources');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Resource list could not be loaded.');
      if (!Array.isArray(data.resources)) throw new Error('The offline resource list has an invalid format.');
      state.resourceMetadata = data.resources;
      try {
        await request('preferences', 'readwrite', store => store.put({ key: 'resourceMetadata', value: data.resources }));
      } catch (error) {
        setStatus(`Resource list loaded, but could not be saved for offline use: ${error.message}`, true);
        console.error('Offline resource list could not be saved:', error);
      }
    } catch (error) {
      if (!state.resourceMetadata.length) {
        state.resourceMetadata = state.resources.filter(resource => resource.data).map(({ data, ...metadata }) => metadata);
      }
      if (!state.resourceMetadata.length) {
        setStatus(`Resource information is unavailable: ${error.message}`, true);
        return [];
      }
      setStatus('Using the last saved offline resource list. Reconnect to refresh downloads.');
    }
    const installedResources = new Map(
      state.resources.filter(resource => resource.data).map(resource => [resource.id, resource])
    );
    state.resources = state.resourceMetadata.map(resource => {
      const installed = installedResources.get(resource.id);
      return {
        ...resource,
        ...(installed ? { sizeBytes: installed.sizeBytes, downloadedAt: installed.downloadedAt } : {}),
        data: installed?.data || null
      };
    });
    return state.resourceMetadata;
  }

  async function renderOverview() {
    const panel = document.querySelector('[data-offline-panel="overview"]');
    panel.innerHTML =
      `<div class="offline-heading"><div><h4>Download all for offline</h4>` +
      `<p>Cache the app and download every listed Bible translation and the English dictionary. Live chat, feeds, AI and cloud services still need a connection.</p></div>` +
      `<div class="offline-inline"><button type="button" id="offlineDownloadAll">DOWNLOAD ALL FOR OFFLINE</button>` +
      `<button type="button" id="offlineCheckUpdates">CHECK FOR APP UPDATES</button></div></div>` +
      '<div class="offline-cards" id="offlineResourceCards"></div>';
    const metadata = state.resourceMetadata.length
      ? state.resourceMetadata
      : state.resources.filter(resource => resource.data);
    const cards = document.getElementById('offlineResourceCards');
    cards.replaceChildren();
    if (!metadata.length) {
      cards.append(element('p', 'offline-empty', 'No resource list is saved yet. Connect to the server once to load available downloads.'));
      document.getElementById('offlineDownloadAll').addEventListener('click', downloadAllResources);
      document.getElementById('offlineCheckUpdates').addEventListener('click', checkForAppUpdates);
      document.getElementById('offlineDownloadAll').disabled = state.downloadingAll;
      return;
    }
    for (const resource of metadata) {
      const installed = state.resources.find(item => item.id === resource.id)?.data;
      const card = element('article', 'offline-resource-card');
      card.innerHTML =
        `<span class="offline-resource-type">${escapeHtml(resource.type)}</span>` +
        `<h4>${escapeHtml(resource.name)}</h4>` +
        `<p>${escapeHtml(resource.language)} · ${escapeHtml(resource.license)}</p>` +
        `<small>${installed ? 'Available offline' : resource.sizeBytes ? `Download required · ${(resource.sizeBytes / 1024 / 1024).toFixed(1)} MB` : 'Download required · public-domain text'}</small>` +
        `<button type="button" data-download-resource="${resource.id}" ${installed ? 'disabled' : ''}>${installed ? 'DOWNLOADED' : 'DOWNLOAD FOR OFFLINE USE'}</button>` +
        (installed ? '<button type="button" class="secondary" data-remove-resource="' + resource.id + '">REMOVE DOWNLOAD</button>' : '');
      cards.append(card);
    }
    cards.querySelectorAll('[data-download-resource]').forEach(button => {
      button.addEventListener('click', () => downloadResource(button.dataset.downloadResource));
    });
    cards.querySelectorAll('[data-remove-resource]').forEach(button => {
      button.addEventListener('click', () => removeResource(button.dataset.removeResource));
    });
    document.getElementById('offlineDownloadAll').addEventListener('click', downloadAllResources);
    document.getElementById('offlineCheckUpdates').addEventListener('click', checkForAppUpdates);
    document.getElementById('offlineDownloadAll').disabled = state.downloadingAll;
  }

  async function verifyAppShellCached() {
    if (!('serviceWorker' in navigator) || !('caches' in window)) {
      throw new Error('Offline app caching is not available in this browser. Use HTTPS or localhost in a supported browser.');
    }
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.active) {
      throw new Error('The app shell is not ready yet. Reopen this page while connected, then try again.');
    }
    const cacheName = (await caches.keys()).find(name => name.startsWith('sebei-360-shell-'));
    if (!cacheName) throw new Error('The app shell cache was not found. Reload the page while connected.');
    const cache = await caches.open(cacheName);
    if (!await cache.match(new URL('/', location.origin).href)) {
      throw new Error('The app shell cache is incomplete. Reload the page while connected.');
    }
    return (await cache.keys()).length;
  }

  async function downloadAllResources() {
    const button = document.getElementById('offlineDownloadAll');
    if (state.downloadingAll) return;
    state.downloadingAll = true;
    if (button) button.disabled = true;
    try {
      const cachedFiles = await verifyAppShellCached();
      const resources = await loadResourceMetadata();
      if (!resources.length) throw new Error('No downloadable resource list is available yet.');
      const pending = resources.filter(resource =>
        !state.resources.some(installed => installed.id === resource.id && installed.data)
      );
      if (!pending.length) {
        setStatus(`The app shell (${cachedFiles} files) and all ${resources.length} offline resources are ready on this device.`);
        return;
      }
      if (!navigator.onLine) throw new Error(`Reconnect to download ${pending.length} remaining resources.`);
      let downloaded = 0;
      const failed = [];
      for (let index = 0; index < pending.length; index += 1) {
        const resource = pending[index];
        setStatus(`Downloading ${index + 1} of ${pending.length}: ${resource.name}…`);
        if (await downloadResource(resource.id)) downloaded += 1;
        else failed.push(resource.name);
      }
      if (failed.length) {
        setStatus(`Downloaded ${downloaded} of ${pending.length} resources. Failed: ${failed.join(', ')}. Retry while connected.`, true);
      } else {
        setStatus(`Offline download complete: app shell (${cachedFiles} files) and all ${resources.length} resources are ready.`);
      }
    } catch (error) {
      setStatus(`Offline download could not complete: ${error.message}`, true);
      console.error('Download all for offline failed:', error);
    } finally {
      state.downloadingAll = false;
      const currentButton = document.getElementById('offlineDownloadAll');
      if (currentButton) currentButton.disabled = false;
    }
  }

  async function checkForAppUpdates() {
    const button = document.getElementById('offlineCheckUpdates');
    if (button) button.disabled = true;
    try {
      if (!navigator.onLine) throw new Error('Reconnect to check for app updates.');
      if (!('serviceWorker' in navigator)) throw new Error('App updates are not supported in this browser.');
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) throw new Error('The app shell has not been installed in this browser yet.');
      await registration.update();
      setStatus('Update check complete. Any new version will activate automatically and reload the app.');
    } catch (error) {
      setStatus(`App update check failed: ${error.message}`, true);
      console.error('App update check failed:', error);
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  }

  function xmlElements(node, name) {
    return Array.from(node.getElementsByTagName('*')).filter(element => element.localName === name);
  }

  function parseBibleXml(source, metadata) {
    const documentXml = new DOMParser().parseFromString(source, 'application/xml');
    if (documentXml.getElementsByTagName('parsererror').length) {
      throw new Error(`${metadata.name} returned invalid XML.`);
    }

    const books = [];
    if (metadata.format === 'zefania') {
      for (const bookNode of xmlElements(documentXml, 'BIBLEBOOK')) {
        const chapters = Array.from(bookNode.children)
          .filter(node => node.localName === 'CHAPTER')
          .map(chapterNode => ({
            chapter: Number(chapterNode.getAttribute('cnumber')),
            verses: Array.from(chapterNode.children)
              .filter(node => node.localName === 'VERS')
              .map(verseNode => verseNode.textContent.trim())
          }));
        books.push({ name: bookNode.getAttribute('bname'), chapters });
      }
    } else if (metadata.format === 'usfx') {
      for (const bookNode of xmlElements(documentXml, 'book')) {
        const bookId = bookNode.getAttribute('id');
        if (!bookId) continue;
        const heading = xmlElements(bookNode, 'h')[0];
        const chapters = [];
        let currentChapter = null;
        let currentVerse = null;
        const visit = node => {
          for (const child of node.childNodes) {
            if (child.nodeType === Node.ELEMENT_NODE && child.localName === 'c') {
              const number = Number(child.getAttribute('id'));
              currentChapter = { chapter: number, verses: [] };
              chapters.push(currentChapter);
              currentVerse = null;
            } else if (child.nodeType === Node.ELEMENT_NODE && child.localName === 'v') {
              if (!currentChapter) {
                currentChapter = { chapter: 1, verses: [] };
                chapters.push(currentChapter);
              }
              const number = Number(child.getAttribute('id')) || currentChapter.verses.length + 1;
              currentVerse = { number, text: '' };
              currentChapter.verses.push(currentVerse);
            } else if (child.nodeType === Node.ELEMENT_NODE && child.localName === 've') {
              currentVerse = null;
            } else if (child.nodeType === Node.TEXT_NODE && currentVerse) {
              currentVerse.text += child.nodeValue;
            } else if (child.nodeType === Node.ELEMENT_NODE && child.localName !== 've' && child.localName !== 'f' && child.localName !== 'x') {
              visit(child);
            }
          }
        };
        visit(bookNode);
        books.push({
          name: heading?.textContent.trim() || bookId,
          chapters: chapters.map(chapter => ({
            chapter: chapter.chapter,
            verses: chapter.verses
              .sort((left, right) => left.number - right.number)
              .map(verse => verse.text.trim())
          }))
        });
      }
    } else {
      throw new Error(`${metadata.name} uses an unsupported Bible data format.`);
    }

    const validBooks = books.filter(book => book.name && book.chapters.length);
    if (validBooks.length < 66 || validBooks.some(book => book.chapters.some(chapter => !chapter.verses.length))) {
      throw new Error(`${metadata.name} did not contain readable Bible chapters.`);
    }
    return {
      id: metadata.id,
      name: metadata.name,
      license: metadata.license,
      source: metadata.source,
      books: validBooks
    };
  }

  async function downloadResource(id) {
    const metadata = state.resourceMetadata.find(resource => resource.id === id) ||
      (await loadResourceMetadata()).find(resource => resource.id === id);
    if (!metadata) {
      setStatus('This resource is not in the saved download list. Reconnect and refresh the Offline Centre.', true);
      return false;
    }
    setStatus(`Downloading ${metadata.name}…`);
    try {
      const response = await fetch(metadata.downloadUrl);
      if (!response.ok) throw new Error(`Download failed with HTTP ${response.status}.`);
      const data = metadata.format === 'json'
        ? await response.json()
        : parseBibleXml(await response.text(), metadata);
      const record = {
        id,
        name: metadata.name,
        type: metadata.type,
        language: metadata.language,
        license: metadata.license,
        source: metadata.source,
        version: metadata.version,
        downloadedAt: new Date().toISOString(),
        sizeBytes: Number(response.headers.get('content-length')) || metadata.sizeBytes,
        data
      };
      await request('resources', 'readwrite', store => store.put(record));
      state.resources = state.resources.filter(item => item.id !== id);
      state.resources.push(record);
      if (metadata.type === 'Bible' && !state.bible) {
        state.bibleId = id;
        state.bible = data;
        localStorage.setItem('sebei360-bible-version', id);
      }
      if (id === 'wordnet-en') state.dictionary = data;
      setStatus(`${metadata.name} is available offline.`);
      await renderOverview();
      renderBible();
      renderDictionary();
      renderSync();
      return true;
    } catch (error) {
      setStatus(`Download failed: ${error.message}`, true);
      console.error('Offline resource download failed:', error);
      return false;
    }
  }

  async function removeResource(id) {
    if (!window.confirm('Remove this downloaded copy? Your bookmarks and notes remain saved.')) return;
    try {
      await request('resources', 'readwrite', store => store.delete(id));
      state.resources = state.resources.filter(item => item.id !== id);
      if (id === state.bibleId) {
        const nextBible = state.resources.find(resource => resource.type === 'Bible' && resource.data);
        state.bibleId = nextBible?.id || 'kjv';
        state.bible = nextBible?.data || null;
        localStorage.setItem('sebei360-bible-version', state.bibleId);
      }
      if (id === 'wordnet-en') state.dictionary = null;
      setStatus('Downloaded resource removed. Your personal saved items were preserved.');
      await renderOverview();
      renderBible();
      renderDictionary();
      renderSync();
    } catch (error) {
      setStatus(`Resource could not be removed: ${error.message}`, true);
    }
  }

  function renderBible() {
    const panel = document.querySelector('[data-offline-panel="bible"]');
    const installedBibles = state.resources.filter(resource => resource.type === 'Bible' && resource.data);
    const selectedBible = installedBibles.find(resource => resource.id === state.bibleId) || installedBibles[0];
    state.bibleId = selectedBible?.id || 'kjv';
    state.bible = selectedBible?.data || null;
    panel.innerHTML = `
      <div class="offline-heading"><div><h4>Offline Bible — ${escapeHtml(selectedBible?.name || 'Public-domain English versions')}</h4><p>Download a public-domain English translation for offline reading, search, bookmarks and notes.</p></div><span class="offline-pill">${state.bible ? 'AVAILABLE OFFLINE' : 'DOWNLOAD REQUIRED'}</span></div>
      ${state.bible ? `
        <div class="offline-inline">
          <label>Version<select id="offlineBibleVersion"></select></label>
          <label>Book<select id="offlineBibleBook"></select></label>
          <label>Chapter<select id="offlineBibleChapter"></select></label>
          <label>Text size<select id="offlineBibleSize"><option value="14">Small</option><option value="17" selected>Medium</option><option value="21">Large</option></select></label>
        </div>
        <form id="offlineBibleSearch" class="offline-search"><input type="search" placeholder="Search all downloaded verses…" aria-label="Search Bible"><button type="submit">SEARCH</button></form>
        <div id="offlineBibleResults" class="offline-results"></div>
        <article id="offlineBibleChapterView" class="offline-reader"></article>
        <form id="offlineBibleNoteForm" class="offline-form"><label>Personal note<textarea id="offlineBibleNote" maxlength="5000" placeholder="Add a private note for this chapter…"></textarea></label><button type="submit">SAVE NOTE</button></form>
      ` : '<p class="offline-empty">Download a Bible translation from Overview to read it offline.</p><button type="button" id="offlineBibleBrowseDownloads">VIEW DOWNLOADS</button>'}
    `;
    if (!state.bible) {
      document.getElementById('offlineBibleBrowseDownloads').addEventListener('click', () => selectTab('overview'));
      return;
    }
    const versionSelect = document.getElementById('offlineBibleVersion');
    installedBibles.forEach(resource => versionSelect.append(new Option(resource.name, resource.id)));
    versionSelect.value = state.bibleId;
    versionSelect.addEventListener('change', () => {
      const selected = installedBibles.find(resource => resource.id === versionSelect.value);
      if (!selected) return;
      state.bibleId = selected.id;
      state.bible = selected.data;
      state.bibleBook = 0;
      state.bibleChapter = 1;
      localStorage.setItem('sebei360-bible-version', state.bibleId);
      renderBible();
    });
    const bookSelect = document.getElementById('offlineBibleBook');
    state.bible.books.forEach((book, index) => bookSelect.append(new Option(book.name, String(index))));
    bookSelect.value = String(state.bibleBook);
    bookSelect.addEventListener('change', () => {
      state.bibleBook = Number(bookSelect.value);
      state.bibleChapter = 1;
      renderBibleChapterOptions();
      renderBibleChapter();
    });
    document.getElementById('offlineBibleSize').addEventListener('change', event => {
      document.getElementById('offlineBibleChapterView').style.fontSize = `${event.target.value}px`;
    });
    document.getElementById('offlineBibleSearch').addEventListener('submit', searchBible);
    document.getElementById('offlineBibleNoteForm').addEventListener('submit', saveBibleNote);
    renderBibleChapterOptions();
    renderBibleChapter();
  }

  function renderBibleChapterOptions() {
    const select = document.getElementById('offlineBibleChapter');
    if (!select) return;
    const book = state.bible.books[state.bibleBook];
    select.replaceChildren();
    book.chapters.forEach((chapter, index) => select.append(new Option(String(index + 1), String(index + 1))));
    select.value = String(state.bibleChapter);
    select.onchange = () => {
      state.bibleChapter = Number(select.value);
      renderBibleChapter();
    };
  }

  function renderBibleChapter() {
    const reader = document.getElementById('offlineBibleChapterView');
    if (!reader) return;
    const book = state.bible.books[state.bibleBook];
    const chapter = book.chapters[state.bibleChapter - 1];
    reader.replaceChildren(element('h4', '', `${book.name} ${chapter.chapter}`));
    chapter.verses.forEach((text, index) => {
      const verse = element('div', 'offline-verse');
      const number = element('button', 'offline-verse-number', String(index + 1));
      number.type = 'button';
      number.title = 'Bookmark verse';
      number.addEventListener('click', () => toggleBookmark(book.name, chapter.chapter, index + 1, text));
      const copy = element('p', '', cleanBibleText(text));
      verse.append(number, copy);
      reader.append(verse);
    });
    const note = state.notes.find(item => item.reference === `${book.name} ${chapter.chapter}`);
    document.getElementById('offlineBibleNote').value = note?.text || '';
  }

  function cleanBibleText(text) {
    return String(text).replace(/<FI>|<Fi>|<RF>|<Rf>|<CM>/g, '');
  }

  function searchBible(event) {
    event.preventDefault();
    const query = event.currentTarget.querySelector('input').value.trim().toLowerCase();
    const results = document.getElementById('offlineBibleResults');
    results.replaceChildren();
    if (query.length < 2) {
      results.append(element('p', 'offline-empty', 'Enter at least 2 characters.'));
      return;
    }
    let count = 0;
    for (let bookIndex = 0; bookIndex < state.bible.books.length && count < 100; bookIndex += 1) {
      const book = state.bible.books[bookIndex];
      for (const chapter of book.chapters) {
        for (let verseIndex = 0; verseIndex < chapter.verses.length && count < 100; verseIndex += 1) {
          const text = cleanBibleText(chapter.verses[verseIndex]);
          if (!text.toLowerCase().includes(query)) continue;
          const row = element('button', 'offline-result');
          row.type = 'button';
          row.innerHTML = `<strong>${escapeHtml(book.name)} ${chapter.chapter}:${verseIndex + 1}</strong><span>${escapeHtml(text)}</span>`;
          row.addEventListener('click', () => {
            state.bibleBook = bookIndex;
            state.bibleChapter = chapter.chapter;
            renderBible();
            selectTab('bible');
          });
          results.append(row);
          count += 1;
        }
      }
    }
    if (!count) results.append(element('p', 'offline-empty', 'No matching verses were found.'));
  }

  async function toggleBookmark(book, chapter, verse, text) {
    const id = `bible:${book}:${chapter}:${verse}`;
    const existing = state.notes.find(item => item.id === id);
    const record = existing ? null : {
      id,
      recordType: 'bookmark',
      reference: `${book} ${chapter}:${verse}`,
      text: cleanBibleText(text),
      updatedAt: new Date().toISOString()
    };
    try {
      if (existing) {
        await request('bibleNotes', 'readwrite', store => store.delete(id));
        state.notes = state.notes.filter(item => item.id !== id);
        await queueSync(id, 'bookmark', null, new Date().toISOString());
        setStatus('Bookmark removed.');
      } else {
        await request('bibleNotes', 'readwrite', store => store.put(record));
        state.notes.push(record);
        await queueSync(id, 'bookmark', record, record.updatedAt);
        setStatus(`Bookmarked ${record.reference}.`);
      }
      renderSaved();
    } catch (error) {
      setStatus(`Bookmark could not be saved: ${error.message}`, true);
    }
  }

  async function saveBibleNote(event) {
    event.preventDefault();
    const book = state.bible.books[state.bibleBook];
    const chapter = state.bibleChapter;
    const reference = `${book.name} ${chapter}`;
    const text = document.getElementById('offlineBibleNote').value.trim();
    const id = `note:${book.name}:${chapter}`;
    const record = { id, recordType: 'note', reference, text, updatedAt: new Date().toISOString() };
    try {
      if (text) await request('bibleNotes', 'readwrite', store => store.put(record));
      else await request('bibleNotes', 'readwrite', store => store.delete(id));
      state.notes = state.notes.filter(item => item.id !== id);
      if (text) state.notes.push(record);
      await queueSync(id, 'note', text ? record : null, record.updatedAt);
      setStatus(text ? 'Personal note saved.' : 'Personal note deleted.');
      renderSaved();
    } catch (error) {
      setStatus(`Note could not be saved: ${error.message}`, true);
    }
  }

  function renderDictionary() {
    const panel = document.querySelector('[data-offline-panel="dictionary"]');
    panel.innerHTML = `
      <div class="offline-heading"><div><h4>Offline English Dictionary</h4><p>WordNet 3.1 definitions, word forms and saved vocabulary.</p></div><span class="offline-pill">${state.dictionary ? 'AVAILABLE OFFLINE' : 'DOWNLOAD REQUIRED'}</span></div>
      ${state.dictionary ? `
        <form id="offlineDictionarySearch" class="offline-search"><input type="search" placeholder="Search a word…" aria-label="Search dictionary" autocomplete="off"><button type="submit">SEARCH</button></form>
        <div id="offlineDictionaryResults" class="offline-results"></div>
      ` : '<p class="offline-empty">Download the English dictionary from Overview before searching offline.</p>'}
    `;
    if (state.dictionary) document.getElementById('offlineDictionarySearch').addEventListener('submit', searchDictionary);
  }

  function searchDictionary(event) {
    event.preventDefault();
    const query = event.currentTarget.querySelector('input').value.trim().toLowerCase();
    const results = document.getElementById('offlineDictionaryResults');
    results.replaceChildren();
    if (query.length < 2) {
      results.append(element('p', 'offline-empty', 'Enter at least 2 characters.'));
      return;
    }
    const exact = state.dictionary.entries.find(entry => entry.word.toLowerCase() === query);
    const matches = exact ? [exact] : state.dictionary.entries.filter(entry =>
      entry.word.toLowerCase().startsWith(query)).slice(0, 30);
    if (!matches.length) {
      results.append(element('p', 'offline-empty', 'No offline definition was found.'));
      return;
    }
    matches.forEach(entry => {
      const row = element('article', 'offline-dictionary-result');
      const heading = element('div', 'offline-result-heading');
      heading.append(element('strong', '', entry.word), element('span', '', entry.partsOfSpeech.join(', ')));
      const save = element('button', '', state.favorites.some(item => item.id === entry.word) ? 'SAVED' : 'SAVE');
      save.type = 'button';
      save.addEventListener('click', () => toggleDictionaryFavorite(entry));
      heading.append(save);
      row.append(heading);
      entry.definitions.slice(0, 5).forEach(definition => row.append(element('p', '', definition)));
      results.append(row);
    });
  }

  async function toggleDictionaryFavorite(entry) {
    const id = entry.word;
    const existing = state.favorites.find(item => item.id === id);
    const record = existing ? null : {
      id,
      recordType: 'dictionary-favorite',
      word: entry.word,
      definitions: entry.definitions.slice(0, 5),
      partsOfSpeech: entry.partsOfSpeech,
      updatedAt: new Date().toISOString()
    };
    try {
      if (existing) {
        await request('dictionaryFavorites', 'readwrite', store => store.delete(id));
        state.favorites = state.favorites.filter(item => item.id !== id);
        await queueSync(id, 'dictionary-favorite', null, new Date().toISOString());
      } else {
        await request('dictionaryFavorites', 'readwrite', store => store.put(record));
        state.favorites.push(record);
        await queueSync(id, 'dictionary-favorite', record, record.updatedAt);
      }
      renderDictionary();
      renderSaved();
      setStatus(existing ? 'Favourite removed.' : 'Word saved to your vocabulary.');
    } catch (error) {
      setStatus(`Favourite could not be saved: ${error.message}`, true);
    }
  }

  function renderSaved() {
    const panel = document.querySelector('[data-offline-panel="saved"]');
    if (!panel) return;
    panel.innerHTML = '<h4>Bookmarks, notes and vocabulary</h4><div id="offlineSavedList" class="offline-results"></div>';
    const list = document.getElementById('offlineSavedList');
    const items = [...state.notes, ...state.favorites].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (!items.length) {
      list.append(element('p', 'offline-empty', 'Saved Bible passages, notes and dictionary words will appear here.'));
      return;
    }
    items.forEach(item => {
      const row = element('article', 'offline-saved-item');
      row.append(element('strong', '', item.reference || item.word), element('span', '', item.text || item.definitions?.[0] || 'Saved item'));
      list.append(row);
    });
  }

  function renderSync() {
    const panel = document.querySelector('[data-offline-panel="sync"]');
    if (!panel) return;
    const totalBytes = state.resources.reduce((sum, resource) => sum + (resource.sizeBytes || 0), 0);
    panel.innerHTML =
      `<div class="offline-heading"><div><h4>Storage & synchronization</h4><p>Downloaded resources are stored only on this device until synchronization is requested.</p></div></div>` +
      `<div class="offline-cards"><article class="offline-resource-card"><h4>${(totalBytes / 1024 / 1024).toFixed(1)} MB</h4><p>Downloaded resource storage</p></article>` +
      `<article class="offline-resource-card"><h4>${state.syncQueue.length}</h4><p>Pending synchronization records</p></article>` +
      `<article class="offline-resource-card"><h4>${state.syncAt ? new Date(state.syncAt).toLocaleString() : 'Never'}</h4><p>Last successful synchronization</p></article></div>` +
      `<button type="button" id="offlineSyncNow">SYNC NOW</button>`;
    document.getElementById('offlineSyncNow').addEventListener('click', synchronize);
  }

  async function queueSync(id, recordType, payload, updatedAt) {
    const record = { id, recordType, payload, deleted: !payload, updatedAt };
    await request('syncQueue', 'readwrite', store => store.put(record));
    state.syncQueue = state.syncQueue.filter(item => item.id !== id);
    state.syncQueue.push(record);
    renderSync();
    if (navigator.onLine) await synchronize();
  }

  async function synchronize() {
    if (!state.syncQueue.length) {
      setStatus('There are no pending changes to synchronize.');
      return;
    }
    if (!navigator.onLine) {
      setStatus('Synchronization is pending until an internet connection is available.', true);
      return;
    }
    try {
      const response = await fetch('/api/offline/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: state.syncQueue })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Synchronization failed.');
      await request('syncQueue', 'readwrite', store => store.clear());
      state.syncQueue = [];
      state.syncAt = data.synchronizedAt;
      await request('preferences', 'readwrite', store => store.put({ key: 'syncAt', value: state.syncAt }));
      setStatus(`Synchronization complete. ${data.saved} records saved.`);
      renderSync();
    } catch (error) {
      setStatus(`Synchronization is pending: ${error.message}`, true);
      console.error('Offline synchronization failed:', error);
    }
  }

  async function open(tab = 'overview') {
    await loadState();
    await renderShell();
    selectTab(tab);
  }

  window.addEventListener('online', () => {
    updateConnection();
    synchronize().catch(error => console.error('Automatic synchronization failed:', error));
  });
  window.addEventListener('offline', updateConnection);

  window.sebeiOfflineLibrary = { open };
})();

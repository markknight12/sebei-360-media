'use strict';

(() => {
  const applications = {
    ai: { title: 'SEBEI 360 AI', mode: 'ai' },
    office: { title: 'SEBEI Office', mode: 'office' },
    files: { title: 'SEBEI Files', mode: 'files' },
    'media-player': { title: 'SEBEI MEDIA PLAYER', mode: 'player' },
    calendar: { title: 'SEBEI Calendar', mode: 'tools-calendar' },
    library: { title: 'SEBEI Library', mode: 'library' },
    bible: { title: 'SEBEI Bible', mode: 'library-bible' },
    connect: { title: 'SEBEI Chat', mode: 'messages' },
    discover: { title: 'SEBEI 360 Discover', mode: 'section', section: 'discover' },
    calculator: { title: 'SEBEI Calculator', mode: 'tools-calculator' },
    'ai-studio': { title: 'SEBEI 360 AI', mode: 'ai' },
    notes: { title: 'SEBEI Office', mode: 'office' },
    'code-studio': { title: 'SEBEI Office', mode: 'office' },
    'music-player': { title: 'SEBEI MEDIA PLAYER', mode: 'player' },
    'file-manager': { title: 'SEBEI Files', mode: 'files' },
    'video-studio': { title: '360 Watch', mode: 'watch' },
    'music-studio': { title: 'SEBEI MEDIA PLAYER', mode: 'player' },
    watch: { title: '360 Watch', mode: 'watch' },
    'offline-centre': { title: 'SEBEI Library', mode: 'library' },
    productivity: { title: 'SEBEI Calendar', mode: 'tools-calendar' },
    '360-tools': { title: 'SEBEI Calculator & Calendar', mode: 'tools' },
    utilities: { title: 'SEBEI Calculator', mode: 'tools-calculator' },
    community: { title: 'SEBEI Chat', mode: 'messages' },
    social: { title: 'SEBEI Chat', mode: 'messages' },
    news: { title: '360 News', mode: 'news' },
    sports: { title: '360 Sports', mode: 'sports' },
    learning: { title: '360 Learning', mode: 'section', section: 'learning' },
    business: { title: '360 Business', mode: 'section', section: 'business' },
    research: { title: 'SEBEI 360 Discover', mode: 'section', section: 'discover' },
    broadcast: { title: 'SEBEI Chat', mode: 'messages' }
  };

  const overlay = document.getElementById('workspaceOverlay');
  const windowElement = document.getElementById('workspaceWindow');
  const windowTitle = document.getElementById('workspaceWindowTitle');
  const windowContent = document.getElementById('workspaceWindowContent');
  const windowBar = document.getElementById('workspaceWindowBar');
  const closeButton = document.getElementById('workspaceWindowClose');
  let currentNoteId = null;
  let officeFileContext = null;
  let officeFileSaveHook = null;
  let messageSocket = null;
  let messageCleanup = null;

  const database = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('This browser does not support local workspace storage.'));
      return;
    }
    const request = indexedDB.open('sebei360-workspace', 2);
    request.onupgradeneeded = () => {
      const store = request.result;
      if (!store.objectStoreNames.contains('notes')) store.createObjectStore('notes', { keyPath: 'id' });
      if (!store.objectStoreNames.contains('tasks')) store.createObjectStore('tasks', { keyPath: 'id' });
      if (!store.objectStoreNames.contains('files')) store.createObjectStore('files', { keyPath: 'id' });
      if (!store.objectStoreNames.contains('folders')) store.createObjectStore('folders', { keyPath: 'id' });
      if (!store.objectStoreNames.contains('fileOutbox')) store.createObjectStore('fileOutbox', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local workspace storage.'));
  });

  database.catch(error => {
    console.error('Local workspace storage is unavailable:', error);
    document.getElementById('workspaceOffline').textContent = 'Local storage unavailable';
  });

  function storeRequest(storeName, mode, operation) {
    return database.then(db => new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Local workspace data could not be read.'));
      transaction.onabort = () => reject(transaction.error || new Error('Local workspace transaction was cancelled.'));
    }));
  }

  async function flushFileOutbox() {
    let enabled = false;
    try { enabled = localStorage.getItem('sebei360-files-sync-enabled') === 'true'; } catch (error) {
      console.error('File sync preference could not be read:', error);
      return;
    }
    if (!enabled || !navigator.onLine) return;
    try {
      const queued = await storeRequest('fileOutbox', 'readonly', store => store.getAll());
      for (const item of queued) {
        const record = await storeRequest('files', 'readonly', store => store.get(item.id));
        if (!record || record.deletedAt) {
          await storeRequest('fileOutbox', 'readwrite', store => store.delete(item.id));
          continue;
        }
        const contentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = () => reject(reader.error || new Error('Could not read the file for sync.'));
          reader.readAsDataURL(record.blob);
        });
        const response = await fetch(record.cloudId
          ? `/api/cloud/files/${encodeURIComponent(record.cloudId)}`
          : '/api/cloud/files', {
          method: record.cloudId ? 'PATCH' : 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: record.name, mimeType: record.mimeType, contentBase64 })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Server sync failed.');
        record.cloudId = data.file.id;
        record.syncedAt = Date.now();
        await storeRequest('files', 'readwrite', store => store.put(record));
        await storeRequest('fileOutbox', 'readwrite', store => store.delete(item.id));
      }
    } catch (error) {
      console.error('Queued file sync failed:', error);
    }
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function closeWindow() {
    if (messageCleanup) messageCleanup();
    if (officeFileSaveHook && officeFileContext) {
      officeFileSaveHook().catch(error => console.error('Final Office file save failed:', error));
    }
    officeFileSaveHook = null;
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');
    windowContent.replaceChildren();
    currentNoteId = null;
    officeFileContext = null;
  }

  function addSectionAction(sectionId, label) {
    const button = createElement('button', 'workspace-primary', label);
    button.type = 'button';
    button.addEventListener('click', () => {
      closeWindow();
      document.getElementById(sectionId).scrollIntoView({ behavior: 'smooth' });
    });
    windowContent.append(button);
  }

  function renderAiStudio() {
    windowContent.innerHTML = `
      <p id="workspaceAiStatus" class="workspace-local-status">Checking AI provider configuration…</p>
      <form class="workspace-form" id="workspaceAiForm">
        <textarea id="workspaceAiPrompt" maxlength="4000" placeholder="Ask SEBEI 360 AI…" aria-label="AI prompt" required></textarea>
        <button type="submit">SEND TO AI</button>
        <div class="workspace-local-status" id="workspaceAiReply" role="status"></div>
      </form>
    `;
    const status = document.getElementById('workspaceAiStatus');
    const reply = document.getElementById('workspaceAiReply');
    fetch('/api/ai/status', { credentials: 'same-origin' })
      .then(response => response.json())
      .then(data => {
        status.textContent = data.configured
          ? `AI provider ready · ${data.provider} · ${data.model}`
          : 'AI provider not configured. Set GEMINI_API_KEY on the server or configure the OpenAI-compatible AI_API_URL and AI_API_KEY.';
      })
      .catch(() => { status.textContent = 'Unable to check AI provider status.'; });
    document.getElementById('workspaceAiForm').addEventListener('submit', async event => {
      event.preventDefault();
      const prompt = document.getElementById('workspaceAiPrompt');
      const text = prompt.value.trim();
      if (!text) return;
      reply.textContent = 'Sending to AI provider…';
      try {
        const response = await fetch('/api/ai/chat', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: text }], maxTokens: 700 })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'AI request failed.');
        reply.textContent = data.reply;
        prompt.value = '';
      } catch (error) {
        reply.textContent = error.message;
        console.error('SEBEI 360 AI request failed:', error);
      }
    });
  }

  function renderSectionApp(sectionId) {
    const sectionNames = {
      learning: 'Education coverage from enabled publishers is available in this section.',
      business: 'Business and economics coverage from enabled publishers is available in this section.',
      connect: 'Open SEBEI Chat to access member discovery and the community feed.',
      discover: 'Search current indexed news, editorial content and public community information.'
    };
    windowContent.append(createElement('p', '', sectionNames[sectionId]));
    addSectionAction(sectionId, 'Open in SEBEI 360');
  }

  function renderNoteList(notes, status) {
    const list = document.getElementById('workspaceNoteList');
    list.replaceChildren();
    for (const note of notes) {
      const row = createElement('div', 'workspace-list-item');
      const open = createElement('button', '', note.title || 'Untitled note');
      open.type = 'button';
      open.addEventListener('click', () => {
        currentNoteId = note.id;
        document.getElementById('workspaceNoteTitle').value = note.title || '';
        document.getElementById('workspaceNoteBody').value = note.body || '';
        status.textContent = 'Loaded from this device.';
      });
      const remove = createElement('button', '', 'Delete');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        try {
          await storeRequest('notes', 'readwrite', store => store.delete(note.id));
          if (currentNoteId === note.id) currentNoteId = null;
          await loadNotes(status);
          status.textContent = 'Note deleted from this device.';
        } catch (error) {
          status.textContent = error.message;
          console.error('Unable to delete local note:', error);
        }
      });
      row.append(open, remove);
      list.append(row);
    }
  }

  async function loadNotes(status) {
    try {
      const notes = await storeRequest('notes', 'readonly', store => store.getAll());
      notes.sort((a, b) => b.updatedAt - a.updatedAt);
      renderNoteList(notes, status);
    } catch (error) {
      status.textContent = error.message;
      console.error('Unable to load local notes:', error);
    }
  }

  function renderNotes(isCode) {
    currentNoteId = isCode ? 'code-scratchpad' : null;
    windowContent.innerHTML = `
      <form class="workspace-form" id="workspaceNoteForm">
        <input id="workspaceNoteTitle" maxlength="100" placeholder="${isCode ? 'Scratchpad title' : 'Note title'}" aria-label="${isCode ? 'Scratchpad title' : 'Note title'}">
        <textarea id="workspaceNoteBody" maxlength="30000" placeholder="${isCode ? 'Write or paste code here. Code is saved as text and is never executed.' : 'Write a note. It is saved only in this browser on this device.'}" aria-label="${isCode ? 'Code scratchpad' : 'Note content'}"></textarea>
        <div class="workspace-inline"><button type="submit">${isCode ? 'SAVE SCRATCHPAD' : 'SAVE NOTE'}</button><button type="button" class="workspace-list-item button" id="workspaceNewNote">NEW</button><button type="button" class="workspace-list-item button" id="workspaceExportNote">EXPORT TXT</button><button type="button" class="workspace-list-item button" id="workspacePrintNote">PRINT / PDF</button></div>
        <div class="workspace-local-status" id="workspaceNoteStatus" role="status">Saved notes remain on this device and are not synced to cloud storage.</div>
      </form>
      <div class="workspace-list" id="workspaceNoteList"></div>
    `;
    const status = document.getElementById('workspaceNoteStatus');
    const title = document.getElementById('workspaceNoteTitle');
    const body = document.getElementById('workspaceNoteBody');
    document.getElementById('workspaceNoteForm').addEventListener('submit', async event => {
      event.preventDefault();
      if (!title.value.trim() && !body.value.trim()) {
        status.textContent = 'Enter a title or some content before saving.';
        return;
      }
      const note = {
        id: currentNoteId || crypto.randomUUID(),
        title: title.value.trim() || (isCode ? 'Code scratchpad' : 'Untitled note'),
        body: body.value,
        updatedAt: Date.now()
      };
      try {
        await storeRequest('notes', 'readwrite', store => store.put(note));
        currentNoteId = note.id;
        status.textContent = 'Saved on this device. Cloud sync is not configured.';
        await loadNotes(status);
      } catch (error) {
        status.textContent = `Unable to save: ${error.message}`;
        console.error('Unable to save local note:', error);
      }
    });
    document.getElementById('workspaceNewNote').addEventListener('click', () => {
      currentNoteId = isCode ? 'code-scratchpad' : null;
      title.value = '';
      body.value = '';
      status.textContent = isCode ? 'Code remains plain text and is never executed.' : 'New note. It will be saved only on this device.';
      title.focus();
    });
    document.getElementById('workspaceExportNote').addEventListener('click', () => {
      const exportText = `${title.value.trim() || (isCode ? 'Code scratchpad' : 'Untitled note')}\n\n${body.value}`;
      const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(title.value.trim() || (isCode ? 'code-scratchpad' : 'sebei-note')).replace(/[^a-z0-9_-]+/gi, '-')}.txt`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'Text export created locally.';
    });
    document.getElementById('workspacePrintNote').addEventListener('click', () => {
      const printWindow = window.open('', '_blank', 'noopener,noreferrer');
      if (!printWindow) {
        status.textContent = 'The browser blocked the print window. Allow pop-ups and try again.';
        return;
      }
      const safeTitle = (title.value.trim() || 'SEBEI 360 Document').replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
      const safeBody = body.innerHTML;
      printWindow.document.write(`<!doctype html><title>${safeTitle}</title><main style="font-family:Arial,sans-serif;max-width:800px;margin:40px auto;padding:0 20px"><h1>${safeTitle}</h1><div>${safeBody}</div></main><script>window.print()<\\/script>`);
      printWindow.document.close();
    });
    loadNotes(status).then(async () => {
      if (!isCode) return;
      try {
        const note = await storeRequest('notes', 'readonly', store => store.get('code-scratchpad'));
        if (note) {
          title.value = note.title;
          body.value = note.body;
        }
      } catch (error) {
        status.textContent = error.message;
        console.error('Unable to load the code scratchpad:', error);
      }
    });
  }

  async function loadTasks(status) {
    try {
      const tasks = await storeRequest('tasks', 'readonly', store => store.getAll());
      tasks.sort((a, b) => Number(a.completed) - Number(b.completed) || b.createdAt - a.createdAt);
      const list = document.getElementById('workspaceTaskList');
      list.replaceChildren();
      for (const task of tasks) {
        const row = createElement('div', `workspace-list-item${task.completed ? ' completed' : ''}`);
        const toggle = createElement('input');
        toggle.type = 'checkbox';
        toggle.checked = task.completed;
        toggle.setAttribute('aria-label', `Mark ${task.title} ${task.completed ? 'incomplete' : 'complete'}`);
        toggle.addEventListener('change', async () => {
          try {
            await storeRequest('tasks', 'readwrite', store => store.put({ ...task, completed: toggle.checked }));
            await loadTasks(status);
          } catch (error) {
            status.textContent = error.message;
            console.error('Unable to update local task:', error);
          }
        });
        const label = createElement('span', '', task.title);
        const remove = createElement('button', '', 'Delete');
        remove.type = 'button';
        remove.addEventListener('click', async () => {
          try {
            await storeRequest('tasks', 'readwrite', store => store.delete(task.id));
            await loadTasks(status);
            status.textContent = 'Task deleted from this device.';
          } catch (error) {
            status.textContent = error.message;
            console.error('Unable to delete local task:', error);
          }
        });
        row.append(toggle, label, remove);
        list.append(row);
      }
      document.getElementById('workspaceOffline').textContent = `${tasks.filter(task => !task.completed).length} local task${tasks.filter(task => !task.completed).length === 1 ? '' : 's'}`;
    } catch (error) {
      status.textContent = error.message;
      console.error('Unable to load local tasks:', error);
    }
  }

  function renderTasks() {
    windowContent.innerHTML = `
      <form class="workspace-form" id="workspaceTaskForm">
        <div class="workspace-inline"><input id="workspaceTaskTitle" maxlength="160" placeholder="Add a task…" aria-label="Task description" required><button type="submit">ADD TASK</button></div>
        <div class="workspace-local-status" id="workspaceTaskStatus" role="status">Tasks are stored locally on this device. Automatic cloud sync is not configured.</div>
      </form>
      <div class="workspace-list" id="workspaceTaskList"></div>
    `;
    const status = document.getElementById('workspaceTaskStatus');
    document.getElementById('workspaceTaskForm').addEventListener('submit', async event => {
      event.preventDefault();
      const input = document.getElementById('workspaceTaskTitle');
      const title = input.value.trim();
      if (!title) return;
      try {
        await storeRequest('tasks', 'readwrite', store => store.put({
          id: crypto.randomUUID(),
          title,
          completed: false,
          createdAt: Date.now()
        }));
        input.value = '';
        status.textContent = 'Task saved on this device.';
        await loadTasks(status);
      } catch (error) {
        status.textContent = `Unable to save: ${error.message}`;
        console.error('Unable to save local task:', error);
      }
    });
    loadTasks(status);
  }

  function renderFileManager() {
    windowContent.innerHTML = `
      <div class="file-manager-phone">
        <header class="file-manager-header">
          <div class="file-manager-heading">
            <div>
              <span class="file-manager-kicker">SEBEI 360 MEDIA</span>
              <h2>Files</h2>
            </div>
            <button type="button" id="workspaceFileUpload" class="file-manager-import">IMPORT</button>
          </div>
          <label class="file-manager-search">
            <span class="file-manager-visually-hidden">Search files</span>
            <input id="workspaceFileSearch" type="search" placeholder="Search files, videos, documents…" aria-label="Search files">
          </label>
        </header>
        <section class="file-manager-storage" aria-label="App storage usage">
          <div class="file-manager-storage-info">
            <strong>Storage on this device</strong>
            <span id="workspaceFileStorage">Checking storage…</span>
          </div>
          <div class="file-manager-progress" id="workspaceFileStorageProgress" role="progressbar" aria-label="Browser storage used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <span id="workspaceFileStorageFill"></span>
          </div>
        </section>
        <div class="file-manager-content">
          <div class="file-manager-toolbar">
            <button type="button" id="workspaceFileCreateFolder">NEW FOLDER</button>
            <details class="file-manager-tools">
              <summary>MORE</summary>
              <div class="file-manager-tools-menu">
                <button type="button" id="workspacePhoneStorageButton">BROWSE PHONE STORAGE</button>
                <button type="button" id="workspaceFileTrash">TRASH</button>
                <button type="button" id="workspaceFileUndo" hidden>UNDO DELETE</button>
                <label class="file-manager-sync"><input id="workspaceFileSync" type="checkbox"> Sync imported files to server</label>
              </div>
            </details>
          </div>
          <div class="file-manager-controls">
            <label>
              <span class="file-manager-visually-hidden">Current folder</span>
              <select id="workspaceFileFolder" aria-label="Current folder"></select>
            </label>
            <label>
              <span class="file-manager-visually-hidden">Sort files</span>
              <select id="workspaceFileSort" aria-label="Sort files">
                <option value="date">Sort: Recent</option>
                <option value="name">Sort: Name</option>
                <option value="size">Sort: Size</option>
                <option value="type">Sort: Type</option>
              </select>
            </label>
            <button type="button" id="workspaceFileView">GRID VIEW</button>
          </div>
          <section class="file-manager-categories" aria-labelledby="workspaceFileCategoriesTitle">
            <h3 id="workspaceFileCategoriesTitle">Categories</h3>
            <div class="file-manager-category-grid" id="workspaceFileCategories"></div>
          </section>
          <input id="workspaceFilePicker" type="file" multiple hidden aria-label="Choose files to import">
          <section id="workspacePhoneStoragePanel" class="file-manager-phone-storage workspace-list" hidden aria-label="Phone shared storage">
            <p>Browse shared phone storage. Android may still restrict system and other apps’ private files. Browsing stays on this device and does not upload files.</p>
            <div class="file-manager-phone-path">
              <strong id="workspacePhoneStoragePath">Phone storage</strong>
              <button type="button" id="workspacePhoneStorageUp" disabled>UP</button>
              <button type="button" id="workspacePhoneStorageRefresh">REFRESH</button>
              <button type="button" id="workspacePhoneStorageGrant" hidden>GRANT STORAGE ACCESS</button>
            </div>
            <p class="workspace-local-status" id="workspacePhoneStorageStatus" role="status">Phone storage is not being scanned.</p>
            <div class="workspace-list" id="workspacePhoneStorageList"></div>
          </section>
          <section class="file-manager-recent" aria-labelledby="workspaceFileListHeader">
            <div class="file-manager-list-heading">
              <h3 id="workspaceFileListHeader">Recent Files</h3>
              <span id="workspaceFileCount"></span>
            </div>
            <div class="workspace-list" id="workspaceFileList" aria-live="polite"></div>
          </section>
          <section id="workspaceFilePreview" class="file-manager-preview workspace-list" hidden aria-label="File preview"></section>
          <p class="file-manager-status" id="workspaceFileStatus" role="status">Files stay on this device unless you enable server sync.</p>
        </div>
      </div>
    `;
    let activeFilter = 'all';
    let activeFolder = 'root';
    let showTrash = false;
    let gridView = false;
    let undoRecord = null;
    const list = document.getElementById('workspaceFileList');
    const status = document.getElementById('workspaceFileStatus');
    const categoryGrid = document.getElementById('workspaceFileCategories');
    const listHeader = document.getElementById('workspaceFileListHeader');
    const fileCountLabel = document.getElementById('workspaceFileCount');
    const folderSelect = document.getElementById('workspaceFileFolder');
    const picker = document.getElementById('workspaceFilePicker');
    const preview = document.getElementById('workspaceFilePreview');
    const syncToggle = document.getElementById('workspaceFileSync');
    const phoneStoragePanel = document.getElementById('workspacePhoneStoragePanel');
    const phoneStorageList = document.getElementById('workspacePhoneStorageList');
    const phoneStorageStatus = document.getElementById('workspacePhoneStorageStatus');
    const phoneStoragePathLabel = document.getElementById('workspacePhoneStoragePath');
    const phoneStorageGrantButton = document.getElementById('workspacePhoneStorageGrant');
    let phoneStoragePath = '';
    let phoneStorageNextOffset = 0;
    let phoneStorageTotal = 0;
    let phoneStoragePlugin = null;
    let phoneStorageLoadGeneration = 0;
    try {
      const capacitor = window.Capacitor;
      if (capacitor?.isNativePlatform?.()) {
        phoneStoragePlugin = capacitor.Plugins?.PhoneStorage ||
          capacitor.registerPlugin?.('PhoneStorage') || null;
      }
    } catch (error) {
      console.error('Phone storage plugin is unavailable:', error);
    }
    try { syncToggle.checked = localStorage.getItem('sebei360-files-sync-enabled') === 'true'; } catch (error) {
      console.error('File sync preference could not be loaded:', error);
    }
    syncToggle.addEventListener('change', () => {
      try { localStorage.setItem('sebei360-files-sync-enabled', String(syncToggle.checked)); } catch (error) {
        status.textContent = `Sync preference could not be saved: ${error.message}`;
      }
      if (syncToggle.checked) flushFileOutbox();
    });

    const categories = [
      { id: 'all', name: 'All Files', icon: '📁' },
      { id: 'video', name: 'Videos', icon: '🎬' },
      { id: 'image', name: 'Images', icon: '🖼️' },
      { id: 'audio', name: 'Music', icon: '🎵' },
      { id: 'documents', name: 'Docs', icon: '📄' },
      { id: 'apk', name: 'APKs', icon: '📦' }
    ];
    const categoryGroups = {
      video: ['video'],
      image: ['image'],
      audio: ['audio'],
      documents: ['document', 'pdf', 'spreadsheet', 'presentation'],
      apk: ['apk']
    };
    const categoryIcons = {
      document: '📄',
      spreadsheet: '📊',
      presentation: '📽️',
      pdf: '📕',
      image: '🖼️',
      audio: '🎵',
      video: '🎬',
      apk: '📦'
    };
    const categoryLabels = {
      document: 'Document',
      spreadsheet: 'Spreadsheet',
      presentation: 'Presentation',
      pdf: 'PDF',
      image: 'Image',
      audio: 'Audio',
      video: 'Video',
      apk: 'APK'
    };

    function fileCategory(record) {
      const extension = record.name.split('.').pop().toLowerCase();
      const mimeType = record.mimeType || '';
      if (extension === 'apk' || mimeType === 'application/vnd.android.package-archive') return 'apk';
      if (mimeType.startsWith('image/')) return 'image';
      if (mimeType.startsWith('audio/')) return 'audio';
      if (mimeType.startsWith('video/')) return 'video';
      if (mimeType === 'application/pdf' || extension === 'pdf') return 'pdf';
      if (['xlsx', 'xls', 'csv'].includes(extension)) return 'spreadsheet';
      if (['pptx', 'ppt', 'odp'].includes(extension)) return 'presentation';
      return 'document';
    }
    const prettySize = bytes => {
      const units = ['B', 'KB', 'MB', 'GB', 'TB'];
      let size = Math.max(0, Number(bytes) || 0);
      let unit = 0;
      while (size >= 1024 && unit < units.length - 1) {
        size /= 1024;
        unit += 1;
      }
      return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
    };
    const createAction = (label, action) => {
      const button = createElement('button', '', label);
      button.type = 'button';
      button.addEventListener('click', action);
      return button;
    };

    function renderCategories(files) {
      categoryGrid.replaceChildren();
      for (const category of categories) {
        const matches = category.id === 'all'
          ? files
          : files.filter(record => categoryGroups[category.id].includes(fileCategory(record)));
        const card = createElement('button', `file-manager-category${activeFilter === category.id ? ' active' : ''}`);
        card.type = 'button';
        card.setAttribute('aria-pressed', String(activeFilter === category.id));
        const icon = createElement('span', 'file-manager-category-icon', category.icon);
        icon.setAttribute('aria-hidden', 'true');
        const name = createElement('span', 'file-manager-category-name', category.name);
        const count = createElement('span', 'file-manager-category-count', `${matches.length} items`);
        card.append(icon, name, count);
        card.addEventListener('click', () => {
          activeFilter = category.id;
          refreshFiles();
        });
        categoryGrid.append(card);
      }
    }

    function createFileActionMenu(record, deleted) {
      const details = createElement('details', 'file-manager-more-actions');
      const summary = createElement('summary', '', 'MORE');
      summary.setAttribute('aria-label', `More actions for ${record.name}`);
      const menu = createElement('div', 'file-manager-action-menu');
      details.append(summary, menu);
      const addMenuAction = (label, action) => {
        const button = createAction(label, action);
        button.classList.add('file-manager-menu-action');
        menu.append(button);
      };
      if (deleted) {
        addMenuAction('Delete forever', async () => {
          if (!window.confirm(`Permanently delete “${record.name}”?`)) return;
          await storeRequest('files', 'readwrite', store => store.delete(record.id));
          await refreshFiles();
        });
        return details;
      }
      if (fileCategory(record) !== 'apk') addMenuAction('Preview', () => openFile(record, true));
      addMenuAction(record.favorite ? 'Remove favorite' : 'Add favorite', async () => {
        record.favorite = !record.favorite;
        await storeRequest('files', 'readwrite', store => store.put(record));
        await refreshFiles();
      });
      addMenuAction('Rename', async () => {
        const name = window.prompt('New file name', record.name)?.trim();
        if (!name || name === record.name) return;
        record.name = name;
        record.updatedAt = Date.now();
        await storeRequest('files', 'readwrite', store => store.put(record));
        await refreshFiles();
      });
      addMenuAction('Move', async () => {
        const target = window.prompt('Enter a folder name, or leave blank for All files.');
        if (target === null) return;
        const folders = await storeRequest('folders', 'readonly', store => store.getAll());
        const folder = folders.find(item => item.name.toLocaleLowerCase() === target.trim().toLocaleLowerCase());
        if (target.trim() && !folder) {
          status.textContent = 'Create that folder first, then move the file.';
          return;
        }
        record.folderId = folder?.id || 'root';
        record.updatedAt = Date.now();
        await storeRequest('files', 'readwrite', store => store.put(record));
        await refreshFiles();
      });
      addMenuAction('Make a copy', async () => {
        const copy = { ...record, id: crypto.randomUUID(), name: `Copy of ${record.name}`, cloudId: null, syncedAt: null, updatedAt: Date.now() };
        await storeRequest('files', 'readwrite', store => store.put(copy));
        await refreshFiles();
      });
      addMenuAction('Download', () => downloadRecord(record));
      addMenuAction('Move to trash', async () => {
        undoRecord = { ...record, deletedAt: Date.now() };
        await storeRequest('files', 'readwrite', store => store.put(undoRecord));
        await refreshFiles();
        status.textContent = `“${record.name}” moved to Trash. Undo is available.`;
      });
      return details;
    }

    function renderPhoneStorageEntries(entries, append = false) {
      if (!append) phoneStorageList.replaceChildren();
      for (const entry of entries) {
        const row = createElement('article', 'workspace-list-item');
        const updated = entry.lastModified ? ` · ${new Date(entry.lastModified).toLocaleString()}` : '';
        row.append(createElement('span', '', `${entry.isDirectory ? 'Folder' : 'File'} · ${entry.name}${entry.isDirectory ? '' : ` · ${prettySize(entry.size)}`}${updated}`));
        if (entry.isDirectory) {
          row.append(createAction('Open folder', () => loadPhoneStorageDirectory(entry.relativePath)));
        }
        phoneStorageList.append(row);
      }
    }

    async function loadPhoneStorageDirectory(path = phoneStoragePath, append = false) {
      if (!phoneStoragePlugin) {
        phoneStorageStatus.textContent = 'Phone storage browsing is available only in the installed Android app.';
        return;
      }
      const generation = ++phoneStorageLoadGeneration;
      try {
        phoneStorageStatus.textContent = 'Loading shared phone storage…';
        const access = await phoneStoragePlugin.getAccessStatus();
        if (generation !== phoneStorageLoadGeneration) return;
        if (!access.granted) {
          phoneStorageGrantButton.hidden = false;
          phoneStorageList.replaceChildren();
          phoneStorageStatus.textContent = access.requiresSettings
            ? 'Allow SEBEI 360 MEDIA to manage all files in Android Settings, then tap Refresh.'
            : 'Allow storage access in the Android permission prompt, then tap Refresh.';
          return;
        }
        phoneStorageGrantButton.hidden = true;
        const offset = append ? phoneStorageNextOffset : 0;
        const result = await phoneStoragePlugin.listDirectory({ path, offset, limit: 300 });
        if (generation !== phoneStorageLoadGeneration) return;
        if (append) document.getElementById('workspacePhoneStorageLoadMore')?.remove();
        phoneStoragePath = result.path || '';
        phoneStorageNextOffset = result.nextOffset || 0;
        phoneStorageTotal = result.total || 0;
        phoneStoragePathLabel.textContent = phoneStoragePath
          ? `Phone storage / ${phoneStoragePath}`
          : 'Phone storage';
        document.getElementById('workspacePhoneStorageUp').disabled = !phoneStoragePath;
        renderPhoneStorageEntries(result.entries || [], append);
        if (result.hasMore) {
          const loadMore = createAction('LOAD MORE', () => loadPhoneStorageDirectory(phoneStoragePath, true));
          loadMore.id = 'workspacePhoneStorageLoadMore';
          phoneStorageList.append(loadMore);
        }
        phoneStorageStatus.textContent = `${Math.min(phoneStorageNextOffset, phoneStorageTotal)} of ${phoneStorageTotal} entries shown. Browse is read-only and stays on this device.`;
        if (!phoneStorageTotal) phoneStorageStatus.textContent = 'This folder is empty.';
      } catch (error) {
        phoneStorageStatus.textContent = `Could not browse phone storage: ${error.message}`;
        console.error('Phone storage browsing failed:', error);
      }
    }

    document.getElementById('workspacePhoneStorageButton').addEventListener('click', () => {
      phoneStoragePanel.hidden = !phoneStoragePanel.hidden;
      if (!phoneStoragePanel.hidden) loadPhoneStorageDirectory('');
    });
    document.getElementById('workspacePhoneStorageRefresh').addEventListener('click', () =>
      loadPhoneStorageDirectory(''));
    document.getElementById('workspacePhoneStorageUp').addEventListener('click', () => {
      const parent = phoneStoragePath.split('/').filter(Boolean);
      parent.pop();
      loadPhoneStorageDirectory(parent.join('/'));
    });
    phoneStorageGrantButton.addEventListener('click', async () => {
      if (!phoneStoragePlugin) return;
      try {
        phoneStorageStatus.textContent = 'Opening Android storage-access settings…';
        const result = await phoneStoragePlugin.requestAccess();
        if (result.granted) await loadPhoneStorageDirectory('');
        else phoneStorageStatus.textContent = 'Access was not granted. You can enable it in Android Settings and try again.';
      } catch (error) {
        phoneStorageStatus.textContent = `Could not request storage access: ${error.message}`;
        console.error('Phone storage permission request failed:', error);
      }
    });

    async function allFiles() {
      return storeRequest('files', 'readonly', store => store.getAll());
    }

    async function refreshFolders() {
      let folders = await storeRequest('folders', 'readonly', store => store.getAll());
      if (!folders.length) {
        try {
          const legacyFolders = JSON.parse(localStorage.getItem('sebei360-files-folders') || '[]');
          if (Array.isArray(legacyFolders)) {
            for (const name of legacyFolders.filter(value => typeof value === 'string' && value.trim())) {
              await storeRequest('folders', 'readwrite', store => store.put({
                id: `legacy-${encodeURIComponent(name.trim().toLocaleLowerCase())}`,
                name: name.trim(),
                createdAt: Date.now()
              }));
            }
            folders = await storeRequest('folders', 'readonly', store => store.getAll());
          }
        } catch (error) {
          status.textContent = `Older folder names could not be migrated: ${error.message}`;
        }
      }
      folderSelect.replaceChildren();
      folderSelect.append(new Option('All files', 'root'));
      folders.filter(folder => !folder.deletedAt).sort((a, b) => a.name.localeCompare(b.name)).forEach(folder => {
        folderSelect.append(new Option(folder.name, folder.id));
      });
      if (![...folderSelect.options].some(option => option.value === activeFolder)) activeFolder = 'root';
      folderSelect.value = activeFolder;
    }

    async function syncRecord(record) {
      if (!navigator.onLine || !syncToggle.checked) {
        if (syncToggle.checked) {
          await storeRequest('fileOutbox', 'readwrite', store => store.put({ id: record.id, updatedAt: Date.now() }));
        }
        return;
      }
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = () => reject(reader.error || new Error('Could not read the file for sync.'));
          reader.readAsDataURL(record.blob);
        });
        const response = await fetch(record.cloudId
          ? `/api/cloud/files/${encodeURIComponent(record.cloudId)}`
          : '/api/cloud/files', {
          method: record.cloudId ? 'PATCH' : 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: record.name, mimeType: record.mimeType, contentBase64: base64 })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Server sync failed.');
        record.cloudId = data.file.id;
        record.syncedAt = Date.now();
        await storeRequest('files', 'readwrite', store => store.put(record));
        status.textContent = `“${record.name}” is saved locally and synced to your server.`;
      } catch (error) {
        await storeRequest('fileOutbox', 'readwrite', store => store.put({ id: record.id, updatedAt: Date.now() }));
        status.textContent = `Saved locally; server sync is queued: ${error.message}`;
      }
    }

    async function refreshFiles() {
      await refreshFolders();
      const query = document.getElementById('workspaceFileSearch').value.trim().toLocaleLowerCase();
      const sort = document.getElementById('workspaceFileSort').value;
      const files = await allFiles();
      const scopedFiles = files.filter(record =>
        (showTrash ? Boolean(record.deletedAt) : !record.deletedAt) &&
        (activeFolder === 'root' || record.folderId === activeFolder)
      );
      const categoryMatches = record =>
        activeFilter === 'all' || categoryGroups[activeFilter].includes(fileCategory(record));
      const visible = scopedFiles.filter(record =>
        categoryMatches(record) &&
        (!query || record.name.toLocaleLowerCase().includes(query))
      );
      visible.sort((a, b) => {
        if (sort === 'size') return b.size - a.size;
        if (sort === 'date') return b.updatedAt - a.updatedAt;
        if (sort === 'type') return fileCategory(a).localeCompare(fileCategory(b)) || a.name.localeCompare(b.name);
        return Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name);
      });
      renderCategories(scopedFiles);
      listHeader.textContent = showTrash
        ? 'Trash'
        : activeFilter === 'all'
          ? 'Recent Files'
          : categories.find(category => category.id === activeFilter)?.name || 'Files';
      fileCountLabel.textContent = `${visible.length} item${visible.length === 1 ? '' : 's'}`;
      list.replaceChildren();
      list.classList.toggle('workspace-file-grid', gridView);
      document.getElementById('workspaceFileUndo').hidden = !undoRecord;
      document.getElementById('workspaceFileTrash').textContent = showTrash ? 'BACK TO FILES' : 'TRASH';
      if (!visible.length) {
        list.append(createElement('p', 'workspace-local-status', showTrash ? 'Trash is empty.' : 'No files found here. Import files to store them offline.'));
        return;
      }
      for (const record of visible) {
        const category = fileCategory(record);
        const row = createElement('article', 'workspace-list-item file-manager-item');
        const icon = createElement('span', 'file-manager-badge', categoryIcons[category] || '📄');
        icon.setAttribute('aria-hidden', 'true');
        const info = createElement('div', 'file-manager-file-info');
        info.append(
          createElement('strong', 'file-manager-file-name', `${record.favorite ? '★ ' : ''}${record.name}`),
          createElement('span', 'file-manager-file-meta', `${categoryLabels[category] || 'File'} · ${prettySize(record.size)} · ${new Date(record.updatedAt).toLocaleDateString()}${record.syncedAt ? ' · Synced' : ''}`)
        );
        const actions = createElement('div', 'file-manager-item-actions');
        row.append(icon, info, actions);
        if (showTrash) {
          const restore = createAction('Restore', async () => {
            record.deletedAt = null;
            record.updatedAt = Date.now();
            await storeRequest('files', 'readwrite', store => store.put(record));
            await refreshFiles();
          });
          restore.classList.add('file-manager-open');
          actions.append(restore, createFileActionMenu(record, true));
          list.append(row);
          continue;
        }
        const open = createAction(category === 'apk' ? 'Download' : 'Open', () => {
          if (category === 'apk') downloadRecord(record);
          else openFile(record);
        });
        open.classList.add('file-manager-open');
        actions.append(open, createFileActionMenu(record, false));
        list.append(row);
      }
    }

    function downloadRecord(record) {
      const url = URL.createObjectURL(record.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = record.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function openFile(record, forcePreview = false) {
      const category = fileCategory(record);
      if (category === 'apk' && !forcePreview) {
        downloadRecord(record);
        return;
      }
      if (!forcePreview && ['document', 'spreadsheet', 'presentation'].includes(category)) {
        officeFileContext = record;
        openApplication('office');
        return;
      }
      preview.hidden = false;
      preview.replaceChildren(createElement('strong', '', `Preview: ${record.name}`));
      const url = URL.createObjectURL(record.blob);
      let element;
      if (category === 'image') {
        element = document.createElement('img');
        element.alt = record.name;
        element.style.maxWidth = '100%';
        element.style.maxHeight = '60vh';
        element.src = url;
      } else if (category === 'audio' || category === 'video') {
        element = document.createElement(category);
        element.controls = true;
        element.src = url;
        element.style.maxWidth = '100%';
      } else if (category === 'pdf') {
        element = document.createElement('iframe');
        element.title = `PDF preview: ${record.name}`;
        element.src = url;
        element.style.cssText = 'width:100%;height:65vh;border:0';
      } else if (record.mimeType.startsWith('text/') || /\.(txt|md|json|csv|html)$/i.test(record.name)) {
        element = createElement('pre', '', await record.blob.text());
        element.style.cssText = 'white-space:pre-wrap;overflow:auto;max-height:60vh';
      } else {
        URL.revokeObjectURL(url);
        preview.append(createElement('p', '', 'Preview is not available for this file type. Use Download to open it in a compatible app.'));
        return;
      }
      preview.append(element, createAction('Close preview', () => {
        URL.revokeObjectURL(url);
        preview.replaceChildren();
        preview.hidden = true;
      }));
      if (category === 'document') {
        element.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
      }
    }

    picker.addEventListener('change', async () => {
      try {
        for (const file of Array.from(picker.files || [])) {
          const existing = (await allFiles()).find(item => item.name === file.name && item.folderId === activeFolder && !item.deletedAt);
          const record = {
            id: existing?.id || crypto.randomUUID(),
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            updatedAt: Date.now(),
            favorite: existing?.favorite || false,
            folderId: activeFolder,
            blob: file,
            cloudId: existing?.cloudId || null
          };
          await storeRequest('files', 'readwrite', store => store.put(record));
          if (document.getElementById('workspaceFileSync').checked) await syncRecord(record);
        }
        status.textContent = `${picker.files.length} file${picker.files.length === 1 ? '' : 's'} saved in IndexedDB on this device.`;
        picker.value = '';
        await refreshFiles();
      } catch (error) {
        status.textContent = `Import failed: ${error.message}`;
        console.error('File Manager import failed:', error);
      }
    });
    document.getElementById('workspaceFileSearch').addEventListener('input', refreshFiles);
    document.getElementById('workspaceFileSort').addEventListener('change', refreshFiles);
    folderSelect.addEventListener('change', () => {
      activeFolder = folderSelect.value;
      refreshFiles();
    });
    document.getElementById('workspaceFileUpload').addEventListener('click', () => picker.click());
    document.getElementById('workspaceFileCreateFolder').addEventListener('click', async () => {
      const name = window.prompt('New folder name')?.trim();
      if (!name) return;
      const folders = await storeRequest('folders', 'readonly', store => store.getAll());
      if (folders.some(folder => !folder.deletedAt && folder.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        status.textContent = 'A folder with that name already exists.';
        return;
      }
      const folder = { id: crypto.randomUUID(), name, createdAt: Date.now() };
      await storeRequest('folders', 'readwrite', store => store.put(folder));
      activeFolder = folder.id;
      await refreshFiles();
      status.textContent = `Folder “${name}” created on this device.`;
    });
    document.getElementById('workspaceFileUndo').addEventListener('click', async () => {
      if (!undoRecord) return;
      undoRecord.deletedAt = null;
      await storeRequest('files', 'readwrite', store => store.put(undoRecord));
      status.textContent = `“${undoRecord.name}” restored.`;
      undoRecord = null;
      await refreshFiles();
    });
    document.getElementById('workspaceFileTrash').addEventListener('click', () => {
      showTrash = !showTrash;
      refreshFiles();
    });
    document.getElementById('workspaceFileView').addEventListener('click', event => {
      gridView = !gridView;
      event.currentTarget.textContent = gridView ? 'LIST VIEW' : 'GRID VIEW';
      refreshFiles();
    });
    async function updateStorageReport() {
      const storageLabel = document.getElementById('workspaceFileStorage');
      const progress = document.getElementById('workspaceFileStorageProgress');
      const fill = document.getElementById('workspaceFileStorageFill');
      if (!navigator.storage?.estimate) {
        storageLabel.textContent = 'Storage estimate unavailable';
        progress.setAttribute('aria-valuenow', '0');
        fill.style.width = '0%';
        return;
      }
      try {
        const estimate = await navigator.storage.estimate();
        const used = Math.max(0, Number(estimate.usage) || 0);
        const quota = Math.max(0, Number(estimate.quota) || 0);
        const percent = quota ? Math.min(100, Math.round((used / quota) * 100)) : 0;
        storageLabel.textContent = quota
          ? `${prettySize(used)} of ${prettySize(quota)} used`
          : `${prettySize(used)} used · quota unavailable`;
        progress.setAttribute('aria-valuenow', String(percent));
        fill.style.width = `${percent}%`;
      } catch (error) {
        storageLabel.textContent = 'Storage estimate unavailable';
        progress.setAttribute('aria-valuenow', '0');
        fill.style.width = '0%';
        console.error('Browser storage estimate failed:', error);
      }
    }
    Promise.all([updateStorageReport(), refreshFiles()]).catch(error => {
      status.textContent = `Local file storage could not be loaded: ${error.message}`;
      console.error('Unable to load File Manager storage:', error);
    });
  }

  async function renderCloudFiles() {
    windowContent.innerHTML = `
      <p>Authenticated server-backed file storage. Files are written to persistent server storage; configure a persistent Docker volume for cross-container retention.</p>
      <form class="workspace-form" id="workspaceCloudForm">
        <input id="workspaceCloudPicker" type="file" max="5242880" aria-label="Choose a file to upload">
        <button type="submit">UPLOAD FILE</button>
        <div class="workspace-local-status" id="workspaceCloudStatus" role="status"></div>
      </form>
      <div class="workspace-list" id="workspaceCloudList"></div>
    `;
    const status = document.getElementById('workspaceCloudStatus');
    const list = document.getElementById('workspaceCloudList');
    async function loadFiles() {
      list.replaceChildren();
      try {
        const response = await fetch('/api/cloud/files', { credentials: 'same-origin' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load cloud files.');
        if (!data.files.length) {
          list.append(createElement('p', 'workspace-local-status', 'No server-backed files yet.'));
          return;
        }
        for (const file of data.files) {
          const row = createElement('div', 'workspace-list-item');
          const label = createElement('span', '', `${file.name} · ${(file.sizeBytes / 1024).toFixed(1)} KB`);
          const download = createElement('button', '', 'Download');
          download.type = 'button';
          download.addEventListener('click', () => {
            window.location.href = `/api/cloud/files/${encodeURIComponent(file.id)}/download`;
          });
          const remove = createElement('button', '', 'Delete');
          remove.type = 'button';
          remove.addEventListener('click', async () => {
            try {
              const result = await fetch(`/api/cloud/files/${encodeURIComponent(file.id)}`, {
                method: 'DELETE',
                credentials: 'same-origin'
              });
              const resultData = await result.json();
              if (!result.ok) throw new Error(resultData.error || 'Unable to delete file.');
              await loadFiles();
              status.textContent = 'File deleted.';
            } catch (error) {
              status.textContent = error.message;
              console.error('Unable to delete cloud file:', error);
            }
          });
          row.append(label, download, remove);
          list.append(row);
        }
      } catch (error) {
        status.textContent = error.message;
        console.error('Unable to load cloud files:', error);
      }
    }
    document.getElementById('workspaceCloudForm').addEventListener('submit', async event => {
      event.preventDefault();
      const file = document.getElementById('workspaceCloudPicker').files[0];
      if (!file) {
        status.textContent = 'Choose a file first.';
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        status.textContent = 'Use a file smaller than 5 MB.';
        return;
      }
      status.textContent = 'Reading and uploading file…';
      try {
        const contentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = () => reject(reader.error || new Error('Unable to read the file.'));
          reader.readAsDataURL(file);
        });
        const response = await fetch('/api/cloud/files', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: file.name, mimeType: file.type, contentBase64 })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Upload failed.');
        document.getElementById('workspaceCloudPicker').value = '';
        status.textContent = 'File uploaded to server-backed storage.';
        await loadFiles();
      } catch (error) {
        status.textContent = error.message;
        console.error('Cloud file upload failed:', error);
      }
    });
    await loadFiles();
  }

  function renderImageStudio() {
    windowContent.innerHTML = `
      <p>Open a local image for basic in-browser viewing and export. No image leaves this browser.</p>
      <form class="workspace-form">
        <input id="workspaceImagePicker" type="file" accept="image/*" aria-label="Choose an image">
        <div class="workspace-inline"><button type="button" id="workspaceImageGrayscale">GRAYSCALE</button><button type="button" id="workspaceImageDownload">DOWNLOAD PNG</button></div>
      </form>
      <canvas id="workspaceImageCanvas" width="800" height="500" style="width:100%;max-height:420px;border:1px solid var(--line);border-radius:6px;margin-top:12px"></canvas>
      <div class="workspace-local-status" id="workspaceImageStatus" role="status"></div>
    `;
    const canvas = document.getElementById('workspaceImageCanvas');
    const context = canvas.getContext('2d');
    const status = document.getElementById('workspaceImageStatus');
    document.getElementById('workspaceImagePicker').addEventListener('change', event => {
      const file = event.currentTarget.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(800 / image.width, 500 / image.height, 1);
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        status.textContent = `Loaded ${file.name} locally.`;
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        status.textContent = 'Unable to read that image.';
      };
      image.src = url;
    });
    document.getElementById('workspaceImageGrayscale').addEventListener('click', () => {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < pixels.data.length; index += 4) {
        const gray = pixels.data[index] * 0.299 + pixels.data[index + 1] * 0.587 + pixels.data[index + 2] * 0.114;
        pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = gray;
      }
      context.putImageData(pixels, 0, 0);
      status.textContent = 'Grayscale applied locally.';
    });
    document.getElementById('workspaceImageDownload').addEventListener('click', () => {
      const link = document.createElement('a');
      link.download = 'sebei-360-image.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
      status.textContent = 'PNG export created locally.';
    });
  }

  function renderMusicStudio() {
    windowContent.innerHTML = `
      <p>Create a short local oscillator pattern. It runs in your browser and is not uploaded or rendered by a cloud music provider.</p>
      <form class="workspace-form" id="workspaceBeatForm">
        <div class="workspace-inline"><select id="workspaceBeatTone" aria-label="Tone"><option value="261.63">C4</option><option value="293.66">D4</option><option value="329.63">E4</option><option value="392">G4</option></select><input id="workspaceBeatCount" type="number" min="1" max="16" value="8" aria-label="Note count"><input id="workspaceBeatTempo" type="number" min="60" max="180" value="120" aria-label="Tempo"></div>
        <button type="submit">PLAY LOCAL PATTERN</button>
        <div class="workspace-local-status" id="workspaceBeatStatus" role="status"></div>
      </form>
    `;
    document.getElementById('workspaceBeatForm').addEventListener('submit', event => {
      event.preventDefault();
      const context = new (window.AudioContext || window.webkitAudioContext)();
      const frequency = Number(document.getElementById('workspaceBeatTone').value);
      const count = Math.max(1, Math.min(16, Number(document.getElementById('workspaceBeatCount').value)));
      const tempo = Math.max(60, Math.min(180, Number(document.getElementById('workspaceBeatTempo').value)));
      const duration = 60 / tempo / 2;
      for (let index = 0; index < count; index += 1) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency * (index % 4 === 0 ? 1 : 1.25);
        const start = context.currentTime + index * duration;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.9);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + duration);
      }
      document.getElementById('workspaceBeatStatus').textContent = `Playing ${count} local tones at ${tempo} BPM.`;
    });
  }

  function renderVideoStudio() {
    windowContent.innerHTML = `
      <p>Record from your camera and microphone in the browser. Recording requires browser permission and remains local until you download it.</p>
      <form class="workspace-form">
        <div class="workspace-inline"><button type="button" id="workspaceVideoStart">START CAMERA</button><button type="button" id="workspaceVideoRecord" disabled>START RECORDING</button><button type="button" id="workspaceVideoStop" disabled>STOP</button></div>
      </form>
      <video id="workspaceVideoPreview" autoplay muted playsinline style="width:100%;max-height:380px;margin-top:12px;border-radius:6px;background:#081522"></video>
      <div class="workspace-local-status" id="workspaceVideoStatus" role="status"></div>
    `;
    let stream = null;
    let recorder = null;
    let chunks = [];
    const status = document.getElementById('workspaceVideoStatus');
    const preview = document.getElementById('workspaceVideoPreview');
    document.getElementById('workspaceVideoStart').addEventListener('click', async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        status.textContent = 'Camera recording is not supported by this browser.';
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        preview.srcObject = stream;
        document.getElementById('workspaceVideoRecord').disabled = false;
        status.textContent = 'Camera connected locally.';
      } catch (error) {
        status.textContent = 'Camera permission was denied or unavailable.';
        console.error('Local camera connection failed:', error);
      }
    });
    document.getElementById('workspaceVideoRecord').addEventListener('click', () => {
      if (!stream) return;
      if (!window.MediaRecorder) {
        status.textContent = 'Media recording is not supported by this browser.';
        return;
      }
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'sebei-360-recording.webm';
        link.textContent = 'Download local recording';
        link.className = 'workspace-primary';
        link.style.display = 'inline-block';
        link.style.marginTop = '8px';
        link.style.lineHeight = '37px';
        windowContent.append(link);
        status.textContent = 'Recording ready to download. It remains local.';
      };
      recorder.start();
      document.getElementById('workspaceVideoRecord').disabled = true;
      document.getElementById('workspaceVideoStop').disabled = false;
      status.textContent = 'Recording locally…';
    });
    document.getElementById('workspaceVideoStop').addEventListener('click', () => {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      document.getElementById('workspaceVideoStop').disabled = true;
      document.getElementById('workspaceVideoRecord').disabled = false;
    });
  }

  function renderMusicPlayer() {
    if (window.sebeiMusic) {
      window.sebeiMusic.open();
      return;
    }
    windowContent.append(createElement('p', 'workspace-local-status', 'The music library is still loading.'));
  }

  function renderCalculator() {
    windowContent.innerHTML = `
      <form class="workspace-form" id="workspaceCalculator">
        <div class="workspace-inline"><input type="number" step="any" id="workspaceNumberA" aria-label="First number" placeholder="First number" required><select id="workspaceOperation" aria-label="Operation"><option value="add">Add (+)</option><option value="subtract">Subtract (−)</option><option value="multiply">Multiply (×)</option><option value="divide">Divide (÷)</option></select><input type="number" step="any" id="workspaceNumberB" aria-label="Second number" placeholder="Second number" required></div>
        <button type="submit">CALCULATE</button>
        <output class="workspace-local-status" id="workspaceCalculation" aria-live="polite"></output>
      </form>
    `;
    document.getElementById('workspaceCalculator').addEventListener('submit', event => {
      event.preventDefault();
      const first = Number(document.getElementById('workspaceNumberA').value);
      const second = Number(document.getElementById('workspaceNumberB').value);
      const operation = document.getElementById('workspaceOperation').value;
      if (!Number.isFinite(first) || !Number.isFinite(second)) {
        document.getElementById('workspaceCalculation').textContent = 'Enter valid numbers.';
        return;
      }
      if (operation === 'divide' && second === 0) {
        document.getElementById('workspaceCalculation').textContent = 'Division by zero is undefined.';
        return;
      }
      const result = operation === 'add' ? first + second
        : operation === 'subtract' ? first - second
          : operation === 'multiply' ? first * second : first / second;
      document.getElementById('workspaceCalculation').textContent = `Result: ${result}`;
    });
  }

  async function renderMessages() {
    windowContent.innerHTML = `
      <nav class="chat-tabs" aria-label="Chat sections">
        <button type="button" class="active" data-chat-tab="chats">Chats</button>
        <button type="button" data-chat-tab="friends">Find Friends</button>
        <button type="button" data-chat-tab="requests">Requests <span id="chatRequestBadge" class="chat-badge" hidden>0</span></button>
      </nav>
      <section data-chat-panel="chats">
        <form class="workspace-inline chat-phone-form" id="chatPhoneForm">
          <input id="chatPhoneNumber" type="tel" inputmode="tel" autocomplete="tel" placeholder="Start chat by phone (+256…)" aria-label="Registered phone number">
          <button type="submit" class="workspace-primary">START CHAT</button>
        </form>
        <div class="chat-layout">
          <div class="chat-conversations" id="chatConversationList" aria-label="Conversations"></div>
          <section class="chat-thread" aria-live="polite">
            <header class="chat-thread-header"><strong id="chatThreadName">Choose a conversation</strong><span id="chatThreadPresence"></span></header>
            <div class="chat-request-actions" id="chatRequestActions" hidden></div>
            <div class="chat-messages" id="chatMessageList"></div>
            <form class="workspace-inline chat-compose" id="workspaceMessageForm">
              <input id="workspaceMessageBody" maxlength="2000" placeholder="Write a message…" aria-label="Message" autocomplete="off" required>
              <button type="submit" class="workspace-primary">SEND</button>
            </form>
          </section>
        </div>
      </section>
      <section data-chat-panel="friends" hidden>
        <form class="workspace-inline chat-search-form" id="chatFriendSearchForm">
          <input id="chatFriendSearch" type="search" placeholder="Search by name, username, or phone" aria-label="Find friends">
          <button class="workspace-primary" type="submit">SEARCH</button>
        </form>
        <div class="chat-discovery-list" id="chatDiscoveryList"></div>
      </section>
      <section data-chat-panel="requests" hidden>
        <div class="chat-discovery-list" id="chatRequestsList"></div>
      </section>
      <div class="workspace-local-status" id="workspaceMessageStatus" role="status"></div>
    `;
    const status = document.getElementById('workspaceMessageStatus');
    const list = document.getElementById('chatMessageList');
    const conversationList = document.getElementById('chatConversationList');
    let activeRecipientId = '';
    let activePeer = null;
    let conversations = [];
    let discovery = [];
    let requests = { incoming: [], outgoing: [] };
    const onlineUsers = new Set();
    const typingUsers = new Map();
    let typingTimer = null;
    let typingSent = false;
    const jsonRequest = async (url, options = {}) => {
      const response = await fetch(url, {
        credentials: 'same-origin',
        ...options,
        headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The chat request failed.');
      return data;
    };
    const setStatus = message => { status.textContent = message || ''; };

    // Keep chat labels consistent between the conversation list and thread header.
    function presenceLabel(person) {
      if (typingUsers.has(person.id)) return 'typing…';
      if (onlineUsers.has(person.id) || person.online) return 'online';
      if (!person.lastSeenAt) return 'last seen unavailable';
      const timestamp = Date.parse(`${person.lastSeenAt}Z`);
      return Number.isNaN(timestamp) ? 'last seen recently' : `last seen ${new Date(timestamp).toLocaleString()}`;
    }

    function addAction(parent, label, action, className = '') {
      const button = createElement('button', className, label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await action(); }
        catch (error) { setStatus(error.message); console.error('Chat action failed:', error); }
        finally { button.disabled = false; }
      });
      parent.append(button);
      return button;
    }

    function selectTab(tab) {
      windowContent.querySelectorAll('[data-chat-tab]').forEach(button => {
        button.classList.toggle('active', button.dataset.chatTab === tab);
      });
      windowContent.querySelectorAll('[data-chat-panel]').forEach(panel => {
        panel.hidden = panel.dataset.chatPanel !== tab;
      });
      if (tab === 'friends' && signedIn) loadDiscovery();
      if (tab === 'requests' && signedIn) loadRequests();
      if (!signedIn && (tab === 'friends' || tab === 'requests')) setStatus('Sign in to discover members and manage requests.');
    }
    windowContent.querySelectorAll('[data-chat-tab]').forEach(button => {
      button.addEventListener('click', () => selectTab(button.dataset.chatTab));
    });

    function renderConversationList() {
      conversationList.replaceChildren();
      if (!conversations.length) {
        conversationList.append(createElement('p', 'chat-empty', 'No chats yet. Search for a member or start with their phone number.'));
        return;
      }
      for (const person of conversations) {
        const row = createElement('button', `chat-conversation${person.id === activeRecipientId ? ' selected' : ''}`);
        row.type = 'button';
        const avatar = createElement('img', 'chat-avatar');
        avatar.src = person.avatarUrl || '/icons/icon-180.png';
        avatar.alt = '';
        const copy = createElement('span', 'chat-conversation-copy');
        const name = createElement('strong', '', person.displayName);
        const preview = createElement('span', '', typingUsers.has(person.id) ? 'typing…' : (person.lastMessage || 'Start a conversation'));
        const meta = createElement('small', '', person.messageRequest ? 'Message Request' : presenceLabel(person));
        copy.append(name, preview, meta);
        row.append(avatar, copy);
        row.addEventListener('click', () => openConversation(person));
        conversationList.append(row);
      }
    }

    async function loadConversations() {
      const data = await jsonRequest('/api/messages');
      conversations = data.conversations;
      onlineUsers.clear();
      conversations.forEach(person => { if (person.online) onlineUsers.add(person.id); });
      if (activePeer) {
        const updatedPeer = conversations.find(person => person.id === activePeer.id);
        if (updatedPeer) {
          activePeer.online = updatedPeer.online;
          activePeer.lastSeenAt = updatedPeer.lastSeenAt;
        }
      }
      renderConversationList();
      if (activePeer) renderThreadHeader();
      refreshRequestBadge();
    }

    async function loadMessages() {
      if (!activeRecipientId) {
        list.replaceChildren();
        return;
      }
      try {
        const response = await fetch(`/api/messages?with=${encodeURIComponent(activeRecipientId)}`, { credentials: 'same-origin' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load messages.');
        list.replaceChildren();
        if (!data.messages.length) list.append(createElement('p', 'chat-empty', 'No messages here yet. Say hello.'));
        for (const message of data.messages) {
          const own = message.senderId !== activeRecipientId;
          const row = createElement('article', `chat-message${own ? ' own' : ''}`);
          const text = createElement('p', '', message.body);
          const footer = createElement('small', '', message.createdAt ? new Date(`${message.createdAt}Z`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
          if (own) {
            const ticks = createElement('span', `chat-ticks ${message.status === 'seen' ? 'seen' : ''}`,
              message.status === 'sent' ? '✓' : '✓✓');
            ticks.setAttribute('aria-label', message.status);
            footer.append(ticks);
          }
          row.append(text, footer);
          list.append(row);
        }
        list.scrollTop = list.scrollHeight;
        if (messageSocket?.connected && document.visibilityState === 'visible') {
          messageSocket.emit('conversation:open', { peerId: activeRecipientId });
        }
        setStatus('');
      } catch (error) {
        status.textContent = error.message;
        console.error('Unable to load direct messages:', error);
      }
    }

    function renderThreadHeader() {
      document.getElementById('chatThreadName').textContent = activePeer?.displayName || 'Choose a conversation';
      document.getElementById('chatThreadPresence').textContent = activePeer ? presenceLabel(activePeer) : '';
      const actions = document.getElementById('chatRequestActions');
      actions.replaceChildren();
      actions.hidden = !activePeer?.messageRequest;
      if (!activePeer?.messageRequest) return;
      actions.append(createElement('strong', '', 'Message Request'));
      addAction(actions, 'Accept', async () => {
        await jsonRequest(`/api/messages/${encodeURIComponent(activePeer.id)}/request/accept`, { method: 'POST', body: '{}' });
        activePeer.messageRequest = false;
        await loadConversations();
        renderThreadHeader();
      });
      addAction(actions, 'Block', async () => {
        await jsonRequest(`/api/people/${encodeURIComponent(activePeer.id)}/block`, { method: 'POST', body: '{}' });
        activeRecipientId = '';
        activePeer = null;
        await loadConversations();
        renderThreadHeader();
        list.replaceChildren();
      });
      addAction(actions, 'Add Friend', async () => {
        await jsonRequest('/api/friends/requests', {
          method: 'POST', body: JSON.stringify({ recipientId: activePeer.id })
        });
        await loadRequests();
        setStatus('Friend request sent.');
      });
    }

    async function openConversation(person) {
      stopTyping();
      activeRecipientId = person.id;
      activePeer = person;
      selectTab('chats');
      renderThreadHeader();
      renderConversationList();
      await loadMessages();
      document.getElementById('workspaceMessageBody').focus({ preventScroll: true });
    }

    document.getElementById('chatPhoneForm').addEventListener('submit', async event => {
      event.preventDefault();
      const phone = document.getElementById('chatPhoneNumber').value.trim();
      if (!phone) return;
      try {
        const data = await jsonRequest(`/api/people/lookup?phone=${encodeURIComponent(phone)}`);
        document.getElementById('chatPhoneNumber').value = '';
        await openConversation(data.person);
      } catch (error) { setStatus(error.message); }
    });

    document.getElementById('workspaceMessageForm').addEventListener('submit', async event => {
      event.preventDefault();
      const body = document.getElementById('workspaceMessageBody');
      if (!activeRecipientId) {
        status.textContent = 'Choose a member before sending.';
        return;
      }
      try {
        const response = await fetch('/api/messages', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipientId: activeRecipientId, body: body.value })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to send message.');
        body.value = '';
        setStatus('');
        stopTyping();
        await loadConversations();
        await loadMessages();
      } catch (error) {
        if (!navigator.onLine) {
          const outbox = JSON.parse(localStorage.getItem('sebei360-message-outbox') || '[]');
          outbox.push({ recipientId: activeRecipientId, body: body.value, queuedAt: new Date().toISOString() });
          localStorage.setItem('sebei360-message-outbox', JSON.stringify(outbox));
          body.value = '';
          setStatus('Offline: message queued locally and will be sent when connection returns.');
        } else {
          setStatus(error.message);
        }
        console.error('Unable to send direct message:', error);
      }
    });

    const messageBody = document.getElementById('workspaceMessageBody');
    function stopTyping() {
      clearTimeout(typingTimer);
      typingTimer = null;
      if (typingSent && activeRecipientId) messageSocket?.emit('typing:stop', { recipientId: activeRecipientId });
      typingSent = false;
    }
    messageBody.addEventListener('input', () => {
      if (!activeRecipientId || !messageSocket?.connected) return;
      if (!typingSent) messageSocket.emit('typing:start', { recipientId: activeRecipientId });
      typingSent = true;
      clearTimeout(typingTimer);
      typingTimer = setTimeout(stopTyping, 2000);
    });
    messageBody.addEventListener('blur', stopTyping);

    async function loadDiscovery() {
      const search = document.getElementById('chatFriendSearch').value.trim();
      try {
        const data = await jsonRequest(`/api/friends/discover?q=${encodeURIComponent(search)}`);
        discovery = data.people;
        renderDiscovery();
      } catch (error) { setStatus(error.message); }
    }

    function renderDiscovery() {
      const target = document.getElementById('chatDiscoveryList');
      target.replaceChildren();
      if (!discovery.length) {
        target.append(createElement('p', 'chat-empty', 'No people match this search.'));
        return;
      }
      for (const person of discovery) {
        const card = createElement('article', 'chat-person-card');
        const avatar = createElement('img', 'chat-avatar');
        avatar.src = person.avatarUrl || '/icons/icon-180.png';
        avatar.alt = '';
        const copy = createElement('div', 'chat-person-copy');
        copy.append(createElement('strong', '', person.displayName));
        copy.append(createElement('span', '', `@${person.username} · ${person.mutualFriendCount} mutual friend${person.mutualFriendCount === 1 ? '' : 's'}`));
        card.append(avatar, copy);
        if (person.isFriend) {
          addAction(card, 'Message', () => openConversation(person), 'chat-action');
        } else if (person.incomingRequestId) {
          addAction(card, 'Confirm', async () => {
            await jsonRequest(`/api/friends/requests/${encodeURIComponent(person.incomingRequestId)}/accept`, { method: 'POST', body: '{}' });
            await loadDiscovery(); await loadRequests();
          }, 'chat-action');
          addAction(card, 'Delete', async () => {
            await jsonRequest(`/api/friends/requests/${encodeURIComponent(person.incomingRequestId)}/decline`, { method: 'POST', body: '{}' });
            await loadDiscovery(); await loadRequests();
          }, 'chat-action secondary');
        } else if (person.outgoingRequestId) {
          addAction(card, 'Request Sent', () => {}, 'chat-action secondary').disabled = true;
          addAction(card, 'Cancel Request', async () => {
            await jsonRequest(`/api/friends/requests/${encodeURIComponent(person.outgoingRequestId)}/cancel`, { method: 'POST', body: '{}' });
            await loadDiscovery(); await loadRequests();
          }, 'chat-action secondary');
        } else {
          addAction(card, 'Add Friend', async () => {
            await jsonRequest('/api/friends/requests', { method: 'POST', body: JSON.stringify({ recipientId: person.id }) });
            await loadDiscovery(); await loadRequests();
          }, 'chat-action');
        }
        target.append(card);
      }
    }

    document.getElementById('chatFriendSearchForm').addEventListener('submit', event => {
      event.preventDefault();
      loadDiscovery();
    });
    let friendSearchTimer = null;
    document.getElementById('chatFriendSearch').addEventListener('input', () => {
      clearTimeout(friendSearchTimer);
      friendSearchTimer = setTimeout(loadDiscovery, 250);
    });

    async function loadRequests() {
      try {
        requests = await jsonRequest('/api/friends/requests');
        const target = document.getElementById('chatRequestsList');
        target.replaceChildren();
        const incomingHeading = createElement('h3', 'chat-section-heading', `Incoming (${requests.incoming.length})`);
        target.append(incomingHeading);
        for (const request of requests.incoming) {
          const person = { id: request.userId, displayName: request.displayName, username: request.username, avatarUrl: request.avatarUrl };
          const card = createElement('article', 'chat-person-card');
          const avatar = createElement('img', 'chat-avatar');
          avatar.src = person.avatarUrl || '/icons/icon-180.png'; avatar.alt = '';
          const copy = createElement('div', 'chat-person-copy');
          copy.append(createElement('strong', '', person.displayName), createElement('span', '', `@${person.username}`));
          card.append(avatar, copy);
          addAction(card, 'Confirm', async () => {
            await jsonRequest(`/api/friends/requests/${encodeURIComponent(request.id)}/accept`, { method: 'POST', body: '{}' });
            await loadRequests(); await loadConversations();
          }, 'chat-action');
          addAction(card, 'Delete', async () => {
            await jsonRequest(`/api/friends/requests/${encodeURIComponent(request.id)}/decline`, { method: 'POST', body: '{}' });
            await loadRequests();
          }, 'chat-action secondary');
          target.append(card);
        }
        target.append(createElement('h3', 'chat-section-heading', `Sent (${requests.outgoing.length})`));
        for (const request of requests.outgoing) {
          const card = createElement('article', 'chat-person-card');
          card.append(createElement('strong', 'chat-person-copy', request.displayName));
          addAction(card, 'Request Sent', () => {}, 'chat-action secondary').disabled = true;
          addAction(card, 'Cancel Request', async () => {
            await jsonRequest(`/api/friends/requests/${encodeURIComponent(request.id)}/cancel`, { method: 'POST', body: '{}' });
            await loadRequests(); await loadDiscovery();
          }, 'chat-action secondary');
          target.append(card);
        }
        if (!requests.incoming.length && !requests.outgoing.length) {
          target.append(createElement('p', 'chat-empty', 'You have no pending friend requests.'));
        }
        refreshRequestBadge();
      } catch (error) { setStatus(error.message); }
    }

    async function refreshRequestBadge() {
      try {
        const data = await jsonRequest('/api/friends/requests');
        const badge = document.getElementById('chatRequestBadge');
        const count = data.incoming.length + conversations.filter(item => item.messageRequest).length;
        badge.textContent = String(count);
        badge.hidden = count === 0;
      } catch (error) { setStatus(error.message); }
    }

    let signedIn = false;
    try {
      signedIn = Boolean((await jsonRequest('/api/me')).user);
    } catch (error) {
      setStatus(`Chat sign-in status could not be checked: ${error.message}`);
    }
    if (signedIn && typeof io === 'function') {
      messageSocket = io({ withCredentials: true });
      messageSocket.on('connect', () => {
        typingUsers.clear();
        setStatus('');
        loadConversations().catch(error => setStatus(error.message));
        if (activeRecipientId) loadMessages();
      });
      messageSocket.on('disconnect', () => {
        typingUsers.clear();
        renderConversationList();
        if (activePeer) renderThreadHeader();
      });
      messageSocket.on('connect_error', error => setStatus(error.message || 'Chat realtime connection failed.'));
      messageSocket.on('message:new', message => {
        if (message.senderId === activeRecipientId || message.recipientId === activeRecipientId) loadMessages();
        loadConversations().catch(error => setStatus(error.message));
      });
      messageSocket.on('message:status', message => {
        if (message.senderId === activeRecipientId || message.recipientId === activeRecipientId) loadMessages();
        loadConversations().catch(error => setStatus(error.message));
      });
      messageSocket.on('typing:start', data => {
        typingUsers.set(data.userId, data.displayName);
        renderConversationList();
        if (data.userId === activeRecipientId) renderThreadHeader();
      });
      messageSocket.on('typing:stop', data => {
        typingUsers.delete(data.userId);
        renderConversationList();
        if (data.userId === activeRecipientId) renderThreadHeader();
      });
      messageSocket.on('presence:update', data => {
        if (data.online) onlineUsers.add(data.userId); else onlineUsers.delete(data.userId);
        const person = conversations.find(item => item.id === data.userId);
        if (person) { person.online = data.online; person.lastSeenAt = data.lastSeenAt; }
        renderConversationList();
        if (activePeer?.id === data.userId) {
          activePeer.online = data.online; activePeer.lastSeenAt = data.lastSeenAt;
          renderThreadHeader();
        }
      });
      messageSocket.on('friend:requests', () => {
        refreshRequestBadge();
        if (!document.querySelector('[data-chat-panel="requests"]').hidden) loadRequests();
      });
      messageSocket.on('message:request-updated', () => loadConversations());
    } else if (signedIn) {
      setStatus('Realtime chat is unavailable; REST messaging remains available.');
    }

    async function flushMessageOutbox() {
      if (!navigator.onLine) return;
      const outbox = JSON.parse(localStorage.getItem('sebei360-message-outbox') || '[]');
      if (!outbox.length) return;
      const remaining = [];
      for (const queued of outbox) {
        try {
          const response = await fetch('/api/messages', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipientId: queued.recipientId, body: queued.body })
          });
          if (!response.ok) remaining.push(queued);
        } catch {
          remaining.push(queued);
        }
      }
      localStorage.setItem('sebei360-message-outbox', JSON.stringify(remaining));
      setStatus(remaining.length
        ? `${remaining.length} message(s) remain queued.`
        : 'Queued messages sent successfully.');
      await loadConversations();
      await loadMessages();
    }
    window.addEventListener('online', flushMessageOutbox);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && activeRecipientId) loadMessages();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    if (signedIn) {
      try { await loadConversations(); }
      catch (error) { setStatus(error.message); }
    } else {
      renderConversationList();
      setStatus('Sign in to connect to chat.');
    }
    messageCleanup = () => {
      stopTyping();
      clearTimeout(friendSearchTimer);
      messageSocket?.disconnect();
      messageSocket = null;
      window.removeEventListener('online', flushMessageOutbox);
      document.removeEventListener('visibilitychange', handleVisibility);
      messageCleanup = null;
    };
  }

  function openApplication(id) {
    if (id === 'home') {
      closeWindow();
      document.getElementById('workspace-home').scrollIntoView({ behavior: 'smooth' });
      return;
    }
    const app = applications[id];
    if (!app) return;
    const openingFile = id === 'office' ? officeFileContext : null;
    if (!overlay.hidden) closeWindow();
    officeFileContext = openingFile;
    currentNoteId = null;
    windowTitle.textContent = app.title;
    windowContent.replaceChildren();
    overlay.hidden = false;
    overlay.setAttribute('aria-hidden', 'false');
    windowElement.style.left = '';
    windowElement.style.top = '';
    windowElement.style.transform = '';
    if (app.mode === 'ai') renderAiStudio();
    else if (app.mode === 'section') renderSectionApp(app.section);
    else if (app.mode === 'browser') renderBrowser();
    else if (app.mode === 'office') renderOffice();
    else if (app.mode === 'library') renderLibrary();
    else if (app.mode === 'library-bible') renderLibrary('bible');
    else if (app.mode === 'library-dictionary') renderLibrary('dictionary');
    else if (app.mode === 'library-stories') renderLibrary('stories');
    else if (app.mode === 'watch') renderWatch();
    else if (app.mode === 'broadcast') renderBroadcast();
    else if (app.mode === 'news') renderPageSection('news', 'SEBEI News');
    else if (app.mode === 'sports') renderPageSection('sports', 'SEBEI Sports');
    else if (app.mode === 'notes') renderNotes(false);
    else if (app.mode === 'code') renderNotes(true);
    else if (app.mode === 'tasks') renderTasks();
    else if (app.mode === 'files') renderFileManager();
    else if (app.mode === 'player') renderMusicPlayer();
    else if (app.mode === 'cloud') renderCloudFiles();
    else if (app.mode === 'image') renderImageStudio();
    else if (app.mode === 'music') renderMusicStudio();
    else if (app.mode === 'video') renderVideoStudio();
    else if (app.mode === 'messages') renderMessages();
    else if (app.mode === 'calculator') renderCalculator();
    else if (app.mode === 'tools') renderTools();
    else if (app.mode === 'tools-calculator') renderToolsTab('calculator');
    else if (app.mode === 'tools-calendar') renderToolsTab('calendar');
    else if (app.mode === 'offline') renderOfflineLibrary();
    closeButton.focus();
  }

  function renderPageSection(sectionId, title) {
    windowContent.innerHTML = `
      <p>${title} uses the live SEBEI 360 content area. Open it here, or continue browsing the full page.</p>
      <button type="button" class="workspace-primary" id="ecosystemOpenSection">OPEN ${title.toUpperCase()}</button>
    `;
    document.getElementById('ecosystemOpenSection').addEventListener('click', () => {
      closeWindow();
      const section = document.getElementById(sectionId);
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function renderWatch() {
    windowContent.innerHTML = `
      <p>SEBEI Watch plays the official SEBEI 360 MEDIA channel. Browse YouTube for videos from other creators; playback and any download options remain controlled by YouTube and each video owner.</p>
      <div class="workspace-inline">
        <button type="button" class="workspace-primary" id="ecosystemWatchChannel">OPEN OFFICIAL CHANNEL</button>
        <button type="button" id="ecosystemWatchBrowse">BROWSE YOUTUBE</button>
        <button type="button" id="ecosystemWatchVideos">OPEN SEBEI WATCH</button>
      </div>
      <div class="workspace-list" id="ecosystemWatchList">
        <p class="workspace-local-status">Recent uploads and saved playback information are loaded in the SEBEI Watch section.</p>
      </div>
    `;
    document.getElementById('ecosystemWatchChannel').addEventListener('click', () => {
      window.open('https://www.youtube.com/@sebei360mediamark', '_blank', 'noopener,noreferrer');
    });
    document.getElementById('ecosystemWatchBrowse').addEventListener('click', () => {
      window.open('https://www.youtube.com', '_blank', 'noopener,noreferrer');
    });
    document.getElementById('ecosystemWatchVideos').addEventListener('click', () => {
      closeWindow();
      document.getElementById('watch').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function renderBrowser() {
    windowContent.innerHTML = `
      <p>The secure browser workspace opens only normal HTTPS/HTTP pages and never bypasses a site's protections.</p>
      <form class="workspace-form" id="ecosystemBrowserForm">
        <div class="workspace-inline">
          <input id="ecosystemBrowserAddress" type="text" value="https://www.google.com" aria-label="Website address" required>
          <button type="submit">OPEN</button>
        </div>
        <div class="workspace-inline">
          <button type="button" id="ecosystemBrowserYouTube">YouTube</button>
          <button type="button" id="ecosystemBrowserNews">News</button>
          <button type="button" id="ecosystemBrowserLearning">Learning</button>
        </div>
      </form>
      <iframe id="ecosystemBrowserFrame" title="SEBEI Browser" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="strict-origin-when-cross-origin" style="width:100%;height:420px;border:1px solid var(--line);border-radius:8px;margin-top:12px;background:#fff"></iframe>
      <div class="workspace-local-status" id="ecosystemBrowserStatus" role="status">Some websites may refuse embedded display and can be opened in a separate tab.</div>
    `;
    const address = document.getElementById('ecosystemBrowserAddress');
    const frame = document.getElementById('ecosystemBrowserFrame');
    const status = document.getElementById('ecosystemBrowserStatus');
    function openAddress(value) {
      let url = value.trim();
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      try {
        frame.src = new URL(url).href;
        address.value = url;
        status.textContent = 'Loading through the browser workspace. Embedded websites remain controlled by their own policies.';
      } catch {
        status.textContent = 'Enter a valid website address beginning with http:// or https://.';
      }
    }
    document.getElementById('ecosystemBrowserForm').addEventListener('submit', event => {
      event.preventDefault();
      openAddress(address.value);
    });
    document.getElementById('ecosystemBrowserYouTube').addEventListener('click', () => openAddress('https://www.youtube.com'));
    document.getElementById('ecosystemBrowserNews').addEventListener('click', () => openAddress('https://news.google.com'));
    document.getElementById('ecosystemBrowserLearning').addEventListener('click', () => openAddress('https://www.khanacademy.org'));
  }

  function renderLibrary(initialTab = 'overview') {
    if (initialTab === 'bible' || initialTab === 'dictionary') {
      renderOfflineLibrary(initialTab);
      return;
    }
    windowContent.innerHTML = `
      <p>SEBEI Library connects Bible, dictionary and story resources with the local offline centre.</p>
      <div class="workspace-inline">
        <button type="button" id="ecosystemLibraryBible">BIBLE</button>
        <button type="button" id="ecosystemLibraryDictionary">DICTIONARY</button>
        <button type="button" id="ecosystemLibraryStories">STORIES</button>
      </div>
      <div class="workspace-list" id="ecosystemLibraryStatus">
        <p class="workspace-local-status">Downloaded reading resources and personal bookmarks are stored on this device.</p>
      </div>
      <button type="button" class="workspace-primary" id="ecosystemLibraryOpen" style="margin-top:10px">OPEN OFFLINE LIBRARY</button>
    `;
    document.getElementById('ecosystemLibraryOpen').addEventListener('click', () => {
      renderOfflineLibrary('overview');
    });
    document.getElementById('ecosystemLibraryBible').addEventListener('click', () => renderOfflineLibrary('bible'));
    document.getElementById('ecosystemLibraryDictionary').addEventListener('click', () => renderOfflineLibrary('dictionary'));
    document.getElementById('ecosystemLibraryStories').addEventListener('click', () => {
      document.getElementById('ecosystemLibraryStatus').innerHTML =
        '<p class="workspace-local-status">Storybooks can be downloaded and managed through the Offline Library once resource packages are available.</p>';
    });
  }

  function renderOffice() {
    const linkedFile = officeFileContext;
    windowContent.innerHTML = `
      <div class="workspace-inline" aria-label="Office quick access">
        <button type="button" id="officeQuickNew">NEW</button>
        <button type="button" id="officeQuickOpen">OPEN</button>
        <button type="button" id="officeQuickSave">SAVE</button>
        <button type="button" id="officeQuickUndo">UNDO</button>
        <button type="button" id="officeQuickRedo">REDO</button>
        <button type="button" id="officeQuickExport">EXPORT</button>
        <button type="button" id="officeRibbonToggle" aria-expanded="true">COLLAPSE RIBBON</button>
      </div>
      <div class="workspace-inline" role="tablist" aria-label="Open Office apps">
        <button type="button" data-office-tool="documents" role="tab">Writer</button>
        <button type="button" data-office-tool="sheets" role="tab">Spreadsheets</button>
        <button type="button" data-office-tool="presentations" role="tab">Presentation</button>
      </div>
      <div id="officeRibbon">
        <div class="workspace-inline" role="tablist" aria-label="Office ribbon">
          <button type="button" data-office-ribbon-tab="home">Home</button>
          <button type="button" data-office-ribbon-tab="insert">Insert</button>
          <button type="button" data-office-ribbon-tab="layout">Layout</button>
          <button type="button" data-office-ribbon-tab="review">Review</button>
          <button type="button" data-office-ribbon-tab="view">View</button>
        </div>
      </div>
      <p>SEBEI Office combines Documents, Sheets and Presentations in one shared local workspace.</p>
      <section id="ecosystemOfficeDocuments" style="margin-top:12px">
        <form class="workspace-form" id="ecosystemOfficeForm">
        <input id="ecosystemOfficeTitle" maxlength="120" placeholder="Document title" aria-label="Document title">
        <input id="ecosystemOfficeImport" type="file" accept=".docx,.html,.txt,.rtf" aria-label="Import document">
        <div class="workspace-inline" aria-label="Document formatting" data-office-ribbon-group="home">
          <select id="ecosystemOfficeStyle" aria-label="Paragraph style"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></select>
          <select aria-label="Font family" data-office-format="fontName"><option>Arial</option><option>Calibri</option><option>Georgia</option><option>Times New Roman</option><option>Verdana</option></select>
          <select aria-label="Font size" data-office-format="fontSize"><option value="2">10</option><option value="3" selected>12</option><option value="4">14</option><option value="5">18</option><option value="6">24</option><option value="7">36</option></select>
          <button type="button" data-office-format="bold"><b>B</b></button>
          <button type="button" data-office-format="italic"><i>I</i></button>
          <button type="button" data-office-format="underline"><u>U</u></button>
          <button type="button" data-office-format="undo">UNDO</button>
          <button type="button" data-office-format="redo">REDO</button>
        </div>
        <div class="workspace-inline" aria-label="Paragraph formatting" data-office-ribbon-group="home">
          <input type="color" aria-label="Font colour" data-office-format="foreColor" value="#172438">
          <input type="color" aria-label="Highlight colour" data-office-format="hiliteColor" value="#fff2a8">
          <button type="button" data-office-format="insertUnorderedList">BULLETS</button>
          <button type="button" data-office-format="insertOrderedList">NUMBERING</button>
          <button type="button" data-office-format="justifyLeft">LEFT</button>
          <button type="button" data-office-format="justifyCenter">CENTER</button>
          <button type="button" data-office-format="justifyRight">RIGHT</button>
          <select id="ecosystemOfficeLineSpacing" aria-label="Line spacing"><option value="1.15">1.15 spacing</option><option value="1">Single</option><option value="1.5">1.5 spacing</option><option value="2">Double</option></select>
        </div>
        <div class="workspace-inline" aria-label="Page layout" data-office-ribbon-group="layout">
          <select id="ecosystemOfficePageSize" aria-label="Page size"><option value="A4">A4</option><option value="Letter">Letter</option></select>
          <select id="ecosystemOfficeOrientation" aria-label="Page orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select>
          <select id="ecosystemOfficeMargins" aria-label="Page margins"><option value="20mm">Normal margins</option><option value="12mm">Narrow margins</option><option value="25mm">Wide margins</option></select>
        </div>
        <div class="workspace-inline" aria-label="Review tools" data-office-ribbon-group="review">
          <input id="ecosystemOfficeFind" type="search" placeholder="Find text" aria-label="Find text">
          <input id="ecosystemOfficeReplace" placeholder="Replace with" aria-label="Replacement text">
          <button type="button" id="ecosystemOfficeFindNext">FIND</button>
          <button type="button" id="ecosystemOfficeReplaceAll">REPLACE ALL</button>
        </div>
        <div class="workspace-inline" aria-label="Insert tools" data-office-ribbon-group="insert">
          <button type="button" id="ecosystemOfficeInsertTable">INSERT TABLE</button>
          <input type="file" id="ecosystemOfficeInsertImage" accept="image/*" aria-label="Insert an image">
        </div>
        <div id="ecosystemOfficeBody" contenteditable="true" role="textbox" aria-multiline="true" style="width:min(210mm,100%);min-height:297mm;margin:0 auto;border:1px solid var(--line);border-radius:6px;padding:20mm;background:#fff;line-height:1.15;box-sizing:border-box" placeholder="Write and format document content…"></div>
        <div class="workspace-inline" data-office-ribbon-group="view">
          <select id="ecosystemOfficeSavedDocuments" aria-label="Saved documents"><option value="">Saved documents</option></select>
          <button type="button" id="ecosystemOfficeOpenDocument">OPEN</button>
          <button type="button" id="ecosystemOfficeNewDocument">NEW DOCUMENT</button>
          <button type="button" id="ecosystemOfficeDeleteDocument">DELETE</button>
          <span id="ecosystemOfficeWordCount" aria-live="polite">0 words</span>
        </div>
        <div class="workspace-inline" data-office-ribbon-group="view">
          <button type="submit">SAVE ON DEVICE</button>
          <button type="button" id="ecosystemOfficePrint">PRINT / PDF</button>
          <button type="button" id="ecosystemOfficeExport">EXPORT TXT</button>
          <button type="button" id="ecosystemOfficeDocx">EXPORT DOCX</button>
          <button type="button" id="ecosystemOfficePdf">EXPORT PDF</button>
        </div>
        <div class="workspace-local-status" id="ecosystemOfficeStatus" role="status"></div>
        </form>
      </section>
      <section id="ecosystemOfficeSheets" hidden style="margin-top:12px">
        <form class="workspace-form" id="ecosystemSheetsForm">
          <input id="ecosystemSheetsTitle" maxlength="120" placeholder="Workbook title">
          <input id="ecosystemSheetsImport" type="file" accept=".csv,.xlsx,.xls">
          <textarea id="ecosystemSheetsGrid" maxlength="100000" placeholder="Enter CSV rows, for example:&#10;Name,Score&#10;Ada,92&#10;Mark,88"></textarea>
          <div class="workspace-inline"><button type="submit">SAVE WORKBOOK</button><button type="button" id="ecosystemSheetsExport">EXPORT CSV</button><button type="button" id="ecosystemSheetsXlsx">EXPORT XLSX</button></div>
          <div class="workspace-local-status" id="ecosystemSheetsStatus" role="status"></div>
        </form>
      </section>
      <section id="ecosystemOfficePresentations" hidden style="margin-top:12px">
        <form class="workspace-form" id="ecosystemPresentForm">
          <input id="ecosystemPresentTitle" maxlength="120" placeholder="Presentation title">
          <input id="ecosystemPresentImport" type="file" accept=".pptx,.odp" aria-label="Import presentation">
          <textarea id="ecosystemPresentSlides" maxlength="100000" placeholder="Enter one slide per section.&#10;&#10;Slide 1: Introduction&#10;Slide 2: Main idea&#10;Slide 3: Conclusion"></textarea>
          <div class="workspace-inline"><button type="submit">SAVE PRESENTATION</button><button type="button" id="ecosystemPresentPrint">PRESENT / PRINT</button><button type="button" id="ecosystemPresentPptx">EXPORT PPTX</button></div>
          <div class="workspace-local-status" id="ecosystemPresentStatus" role="status"></div>
        </form>
      </section>
      <div class="workspace-inline" id="officeStatusBar" aria-label="Office status bar">
        <span id="officeStatusCount">0 words</span>
        <label>Language <select id="officeLanguage"><option>English (Uganda)</option><option>English (US)</option><option>Swahili</option></select></label>
        <button type="button" id="officeViewPage">Page</button>
        <button type="button" id="officeViewFit">Fit width</button>
        <label>Zoom <input id="officeZoom" type="range" min="50" max="150" value="100" aria-label="Office zoom"><output id="officeZoomLabel">100%</output></label>
      </div>
    `;
    document.querySelectorAll('[data-office-tool]').forEach(button => {
      button.addEventListener('click', () => {
        const mode = button.dataset.officeTool;
        document.getElementById('ecosystemOfficeDocuments').hidden = mode !== 'documents';
        document.getElementById('ecosystemOfficeSheets').hidden = mode !== 'sheets';
        document.getElementById('ecosystemOfficePresentations').hidden = mode !== 'presentations';
        document.querySelectorAll('[data-office-tool]').forEach(tab => {
          tab.setAttribute('aria-selected', String(tab.dataset.officeTool === mode));
        });
      });
    });
    document.querySelectorAll('[data-office-ribbon-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        const selected = tab.dataset.officeRibbonTab;
        const group = selected === 'home' ? 'home' : selected;
        document.querySelectorAll('[data-office-ribbon-group]').forEach(row => {
          row.hidden = row.dataset.officeRibbonGroup !== group;
        });
        document.querySelectorAll('[data-office-ribbon-tab]').forEach(item => {
          item.setAttribute('aria-selected', String(item === tab));
        });
      });
    });
    document.getElementById('officeRibbonToggle').addEventListener('click', event => {
      const collapsed = document.getElementById('officeRibbon').hidden = !document.getElementById('officeRibbon').hidden;
      document.querySelectorAll('[data-office-ribbon-group]').forEach(row => { row.hidden = collapsed || row.dataset.officeRibbonGroup !== 'home'; });
      event.currentTarget.setAttribute('aria-expanded', String(!collapsed));
      event.currentTarget.textContent = collapsed ? 'EXPAND RIBBON' : 'COLLAPSE RIBBON';
    });
    const title = document.getElementById('ecosystemOfficeTitle');
    const body = document.getElementById('ecosystemOfficeBody');
    const status = document.getElementById('ecosystemOfficeStatus');
    const savedKey = 'sebei360-office-document';
    const savedListKey = 'sebei360-office-documents';
    const savedDocumentSelect = document.getElementById('ecosystemOfficeSavedDocuments');
    document.getElementById('officeQuickNew').addEventListener('click', () => document.getElementById('ecosystemOfficeNewDocument').click());
    document.getElementById('officeQuickOpen').addEventListener('click', () => document.getElementById('ecosystemOfficeImport').click());
    document.getElementById('officeQuickSave').addEventListener('click', () => {
      const activeMode = [...document.querySelectorAll('[data-office-tool]')].find(tab => tab.getAttribute('aria-selected') === 'true')?.dataset.officeTool || 'documents';
      document.getElementById({
        documents: 'ecosystemOfficeForm',
        sheets: 'ecosystemSheetsForm',
        presentations: 'ecosystemPresentForm'
      }[activeMode]).requestSubmit();
    });
    document.getElementById('officeQuickUndo').addEventListener('click', () => { body.focus(); document.execCommand('undo'); });
    document.getElementById('officeQuickRedo').addEventListener('click', () => { body.focus(); document.execCommand('redo'); });
    document.getElementById('officeQuickExport').addEventListener('click', () => {
      const activeMode = [...document.querySelectorAll('[data-office-tool]')].find(tab => tab.getAttribute('aria-selected') === 'true')?.dataset.officeTool || 'documents';
      document.getElementById({
        documents: 'ecosystemOfficeDocx',
        sheets: 'ecosystemSheetsXlsx',
        presentations: 'ecosystemPresentPptx'
      }[activeMode]).click();
    });
    document.getElementById('ecosystemOfficeStyle').addEventListener('change', event => {
      body.focus();
      document.execCommand('formatBlock', false, `<${event.currentTarget.value}>`);
      queueOfficeAutosave();
    });
    document.getElementById('ecosystemOfficeInsertImage').addEventListener('change', async event => {
      const file = event.currentTarget.files[0];
      if (!file) return;
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error || new Error('Image could not be read.'));
          reader.readAsDataURL(file);
        });
        body.focus();
        document.execCommand('insertImage', false, dataUrl);
        event.currentTarget.value = '';
        queueOfficeAutosave();
      } catch (error) {
        status.textContent = `Image insert failed: ${error.message}`;
      }
    });
    const zoomControl = document.getElementById('officeZoom');
    zoomControl.addEventListener('input', () => {
      const scale = Number(zoomControl.value);
      body.style.zoom = `${scale}%`;
      document.getElementById('officeZoomLabel').textContent = `${scale}%`;
    });
    document.getElementById('officeViewFit').addEventListener('click', () => {
      zoomControl.value = '100';
      zoomControl.dispatchEvent(new Event('input'));
    });
    document.getElementById('officeViewPage').addEventListener('click', () => {
      zoomControl.value = '100';
      zoomControl.dispatchEvent(new Event('input'));
    });
    document.querySelector('[data-office-tool="documents"]').click();
    document.querySelector('[data-office-ribbon-tab="home"]').click();
    let linkedSaveTimer = null;
    async function persistLinkedFile() {
      if (!officeFileContext || !linkedFile) return;
      const extension = linkedFile.name.split('.').pop().toLowerCase();
      let blob;
      let mimeType = linkedFile.mimeType;
      if (['xlsx', 'xls', 'csv'].includes(extension)) {
        const workbook = XLSX.read(sheetsGrid.value, { type: 'string' });
        const outputType = extension === 'csv' ? 'string' : 'array';
        const output = XLSX.write(workbook, { bookType: extension === 'xls' ? 'xlsx' : extension, type: outputType });
        mimeType = extension === 'csv' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        blob = new Blob([output], { type: mimeType });
      } else if (['pptx', 'ppt', 'odp'].includes(extension)) {
        const pptx = new PptxGenJS();
        pptx.layout = 'LAYOUT_WIDE';
        for (const text of presentSlides.value.split(/\n\s*\n/).filter(Boolean)) {
          const slide = pptx.addSlide();
          slide.addText(text, { x: 0.8, y: 1.2, w: 11.8, h: 4.8, fontFace: 'Arial', fontSize: 30 });
        }
        blob = await pptx.write({ outputType: 'blob' });
        mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      } else if (extension === 'docx') {
        const paragraphs = (body.innerText || '').split(/\n/).map(line =>
          new docx.Paragraph({ children: [new docx.TextRun(line)] })
        );
        blob = await docx.Packer.toBlob(new docx.Document({ sections: [{ children: paragraphs }] }));
        mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      } else if (extension === 'html') {
        blob = new Blob([sanitizeOfficeHtml(body.innerHTML)], { type: 'text/html;charset=utf-8' });
        mimeType = 'text/html';
      } else {
        blob = new Blob([body.innerText || ''], { type: 'text/plain;charset=utf-8' });
        mimeType = 'text/plain';
      }
      const record = await storeRequest('files', 'readonly', store => store.get(linkedFile.id));
      if (!record) throw new Error('The original file is no longer in local storage.');
      record.blob = blob;
      record.size = blob.size;
      record.mimeType = mimeType;
      record.updatedAt = Date.now();
      await storeRequest('files', 'readwrite', store => store.put(record));
      if (localStorage.getItem('sebei360-files-sync-enabled') === 'true') {
        await storeRequest('fileOutbox', 'readwrite', store => store.put({ id: record.id, updatedAt: Date.now() }));
        if (navigator.onLine) flushFileOutbox();
      }
    }
    officeFileSaveHook = persistLinkedFile;
    function queueLinkedFileSave(statusElement) {
      if (!linkedFile) return;
      clearTimeout(linkedSaveTimer);
      linkedSaveTimer = setTimeout(() => {
        persistLinkedFile().then(() => {
          statusElement.textContent = `Autosaved to ${linkedFile.name} in its original folder.`;
        }).catch(error => {
          statusElement.textContent = `Offline draft saved, but the original file could not be updated: ${error.message}`;
          console.error('Unable to write the Office draft to its File Manager record:', error);
        });
      }, 700);
    }
    let currentDocumentId = 'legacy-current';
    function sanitizeOfficeHtml(html) {
      const template = document.createElement('template');
      template.innerHTML = String(html || '');
      template.content.querySelectorAll('script,iframe,object,embed,form,link,meta').forEach(element => element.remove());
      template.content.querySelectorAll('*').forEach(element => {
        [...element.attributes].forEach(attribute => {
          if (/^on/i.test(attribute.name) ||
              (['href', 'src', 'xlink:href'].includes(attribute.name.toLowerCase()) &&
               /^\s*javascript:/i.test(attribute.value))) {
            element.removeAttribute(attribute.name);
          }
        });
      });
      return template.innerHTML;
    }
    function readSavedOfficeDocuments() {
      const documents = JSON.parse(localStorage.getItem(savedListKey) || '[]');
      if (!Array.isArray(documents)) throw new Error('Saved document data is not a list.');
      return documents;
    }
    function refreshSavedOfficeDocuments() {
      const documents = readSavedOfficeDocuments();
      savedDocumentSelect.innerHTML = '<option value="">Saved documents</option>';
      documents.forEach(documentData => {
        const option = document.createElement('option');
        option.value = documentData.id;
        option.textContent = documentData.title || 'Untitled document';
        savedDocumentSelect.appendChild(option);
      });
    }
    function updateOfficeWordCount() {
      const words = (body.innerText || '').trim().split(/\s+/).filter(Boolean).length;
      const label = `${words} word${words === 1 ? '' : 's'}`;
      document.getElementById('ecosystemOfficeWordCount').textContent = label;
      document.getElementById('officeStatusCount').textContent = label;
    }
    function applyOfficeLayout(layout = {}) {
      const pageSize = layout.pageSize === 'Letter' ? 'Letter' : 'A4';
      const orientation = layout.orientation === 'landscape' ? 'landscape' : 'portrait';
      const margins = ['12mm', '20mm', '25mm'].includes(layout.margins) ? layout.margins : '20mm';
      const lineSpacing = ['1', '1.15', '1.5', '2'].includes(String(layout.lineSpacing)) ? String(layout.lineSpacing) : '1.15';
      document.getElementById('ecosystemOfficePageSize').value = pageSize;
      document.getElementById('ecosystemOfficeOrientation').value = orientation;
      document.getElementById('ecosystemOfficeMargins').value = margins;
      document.getElementById('ecosystemOfficeLineSpacing').value = lineSpacing;
      const pageDimensions = pageSize === 'Letter' ? [216, 279] : [210, 297];
      body.style.width = `min(${pageDimensions[orientation === 'landscape' ? 1 : 0]}mm,100%)`;
      body.style.minHeight = `${pageDimensions[orientation === 'landscape' ? 0 : 1]}mm`;
      body.style.padding = margins;
      body.style.lineHeight = lineSpacing;
    }
    function saveOfficeDocument(autosave) {
      try {
        const documentData = {
          id: currentDocumentId,
          title: title.value.trim() || 'Untitled document',
          body: sanitizeOfficeHtml(body.innerHTML),
          layout: {
            pageSize: document.getElementById('ecosystemOfficePageSize').value,
            orientation: document.getElementById('ecosystemOfficeOrientation').value,
            margins: document.getElementById('ecosystemOfficeMargins').value,
            lineSpacing: document.getElementById('ecosystemOfficeLineSpacing').value
          },
          updatedAt: Date.now()
        };
        const documents = readSavedOfficeDocuments();
        const existingIndex = documents.findIndex(item => item.id === currentDocumentId);
        if (existingIndex < 0) documents.push(documentData);
        else documents[existingIndex] = documentData;
        localStorage.setItem(savedKey, JSON.stringify(documentData));
        localStorage.setItem(savedListKey, JSON.stringify(documents));
        if (linkedFile) queueLinkedFileSave(status);
        refreshSavedOfficeDocuments();
        savedDocumentSelect.value = currentDocumentId;
        status.textContent = autosave ? 'Autosaved on this device.' : 'Document saved on this device.';
        return true;
      } catch (error) {
        status.textContent = `Unable to save the document: ${error.message}`;
        return false;
      }
    }
    function queueOfficeAutosave() {
      updateOfficeWordCount();
      status.textContent = 'Saving…';
      clearTimeout(queueOfficeAutosave.timer);
      queueOfficeAutosave.timer = setTimeout(() => saveOfficeDocument(true), 700);
    }
    try {
      const saved = JSON.parse(localStorage.getItem(savedKey) || 'null');
      if (saved) {
        title.value = saved.title || '';
        body.innerHTML = sanitizeOfficeHtml(saved.body);
        currentDocumentId = saved.id || 'legacy-current';
        applyOfficeLayout(saved.layout);
      }
      refreshSavedOfficeDocuments();
    } catch (error) {
      status.textContent = `Saved documents could not be loaded: ${error.message}`;
    }
    updateOfficeWordCount();
    body.addEventListener('input', queueOfficeAutosave);
    title.addEventListener('input', queueOfficeAutosave);
    document.getElementById('ecosystemOfficeImport').addEventListener('change', async event => {
      const file = event.currentTarget.files[0];
      if (!file) return;
      title.value = file.name.replace(/\.(docx|html|txt|rtf)$/i, '');
      try {
        if (/\.docx$/i.test(file.name)) {
          if (!window.mammoth) {
            status.textContent = 'DOCX import library is unavailable.';
            return;
          }
          const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
          body.innerHTML = sanitizeOfficeHtml(result.value);
          if (result.messages.length) status.textContent = 'DOCX imported. Some Word formatting may differ.';
          else status.textContent = 'DOCX imported locally.';
        } else if (/\.html$/i.test(file.name)) {
          body.innerHTML = sanitizeOfficeHtml(await file.text());
          status.textContent = 'HTML document imported locally.';
        } else {
          body.textContent = await file.text();
          status.textContent = 'Text document imported locally.';
        }
        queueOfficeAutosave();
      } catch (error) {
        status.textContent = `Document import failed: ${error.message}`;
      }
    });
    document.querySelectorAll('[data-office-format]').forEach(control => {
      if (control.tagName === 'BUTTON') {
        control.addEventListener('mousedown', event => event.preventDefault());
      }
      const applyFormat = () => {
        body.focus();
        const value = control.type === 'color' || control.tagName === 'SELECT' ? control.value : null;
        document.execCommand(control.dataset.officeFormat, false, value);
      };
      control.addEventListener(control.tagName === 'BUTTON' ? 'click' : 'change', applyFormat);
    });
    document.getElementById('ecosystemOfficeOrientation').addEventListener('change', event => {
      applyOfficeLayout({
        pageSize: document.getElementById('ecosystemOfficePageSize').value,
        orientation: event.currentTarget.value,
        margins: document.getElementById('ecosystemOfficeMargins').value,
        lineSpacing: document.getElementById('ecosystemOfficeLineSpacing').value
      });
      queueOfficeAutosave();
    });
    document.getElementById('ecosystemOfficePageSize').addEventListener('change', () => {
      applyOfficeLayout({
        pageSize: document.getElementById('ecosystemOfficePageSize').value,
        orientation: document.getElementById('ecosystemOfficeOrientation').value,
        margins: document.getElementById('ecosystemOfficeMargins').value,
        lineSpacing: document.getElementById('ecosystemOfficeLineSpacing').value
      });
      queueOfficeAutosave();
    });
    document.getElementById('ecosystemOfficeMargins').addEventListener('change', event => {
      body.style.padding = event.currentTarget.value;
      queueOfficeAutosave();
    });
    document.getElementById('ecosystemOfficeLineSpacing').addEventListener('change', event => {
      body.style.lineHeight = event.currentTarget.value;
      queueOfficeAutosave();
    });
    document.getElementById('ecosystemOfficeInsertTable').addEventListener('click', () => {
      const rows = Number(window.prompt('Number of rows (1-20):', '3'));
      const columns = Number(window.prompt('Number of columns (1-10):', '3'));
      if (!Number.isInteger(rows) || rows < 1 || rows > 20 ||
          !Number.isInteger(columns) || columns < 1 || columns > 10) {
        status.textContent = 'Table dimensions must be 1–20 rows and 1–10 columns.';
        return;
      }
      const table = `<table border="1" style="border-collapse:collapse;width:100%"><tbody>${Array.from({ length: rows }, () =>
        `<tr>${Array.from({ length: columns }, () => '<td>&nbsp;</td>').join('')}</tr>`).join('')}</tbody></table><p></p>`;
      body.focus();
      document.execCommand('insertHTML', false, table);
      queueOfficeAutosave();
    });
    document.getElementById('ecosystemOfficeFindNext').addEventListener('click', () => {
      const query = document.getElementById('ecosystemOfficeFind').value;
      if (!query) {
        status.textContent = 'Enter text to find.';
        return;
      }
      body.focus();
      status.textContent = window.find && window.find(query)
        ? `Found “${query}”.`
        : `No more matches for “${query}”.`;
    });
    document.getElementById('ecosystemOfficeReplaceAll').addEventListener('click', () => {
      const query = document.getElementById('ecosystemOfficeFind').value;
      if (!query) {
        status.textContent = 'Enter text to find before replacing.';
        return;
      }
      const replacement = document.getElementById('ecosystemOfficeReplace').value;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let replaced = 0;
      let textNode;
      while ((textNode = walker.nextNode())) {
        const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        textNode.textContent = textNode.textContent.replace(pattern, () => {
          replaced += 1;
          return replacement;
        });
      }
      queueOfficeAutosave();
      status.textContent = `${replaced} replacement${replaced === 1 ? '' : 's'} made.`;
    });
    document.getElementById('ecosystemOfficeOpenDocument').addEventListener('click', () => {
      try {
        const saved = readSavedOfficeDocuments().find(item => item.id === savedDocumentSelect.value);
        if (!saved) {
          status.textContent = 'Select a saved document to open.';
          return;
        }
        currentDocumentId = saved.id;
        title.value = saved.title || '';
        body.innerHTML = sanitizeOfficeHtml(saved.body);
        applyOfficeLayout(saved.layout);
        updateOfficeWordCount();
        status.textContent = `Opened “${title.value || 'Untitled document'}”.`;
      } catch (error) {
        status.textContent = `Document could not be opened: ${error.message}`;
      }
    });
    document.getElementById('ecosystemOfficeNewDocument').addEventListener('click', () => {
      if ((title.value || body.innerText.trim()) &&
          !window.confirm('Start a new document? The current document is autosaved first.')) return;
      if ((title.value || body.innerText.trim()) && !saveOfficeDocument(true)) return;
      clearTimeout(queueOfficeAutosave.timer);
      currentDocumentId = `office-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      title.value = '';
      body.innerHTML = '';
      applyOfficeLayout();
      savedDocumentSelect.value = '';
      updateOfficeWordCount();
      status.textContent = 'New document ready.';
    });
    document.getElementById('ecosystemOfficeDeleteDocument').addEventListener('click', () => {
      if (!savedDocumentSelect.value) {
        status.textContent = 'Select a saved document to delete.';
        return;
      }
      if (!window.confirm('Delete the selected saved document from this device?')) return;
      try {
        const documents = readSavedOfficeDocuments().filter(item => item.id !== savedDocumentSelect.value);
        localStorage.setItem(savedListKey, JSON.stringify(documents));
        if (savedDocumentSelect.value === currentDocumentId) {
          localStorage.removeItem(savedKey);
          currentDocumentId = `office-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          title.value = '';
          body.innerHTML = '';
          applyOfficeLayout();
          updateOfficeWordCount();
        }
        refreshSavedOfficeDocuments();
        status.textContent = 'Saved document deleted from this device.';
      } catch (error) {
        status.textContent = `Document could not be deleted: ${error.message}`;
      }
    });
    document.getElementById('ecosystemOfficeForm').addEventListener('submit', event => {
      event.preventDefault();
      if (!saveOfficeDocument(false) || !linkedFile) return;
      clearTimeout(linkedSaveTimer);
      persistLinkedFile().then(() => {
        status.textContent = `Saved directly to ${linkedFile.name} in its original folder.`;
      }).catch(error => {
        status.textContent = `Device draft saved, but the original file could not be updated: ${error.message}`;
        console.error('Unable to save linked Office document:', error);
      });
    });
    document.getElementById('ecosystemOfficePrint').addEventListener('click', () => {
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        status.textContent = 'The browser blocked the print window.';
        return;
      }
      printWindow.opener = null;
      const safeTitle = (title.value || 'SEBEI Office Document').replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
      const safeBody = sanitizeOfficeHtml(body.innerHTML);
      printWindow.document.write(`<!doctype html><title>${safeTitle}</title><main style="font-family:Arial;max-width:800px;margin:40px auto"><h1>${safeTitle}</h1><div>${safeBody}</div></main>`);
      printWindow.document.close();
      printWindow.focus();
      printWindow.print();
    });
    document.getElementById('ecosystemOfficeExport').addEventListener('click', () => {
      const plainText = body.innerText || '';
      const blob = new Blob([`${title.value || 'SEBEI Office Document'}\n\n${plainText}`], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(title.value || 'sebei-document').replace(/[^a-z0-9_-]+/gi, '-')}.txt`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'Text document exported locally.';
    });

    document.getElementById('ecosystemOfficeDocx').addEventListener('click', async () => {
      if (!window.docx) {
        status.textContent = 'DOCX export library is unavailable.';
        return;
      }
      try {
        const paragraphs = (body.innerText || '').split(/\n/).filter(line => line.length).map(line =>
          new docx.Paragraph({ children: [new docx.TextRun(line)] })
        );
        if (!paragraphs.length) paragraphs.push(new docx.Paragraph(''));
        const file = new docx.Document({
          sections: [{
            properties: {},
            children: [new docx.Paragraph({ children: [new docx.TextRun({ text: title.value || 'SEBEI Office Document', bold: true, size: 32 })] }), ...paragraphs]
          }]
        });
        const blob = await docx.Packer.toBlob(file);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${(title.value || 'sebei-document').replace(/[^a-z0-9_-]+/gi, '-')}.docx`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        status.textContent = 'DOCX document exported locally.';
      } catch (error) {
        status.textContent = `DOCX export failed: ${error.message}`;
      }
    });
    document.getElementById('ecosystemOfficePdf').addEventListener('click', () => {
      if (!window.jspdf?.jsPDF) {
        status.textContent = 'PDF export library is unavailable.';
        return;
      }
      const pdf = new jspdf.jsPDF();
      pdf.setFontSize(18);
      pdf.text(title.value || 'SEBEI Office Document', 14, 18);
      pdf.setFontSize(11);
      const lines = pdf.splitTextToSize(body.innerText || '', 180);
      let y = 30;
      lines.forEach(line => {
        if (y > 280) {
          pdf.addPage();
          y = 20;
        }
        pdf.text(line, 14, y);
        y += 6;
      });
      pdf.save(`${(title.value || 'sebei-document').replace(/[^a-z0-9_-]+/gi, '-')}.pdf`);
      status.textContent = 'PDF document exported locally.';
    });

    const sheetsTitle = document.getElementById('ecosystemSheetsTitle');
    const sheetsGrid = document.getElementById('ecosystemSheetsGrid');
    const sheetsStatus = document.getElementById('ecosystemSheetsStatus');
    let sheetsDraftTimer = null;
    function queueWorkbookDraft() {
      clearTimeout(sheetsDraftTimer);
      sheetsDraftTimer = setTimeout(() => {
        try {
          localStorage.setItem('sebei360-office-sheets', JSON.stringify({
            title: sheetsTitle.value, grid: sheetsGrid.value, updatedAt: Date.now()
          }));
          sheetsStatus.textContent = 'Workbook draft autosaved on this device.';
          queueLinkedFileSave(sheetsStatus);
        } catch (error) {
          sheetsStatus.textContent = `Workbook draft could not be saved: ${error.message}`;
        }
      }, 700);
    }
    try {
      const saved = JSON.parse(localStorage.getItem('sebei360-office-sheets') || 'null');
      if (saved) {
        sheetsTitle.value = saved.title || '';
        sheetsGrid.value = saved.grid || '';
      }
    } catch {}
    document.getElementById('ecosystemSheetsForm').addEventListener('submit', event => {
      event.preventDefault();
      localStorage.setItem('sebei360-office-sheets', JSON.stringify({
        title: sheetsTitle.value,
        grid: sheetsGrid.value,
        updatedAt: Date.now()
      }));
      sheetsStatus.textContent = 'Workbook saved on this device.';
      if (linkedFile) {
        persistLinkedFile().then(() => { sheetsStatus.textContent = `Saved to ${linkedFile.name} in its original folder.`; })
          .catch(error => { sheetsStatus.textContent = `Local workbook saved, but file update failed: ${error.message}`; });
      }
    });
    sheetsGrid.addEventListener('input', queueWorkbookDraft);
    sheetsTitle.addEventListener('input', queueWorkbookDraft);
    document.getElementById('ecosystemSheetsExport').addEventListener('click', () => {
      const blob = new Blob([sheetsGrid.value], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(sheetsTitle.value || 'sebei-workbook').replace(/[^a-z0-9_-]+/gi, '-')}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      sheetsStatus.textContent = 'CSV workbook exported locally.';
    });

    document.getElementById('ecosystemSheetsImport').addEventListener('change', async event => {
      const file = event.currentTarget.files[0];
      if (!file) return;
      if (!window.XLSX) {
        sheetsStatus.textContent = 'Spreadsheet library is unavailable.';
        return;
      }
      try {
        const data = await file.arrayBuffer();
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheet = workbook.SheetNames[0];
        sheetsGrid.value = XLSX.utils.sheet_to_csv(workbook.Sheets[firstSheet]);
        sheetsTitle.value = file.name.replace(/\.(xlsx|xls|csv)$/i, '');
        sheetsStatus.textContent = `Imported ${file.name}.`;
      } catch (error) {
        sheetsStatus.textContent = `Spreadsheet import failed: ${error.message}`;
      }
    });
    document.getElementById('ecosystemSheetsXlsx').addEventListener('click', () => {
      if (!window.XLSX) {
        sheetsStatus.textContent = 'Spreadsheet library is unavailable.';
        return;
      }
      const rows = sheetsGrid.value.split(/\r?\n/).map(row => row.split(','));
      const worksheet = XLSX.utils.aoa_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
      XLSX.writeFile(workbook, `${(sheetsTitle.value || 'sebei-workbook').replace(/[^a-z0-9_-]+/gi, '-')}.xlsx`);
      sheetsStatus.textContent = 'XLSX workbook exported locally.';
    });

    const presentTitle = document.getElementById('ecosystemPresentTitle');
    const presentSlides = document.getElementById('ecosystemPresentSlides');
    const presentStatus = document.getElementById('ecosystemPresentStatus');
    let presentationDraftTimer = null;
    function queuePresentationDraft() {
      clearTimeout(presentationDraftTimer);
      presentationDraftTimer = setTimeout(() => {
        try {
          localStorage.setItem('sebei360-office-presentations', JSON.stringify({
            title: presentTitle.value, slides: presentSlides.value, updatedAt: Date.now()
          }));
          presentStatus.textContent = 'Presentation draft autosaved on this device.';
          queueLinkedFileSave(presentStatus);
        } catch (error) {
          presentStatus.textContent = `Presentation draft could not be saved: ${error.message}`;
        }
      }, 700);
    }
    try {
      const saved = JSON.parse(localStorage.getItem('sebei360-office-presentations') || 'null');
      if (saved) {
        presentTitle.value = saved.title || '';
        presentSlides.value = saved.slides || '';
      }
    } catch {}
    document.getElementById('ecosystemPresentImport').addEventListener('change', async event => {
      const file = event.currentTarget.files[0];
      if (!file) return;
      presentTitle.value = file.name.replace(/\.(pptx|odp)$/i, '');
      if (!/\.pptx$/i.test(file.name)) {
        presentStatus.textContent = 'ODP import is not yet supported in the browser engine.';
        return;
      }
      if (!window.JSZip) {
        presentStatus.textContent = 'PPTX import library is unavailable.';
        return;
      }
      try {
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const slideFiles = Object.keys(zip.files)
          .filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
          .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
        const slideTexts = [];
        for (const name of slideFiles) {
          const xml = await zip.file(name).async('text');
          const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
            .map(match => match[1].replace(/<[^>]+>/g, '').trim())
            .filter(Boolean);
          slideTexts.push(texts.join('\n'));
        }
        presentSlides.value = slideTexts.join('\n\n');
        presentStatus.textContent = slideTexts.length
          ? `PPTX text imported from ${slideTexts.length} slide${slideTexts.length === 1 ? '' : 's'}; images and complex layouts are not preserved.`
          : 'PPTX contained no readable slide text.';
      } catch (error) {
        presentStatus.textContent = `PPTX import failed: ${error.message}`;
      }
    });
    document.getElementById('ecosystemPresentForm').addEventListener('submit', event => {
      event.preventDefault();
      localStorage.setItem('sebei360-office-presentations', JSON.stringify({
        title: presentTitle.value,
        slides: presentSlides.value,
        updatedAt: Date.now()
      }));
      presentStatus.textContent = 'Presentation saved on this device.';
      if (linkedFile) {
        persistLinkedFile().then(() => { presentStatus.textContent = `Saved to ${linkedFile.name} in its original folder.`; })
          .catch(error => { presentStatus.textContent = `Local slides saved, but file update failed: ${error.message}`; });
      }
    });
    presentSlides.addEventListener('input', queuePresentationDraft);
    presentTitle.addEventListener('input', queuePresentationDraft);
    document.getElementById('ecosystemPresentPrint').addEventListener('click', () => {
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        presentStatus.textContent = 'The browser blocked the presentation window.';
        return;
      }
      printWindow.opener = null;
      const slides = presentSlides.value.split(/\n\s*\n/).map(slide =>
        `<section style="page-break-after:always;min-height:85vh;display:grid;place-items:center;text-align:center;font-family:Arial;font-size:32px;padding:40px">${slide.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>')}</section>`
      ).join('');
      printWindow.document.write(`<!doctype html><title>${presentTitle.value || 'SEBEI Presentation'}</title>${slides}<script>window.print()<\\/script>`);
      printWindow.document.close();
    });
    document.getElementById('ecosystemPresentPptx').addEventListener('click', async () => {
      if (!window.PptxGenJS) {
        presentStatus.textContent = 'PPTX export library is unavailable.';
        return;
      }
      try {
        const pptx = new PptxGenJS();
        pptx.layout = 'LAYOUT_WIDE';
        pptx.author = 'SEBEI 360 MEDIA';
        pptx.title = presentTitle.value || 'SEBEI Presentation';
        const slides = presentSlides.value.split(/\n\s*\n/).filter(slide => slide.trim());
        if (!slides.length) slides.push('SEBEI 360 MEDIA');
        for (const text of slides) {
          const slide = pptx.addSlide();
          slide.background = { color: '07182F' };
          slide.addText(text, { x: 0.8, y: 1.2, w: 11.8, h: 4.8, fontFace: 'Arial', fontSize: 30, color: 'FFFFFF', margin: 0.2 });
          slide.addText('SEBEI 360 MEDIA · One Network. Endless Possibilities.', { x: 0.8, y: 6.7, w: 11.8, h: 0.3, fontSize: 10, color: 'F0C96D', align: 'right' });
        }
        await pptx.writeFile({ fileName: `${(presentTitle.value || 'sebei-presentation').replace(/[^a-z0-9_-]+/gi, '-')}.pptx` });
        presentStatus.textContent = 'PPTX presentation exported locally.';
      } catch (error) {
        presentStatus.textContent = `PPTX export failed: ${error.message}`;
      }
    });
    if (linkedFile) {
      (async () => {
        const extension = linkedFile.name.split('.').pop().toLowerCase();
        const file = new File([linkedFile.blob], linkedFile.name, { type: linkedFile.mimeType });
        const mode = ['xlsx', 'xls', 'csv'].includes(extension)
          ? 'sheets'
          : ['pptx', 'ppt', 'odp'].includes(extension) ? 'presentations' : 'documents';
        document.querySelector(`[data-office-tool="${mode}"]`).click();
        if (mode === 'documents') {
          title.value = linkedFile.name.replace(/\.[^.]+$/, '');
          if (extension === 'docx' && window.mammoth) {
            const imported = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
            body.innerHTML = sanitizeOfficeHtml(imported.value);
          } else if (extension === 'html') {
            body.innerHTML = sanitizeOfficeHtml(await file.text());
          } else {
            body.textContent = await file.text();
          }
          queueOfficeAutosave();
        } else if (mode === 'sheets') {
          if (extension === 'csv') sheetsGrid.value = await file.text();
          else {
            const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
            sheetsGrid.value = XLSX.utils.sheet_to_csv(workbook.Sheets[workbook.SheetNames[0]]);
          }
          sheetsTitle.value = linkedFile.name.replace(/\.[^.]+$/, '');
          queueLinkedFileSave(sheetsStatus);
        } else if (extension === 'pptx' && window.JSZip) {
          const zip = await JSZip.loadAsync(await file.arrayBuffer());
          const names = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
            .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
          const slides = [];
          for (const name of names) {
            const xml = await zip.file(name).async('text');
            slides.push([...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(match =>
              match[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            ).join('\n'));
          }
          presentTitle.value = linkedFile.name.replace(/\.[^.]+$/, '');
          presentSlides.value = slides.join('\n\n');
        } else if (mode === 'presentations') {
          presentStatus.textContent = 'This slide format cannot be imported by the browser editor.';
        }
      })().catch(error => {
        status.textContent = `Could not open “${linkedFile.name}” in Office: ${error.message}`;
        console.error('File Manager to Office open failed:', error);
      });
    }
  }

  function renderBroadcast() {
    windowContent.innerHTML = `
      <p>Prepare a live announcement, then use the local broadcast checklist. Internet streaming requires an approved streaming account and a broadcast server.</p>
      <form class="workspace-form" id="ecosystemBroadcastForm">
        <input id="ecosystemBroadcastTitle" maxlength="120" placeholder="Broadcast title" required>
        <textarea id="ecosystemBroadcastBody" maxlength="3000" placeholder="Announcement or programme description" required></textarea>
        <input id="ecosystemBroadcastTime" type="datetime-local" aria-label="Scheduled broadcast time">
        <div class="workspace-inline">
          <button type="submit">SAVE DRAFT</button>
          <button type="button" id="ecosystemBroadcastNotify">ENABLE REMINDER</button>
        </div>
        <div class="workspace-local-status" id="ecosystemBroadcastStatus" role="status"></div>
      </form>
    `;
    const status = document.getElementById('ecosystemBroadcastStatus');
    document.getElementById('ecosystemBroadcastForm').addEventListener('submit', event => {
      event.preventDefault();
      const draft = {
        title: document.getElementById('ecosystemBroadcastTitle').value,
        body: document.getElementById('ecosystemBroadcastBody').value,
        scheduledAt: document.getElementById('ecosystemBroadcastTime').value
      };
      try {
        localStorage.setItem('sebei360-broadcast-draft', JSON.stringify(draft));
        status.textContent = 'Broadcast draft saved on this device.';
      } catch (error) {
        status.textContent = `Unable to save broadcast draft: ${error.message}`;
      }
    });
    document.getElementById('ecosystemBroadcastNotify').addEventListener('click', async () => {
      if (!('Notification' in window)) {
        status.textContent = 'Browser notifications are not available on this device.';
        return;
      }
      const permission = await Notification.requestPermission();
      status.textContent = permission === 'granted'
        ? 'Browser reminder permission enabled.'
        : 'Browser reminder permission was not granted.';
    });
  }

  function renderTools() {
    if (window.sebeiTools) window.sebeiTools.open();
    else windowContent.append(createElement('p', 'workspace-local-status', 'The tools module is still loading. Please reopen it in a moment.'));
  }

  function renderToolsTab(tab) {
    if (window.sebeiTools?.openTab) window.sebeiTools.openTab(tab);
    else if (window.sebeiTools) window.sebeiTools.open();
    else windowContent.append(createElement('p', 'workspace-local-status', 'The tools module is still loading. Please reopen it in a moment.'));
  }

  function renderOfflineLibrary(tab = 'overview') {
    if (window.sebeiOfflineLibrary) window.sebeiOfflineLibrary.open(tab);
    else windowContent.append(createElement('p', 'workspace-local-status', 'The Offline Centre is still loading. Please reopen it in a moment.'));
  }

  function updateConnection() {
    const online = navigator.onLine;
    const status = document.getElementById('workspaceConnection');
    status.classList.toggle('offline', !online);
    const networkLabel = document.getElementById('workspaceNetworkLabel');
    networkLabel.textContent = online ? 'Online — checking sync' : 'Offline Mode';
    if (online) {
      flushFileOutbox().then(() => {
        storeRequest('fileOutbox', 'readonly', store => store.getAll()).then(queued => {
          networkLabel.textContent = queued.length ? 'Online — Sync pending' : 'Online — Synced';
        }).catch(error => console.error('File sync status could not be checked:', error));
      });
    }
    const offlineLabel = document.getElementById('workspaceOffline');
    if (offlineLabel) {
      offlineLabel.textContent = online
        ? 'Local data · sync unavailable'
        : 'Local tools available';
    }
  }

  function updateClock() {
    const now = new Date();
    document.getElementById('workspaceClock').textContent =
      new Intl.DateTimeFormat([], { timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit' }).format(now);
    const dateLabel = document.getElementById('workspaceDate');
    if (dateLabel) {
      dateLabel.textContent =
        new Intl.DateTimeFormat([], { timeZone: 'Africa/Kampala', weekday: 'long', month: 'short', day: 'numeric' }).format(now);
    }
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    document.getElementById('workspaceThemeToggle').textContent = label;
    try {
      localStorage.setItem('sebei360-theme', theme);
    } catch (error) {
      console.error('Theme preference could not be saved:', error);
    }
  }

  document.querySelectorAll('[data-workspace-app]').forEach(button => {
    button.addEventListener('click', event => {
      if (button.tagName === 'A') event.preventDefault();
      openApplication(button.dataset.workspaceApp);
    });
  });
  closeButton.addEventListener('click', closeWindow);
  overlay.addEventListener('click', event => {
    if (event.target === overlay) closeWindow();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !overlay.hidden) closeWindow();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      document.getElementById('searchBtn').click();
    }
  });
  window.addEventListener('online', updateConnection);
  window.addEventListener('offline', updateConnection);
  document.getElementById('workspaceThemeToggle').addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  document.getElementById('workspaceCollapse').addEventListener('click', event => {
    const grid = document.getElementById('workspaceAppGrid');
    const collapsed = grid.classList.toggle('collapsed');
    event.currentTarget.textContent = collapsed ? 'Show all apps' : 'Show fewer apps';
  });
  windowBar.addEventListener('pointerdown', event => {
    if (window.innerWidth <= 600 || event.target.closest('button')) return;
    const bounds = windowElement.getBoundingClientRect();
    const offsetX = event.clientX - bounds.left;
    const offsetY = event.clientY - bounds.top;
    windowElement.style.left = `${bounds.left}px`;
    windowElement.style.top = `${bounds.top}px`;
    windowElement.style.transform = 'none';
    const move = moveEvent => {
      windowElement.style.left = `${Math.max(0, Math.min(window.innerWidth - 80, moveEvent.clientX - offsetX))}px`;
      windowElement.style.top = `${Math.max(0, Math.min(window.innerHeight - 60, moveEvent.clientY - offsetY))}px`;
    };
    const stop = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', stop);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', stop, { once: true });
  });

  try {
    setTheme(localStorage.getItem('sebei360-theme') === 'light' ? 'light' : 'dark');
  } catch (error) {
    console.error('Theme preference could not be loaded:', error);
    setTheme('dark');
  }
  updateConnection();
  updateClock();
  window.setInterval(updateClock, 30000);
})();

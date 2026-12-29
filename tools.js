'use strict';

(() => {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('sebei360-tools', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('currency')) db.createObjectStore('currency', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('holidays')) db.createObjectStore('holidays', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('analyses')) db.createObjectStore('analyses', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('preferences')) db.createObjectStore('preferences', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('The local tools database could not be opened.'));
  });

  const state = {
    tab: 'calendar',
    events: [],
    selectedDate: new Date(),
    calendarView: 'month',
    country: 'UG',
    holidays: [],
    currencyHistory: [],
    youtubeVideos: [],
    youtubeQuery: '',
    youtubeSelected: null,
    analysis: null
  };

  function request(storeName, mode, operation) {
    return database.then(db => new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error(`Local ${storeName} data could not be accessed.`));
      transaction.onabort = () => reject(transaction.error || new Error(`Local ${storeName} transaction was cancelled.`));
    }));
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatDate(date, options = {}) {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }

  function localDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function setStatus(id, message, isError = false) {
    const target = document.getElementById(id);
    if (!target) return;
    target.textContent = message;
    target.classList.toggle('error', isError);
  }

  function loadAllData() {
    return Promise.all([
      request('events', 'readonly', store => store.getAll()),
      request('currency', 'readonly', store => store.getAll()),
      request('holidays', 'readonly', store => store.getAll()),
      request('analyses', 'readonly', store => store.getAll()),
      request('preferences', 'readonly', store => store.get('country'))
    ]).then(([events, currencies, holidays, analyses, preference]) => {
      state.events = events.sort((a, b) => a.start.localeCompare(b.start));
      state.currencyHistory = currencies.sort((a, b) => b.retrievedAt.localeCompare(a.retrievedAt)).slice(0, 20);
      state.holidays = holidays.flatMap(item => item.holidays || []);
      state.analysis = analyses.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] || null;
      state.country = preference?.value || 'UG';
      return true;
    }).catch(error => {
      console.error('Local tools data could not be loaded:', error);
      return false;
    });
  }

  function renderShell() {
    const root = document.getElementById('workspaceWindowContent');
    root.innerHTML = `
      <div class="tools-app">
        <p class="tools-intro">Offline-first productivity tools, with provider-backed maps and translation when online services are available.</p>
        <div class="tools-tabs" role="tablist" aria-label="SEBEI 360 tools">
          <button type="button" class="tools-tab active" data-tools-tab="calendar" role="tab">Smart Calendar</button>
          <button type="button" class="tools-tab" data-tools-tab="clock" role="tab">World Clock</button>
          <button type="button" class="tools-tab" data-tools-tab="calculator" role="tab">Scientific Calculator</button>
          <button type="button" class="tools-tab" data-tools-tab="utilities" role="tab">Offline Utilities</button>
          <button type="button" class="tools-tab" data-tools-tab="maps" role="tab">Maps & Local</button>
          <button type="button" class="tools-tab" data-tools-tab="translator" role="tab">Translator</button>
          <button type="button" class="tools-tab" data-tools-tab="currency" role="tab">Currency</button>
          <button type="button" class="tools-tab" data-tools-tab="analysis" role="tab">Prediction Centre</button>
          <button type="button" class="tools-tab" data-tools-tab="youtube" role="tab">YouTube Library</button>
        </div>
        <section class="tools-panel" data-tools-panel="calendar"></section>
        <section class="tools-panel" data-tools-panel="clock" hidden></section>
        <section class="tools-panel" data-tools-panel="calculator" hidden></section>
        <section class="tools-panel" data-tools-panel="utilities" hidden></section>
        <section class="tools-panel" data-tools-panel="maps" hidden></section>
        <section class="tools-panel" data-tools-panel="translator" hidden></section>
        <section class="tools-panel" data-tools-panel="currency" hidden></section>
        <section class="tools-panel" data-tools-panel="analysis" hidden></section>
        <section class="tools-panel" data-tools-panel="youtube" hidden></section>
      </div>
    `;
    document.querySelectorAll('[data-tools-tab]').forEach(button => {
      button.addEventListener('click', () => selectTab(button.dataset.toolsTab));
    });
    renderCalendar();
    renderClock();
    renderCalculator();
    renderOfflineUtilities();
    renderMaps();
    renderTranslator();
    renderCurrency();
    renderAnalysis();
    renderYoutube();
  }

  function renderOfflineUtilities() {
    const panel = document.querySelector('[data-tools-panel="utilities"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>Offline Utilities</h3><p>These calculations stay in this browser and work without a network connection.</p></div><span class="tools-pill">OFFLINE</span></div>
      <div class="tools-cards">
        <article class="tools-card">
          <h4>Unit converter</h4>
          <label>Category<select id="toolsUnitCategory"><option value="length">Length</option><option value="weight">Weight</option><option value="area">Area</option><option value="volume">Volume</option><option value="temperature">Temperature</option><option value="speed">Speed</option><option value="data">Data</option></select></label>
          <div class="tools-inline"><input id="toolsUnitAmount" type="number" step="any" value="1" aria-label="Amount"><select id="toolsUnitFrom" aria-label="Convert from"></select><select id="toolsUnitTo" aria-label="Convert to"></select></div>
          <output id="toolsUnitResult" class="tools-result" aria-live="polite"></output>
        </article>
        <article class="tools-card">
          <h4>Password generator</h4>
          <label>Length<input id="toolsPasswordLength" type="number" min="8" max="64" value="20"></label>
          <button type="button" id="toolsPasswordGenerate">GENERATE SECURE PASSWORD</button>
          <input id="toolsPasswordResult" readonly aria-label="Generated password">
          <button type="button" id="toolsPasswordCopy">COPY PASSWORD</button>
          <p id="toolsPasswordStatus" class="tools-status" role="status"></p>
          <p class="tools-intro">The generated password is not sent or saved by this tool.</p>
        </article>
        <article class="tools-card">
          <h4>Word & character counter</h4>
          <textarea id="toolsWordCounter" maxlength="50000" placeholder="Type or paste text here…" aria-label="Text to count"></textarea>
          <output id="toolsWordCount" class="tools-result" aria-live="polite">0 words · 0 characters</output>
        </article>
      </div>
    `;
    const units = {
      length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254, mi: 1609.344 },
      weight: { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125 },
      area: { 'm²': 1, 'km²': 1000000, 'cm²': 0.0001, ha: 10000, acre: 4046.8564224 },
      volume: { L: 1, mL: 0.001, 'm³': 1000, gal: 3.785411784 },
      temperature: { '°C': 1, '°F': 1 },
      speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704 },
      data: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }
    };
    const category = document.getElementById('toolsUnitCategory');
    const from = document.getElementById('toolsUnitFrom');
    const to = document.getElementById('toolsUnitTo');
    function updateUnitOptions() {
      const options = Object.keys(units[category.value]);
      from.replaceChildren(...options.map(unit => new Option(unit, unit)));
      to.replaceChildren(...options.map(unit => new Option(unit, unit)));
      to.selectedIndex = Math.min(1, options.length - 1);
      convertUnits();
    }
    function convertUnits() {
      const amount = Number(document.getElementById('toolsUnitAmount').value);
      if (!Number.isFinite(amount)) return;
      const unitSet = units[category.value];
      let value;
      if (category.value === 'temperature') {
        value = from.value === to.value ? amount : from.value === '°C' ? amount * 9 / 5 + 32 : (amount - 32) * 5 / 9;
      } else {
        value = amount * unitSet[from.value] / unitSet[to.value];
      }
      document.getElementById('toolsUnitResult').textContent = `${amount} ${from.value} = ${Number(value.toPrecision(10)).toLocaleString()} ${to.value}`;
    }
    category.addEventListener('change', updateUnitOptions);
    [from, to, document.getElementById('toolsUnitAmount')].forEach(input => input.addEventListener('input', convertUnits));
    updateUnitOptions();
    document.getElementById('toolsPasswordGenerate').addEventListener('click', () => {
      const length = Number(document.getElementById('toolsPasswordLength').value);
      if (!Number.isInteger(length) || length < 8 || length > 64) {
        setStatus('toolsPasswordStatus', 'Choose a length from 8 to 64 characters.', true);
        return;
      }
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*()-_=+';
      const cutoff = Math.floor(256 / alphabet.length) * alphabet.length;
      const password = [];
      while (password.length < length) {
        const bytes = new Uint8Array(length - password.length);
        crypto.getRandomValues(bytes);
        for (const byte of bytes) {
          if (byte < cutoff) password.push(alphabet[byte % alphabet.length]);
          if (password.length === length) break;
        }
      }
      document.getElementById('toolsPasswordResult').value = password.join('');
      setStatus('toolsPasswordStatus', 'Password generated locally.');
    });
    document.getElementById('toolsPasswordCopy').addEventListener('click', async () => {
      const password = document.getElementById('toolsPasswordResult').value;
      if (!password) return;
      try {
        await navigator.clipboard.writeText(password);
        setStatus('toolsPasswordStatus', 'Password copied to the clipboard.');
      } catch (error) {
        setStatus('toolsPasswordStatus', `Clipboard access failed: ${error.message}`, true);
      }
    });
    document.getElementById('toolsWordCounter').addEventListener('input', event => {
      const text = event.currentTarget.value;
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      document.getElementById('toolsWordCount').textContent = `${words} words · ${text.length} characters`;
    });
  }

  function selectTab(tab) {
    state.tab = tab;
    document.querySelectorAll('[data-tools-tab]').forEach(button => {
      const selected = button.dataset.toolsTab === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    document.querySelectorAll('[data-tools-panel]').forEach(panel => {
      panel.hidden = panel.dataset.toolsPanel !== tab;
    });
    if (tab === 'youtube') loadYoutube();
  }

  function renderMaps() {
    const panel = document.querySelector('[data-tools-panel="maps"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>Maps & Local References</h3><p>OpenStreetMap search and routing, with Bukwo and Sebei as the starting region.</p></div><span class="tools-pill">ONLINE</span></div>
      <div class="tools-inline"><input id="toolsMapSearch" type="search" value="Bukwo, Uganda" placeholder="Search a place or address" aria-label="Search a place or address"><button type="button" id="toolsMapSearchButton">SEARCH PLACE</button><button type="button" id="toolsMapLocate">USE MY LOCATION</button></div>
      <div class="tools-inline"><input id="toolsMapNearby" type="search" value="Bukwo, Uganda" placeholder="Area, e.g. Bukwo, Uganda" aria-label="Nearby search area"><select id="toolsMapCategory" aria-label="Nearby place type"><option value="school">Schools</option><option value="hospital">Hospitals</option><option value="church">Churches</option><option value="road">Roads</option><option value="public facilities">Public facilities</option><option value="business">Businesses</option></select><button type="button" id="toolsMapNearbyButton">FIND NEARBY</button></div>
      <form class="tools-inline" id="toolsMapDirections"><input id="toolsMapFrom" placeholder="From (place or address)" aria-label="Directions start"><input id="toolsMapTo" placeholder="To (place or address)" aria-label="Directions destination" required><button type="submit">DIRECTIONS</button></form>
      <p class="tools-status" id="toolsMapStatus" role="status">Searches and routes use OpenStreetMap community data and public routing services; an internet connection is required.</p>
      <div class="tools-cards" id="toolsMapResults" aria-live="polite"></div>
      <a id="toolsMapDirectionsLink" class="workspace-primary" target="_blank" rel="noopener noreferrer" hidden>Open turn-by-turn directions in OpenStreetMap</a>
      <iframe id="toolsMapFrame" title="OpenStreetMap map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" style="width:100%;min-height:320px;border:1px solid var(--line);border-radius:8px" hidden></iframe>
      <p class="tools-intro">Map data © OpenStreetMap contributors. Search terms are sent to OpenStreetMap's Nominatim service; route requests are sent to the OSRM public demo service. Public endpoints have usage limits and are not an offline or emergency-navigation service.</p>
    `;
    const status = document.getElementById('toolsMapStatus');
    const results = document.getElementById('toolsMapResults');
    const frame = document.getElementById('toolsMapFrame');
    const searchInput = document.getElementById('toolsMapSearch');
    const fromInput = document.getElementById('toolsMapFrom');
    let currentLocation = null;
    let lastGeocodeAt = 0;
    let geocodeQueue = Promise.resolve();

    async function fetchMapProvider(url, options, providerName) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        return await fetch(url, { ...options, signal: controller.signal });
      } catch (error) {
        if (error.name === 'AbortError') throw new Error(`${providerName} request timed out. Try again when the service is available.`);
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }

    function showMap(location) {
      const latitude = Number(location.lat);
      const longitude = Number(location.lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new Error('The map provider returned invalid coordinates.');
      }
      const radius = 0.015;
      const mapUrl = new URL('https://www.openstreetmap.org/export/embed.html');
      mapUrl.searchParams.set('bbox', `${longitude - radius},${latitude - radius},${longitude + radius},${latitude + radius}`);
      mapUrl.searchParams.set('marker', `${latitude},${longitude}`);
      mapUrl.searchParams.set('layer', 'mapnik');
      frame.src = mapUrl.href;
      frame.hidden = false;
    }

    function renderLocations(locations) {
      results.replaceChildren();
      if (!locations.length) {
        results.append(element('p', 'tools-empty', 'No matching places were returned by OpenStreetMap.'));
        return;
      }
      locations.forEach(location => {
        const button = element('button', 'tools-list-row', location.display_name || 'Unnamed place');
        button.type = 'button';
        button.addEventListener('click', () => {
          try {
            showMap(location);
            searchInput.value = location.display_name || searchInput.value;
            status.textContent = 'Map centered on an OpenStreetMap search result.';
          } catch (error) {
            setStatus('toolsMapStatus', error.message, true);
          }
        });
        results.append(button);
      });
    }

    function geocode(query) {
      const operation = geocodeQueue.then(async () => {
        const wait = Math.max(0, 1100 - (Date.now() - lastGeocodeAt));
        if (wait) await new Promise(resolve => setTimeout(resolve, wait));
        const url = new URL('https://nominatim.openstreetmap.org/search');
        url.searchParams.set('format', 'jsonv2');
        url.searchParams.set('limit', '5');
        url.searchParams.set('q', query);
        lastGeocodeAt = Date.now();
        const response = await fetchMapProvider(url.href, { headers: { 'Accept-Language': navigator.language || 'en' } }, 'OpenStreetMap');
        if (!response.ok) throw new Error(`OpenStreetMap place search failed (HTTP ${response.status}).`);
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error('OpenStreetMap returned an unexpected place-search response.');
        return data;
      });
      geocodeQueue = operation.catch(() => {});
      return operation;
    }

    async function searchPlaces(query, context) {
      document.getElementById('toolsMapDirectionsLink').hidden = true;
      const term = query.trim();
      if (term.length < 2) {
        setStatus('toolsMapStatus', 'Enter at least two characters to search.', true);
        return [];
      }
      status.textContent = `Searching OpenStreetMap for ${context}…`;
      try {
        const locations = await geocode(term);
        renderLocations(locations);
        status.textContent = locations.length
          ? `${locations.length} result${locations.length === 1 ? '' : 's'} from OpenStreetMap for ${context}.`
          : `No OpenStreetMap results for ${context}.`;
        return locations;
      } catch (error) {
        renderLocations([]);
        setStatus('toolsMapStatus', error.message, true);
        return [];
      }
    }

    document.getElementById('toolsMapSearchButton').addEventListener('click', async () => {
      const locations = await searchPlaces(searchInput.value, 'place search');
      if (locations[0]) {
        try {
          showMap(locations[0]);
        } catch (error) {
          setStatus('toolsMapStatus', error.message, true);
        }
      }
    });
    document.getElementById('toolsMapNearbyButton').addEventListener('click', async () => {
      const category = document.getElementById('toolsMapCategory').value;
      const area = document.getElementById('toolsMapNearby').value.trim();
      if (!area) {
        setStatus('toolsMapStatus', 'Enter an area for the nearby search.', true);
        return;
      }
      const locations = await searchPlaces(`${category} near ${area}`, `${category} near ${area}`);
      if (locations[0]) {
        try {
          showMap(locations[0]);
        } catch (error) {
          setStatus('toolsMapStatus', error.message, true);
        }
      }
    });
    document.getElementById('toolsMapLocate').addEventListener('click', () => {
      if (!navigator.geolocation) {
        setStatus('toolsMapStatus', 'Location services are not available in this browser.', true);
        return;
      }
      status.textContent = 'Waiting for location permission…';
      navigator.geolocation.getCurrentPosition(position => {
        currentLocation = {
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          display_name: 'My current location'
        };
        fromInput.value = currentLocation.display_name;
        try {
          showMap(currentLocation);
          status.textContent = 'Showing your current location. Location access is controlled by your device.';
        } catch (error) {
          setStatus('toolsMapStatus', error.message, true);
        }
      }, error => {
        setStatus('toolsMapStatus', `Location is unavailable: ${error.message}`, true);
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
    });
    document.getElementById('toolsMapDirections').addEventListener('submit', async event => {
      event.preventDefault();
      const fromText = fromInput.value.trim();
      const toText = document.getElementById('toolsMapTo').value.trim();
      if (!fromText || !toText) {
        setStatus('toolsMapStatus', 'Enter both a starting place and destination.', true);
        return;
      }
      try {
        status.textContent = 'Finding route locations…';
        const from = currentLocation && fromText === currentLocation.display_name
          ? currentLocation
          : (await geocode(fromText))[0];
        const to = (await geocode(toText))[0];
        if (!from || !to) throw new Error('OpenStreetMap could not find both route locations.');
        const routeUrl = new URL(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}`);
        routeUrl.searchParams.set('overview', 'false');
        const response = await fetchMapProvider(routeUrl.href, {}, 'OSRM');
        if (!response.ok) throw new Error(`OSRM route lookup failed (HTTP ${response.status}).`);
        const data = await response.json();
        const route = data.routes && data.routes[0];
        if (data.code !== 'Ok' || !route || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
          throw new Error('No driving route is available between those locations.');
        }
        const radians = value => value * Math.PI / 180;
        const deltaLatitude = radians(Number(to.lat) - Number(from.lat));
        const deltaLongitude = radians(Number(to.lon) - Number(from.lon));
        const latitudeA = radians(Number(from.lat));
        const latitudeB = radians(Number(to.lat));
        const haversine = Math.sin(deltaLatitude / 2) ** 2 +
          Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(deltaLongitude / 2) ** 2;
        const boundedHaversine = Math.min(1, Math.max(0, haversine));
        const straightLineKm = 6371 * 2 * Math.atan2(Math.sqrt(boundedHaversine), Math.sqrt(1 - boundedHaversine));
        status.textContent = `Driving route: ${(route.distance / 1000).toFixed(1)} km, about ${Math.round(route.duration / 60)} min. Straight-line distance: ${straightLineKm.toFixed(1)} km. Route estimates may not reflect local road conditions.`;
        const directionsUrl = new URL('https://www.openstreetmap.org/directions');
        directionsUrl.searchParams.set('engine', 'fossgis_osrm_car');
        directionsUrl.searchParams.set('route', `${from.lat},${from.lon};${to.lat},${to.lon}`);
        const directionsLink = document.getElementById('toolsMapDirectionsLink');
        directionsLink.href = directionsUrl.href;
        directionsLink.hidden = false;
        showMap(from);
        renderLocations([from, to]);
      } catch (error) {
        setStatus('toolsMapStatus', error.message, true);
      }
    });
  }

  function renderTranslator() {
    const panel = document.querySelector('[data-tools-panel="translator"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>SEBEI Translator</h3><p>Detect the source language, translate text, copy results and keep local history.</p></div><span class="tools-pill">SEBEI 360 AI</span></div>
      <div class="tools-inline">
        <label>From<select id="toolsTranslateSource"><option value="auto">Detect language</option><option value="en">English</option><option value="sw">Kiswahili</option><option value="lg">Luganda</option><option value="fr">French</option><option value="ar">Arabic</option><option value="es">Spanish</option><option value="de">German</option><option value="pt">Portuguese</option><option value="rw">Kinyarwanda</option><option value="saq">Kupsabiny (Sabiny)</option></select></label>
        <button type="button" id="toolsTranslateSwap" aria-label="Swap translation languages">SWAP</button>
        <label>To<select id="toolsTranslateTarget"><option value="sw">Kiswahili</option><option value="en">English</option><option value="lg">Luganda</option><option value="fr">French</option><option value="ar">Arabic</option><option value="es">Spanish</option><option value="de">German</option><option value="pt">Portuguese</option><option value="rw">Kinyarwanda</option><option value="saq">Kupsabiny (Sabiny)</option></select></label>
      </div>
      <textarea class="tools-translate-area" id="toolsTranslateInput" maxlength="5000" placeholder="Type or paste text to translate…" aria-label="Text to translate"></textarea>
      <div class="tools-inline"><button type="button" id="toolsTranslateSubmit" class="primary">TRANSLATE</button><button type="button" id="toolsTranslateCopy">COPY RESULT</button></div>
      <p class="tools-status" id="toolsTranslateStatus" role="status">Translation sends entered text to the configured AI provider and requires a signed-in account. Do not submit confidential text. Translation is not available offline.</p>
      <textarea class="tools-translate-area" id="toolsTranslateOutput" readonly placeholder="Translation and detected source language will appear here." aria-label="Translation result"></textarea>
      <h4>Recent translations (stored on this device)</h4>
      <div class="tools-list" id="toolsTranslateHistory"></div>
    `;
    const status = document.getElementById('toolsTranslateStatus');
    const input = document.getElementById('toolsTranslateInput');
    const output = document.getElementById('toolsTranslateOutput');
    const source = document.getElementById('toolsTranslateSource');
    const target = document.getElementById('toolsTranslateTarget');
    const historyKey = 'sebei360-translation-history';
    let history = [];
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
      if (Array.isArray(saved)) history = saved.slice(0, 20);
      else throw new Error('Saved translation history is not a list.');
      renderHistory();
    } catch (error) {
      setStatus('toolsTranslateStatus', `Translation history could not be loaded: ${error.message}`, true);
    }

    function renderHistory() {
      const container = document.getElementById('toolsTranslateHistory');
      container.replaceChildren();
      if (!history.length) {
        container.append(element('p', 'tools-empty', 'No translations saved on this device yet.'));
        return;
      }
      history.forEach(item => {
        const button = element('button', 'tools-list-row', `${item.sourceName} → ${item.targetName} · ${item.input.slice(0, 70)}`);
        button.type = 'button';
        button.addEventListener('click', () => {
          input.value = item.input;
          output.value = item.output;
          status.textContent = `Loaded a saved ${item.sourceName} to ${item.targetName} translation.`;
        });
        container.append(button);
      });
    }

    fetch('/api/ai/status', { credentials: 'same-origin' }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Provider status failed (HTTP ${response.status}).`);
      status.textContent = data.configured
        ? 'AI provider ready. Translation requires signing in; confirm important translations with a fluent speaker.'
        : 'No translation provider is configured. Set GEMINI_API_KEY or the server-side AI_API_URL and AI_API_KEY. Translation requires internet and a signed-in account.';
    }).catch(error => {
      setStatus('toolsTranslateStatus', `Translation provider status unavailable: ${error.message}`, true);
    });
    document.getElementById('toolsTranslateSwap').addEventListener('click', () => {
      if (source.value === 'auto') {
        setStatus('toolsTranslateStatus', 'Choose a source language before swapping.', true);
        return;
      }
      const previousSource = source.value;
      source.value = target.value;
      target.value = previousSource;
    });
    document.getElementById('toolsTranslateSubmit').addEventListener('click', async () => {
      const text = input.value.trim();
      if (!text) {
        setStatus('toolsTranslateStatus', 'Enter text to translate.', true);
        return;
      }
      status.textContent = 'Detecting language and translating with SEBEI 360 AI…';
      try {
        const sourceName = source.options[source.selectedIndex].text;
        const targetName = target.options[target.selectedIndex].text;
        const response = await fetch('/api/ai/chat', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{
              role: 'user',
              content: `Detect the language of this text${source.value === 'auto' ? '' : ` (the user selected ${sourceName})`} and translate it into ${targetName}. Return the detected language on the first line as "Detected language: <name>", then a line "Translation:", then only the translated text. Preserve meaning and do not add explanations.\n\n${text}`
            }],
            maxTokens: 1200
          })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `Translation failed (HTTP ${response.status}).`);
        if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('The translation provider returned no translated text.');
        output.value = data.reply.trim();
        history.unshift({ input: text, output: output.value, sourceName, targetName, time: Date.now() });
        history = history.slice(0, 20);
        try {
          localStorage.setItem(historyKey, JSON.stringify(history));
        } catch (error) {
          setStatus('toolsTranslateStatus', `Translation succeeded, but history could not be saved: ${error.message}`, true);
          renderHistory();
          return;
        }
        renderHistory();
        status.textContent = `Translated from ${source.value === 'auto' ? 'detected source language' : sourceName} to ${targetName}. Review important wording with a fluent speaker.`;
      } catch (error) {
        setStatus('toolsTranslateStatus', error.message, true);
      }
    });
    document.getElementById('toolsTranslateCopy').addEventListener('click', async () => {
      if (!output.value) {
        setStatus('toolsTranslateStatus', 'There is no translation to copy.', true);
        return;
      }
      try {
        await navigator.clipboard.writeText(output.value);
        status.textContent = 'Translation copied to the clipboard.';
      } catch (error) {
        setStatus('toolsTranslateStatus', `Clipboard access was not granted: ${error.message}`, true);
      }
    });
  }

  function renderCalendar() {
    const panel = document.querySelector('[data-tools-panel="calendar"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>Smart Calendar</h3><p>Local events, recurring schedules, reminders and cached public holidays.</p></div><button type="button" id="toolsNewEvent">NEW EVENT</button></div>
      <div class="tools-inline">
        <button type="button" id="toolsCalendarPrevious">◀</button>
        <strong id="toolsCalendarTitle"></strong>
        <button type="button" id="toolsCalendarNext">▶</button>
        <select id="toolsCalendarView" aria-label="Calendar view"><option value="month">Month</option><option value="week">Week</option><option value="day">Day</option><option value="agenda">Agenda</option><option value="year">Year</option></select>
        <select id="toolsCountry" aria-label="Country for public holidays">
          <option value="UG">Uganda</option><option value="US">United States</option><option value="GB">United Kingdom</option>
          <option value="KE">Kenya</option><option value="TZ">Tanzania</option><option value="ZA">South Africa</option>
          <option value="IN">India</option><option value="CA">Canada</option><option value="AU">Australia</option>
          <option value="DE">Germany</option><option value="FR">France</option><option value="JP">Japan</option>
        </select>
        <button type="button" id="toolsRefreshHolidays">REFRESH HOLIDAYS</button>
      </div>
      <div id="toolsCalendarStatus" class="tools-status" role="status"></div>
      <div id="toolsCalendarGrid" class="tools-calendar"></div>
      <div id="toolsHolidayList" class="tools-list"></div>
      <dialog id="toolsEventDialog" class="tools-dialog">
        <form method="dialog" id="toolsEventForm">
          <h3 id="toolsEventDialogTitle">New event</h3>
          <input type="hidden" id="toolsEventId">
          <label>Title<input id="toolsEventTitle" maxlength="120" required></label>
          <label>Description<textarea id="toolsEventDescription" maxlength="1000"></textarea></label>
          <div class="tools-inline"><label>Starts<input id="toolsEventStart" type="datetime-local" required></label><label>Ends<input id="toolsEventEnd" type="datetime-local"></label></div>
          <label>Location<input id="toolsEventLocation" maxlength="200"></label>
          <div class="tools-inline"><label>Category<select id="toolsEventCategory"><option>Personal</option><option>Meeting</option><option>Business</option><option>Education</option><option>Sports</option><option>Church</option><option>Public</option><option>Birthday</option><option>Deadline</option></select></label><label>Repeat<select id="toolsEventRepeat"><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label></div>
          <label>Reminder<select id="toolsEventReminder"><option value="0">At start</option><option value="5">5 minutes before</option><option value="15">15 minutes before</option><option value="60">1 hour before</option><option value="1440">1 day before</option></select></label>
          <div class="tools-inline"><button type="submit">SAVE EVENT</button><button type="button" id="toolsEventDelete">DELETE</button><button type="button" id="toolsEventCancel">CANCEL</button></div>
        </form>
      </dialog>
    `;
    document.getElementById('toolsCountry').value = state.country;
    document.getElementById('toolsCalendarView').value = state.calendarView;
    document.getElementById('toolsCalendarPrevious').addEventListener('click', () => navigateCalendar(-1));
    document.getElementById('toolsCalendarNext').addEventListener('click', () => navigateCalendar(1));
    document.getElementById('toolsCalendarView').addEventListener('change', event => {
      state.calendarView = event.target.value;
      renderCalendarGrid();
    });
    document.getElementById('toolsCountry').addEventListener('change', event => {
      state.country = event.target.value;
      request('preferences', 'readwrite', store => store.put({ key: 'country', value: state.country }))
        .catch(error => console.error('Country preference could not be saved:', error));
      loadHolidays();
    });
    document.getElementById('toolsRefreshHolidays').addEventListener('click', () => loadHolidays(true));
    document.getElementById('toolsNewEvent').addEventListener('click', () => openEventDialog());
    document.getElementById('toolsEventForm').addEventListener('submit', saveEvent);
    document.getElementById('toolsEventDelete').addEventListener('click', deleteEvent);
    document.getElementById('toolsEventCancel').addEventListener('click', () => document.getElementById('toolsEventDialog').close());
    renderCalendarGrid();
    loadHolidays();
    scheduleNotifications();
  }

  function navigateCalendar(direction) {
    const date = state.selectedDate;
    if (state.calendarView === 'year') date.setFullYear(date.getFullYear() + direction);
    else if (state.calendarView === 'month') date.setMonth(date.getMonth() + direction);
    else if (state.calendarView === 'week') date.setDate(date.getDate() + direction * 7);
    else date.setDate(date.getDate() + direction);
    renderCalendarGrid();
  }

  function renderCalendarGrid() {
    const grid = document.getElementById('toolsCalendarGrid');
    const title = document.getElementById('toolsCalendarTitle');
    if (!grid || !title) return;
    const date = state.selectedDate;
    grid.replaceChildren();
    grid.className = `tools-calendar ${state.calendarView}`;
    if (state.calendarView === 'year') {
      title.textContent = String(date.getFullYear());
      for (let month = 0; month < 12; month += 1) grid.append(buildMonth(date.getFullYear(), month, true));
      return;
    }
    if (state.calendarView === 'agenda') {
      title.textContent = 'Upcoming agenda';
      const upcoming = state.events.filter(event => new Date(event.start) >= new Date()).slice(0, 100);
      grid.append(...upcoming.map(event => {
        const row = element('button', 'tools-agenda-row');
        row.type = 'button';
        row.innerHTML = `<strong>${escapeHtml(event.title)}</strong><span>${escapeHtml(formatDate(new Date(event.start), { dateStyle: 'medium', timeStyle: 'short' }))}${event.location ? ` · ${escapeHtml(event.location)}` : ''}</span>`;
        row.addEventListener('click', () => openEventDialog(event));
        return row;
      }));
      if (!upcoming.length) grid.append(element('p', 'tools-empty', 'No upcoming events. Create one to begin.'));
      return;
    }
    if (state.calendarView === 'day') {
      title.textContent = formatDate(date, { dateStyle: 'full' });
      grid.append(buildDay(date));
      return;
    }
    if (state.calendarView === 'week') {
      title.textContent = `Week of ${formatDate(date, { dateStyle: 'medium' })}`;
      const start = new Date(date);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      for (let index = 0; index < 7; index += 1) {
        const day = new Date(start);
        day.setDate(start.getDate() + index);
        grid.append(buildDay(day));
      }
      return;
    }
    title.textContent = formatDate(date, { month: 'long', year: 'numeric' });
    grid.append(buildMonth(date.getFullYear(), date.getMonth(), false));
  }

  function buildMonth(year, month, compact) {
    const container = element('div', compact ? 'tools-month compact' : 'tools-month');
    if (compact) container.append(element('strong', 'tools-month-title', formatDate(new Date(year, month, 1), { month: 'long' })));
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    labels.forEach(label => container.append(element('span', 'tools-weekday', label)));
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    for (let index = 0; index < offset; index += 1) container.append(element('span', 'tools-day empty'));
    for (let day = 1; day <= days; day += 1) {
      const date = new Date(year, month, day);
      container.append(buildDay(date, compact));
    }
    return container;
  }

  function buildDay(date, compact = false) {
    const key = localDateKey(date);
    const day = element('button', `tools-day${key === localDateKey(new Date()) ? ' today' : ''}`);
    day.type = 'button';
    day.dataset.date = key;
    day.append(element('strong', '', String(date.getDate())));
    const holidays = state.holidays.filter(item => item.date === key);
    holidays.slice(0, compact ? 1 : 2).forEach(item => day.append(element('span', 'tools-holiday', item.name)));
    const events = state.events.filter(item => item.start.slice(0, 10) === key);
    events.slice(0, compact ? 1 : 3).forEach(item => day.append(element('span', 'tools-event', item.title)));
    if (!compact && events.length > 3) day.append(element('span', 'tools-event', `+${events.length - 3} more`));
    day.addEventListener('click', () => {
      state.selectedDate = date;
      if (state.calendarView === 'month') openEventDialog(null, key);
      else renderCalendarGrid();
    });
    return day;
  }

  function openEventDialog(event = null, dateKey = '') {
    const dialog = document.getElementById('toolsEventDialog');
    document.getElementById('toolsEventDialogTitle').textContent = event ? 'Edit event' : 'New event';
    document.getElementById('toolsEventId').value = event?.id || '';
    document.getElementById('toolsEventTitle').value = event?.title || '';
    document.getElementById('toolsEventDescription').value = event?.description || '';
    document.getElementById('toolsEventStart').value = event?.start || `${dateKey || localDateKey(state.selectedDate)}T09:00`;
    document.getElementById('toolsEventEnd').value = event?.end || '';
    document.getElementById('toolsEventLocation').value = event?.location || '';
    document.getElementById('toolsEventCategory').value = event?.category || 'Personal';
    document.getElementById('toolsEventRepeat').value = event?.repeat || 'none';
    document.getElementById('toolsEventReminder').value = String(event?.reminderMinutes ?? 15);
    document.getElementById('toolsEventDelete').hidden = !event;
    dialog.showModal();
  }

  async function saveEvent(event) {
    event.preventDefault();
    const id = document.getElementById('toolsEventId').value || crypto.randomUUID();
    const record = {
      id,
      title: document.getElementById('toolsEventTitle').value.trim(),
      description: document.getElementById('toolsEventDescription').value.trim(),
      start: document.getElementById('toolsEventStart').value,
      end: document.getElementById('toolsEventEnd').value,
      location: document.getElementById('toolsEventLocation').value.trim(),
      category: document.getElementById('toolsEventCategory').value,
      repeat: document.getElementById('toolsEventRepeat').value,
      reminderMinutes: Number(document.getElementById('toolsEventReminder').value),
      updatedAt: new Date().toISOString()
    };
    if (!record.title || !record.start) return;
    try {
      await request('events', 'readwrite', store => store.put(record));
      state.events = state.events.filter(item => item.id !== id);
      state.events.push(record);
      state.events.sort((a, b) => a.start.localeCompare(b.start));
      document.getElementById('toolsEventDialog').close();
      renderCalendarGrid();
      scheduleNotifications();
      setStatus('toolsCalendarStatus', 'Event saved on this device.');
    } catch (error) {
      setStatus('toolsCalendarStatus', `Event could not be saved: ${error.message}`, true);
      console.error('Calendar event save failed:', error);
    }
  }

  async function deleteEvent() {
    const id = document.getElementById('toolsEventId').value;
    if (!id) return;
    try {
      await request('events', 'readwrite', store => store.delete(id));
      state.events = state.events.filter(item => item.id !== id);
      document.getElementById('toolsEventDialog').close();
      renderCalendarGrid();
      setStatus('toolsCalendarStatus', 'Event deleted.');
    } catch (error) {
      setStatus('toolsCalendarStatus', `Event could not be deleted: ${error.message}`, true);
      console.error('Calendar event delete failed:', error);
    }
  }

  async function loadHolidays(force = false) {
    const year = state.selectedDate.getFullYear();
    const key = `${state.country}:${year}`;
    const cached = state.holidays.filter(item => item.country === state.country && item.year === year);
    if (!force && cached.length) {
      renderHolidays(cached);
      return;
    }
    setStatus('toolsCalendarStatus', 'Loading public holidays…');
    try {
      const response = await fetch(`/api/tools/holidays?country=${encodeURIComponent(state.country)}&year=${year}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Holiday request failed.');
      const holidays = data.holidays.map(item => ({ ...item, country: data.country, year: data.year }));
      await request('holidays', 'readwrite', store => store.put({ key, holidays, retrievedAt: data.retrievedAt, source: data.source }));
      state.holidays = state.holidays.filter(item => !(item.country === state.country && item.year === year)).concat(holidays);
      renderHolidays(holidays);
      setStatus('toolsCalendarStatus', `${holidays.length} public holidays loaded from ${data.source}.`);
    } catch (error) {
      if (cached.length) {
        renderHolidays(cached);
        setStatus('toolsCalendarStatus', 'Showing cached public holidays; live updates are unavailable.', true);
      } else {
        setStatus('toolsCalendarStatus', error.message, true);
      }
      console.error('Public holiday update failed:', error);
    }
  }

  function renderHolidays(holidays) {
    const list = document.getElementById('toolsHolidayList');
    if (!list) return;
    list.replaceChildren();
    list.append(element('h4', '', 'Public holidays'));
    holidays.slice(0, 20).forEach(holiday => {
      const row = element('div', 'tools-list-row');
      row.append(element('strong', '', holiday.name), element('span', '', `${holiday.date} · ${holiday.localName || holiday.name}`));
      list.append(row);
    });
    if (!holidays.length) list.append(element('p', 'tools-empty', 'No cached holidays for this country and year.'));
  }

  async function scheduleNotifications() {
    if (!('Notification' in window) || Notification.permission === 'denied') return;
    if (Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch (error) { console.warn('Reminder permission was not granted:', error); }
    }
    if (Notification.permission !== 'granted') return;
    const now = Date.now();
    for (const event of state.events) {
      const eventTime = new Date(event.start).getTime();
      const reminderTime = eventTime - Number(event.reminderMinutes || 0) * 60_000;
      if (reminderTime > now && reminderTime - now < 24 * 60 * 60 * 1000) {
        setTimeout(() => new Notification(event.title, {
          body: `${event.location || 'SEBEI 360 calendar'} · ${formatDate(new Date(event.start), { timeStyle: 'short' })}`,
          tag: event.id
        }), reminderTime - now);
      }
    }
  }

  function renderClock() {
    const panel = document.querySelector('[data-tools-panel="clock"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>World Clock & Time Intelligence</h3><p>Current time, time-zone comparison and future-event conversion.</p></div></div>
      <div class="tools-inline">
        <label>Location<select id="toolsClockZone"><option value="Africa/Kampala">Kampala, Uganda</option><option value="Africa/Nairobi">Nairobi, Kenya</option><option value="Africa/Johannesburg">Johannesburg, South Africa</option><option value="Europe/London">London, UK</option><option value="America/New_York">New York, USA</option><option value="America/Los_Angeles">Los Angeles, USA</option><option value="Asia/Dubai">Dubai, UAE</option><option value="Asia/Kolkata">India</option><option value="Asia/Tokyo">Tokyo, Japan</option><option value="Australia/Sydney">Sydney, Australia</option></select></label>
        <label>Compare with<select id="toolsClockCompare"><option value="Europe/London">London, UK</option><option value="America/New_York">New York, USA</option><option value="Asia/Dubai">Dubai, UAE</option><option value="Asia/Tokyo">Tokyo, Japan</option><option value="Africa/Kampala">Kampala, Uganda</option></select></label>
      </div>
      <div id="toolsClockOutput" class="tools-cards"></div>
      <form id="toolsFutureForm" class="tools-form">
        <h4>Future event time converter</h4>
        <label>Local date and time<input id="toolsFutureDate" type="datetime-local" required></label>
        <button type="submit">CALCULATE</button>
        <output id="toolsFutureOutput" class="tools-status"></output>
      </form>
    `;
    document.getElementById('toolsClockZone').addEventListener('change', updateClock);
    document.getElementById('toolsClockCompare').addEventListener('change', updateClock);
    document.getElementById('toolsFutureForm').addEventListener('submit', event => {
      event.preventDefault();
      const value = document.getElementById('toolsFutureDate').value;
      const zone = document.getElementById('toolsClockZone').value;
      const compare = document.getElementById('toolsClockCompare').value;
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return;
      const format = target => new Intl.DateTimeFormat(undefined, {
        dateStyle: 'full', timeStyle: 'long', timeZone: target
      }).format(date);
      document.getElementById('toolsFutureOutput').textContent =
        `${format(zone)} → ${format(compare)}. Daylight-saving rules are applied by the browser's time-zone database.`;
    });
    updateClock();
  }

  function updateClock() {
    const zone = document.getElementById('toolsClockZone').value;
    const compare = document.getElementById('toolsClockCompare').value;
    const now = new Date();
    const format = target => new Intl.DateTimeFormat(undefined, {
      dateStyle: 'full', timeStyle: 'long', timeZone: target
    }).format(now);
    const offset = (target) => {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: target, timeZoneName: 'shortOffset' })
        .formatToParts(now).find(part => part.type === 'timeZoneName')?.value || 'UTC';
      return parts.replace('GMT', 'UTC');
    };
    document.getElementById('toolsClockOutput').innerHTML =
      `<article><strong>${escapeHtml(zone)}</strong><span>${escapeHtml(format(zone))}</span><small>${escapeHtml(offset(zone))}</small></article>` +
      `<article><strong>${escapeHtml(compare)}</strong><span>${escapeHtml(format(compare))}</span><small>${escapeHtml(offset(compare))}</small></article>`;
  }

  function renderCalculator() {
    const panel = document.querySelector('[data-tools-panel="calculator"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>Scientific & Engineering Calculator</h3><p>Offline calculations powered by Math.js. Supports functions, matrices, vectors, calculus and statistics.</p></div><span id="toolsCalculatorMode" class="tools-pill">DEG</span></div>
      <div class="tools-calculator">
        <input id="toolsExpression" class="tools-expression" aria-label="Mathematical expression" placeholder="sin(pi/2) + sqrt(16)" autocomplete="off">
        <div id="toolsCalculatorResult" class="tools-result" aria-live="polite">0</div>
        <div class="tools-inline" aria-label="Calculator memory and fraction tools">
          <button type="button" id="toolsMemoryStore">MS</button>
          <button type="button" id="toolsMemoryRecall">MR</button>
          <button type="button" id="toolsMemoryAdd">M+</button>
          <button type="button" id="toolsMemorySubtract">M-</button>
          <button type="button" id="toolsMemoryClear">MC</button>
          <button type="button" id="toolsCalculatorFraction">FRACTION</button>
        </div>
        <div class="tools-keypad">
          ${['sin(', 'cos(', 'tan(', 'asin(', 'acos(', 'atan(', 'ln(', 'log10(', 'sqrt(', 'nthRoot(', 'abs(', 'factorial(', 'pi', 'e', 'i', '(', ')', '^', '/', '*', '-', '+', '7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', 'ANS'].map(key =>
            `<button type="button" data-calculator-key="${escapeHtml(key)}">${escapeHtml(key)}</button>`).join('')}
          <button type="button" id="toolsCalculatorClear">CLEAR</button>
          <button type="button" id="toolsCalculatorEvaluate" class="primary">EVALUATE</button>
          <button type="button" id="toolsCalculatorModeToggle">RAD/DEG</button>
          <button type="button" id="toolsCalculatorCopy">COPY</button>
        </div>
      </div>
      <div class="tools-inline"><button type="button" id="toolsDerivative">DERIVATIVE</button><button type="button" id="toolsIntegral">NUMERIC INTEGRAL</button><button type="button" id="toolsSolve">SOLVE EQUATION</button><button type="button" id="toolsMatrix">MATRIX INVERSE</button></div>
      <div class="tools-inline"><input id="toolsStatisticsData" placeholder="Statistics: 12, 18, 20, 25"><button type="button" id="toolsStatistics">ANALYZE DATA</button><input id="toolsGraphFunction" placeholder="Graph: sin(x)"><button type="button" id="toolsGraph">PLOT</button></div>
      <canvas id="toolsGraphCanvas" width="720" height="320" style="width:100%;max-height:320px;border:1px solid var(--line);border-radius:6px;margin-top:8px"></canvas>
      <p id="toolsCalculatorStatus" class="tools-status" role="status"></p>
      <div id="toolsCalculatorHistory" class="tools-list"></div>
    `;
    let answer = 0;
    let memory = 0;
    let lastNumericResult = null;
    let angleMode = 'DEG';
    const history = [];
    request('preferences', 'readonly', store => store.get('calculatorHistory')).then(saved => {
      if (saved?.value?.length) {
        history.push(...saved.value.slice(0, 20));
        renderCalculatorHistory(history);
      }
    }).catch(error => {
      setStatus('toolsCalculatorStatus', `Calculation history could not be loaded: ${error.message}`, true);
    });
    function saveCalculatorHistory() {
      request('preferences', 'readwrite', store => store.put({
        key: 'calculatorHistory',
        value: history.slice(0, 20)
      })).catch(error => console.warn('Calculation history could not be saved:', error));
    }
    const expression = document.getElementById('toolsExpression');
    const evaluate = () => {
      const text = expression.value.trim();
      if (!text) return;
      try {
        const degrees = angleMode === 'DEG';
        const scope = {
          ANS: answer,
          sebeiSin: value => math.sin(degrees ? value * Math.PI / 180 : value),
          sebeiCos: value => math.cos(degrees ? value * Math.PI / 180 : value),
          sebeiTan: value => math.tan(degrees ? value * Math.PI / 180 : value),
          sebeiAsin: value => degrees ? math.asin(value) * 180 / Math.PI : math.asin(value),
          sebeiAcos: value => degrees ? math.acos(value) * 180 / Math.PI : math.acos(value),
          sebeiAtan: value => degrees ? math.atan(value) * 180 / Math.PI : math.atan(value)
        };
        const prepared = text
          .replace(/\b(sin|cos|tan|asin|acos|atan)\s*\(/g, (_, name) => `sebei${name[0].toUpperCase()}${name.slice(1)}(`);
        const result = math.evaluate(prepared, scope);
        const formatted = math.format(result, { precision: 14 });
        answer = typeof result === 'number' ? result : answer;
        lastNumericResult = typeof result === 'number' && Number.isFinite(result) ? result : null;
        document.getElementById('toolsCalculatorResult').textContent = formatted;
        history.unshift({ expression: text, result: formatted, time: new Date().toISOString() });
        saveCalculatorHistory();
        renderCalculatorHistory(history);
        setStatus('toolsCalculatorStatus', 'Calculated locally. No internet connection required.');
      } catch (error) {
        lastNumericResult = null;
        document.getElementById('toolsCalculatorResult').textContent = 'Error';
        setStatus('toolsCalculatorStatus', error.message, true);
      }
    };
    document.querySelectorAll('[data-calculator-key]').forEach(button => button.addEventListener('click', () => {
      const key = button.dataset.calculatorKey;
      expression.setRangeText(key === 'ANS' ? 'ANS' : key, expression.selectionStart, expression.selectionEnd, 'end');
      expression.focus();
    }));
    document.getElementById('toolsCalculatorEvaluate').addEventListener('click', evaluate);
    expression.addEventListener('keydown', event => { if (event.key === 'Enter') evaluate(); });
    document.getElementById('toolsCalculatorClear').addEventListener('click', () => {
      expression.value = '';
      lastNumericResult = null;
      document.getElementById('toolsCalculatorResult').textContent = '0';
      expression.focus();
    });
    document.getElementById('toolsMemoryStore').addEventListener('click', () => {
      if (lastNumericResult === null) {
        setStatus('toolsCalculatorStatus', 'Calculate a finite number before storing it in memory.', true);
        return;
      }
      memory = lastNumericResult;
      setStatus('toolsCalculatorStatus', 'Value stored in calculator memory.');
    });
    document.getElementById('toolsMemoryRecall').addEventListener('click', () => {
      expression.setRangeText(String(memory), expression.selectionStart, expression.selectionEnd, 'end');
      expression.focus();
    });
    document.getElementById('toolsMemoryAdd').addEventListener('click', () => {
      if (lastNumericResult === null) {
        setStatus('toolsCalculatorStatus', 'Calculate a finite number before adding it to memory.', true);
        return;
      }
      memory += lastNumericResult;
      setStatus('toolsCalculatorStatus', `Memory: ${math.format(memory, { precision: 14 })}`);
    });
    document.getElementById('toolsMemorySubtract').addEventListener('click', () => {
      if (lastNumericResult === null) {
        setStatus('toolsCalculatorStatus', 'Calculate a finite number before subtracting it from memory.', true);
        return;
      }
      memory -= lastNumericResult;
      setStatus('toolsCalculatorStatus', `Memory: ${math.format(memory, { precision: 14 })}`);
    });
    document.getElementById('toolsMemoryClear').addEventListener('click', () => {
      memory = 0;
      setStatus('toolsCalculatorStatus', 'Calculator memory cleared.');
    });
    document.getElementById('toolsCalculatorFraction').addEventListener('click', () => {
      if (lastNumericResult === null) {
        setStatus('toolsCalculatorStatus', 'Calculate a finite number before converting it to a fraction.', true);
        return;
      }
      const fraction = math.fraction(lastNumericResult);
      document.getElementById('toolsCalculatorResult').textContent =
        `${fraction.n}/${fraction.d} ≈ ${math.format(lastNumericResult, { precision: 14 })}`;
    });
    document.getElementById('toolsCalculatorModeToggle').addEventListener('click', () => {
      angleMode = angleMode === 'DEG' ? 'RAD' : 'DEG';
      document.getElementById('toolsCalculatorMode').textContent = angleMode;
      setStatus('toolsCalculatorStatus', `Angle mode changed to ${angleMode}.`);
    });
    document.getElementById('toolsCalculatorCopy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById('toolsCalculatorResult').textContent);
        setStatus('toolsCalculatorStatus', 'Result copied.');
      } catch (error) {
        setStatus('toolsCalculatorStatus', 'Clipboard permission was not granted.', true);
      }
    });
    document.getElementById('toolsDerivative').addEventListener('click', () => {
      try {
        const result = math.derivative(expression.value, 'x').toString();
        document.getElementById('toolsCalculatorResult').textContent = result;
      } catch (error) {
        setStatus('toolsCalculatorStatus', `Derivative error: ${error.message}`, true);
      }
    });
    document.getElementById('toolsIntegral').addEventListener('click', () => {
      try {
        const compiled = math.compile(expression.value);
        let total = 0;
        const steps = 1000;
        for (let index = 0; index < steps; index += 1) {
          const x = -10 + 20 * (index + 0.5) / steps;
          total += Number(compiled.evaluate({ x }));
        }
        lastNumericResult = total * 20 / steps;
        document.getElementById('toolsCalculatorResult').textContent = math.format(lastNumericResult, { precision: 14 });
        setStatus('toolsCalculatorStatus', 'Numerical integral estimated over [-10, 10] using the midpoint rule.');
      } catch (error) {
        setStatus('toolsCalculatorStatus', `Integral error: ${error.message}`, true);
      }
    });
    document.getElementById('toolsSolve').addEventListener('click', () => {
      const equation = expression.value;
      const parts = equation.split('=');
      if (parts.length !== 2) {
        setStatus('toolsCalculatorStatus', 'Enter an equation containing =, for example x^2-4=0.', true);
        return;
      }
      let low = -100, high = 100;
      const fn = math.compile(`(${parts[0]})-(${parts[1]})`);
      let fLow = Number(fn.evaluate({ x: low }));
      let fHigh = Number(fn.evaluate({ x: high }));
      if (!Number.isFinite(fLow) || !Number.isFinite(fHigh) || fLow * fHigh > 0) {
        setStatus('toolsCalculatorStatus', 'No sign-changing root was found in [-100, 100].', true);
        return;
      }
      for (let index = 0; index < 100; index += 1) {
        const middle = (low + high) / 2;
        const value = Number(fn.evaluate({ x: middle }));
        if (Math.abs(value) < 1e-10) { low = high = middle; break; }
        if (fLow * value <= 0) { high = middle; fHigh = value; } else { low = middle; fLow = value; }
      }
      lastNumericResult = (low + high) / 2;
      document.getElementById('toolsCalculatorResult').textContent = math.format(lastNumericResult, { precision: 14 });
      setStatus('toolsCalculatorStatus', 'Numerical root found by bisection in [-100, 100].');
    });
    document.getElementById('toolsMatrix').addEventListener('click', () => {
      try {
        const matrix = math.evaluate(expression.value);
        document.getElementById('toolsCalculatorResult').textContent = math.format(math.inv(matrix), { precision: 14 });
      } catch (error) {
        setStatus('toolsCalculatorStatus', `Matrix error: ${error.message}`, true);
      }
    });
    document.getElementById('toolsStatistics').addEventListener('click', () => {
      const text = document.getElementById('toolsStatisticsData').value;
      const values = text.split(',').map(value => Number(value.trim())).filter(Number.isFinite);
      if (values.length < 1) {
        setStatus('toolsCalculatorStatus', 'Enter a comma-separated list of numbers.', true);
        return;
      }
      const mean = math.mean(values);
      const median = math.median(values);
      const variance = math.variance(values, 'uncorrected');
      const standardDeviation = math.std(values, 'uncorrected');
      const result = `Mean ${math.format(mean, { precision: 14 })}; median ${math.format(median, { precision: 14 })}; variance ${math.format(variance, { precision: 14 })}; standard deviation ${math.format(standardDeviation, { precision: 14 })}`;
      document.getElementById('toolsCalculatorResult').textContent = result;
      history.unshift({ expression: `statistics([${values.join(',')}])`, result, time: new Date().toISOString() });
      saveCalculatorHistory();
      renderCalculatorHistory(history);
      setStatus('toolsCalculatorStatus', 'Statistics calculated locally.');
    });
    document.getElementById('toolsGraph').addEventListener('click', () => {
      const fnText = document.getElementById('toolsGraphFunction').value.trim() || expression.value.trim();
      if (!fnText) {
        setStatus('toolsCalculatorStatus', 'Enter a function of x, for example sin(x).', true);
        return;
      }
      try {
        const canvas = document.getElementById('toolsGraphCanvas');
        const context = canvas.getContext('2d');
        const compiled = math.compile(fnText);
        const width = canvas.width;
        const height = canvas.height;
        context.clearRect(0, 0, width, height);
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.strokeStyle = '#dfe7f0';
        context.lineWidth = 1;
        for (let x = 0; x <= width; x += width / 10) {
          context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke();
        }
        for (let y = 0; y <= height; y += height / 8) {
          context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke();
        }
        context.strokeStyle = '#314159';
        context.beginPath(); context.moveTo(0, height / 2); context.lineTo(width, height / 2); context.stroke();
        context.beginPath(); context.moveTo(width / 2, 0); context.lineTo(width / 2, height); context.stroke();
        context.strokeStyle = '#1678eb';
        context.lineWidth = 3;
        context.beginPath();
        let started = false;
        for (let pixel = 0; pixel <= width; pixel += 1) {
          const x = (pixel - width / 2) / 40;
          const value = Number(compiled.evaluate({ x }));
          const y = height / 2 - value * 40;
          if (!Number.isFinite(y) || y < -height || y > height * 2) {
            started = false;
            continue;
          }
          if (!started) { context.moveTo(pixel, y); started = true; }
          else context.lineTo(pixel, y);
        }
        context.stroke();
        setStatus('toolsCalculatorStatus', `Plotted y = ${fnText} over x = [-9, 9].`);
      } catch (error) {
        setStatus('toolsCalculatorStatus', `Graph error: ${error.message}`, true);
      }
    });
  }

  function renderCalculatorHistory(history) {
    const container = document.getElementById('toolsCalculatorHistory');
    if (!container) return;
    container.replaceChildren(element('h4', '', 'Calculation history'));
    history.slice(0, 20).forEach(item => {
      const row = element('button', 'tools-list-row');
      row.type = 'button';
      row.innerHTML = `<strong>${escapeHtml(item.expression)}</strong><span>${escapeHtml(item.result)}</span>`;
      row.addEventListener('click', () => {
        document.getElementById('toolsExpression').value = item.expression;
        document.getElementById('toolsCalculatorResult').textContent = item.result;
      });
      container.append(row);
    });
  }

  function renderCurrency() {
    const panel = document.querySelector('[data-tools-panel="currency"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>Live Global Currency Converter</h3><p>Live open exchange rates with cached offline conversion.</p></div></div>
      <form id="toolsCurrencyForm" class="tools-form">
        <div class="tools-inline"><label>Amount<input id="toolsCurrencyAmount" type="number" min="0" max="1000000000000000" step="any" value="100000" required></label><label>From<select id="toolsCurrencyFrom">${currencyOptions('UGX')}</select></label><label>To<select id="toolsCurrencyTo">${currencyOptions('USD')}</select></label></div>
        <div class="tools-inline"><label>Fee %<input id="toolsCurrencyFee" type="number" min="0" max="100" step="0.01" value="0"></label><button type="submit">CONVERT</button></div>
        <output id="toolsCurrencyResult" class="tools-result">—</output>
        <p id="toolsCurrencyStatus" class="tools-status" role="status"></p>
      </form>
      <div id="toolsCurrencyHistory" class="tools-list"></div>
    `;
    document.getElementById('toolsCurrencyForm').addEventListener('submit', convertCurrency);
    renderCurrencyHistory();
  }

  function currencyOptions(selected) {
    const currencies = ['UGX', 'USD', 'EUR', 'GBP', 'KES', 'TZS', 'RWF', 'ZAR', 'NGN', 'GHS', 'JPY', 'CNY', 'INR', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'BRL', 'MXN', 'AED', 'SAR'];
    return currencies.map(code => `<option value="${code}"${code === selected ? ' selected' : ''}>${code}</option>`).join('');
  }

  async function convertCurrency(event) {
    event.preventDefault();
    const from = document.getElementById('toolsCurrencyFrom').value;
    const to = document.getElementById('toolsCurrencyTo').value;
    const amount = Number(document.getElementById('toolsCurrencyAmount').value);
    const fee = Number(document.getElementById('toolsCurrencyFee').value || 0);
    const key = `${from}:${to}`;
    let result = state.currencyHistory.find(item => item.key === key);
    try {
      const response = await fetch(`/api/tools/currency?from=${from}&to=${to}&amount=${amount}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Currency request failed.');
      result = { ...data, key, retrievedAt: data.retrievedAt };
      await request('currency', 'readwrite', store => store.put(result));
      state.currencyHistory = state.currencyHistory.filter(item => item.key !== key);
      state.currencyHistory.unshift(result);
      setStatus('toolsCurrencyStatus', `Live rate retrieved ${formatDate(new Date(result.retrievedAt), { dateStyle: 'medium', timeStyle: 'short' })} from ${result.source}.`);
    } catch (error) {
      if (!result) {
        setStatus('toolsCurrencyStatus', error.message, true);
        return;
      }
      const age = Date.now() - Date.parse(result.retrievedAt);
      setStatus('toolsCurrencyStatus', `Offline cached rate from ${formatDate(new Date(result.retrievedAt), { dateStyle: 'medium', timeStyle: 'short' })}; ${age > 24 * 60 * 60 * 1000 ? 'this rate is outdated.' : 'it may not be current.'}`, true);
    }
    const feeAmount = result.converted * fee / 100;
    const converted = result.converted - feeAmount;
    document.getElementById('toolsCurrencyResult').textContent =
      `${amount.toLocaleString()} ${from} = ${converted.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${to} · 1 ${from} = ${result.rate.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${to}${fee ? ` · fee ${feeAmount.toLocaleString(undefined, { maximumFractionDigits: 6 })} ${to}` : ''}`;
    renderCurrencyHistory();
  }

  function renderCurrencyHistory() {
    const container = document.getElementById('toolsCurrencyHistory');
    if (!container) return;
    container.replaceChildren(element('h4', '', 'Saved rates'));
    state.currencyHistory.slice(0, 10).forEach(item => {
      const row = element('div', 'tools-list-row');
      row.append(element('strong', '', `${item.from} → ${item.to}`), element('span', '', `1 ${item.from} = ${item.rate} ${item.to} · ${item.date || item.retrievedAt}`));
      container.append(row);
    });
  }

  function renderAnalysis() {
    const panel = document.querySelector('[data-tools-panel="analysis"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>Prediction & Data Analysis</h3><p>Transparent local projections for education, business, finance and sports. Predictions are estimates, not guarantees.</p></div></div>
      <form id="toolsAnalysisForm" class="tools-form">
        <label>Dataset name<input id="toolsAnalysisName" maxlength="100" value="My dataset"></label>
        <label>Historical values<textarea id="toolsAnalysisValues" placeholder="10, 12, 15, 18, 22" required></textarea></label>
        <div class="tools-inline"><label>Forecast periods<input id="toolsAnalysisPeriods" type="number" min="1" max="36" value="5"></label><label>Method<select id="toolsAnalysisMethod"><option value="linear">Linear regression</option><option value="moving">Moving average</option><option value="smoothing">Exponential smoothing</option><option value="growth">Percentage growth</option></select></label><label>Smoothing α<input id="toolsAnalysisAlpha" type="number" min="0.01" max="1" step="0.01" value="0.3"></label></div>
        <button type="submit">ANALYSE & FORECAST</button>
      </form>
      <div id="toolsAnalysisOutput" class="tools-analysis"></div>
      <canvas id="toolsAnalysisChart" width="900" height="280" aria-label="Historical values and forecast chart"></canvas>
    `;
    document.getElementById('toolsAnalysisForm').addEventListener('submit', runAnalysis);
    if (state.analysis) {
      document.getElementById('toolsAnalysisName').value = state.analysis.name;
      document.getElementById('toolsAnalysisValues').value = state.analysis.values.join(', ');
      document.getElementById('toolsAnalysisPeriods').value = state.analysis.periods;
      document.getElementById('toolsAnalysisMethod').value = state.analysis.method;
      renderAnalysisOutput(state.analysis);
    }
  }

  async function runAnalysis(event) {
    event.preventDefault();
    const values = document.getElementById('toolsAnalysisValues').value.split(/[,\s]+/)
      .map(Number).filter(Number.isFinite);
    if (values.length < 2) {
      setStatus('toolsAnalysisOutput', 'Enter at least two numeric values.', true);
      return;
    }
    const periods = Number(document.getElementById('toolsAnalysisPeriods').value);
    const method = document.getElementById('toolsAnalysisMethod').value;
    const alpha = Number(document.getElementById('toolsAnalysisAlpha').value);
    const average = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
    const meanX = (values.length - 1) / 2;
    const covariance = values.reduce((sum, value, index) => sum + (index - meanX) * (value - average), 0);
    const denominator = values.reduce((sum, _, index) => sum + (index - meanX) ** 2, 0);
    const slope = covariance / denominator;
    const intercept = average - slope * meanX;
    let forecast = [];
    if (method === 'linear') {
      forecast = Array.from({ length: periods }, (_, index) => intercept + slope * (values.length + index));
    } else if (method === 'moving') {
      const windowSize = Math.min(3, values.length);
      const last = values.slice(-windowSize);
      const next = last.reduce((sum, value) => sum + value, 0) / windowSize;
      forecast = Array.from({ length: periods }, (_, index) => {
        const projected = index ? forecast[index - 1] : next;
        return projected;
      });
    } else if (method === 'smoothing') {
      let level = values[0];
      values.slice(1).forEach(value => { level = alpha * value + (1 - alpha) * level; });
      forecast = Array(periods).fill(level);
    } else {
      const ratios = values.slice(1).map((value, index) => value / (values[index] || 1)).filter(Number.isFinite);
      const growth = ratios.length ? ratios.reduce((sum, value) => sum + value, 0) / ratios.length : 1;
      let last = values.at(-1);
      forecast = Array.from({ length: periods }, () => {
        last *= growth;
        return last;
      });
    }
    const analysis = {
      id: 'latest',
      name: document.getElementById('toolsAnalysisName').value.trim() || 'My dataset',
      values,
      periods,
      method,
      alpha,
      average,
      variance,
      standardDeviation: Math.sqrt(variance),
      slope,
      forecast,
      updatedAt: new Date().toISOString()
    };
    state.analysis = analysis;
    try {
      await request('analyses', 'readwrite', store => store.put(analysis));
      renderAnalysisOutput(analysis);
      drawAnalysisChart(analysis);
    } catch (error) {
      setStatus('toolsAnalysisOutput', `Analysis completed but could not be saved: ${error.message}`, true);
      console.error('Analysis storage failed:', error);
    }
  }

  function renderAnalysisOutput(analysis) {
    const output = document.getElementById('toolsAnalysisOutput');
    if (!output) return;
    output.innerHTML =
      `<article><strong>Average</strong><span>${analysis.average.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></article>` +
      `<article><strong>Standard deviation</strong><span>${analysis.standardDeviation.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></article>` +
      `<article><strong>Trend slope</strong><span>${analysis.slope.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span></article>` +
      `<article><strong>Forecast</strong><span>${analysis.forecast.map(value => value.toLocaleString(undefined, { maximumFractionDigits: 4 })).join(', ')}</span></article>` +
      `<p>Method: ${escapeHtml(analysis.method)}. Assumption: future observations continue the observed pattern. This estimate contains uncertainty and is not a guaranteed outcome.</p>`;
    drawAnalysisChart(analysis);
  }

  function drawAnalysisChart(analysis) {
    const canvas = document.getElementById('toolsAnalysisChart');
    if (!canvas) return;
    const context = canvas.getContext('2d');
    const width = canvas.width, height = canvas.height;
    context.clearRect(0, 0, width, height);
    const all = [...analysis.values, ...analysis.forecast];
    const min = Math.min(...all), max = Math.max(...all);
    const range = max - min || 1;
    const x = index => 45 + index * (width - 70) / Math.max(1, all.length - 1);
    const y = value => height - 35 - (value - min) * (height - 70) / range;
    context.strokeStyle = '#9bb0c7';
    context.beginPath();
    context.moveTo(45, height - 35);
    context.lineTo(width - 25, height - 35);
    context.stroke();
    context.strokeStyle = '#1678eb';
    context.lineWidth = 3;
    context.beginPath();
    all.forEach((value, index) => {
      if (index === 0) context.moveTo(x(index), y(value));
      else context.lineTo(x(index), y(value));
    });
    context.stroke();
    context.strokeStyle = '#ef8b38';
    context.setLineDash([8, 6]);
    context.beginPath();
    context.moveTo(x(analysis.values.length - 1), y(analysis.values.at(-1)));
    analysis.forecast.forEach((value, index) => context.lineTo(x(analysis.values.length + index), y(value)));
    context.stroke();
    context.setLineDash([]);
  }

  function renderYoutube() {
    const panel = document.querySelector('[data-tools-panel="youtube"]');
    panel.innerHTML = `
      <div class="tools-heading"><div><h3>SEBEI 360 YouTube Library</h3><p>Official channel videos, embedded with YouTube's privacy-enhanced player.</p></div><button type="button" id="toolsYoutubeRefresh">REFRESH</button></div>
      <div class="tools-inline"><input id="toolsYoutubeSearch" type="search" placeholder="Search channel videos…" aria-label="Search videos"><select id="toolsYoutubeSort"><option value="latest">Latest</option><option value="title">Title</option></select></div>
      <p id="toolsYoutubeStatus" class="tools-status" role="status"></p>
      <div id="toolsYoutubePlayer" class="tools-youtube-player"></div>
      <div id="toolsYoutubeList" class="tools-video-list"></div>
    `;
    document.getElementById('toolsYoutubeRefresh').addEventListener('click', () => loadYoutube(true));
    document.getElementById('toolsYoutubeSearch').addEventListener('input', event => {
      state.youtubeQuery = event.target.value;
      renderYoutubeList();
    });
    document.getElementById('toolsYoutubeSort').addEventListener('change', renderYoutubeList);
  }

  async function loadYoutube(force = false) {
    if (state.youtubeVideos.length && !force) {
      renderYoutubeList();
      return;
    }
    setStatus('toolsYoutubeStatus', 'Loading official channel videos…');
    try {
      const response = await fetch(`/api/youtube/videos${force ? '?refresh=1' : ''}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'YouTube request failed.');
      state.youtubeVideos = data.videos || [];
      state.youtubeSelected = state.youtubeSelected || state.youtubeVideos[0]?.id;
      renderYoutubePlayer();
      renderYoutubeList();
      setStatus('toolsYoutubeStatus', `${state.youtubeVideos.length} videos loaded from ${data.source || 'YouTube'}${data.apiConfigured ? '' : '. Add YOUTUBE_API_KEY for Data API v3 metadata.'}`);
    } catch (error) {
      setStatus('toolsYoutubeStatus', error.message, true);
      console.error('YouTube library failed:', error);
    }
  }

  function renderYoutubeList() {
    const list = document.getElementById('toolsYoutubeList');
    if (!list) return;
    const query = state.youtubeQuery.toLowerCase();
    let videos = state.youtubeVideos.filter(video =>
      `${video.title} ${video.description || ''}`.toLowerCase().includes(query));
    if (document.getElementById('toolsYoutubeSort')?.value === 'title') {
      videos = [...videos].sort((a, b) => a.title.localeCompare(b.title));
    } else {
      videos = [...videos].sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0));
    }
    list.replaceChildren();
    videos.forEach(video => {
      const card = element('button', 'tools-video-card');
      card.type = 'button';
      card.innerHTML = `<img src="${escapeHtml(video.thumbnailUrl)}" alt=""><strong>${escapeHtml(video.title)}</strong><span>${escapeHtml(video.published ? formatDate(new Date(video.published), { dateStyle: 'medium' }) : 'Publication date unavailable')}</span>`;
      card.addEventListener('click', () => {
        state.youtubeSelected = video.id;
        renderYoutubePlayer();
      });
      list.append(card);
    });
    if (!videos.length) list.append(element('p', 'tools-empty', 'No channel videos match this search.'));
  }

  function renderYoutubePlayer() {
    const player = document.getElementById('toolsYoutubePlayer');
    if (!player) return;
    const video = state.youtubeVideos.find(item => item.id === state.youtubeSelected);
    if (!video) {
      player.replaceChildren(element('p', 'tools-empty', 'The official channel library is loading or unavailable.'));
      return;
    }
    player.innerHTML =
      `<iframe title="${escapeHtml(video.title)}" src="${escapeHtml(video.embedUrl)}?rel=0&modestbranding=1" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>` +
      `<div><strong>${escapeHtml(video.title)}</strong><p>${escapeHtml(video.description || 'Published by the official SEBEI 360 MEDIA channel.')}</p><a href="${escapeHtml(video.watchUrl)}" target="_blank" rel="noopener noreferrer">Open on YouTube</a></div>`;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    })[character]);
  }

  async function open() {
    await loadAllData();
    renderShell();
    selectTab(state.tab);
  }

  async function openTab(tab) {
    await loadAllData();
    renderShell();
    selectTab(tab);
  }

  window.sebeiTools = { open, openTab };
})();

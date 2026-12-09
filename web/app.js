(() => {
  'use strict';

  const STORAGE_PROFILES_KEY = 'aether_web_profiles_v1';
  const STORAGE_ACTIVE_ID_KEY = 'aether_web_active_profile_v1';
  const STORAGE_FAVORITES_KEY = 'aether_web_favorites_v1';
  const STORAGE_PROXY_KEY = 'aether_web_proxy_url_v1';
  const SYNC_PREFIX = 'AETHER1-';
  const PAGE_SIZE = 72;

  const state = {
    profiles: [],
    activeProfileId: null,
    favorites: new Set(),
    proxyUrl: '',
    tab: 'live', // 'live' | 'movies' | 'series' | 'favorites'
    category: 'Tutti',
    search: '',
    pageLimit: PAGE_SIZE,
    catalog: {
      live: [],
      movies: [],
      series: [],
    },
    player: {
      hls: null,
      mpegts: null,
      currentItem: null,
      currentList: [],
      currentIndex: -1,
      engineOrder: [],
      engineIndex: 0,
    },
  };

  // ── DOM References ──────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);

  const el = {
    brandHomeBtn: $('brandHomeBtn'),
    navTabs: Array.from(document.querySelectorAll('.nav-tab')),
    countLive: $('countLive'),
    countMovies: $('countMovies'),
    countSeries: $('countSeries'),
    countFav: $('countFav'),
    searchInput: $('searchInput'),
    profileSelect: $('profileSelect'),
    openSourceModalBtn: $('openSourceModalBtn'),
    openSettingsModalBtn: $('openSettingsModalBtn'),

    statusBanner: $('statusBanner'),
    statusBannerText: $('statusBannerText'),
    statusBannerClose: $('statusBannerClose'),

    onboardingView: $('onboardingView'),
    heroSyncAndroidBtn: $('heroSyncAndroidBtn'),
    heroAddXtreamBtn: $('heroAddXtreamBtn'),
    heroAddM3uBtn: $('heroAddM3uBtn'),

    catalogView: $('catalogView'),
    categoryStrip: $('categoryStrip'),
    catalogSummary: $('catalogSummary'),
    refreshCatalogBtn: $('refreshCatalogBtn'),
    copySyncLinkBtn: $('copySyncLinkBtn'),
    catalogLoader: $('catalogLoader'),
    catalogLoaderText: $('catalogLoaderText'),
    catalogContent: $('catalogContent'),
    loadMoreWrap: $('loadMoreWrap'),
    loadMoreBtn: $('loadMoreBtn'),

    sourceModal: $('sourceModal'),
    closeSourceModalBtn: $('closeSourceModalBtn'),
    sourceTabs: Array.from(document.querySelectorAll('[data-source-tab]')),
    androidSyncForm: $('androidSyncForm'),
    syncCodeInput: $('syncCodeInput'),
    xtreamForm: $('xtreamForm'),
    xtName: $('xtName'),
    xtServer: $('xtServer'),
    xtUser: $('xtUser'),
    xtPass: $('xtPass'),
    m3uForm: $('m3uForm'),
    m3uName: $('m3uName'),
    m3uUrl: $('m3uUrl'),
    m3uFile: $('m3uFile'),
    savedProfilesSection: $('savedProfilesSection'),
    savedProfilesContainer: $('savedProfilesContainer'),

    settingsModal: $('settingsModal'),
    closeSettingsModalBtn: $('closeSettingsModalBtn'),
    webSettingsForm: $('webSettingsForm'),
    proxyUrlInput: $('proxyUrlInput'),
    clearProxyBtn: $('clearProxyBtn'),

    episodesModal: $('episodesModal'),
    closeEpisodesModalBtn: $('closeEpisodesModalBtn'),
    episodesModalTitle: $('episodesModalTitle'),
    episodesModalMeta: $('episodesModalMeta'),
    seasonPills: $('seasonPills'),
    episodesList: $('episodesList'),

    playerModal: $('playerModal'),
    closePlayerModalBtn: $('closePlayerModalBtn'),
    playerTitle: $('playerTitle'),
    playerSubtitle: $('playerSubtitle'),
    video: $('aetherVideo'),
    playerStatus: $('playerStatus'),
    playerPrevBtn: $('playerPrevBtn'),
    playerNextBtn: $('playerNextBtn'),
    playerRetryEngineBtn: $('playerRetryEngineBtn'),
    playerPipBtn: $('playerPipBtn'),
    playerFullscreenBtn: $('playerFullscreenBtn'),
  };

  // ── Base64URL Android Sync Codec (1:1 with AetherWebSyncCodec.kt) ───────────
  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeBase64Url(b64) {
    const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const bin = atob(normalized + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function decodeAndroidSyncCode(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return null;
    let token = trimmed;
    const hashIdx = trimmed.toLowerCase().indexOf('#sync=');
    const paramIdx = trimmed.toLowerCase().indexOf('sync=');
    if (hashIdx >= 0) {
      token = trimmed.slice(hashIdx + 6).split('&')[0].trim();
    } else if (paramIdx >= 0 && !trimmed.startsWith(SYNC_PREFIX)) {
      token = trimmed.slice(paramIdx + 5).split('&')[0].trim();
    }
    if (!token.startsWith(SYNC_PREFIX)) return null;
    try {
      const json = JSON.parse(decodeBase64Url(token.slice(SYNC_PREFIX.length)));
      const type = String(json.t || '').toUpperCase();
      if (type !== 'XTREAM' && type !== 'M3U_URL') return null;
      return {
        name: String(json.n || 'Aether').trim() || 'Aether',
        type,
        serverUrl: String(json.s || '').trim(),
        username: String(json.u || '').trim(),
        password: String(json.p || ''),
        m3uUrl: String(json.m || '').trim(),
        epgUrl: String(json.e || '').trim(),
        userAgent: String(json.ua || '').trim(),
      };
    } catch {
      return null;
    }
  }

  function encodeProfileToSyncCode(profile) {
    if (!profile || (profile.type !== 'XTREAM' && profile.type !== 'M3U_URL')) return null;
    const payload = { v: 1, n: profile.name || 'Aether', t: profile.type };
    if (profile.type === 'XTREAM') {
      payload.s = profile.serverUrl;
      payload.u = profile.username;
      payload.p = profile.password;
    } else {
      payload.m = profile.m3uUrl;
    }
    if (profile.epgUrl) payload.e = profile.epgUrl;
    if (profile.userAgent) payload.ua = profile.userAgent;
    return SYNC_PREFIX + encodeBase64Url(JSON.stringify(payload));
  }

  // ── Storage Helpers ─────────────────────────────────────────────────────────
  function loadStorage() {
    try {
      const rawProfiles = localStorage.getItem(STORAGE_PROFILES_KEY);
      if (rawProfiles) {
        const parsed = JSON.parse(rawProfiles);
        if (Array.isArray(parsed)) state.profiles = parsed;
      }
      state.activeProfileId = localStorage.getItem(STORAGE_ACTIVE_ID_KEY) || null;
      const rawFav = localStorage.getItem(STORAGE_FAVORITES_KEY);
      if (rawFav) {
        const arr = JSON.parse(rawFav);
        if (Array.isArray(arr)) state.favorites = new Set(arr);
      }
      state.proxyUrl = (localStorage.getItem(STORAGE_PROXY_KEY) || '').trim();
    } catch {
      // Ignore corrupted localStorage gracefully
    }
  }

  function saveStorage() {
    try {
      localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(state.profiles));
      if (state.activeProfileId) {
        localStorage.setItem(STORAGE_ACTIVE_ID_KEY, state.activeProfileId);
      } else {
        localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
      }
      localStorage.setItem(STORAGE_FAVORITES_KEY, JSON.stringify(Array.from(state.favorites)));
      localStorage.setItem(STORAGE_PROXY_KEY, state.proxyUrl);
    } catch {
      // Ignore storage quota errors
    }
  }

  function getActiveProfile() {
    return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0] || null;
  }

  function upsertProfile(profileData) {
    const existing = state.profiles.find((p) => {
      if (p.type !== profileData.type) return false;
      if (p.type === 'XTREAM') {
        return normalizeServer(p.serverUrl) === normalizeServer(profileData.serverUrl) && p.username === profileData.username;
      }
      if (p.type === 'M3U_URL') return p.m3uUrl === profileData.m3uUrl;
      return false;
    });
    if (existing) {
      Object.assign(existing, profileData);
      state.activeProfileId = existing.id;
      saveStorage();
      return existing;
    }
    const created = {
      id: 'prof_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      ...profileData,
    };
    state.profiles.push(created);
    state.activeProfileId = created.id;
    saveStorage();
    return created;
  }

  function deleteProfile(id) {
    state.profiles = state.profiles.filter((p) => p.id !== id);
    if (state.activeProfileId === id) {
      state.activeProfileId = state.profiles[0] ? state.profiles[0].id : null;
    }
    saveStorage();
    renderProfileSelect();
    renderSavedProfiles();
    if (state.activeProfileId) {
      loadActiveProfileCatalog();
    } else {
      state.catalog = { live: [], movies: [], series: [] };
      updateTabCounts();
      showOnboarding(true);
    }
  }

  // ── Network / Proxy Helpers ─────────────────────────────────────────────────
  function normalizeServer(url) {
    let s = String(url || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s.replace(/\/+$/, '');
  }

  function proxifyUrl(url) {
    const clean = String(url || '').trim();
    if (!clean) return '';
    if (!state.proxyUrl) return clean;
    if (state.proxyUrl.includes('{url}')) {
      return state.proxyUrl.replace('{url}', encodeURIComponent(clean));
    }
    const sep = state.proxyUrl.endsWith('=') || state.proxyUrl.endsWith('?') ? '' : (state.proxyUrl.includes('?') ? '&url=' : '?url=');
    return state.proxyUrl + sep + encodeURIComponent(clean);
  }

  async function fetchText(url) {
    const target = proxifyUrl(url);
    const resp = await fetch(target);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.text();
  }

  async function fetchJson(url) {
    const text = await fetchText(url);
    return JSON.parse(text);
  }

  // ── Universal M3U / M3U8 Parser (matches Android v2.2.16) ───────────────────
  function parsePipeUrl(rawLine) {
    const trimmed = String(rawLine || '').trim();
    const pipeIdx = trimmed.indexOf('|');
    const cleanUrl = pipeIdx >= 0 ? trimmed.slice(0, pipeIdx).trim() : trimmed;
    let userAgent = '';
    let referer = '';
    if (pipeIdx >= 0) {
      const seg = trimmed.slice(pipeIdx + 1);
      seg.split(/[&;]/).forEach((pair) => {
        const eq = pair.indexOf('=');
        if (eq <= 0) return;
        const k = pair.slice(0, eq).trim().toLowerCase();
        let v = pair.slice(eq + 1).trim();
        try { v = decodeURIComponent(v); } catch {}
        if (k === 'user-agent' || k === 'useragent' || k === 'ua') userAgent = v;
        if (k === 'referer' || k === 'referrer') referer = v;
      });
    }
    return { cleanUrl, userAgent, referer };
  }

  function parseM3uAttributes(line) {
    const attrs = {};
    const unquoted = /([a-zA-Z0-9_-]+)=([^\s,"']+)/g;
    let m;
    while ((m = unquoted.exec(line)) !== null) {
      attrs[m[1].toLowerCase()] = m[2].trim();
    }
    const quoted = /([a-zA-Z0-9_-]+)=["']([^"']*)["']/g;
    while ((m = quoted.exec(line)) !== null) {
      attrs[m[1].toLowerCase()] = m[2].trim();
    }
    return attrs;
  }

  function parseM3uPlaylist(text) {
    const vodExts = ['.mp4', '.mkv', '.avi', '.mov', '.m4v', '.wmv', '.flv', '.webm'];
    const live = [];
    const movies = [];
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);

    let pending = null;
    let counter = 0;

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;

      if (trimmed.startsWith('#EXTINF')) {
        const attrs = parseM3uAttributes(trimmed);
        const commaIdx = trimmed.lastIndexOf(',');
        const name = (commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : '') || attrs['tvg-name'] || '';
        pending = {
          name,
          logo: attrs['tvg-logo'] || attrs['logo'] || '',
          group: attrs['group-title'] || attrs['tvg-group'] || 'Generale',
          epgId: attrs['tvg-id'] || '',
          userAgent: attrs['user-agent'] || '',
          referer: attrs['referer'] || attrs['http-referrer'] || '',
        };
      } else if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
        const attrs = parseM3uAttributes(trimmed);
        const label = attrs['name'] || attrs['resolution'] || (attrs['bandwidth'] ? `${Math.round(Number(attrs['bandwidth']) / 1000)} kbps` : 'Stream HLS');
        pending = {
          name: label,
          logo: '',
          group: 'HLS Live',
          epgId: '',
          userAgent: '',
          referer: '',
        };
      } else if (trimmed.startsWith('#EXTGRP:')) {
        if (!pending) pending = { name: '', logo: '', group: 'Generale', epgId: '', userAgent: '', referer: '' };
        const grp = trimmed.slice(8).trim();
        if (grp) pending.group = grp;
      } else if (trimmed.startsWith('#EXTVLCOPT:')) {
        if (!pending) pending = { name: '', logo: '', group: 'Generale', epgId: '', userAgent: '', referer: '' };
        const opt = trimmed.slice(11).trim();
        const lower = opt.toLowerCase();
        if (lower.startsWith('http-user-agent=')) pending.userAgent = opt.slice(16).trim();
        if (lower.startsWith('http-referrer=')) pending.referer = opt.slice(14).trim();
        if (lower.startsWith('http-referer=')) pending.referer = opt.slice(13).trim();
      } else if (trimmed.startsWith('#KODIPROP:')) {
        if (!pending) pending = { name: '', logo: '', group: 'Generale', epgId: '', userAgent: '', referer: '' };
        const prop = trimmed.slice(10).trim();
        if (prop.toLowerCase().startsWith('inputstream.adaptive.stream_headers=')) {
          const parsed = parsePipeUrl('http://x|' + prop.slice(prop.indexOf('=') + 1));
          if (parsed.userAgent) pending.userAgent = parsed.userAgent;
          if (parsed.referer) pending.referer = parsed.referer;
        }
      } else if (!trimmed.startsWith('#')) {
        if (pending || trimmed.includes('://')) {
          counter++;
          const parsed = parsePipeUrl(trimmed);
          const cleanUrl = parsed.cleanUrl;
          if (cleanUrl) {
            const name = (pending && pending.name) || `Stream ${counter}`;
            const group = (pending && pending.group) || 'Generale';
            const lowerFull = cleanUrl.toLowerCase();
            const lowerPath = lowerFull.split('?')[0].split('#')[0];
            const isExplicitLive =
              lowerPath.endsWith('.m3u8') ||
              lowerPath.endsWith('.m3u') ||
              lowerPath.endsWith('.ts') ||
              lowerFull.includes('output=m3u8') ||
              lowerFull.includes('output=hls') ||
              lowerFull.includes('output=ts') ||
              lowerFull.includes('output=mpegts') ||
              lowerFull.includes('type=m3u8');
            const isVod =
              vodExts.some((ext) => lowerPath.endsWith(ext)) ||
              /vod|movie|film/i.test(group);

            const item = {
              id: `m3u_${counter}_${cleanUrl}`,
              kind: isVod && !isExplicitLive ? 'movies' : 'live',
              title: name,
              category: group,
              logo: (pending && pending.logo) || '',
              streamUrl: cleanUrl,
              userAgent: parsed.userAgent || (pending && pending.userAgent) || '',
              referer: parsed.referer || (pending && pending.referer) || '',
              rating: '',
              year: '',
            };
            if (item.kind === 'movies') movies.push(item);
            else live.push(item);
          }
        }
        pending = null;
      }
    }
    return { live, movies, series: [] };
  }

  // ── Xtream Codes API Loader ─────────────────────────────────────────────────
  async function loadXtreamCatalog(profile) {
    const base = normalizeServer(profile.serverUrl);
    const u = encodeURIComponent(profile.username);
    const p = encodeURIComponent(profile.password);
    const api = (action) => `${base}/player_api.php?username=${u}&password=${p}&action=${action}`;

    setLoader(true, 'Connessione al server Xtream...');

    const [liveCats, liveStreams, vodCats, vodStreams, seriesCats, seriesStreams] = await Promise.all([
      fetchJson(api('get_live_categories')).catch(() => []),
      fetchJson(api('get_live_streams')).catch(() => []),
      fetchJson(api('get_vod_categories')).catch(() => []),
      fetchJson(api('get_vod_streams')).catch(() => []),
      fetchJson(api('get_series_categories')).catch(() => []),
      fetchJson(api('get_series')).catch(() => []),
    ]);

    const catMap = (arr, fallback) => {
      const m = new Map();
      if (Array.isArray(arr)) {
        arr.forEach((c) => {
          if (c && c.category_id != null) m.set(String(c.category_id), String(c.category_name || fallback));
        });
      }
      return m;
    };

    const liveCatMap = catMap(liveCats, 'Live TV');
    const vodCatMap = catMap(vodCats, 'Film');
    const seriesCatMap = catMap(seriesCats, 'Serie TV');

    const live = Array.isArray(liveStreams)
      ? liveStreams.map((ch) => {
          const sid = String(ch.stream_id || '');
          return {
            id: `xt_live_${sid}`,
            kind: 'live',
            streamId: sid,
            title: String(ch.name || 'Canale'),
            category: liveCatMap.get(String(ch.category_id || '')) || 'Live TV',
            logo: String(ch.stream_icon || ''),
            // HLS (.m3u8) plays best in browsers with automatic MPEG-TS (.ts) fallback
            streamUrl: `${base}/live/${u}/${p}/${sid}.m3u8`,
            fallbackTsUrl: `${base}/live/${u}/${p}/${sid}.ts`,
          };
        })
      : [];

    const movies = Array.isArray(vodStreams)
      ? vodStreams.map((m) => {
          const sid = String(m.stream_id || '');
          const ext = String(m.container_extension || 'mp4').replace(/^\./, '') || 'mp4';
          return {
            id: `xt_vod_${sid}`,
            kind: 'movies',
            streamId: sid,
            title: String(m.name || 'Film'),
            category: vodCatMap.get(String(m.category_id || '')) || 'Film',
            logo: String(m.stream_icon || ''),
            rating: m.rating ? String(m.rating).slice(0, 4) : '',
            year: '',
            streamUrl: `${base}/movie/${u}/${p}/${sid}.${ext}`,
          };
        })
      : [];

    const series = Array.isArray(seriesStreams)
      ? seriesStreams.map((s) => {
          const sid = String(s.series_id || '');
          return {
            id: `xt_series_${sid}`,
            kind: 'series',
            seriesId: sid,
            title: String(s.name || 'Serie TV'),
            category: seriesCatMap.get(String(s.category_id || '')) || 'Serie TV',
            logo: String(s.cover || ''),
            rating: s.rating ? String(s.rating).slice(0, 4) : '',
            year: String(s.releaseDate || '').slice(0, 4),
            plot: String(s.plot || ''),
          };
        })
      : [];

    return { live, movies, series };
  }

  async function loadActiveProfileCatalog() {
    const profile = getActiveProfile();
    if (!profile) {
      showOnboarding(true);
      return;
    }

    showOnboarding(false);
    hideBanner();
    setLoader(true, `Caricamento "${profile.name}"...`);
    el.catalogContent.innerHTML = '';
    el.loadMoreWrap.classList.add('hidden');

    try {
      let data;
      if (profile.type === 'XTREAM') {
        data = await loadXtreamCatalog(profile);
      } else if (profile.type === 'M3U_URL') {
        setLoader(true, 'Scaricamento playlist M3U / M3U8...');
        const text = await fetchText(profile.m3uUrl);
        data = parseM3uPlaylist(text);
      } else if (profile.type === 'M3U_INLINE' && profile.rawM3u) {
        data = parseM3uPlaylist(profile.rawM3u);
      } else {
        throw new Error('Tipo playlist non supportato.');
      }

      state.catalog = data;
      state.category = 'Tutti';
      state.pageLimit = PAGE_SIZE;

      // Smart tab default if active tab has 0 items
      if (state.tab === 'live' && data.live.length === 0 && data.movies.length > 0) {
        setActiveTab('movies', false);
      }
      updateTabCounts();
      renderCatalog();
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      showBanner(
        `Impossibile caricare "${profile.name}" (${msg}). Se il server IPTV blocca i browser (CORS o HTTP su HTTPS), configura un Proxy personale nelle Impostazioni (⚙).`,
        true
      );
      state.catalog = { live: [], movies: [], series: [] };
      updateTabCounts();
      renderCatalog();
    } finally {
      setLoader(false);
    }
  }

  // ── UI Rendering ────────────────────────────────────────────────────────────
  function showOnboarding(visible) {
    el.onboardingView.classList.toggle('hidden', !visible);
    el.catalogView.classList.toggle('hidden', visible);
  }

  function showBanner(msg, isError = false) {
    el.statusBannerText.textContent = msg;
    el.statusBanner.classList.toggle('error', isError);
    el.statusBanner.classList.remove('hidden');
  }

  function hideBanner() {
    el.statusBanner.classList.add('hidden');
  }

  function setLoader(visible, text = 'Caricamento...') {
    el.catalogLoader.classList.toggle('hidden', !visible);
    el.catalogLoaderText.textContent = text;
  }

  function updateTabCounts() {
    el.countLive.textContent = String(state.catalog.live.length);
    el.countMovies.textContent = String(state.catalog.movies.length);
    el.countSeries.textContent = String(state.catalog.series.length);
    el.countFav.textContent = String(getFavoriteItems().length);
  }

  function getFavoriteItems() {
    const all = [...state.catalog.live, ...state.catalog.movies, ...state.catalog.series];
    return all.filter((item) => state.favorites.has(item.id));
  }

  function getCurrentSourceList() {
    if (state.tab === 'live') return state.catalog.live;
    if (state.tab === 'movies') return state.catalog.movies;
    if (state.tab === 'series') return state.catalog.series;
    return getFavoriteItems();
  }

  function getFilteredItems() {
    const base = getCurrentSourceList();
    const q = state.search.trim().toLowerCase();
    return base.filter((item) => {
      if (state.category !== 'Tutti' && item.category !== state.category) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderProfileSelect() {
    el.profileSelect.innerHTML = '';
    if (state.profiles.length === 0) {
      el.profileSelect.classList.add('hidden');
      return;
    }
    el.profileSelect.classList.remove('hidden');
    state.profiles.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} (${p.type === 'XTREAM' ? 'Xtream' : 'M3U'})`;
      if (p.id === state.activeProfileId) opt.selected = true;
      el.profileSelect.appendChild(opt);
    });
  }

  function renderSavedProfiles() {
    if (state.profiles.length === 0) {
      el.savedProfilesSection.classList.add('hidden');
      return;
    }
    el.savedProfilesSection.classList.remove('hidden');
    el.savedProfilesContainer.innerHTML = '';
    state.profiles.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'saved-profile-row';

      const meta = document.createElement('div');
      meta.className = 'saved-profile-meta';
      const name = document.createElement('div');
      name.className = 'saved-profile-name';
      name.textContent = p.name;
      const sub = document.createElement('div');
      sub.className = 'saved-profile-sub';
      sub.textContent = p.type === 'XTREAM' ? `Xtream · ${p.serverUrl}` : (p.type === 'M3U_URL' ? `M3U URL · ${p.m3uUrl}` : 'File M3U locale');
      meta.append(name, sub);

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '6px';

      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = p.id === state.activeProfileId ? 'btn btn-primary' : 'btn';
      useBtn.style.padding = '6px 11px';
      useBtn.style.fontSize = '12px';
      useBtn.textContent = p.id === state.activeProfileId ? 'Attiva' : 'Usa';
      useBtn.onclick = () => {
        state.activeProfileId = p.id;
        saveStorage();
        renderProfileSelect();
        renderSavedProfiles();
        closeModal(el.sourceModal);
        loadActiveProfileCatalog();
      };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger';
      delBtn.style.padding = '6px 10px';
      delBtn.style.fontSize = '12px';
      delBtn.textContent = 'Elimina';
      delBtn.onclick = () => deleteProfile(p.id);

      actions.append(useBtn, delBtn);
      row.append(meta, actions);
      el.savedProfilesContainer.appendChild(row);
    });
  }

  function renderCategories() {
    const base = getCurrentSourceList();
    const counts = new Map();
    base.forEach((it) => {
      const c = it.category || 'Generale';
      counts.set(c, (counts.get(c) || 0) + 1);
    });

    el.categoryStrip.innerHTML = '';
    const allChip = createCategoryChip('Tutti', base.length);
    el.categoryStrip.appendChild(allChip);

    Array.from(counts.entries()).forEach(([catName, count]) => {
      el.categoryStrip.appendChild(createCategoryChip(catName, count));
    });
  }

  function createCategoryChip(name, count) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cat-chip' + (state.category === name ? ' active' : '');
    btn.textContent = `${name} (${count})`;
    btn.onclick = () => {
      state.category = name;
      state.pageLimit = PAGE_SIZE;
      renderCatalog();
    };
    return btn;
  }

  function renderCatalog() {
    renderCategories();
    const filtered = getFilteredItems();
    const visible = filtered.slice(0, state.pageLimit);
    const activeProfile = getActiveProfile();

    el.catalogSummary.textContent = activeProfile
      ? `${activeProfile.name} · ${filtered.length} elementi`
      : `${filtered.length} elementi`;

    el.copySyncLinkBtn.classList.toggle('hidden', !encodeProfileToSyncCode(activeProfile));
    el.catalogContent.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'loader-center';
      empty.textContent = state.search
        ? `Nessun risultato per "${state.search}".`
        : 'Nessun contenuto disponibile in questa sezione.';
      el.catalogContent.appendChild(empty);
      el.loadMoreWrap.classList.add('hidden');
      return;
    }

    const isLiveLayout = state.tab === 'live' || (state.tab === 'favorites' && visible.every((i) => i.kind === 'live'));
    const grid = document.createElement('div');
    grid.className = isLiveLayout ? 'live-grid' : 'poster-grid';

    visible.forEach((item, idx) => {
      grid.appendChild(isLiveLayout ? buildChannelCard(item, filtered, idx) : buildPosterCard(item, filtered, idx));
    });

    el.catalogContent.appendChild(grid);
    el.loadMoreWrap.classList.toggle('hidden', filtered.length <= state.pageLimit);
  }

  function buildChannelCard(item, list, index) {
    const card = document.createElement('div');
    card.className = 'channel-card';
    card.onclick = () => openPlayer(item, list, index);

    const logoBox = document.createElement('div');
    logoBox.className = 'channel-logo-box';
    if (item.logo) {
      const img = document.createElement('img');
      img.src = item.logo;
      img.alt = item.title;
      img.loading = 'lazy';
      img.onerror = () => {
        logoBox.innerHTML = '';
        logoBox.classList.add('fallback');
        logoBox.textContent = initials(item.title);
      };
      logoBox.appendChild(img);
    } else {
      logoBox.classList.add('fallback');
      logoBox.textContent = initials(item.title);
    }

    const info = document.createElement('div');
    info.className = 'channel-info';
    const titleRow = document.createElement('div');
    titleRow.className = 'channel-title-row';
    const dot = document.createElement('span');
    dot.className = 'live-dot';
    const name = document.createElement('div');
    name.className = 'channel-name';
    name.textContent = item.title;
    titleRow.append(dot, name);

    const cat = document.createElement('div');
    cat.className = 'channel-cat';
    cat.textContent = item.category;
    info.append(titleRow, cat);

    const favBtn = buildFavButton(item.id);
    card.append(logoBox, info, favBtn);
    return card;
  }

  function buildPosterCard(item, list, index) {
    const card = document.createElement('div');
    card.className = 'poster-card';
    card.onclick = () => {
      if (item.kind === 'series') openSeriesEpisodes(item);
      else openPlayer(item, list, index);
    };

    const media = document.createElement('div');
    media.className = 'poster-media';
    if (item.logo) {
      const img = document.createElement('img');
      img.src = item.logo;
      img.alt = item.title;
      img.loading = 'lazy';
      img.onerror = () => {
        media.innerHTML = '';
        const fb = document.createElement('div');
        fb.className = 'poster-fallback';
        fb.textContent = item.title;
        media.appendChild(fb);
      };
      media.appendChild(img);
    } else {
      const fb = document.createElement('div');
      fb.className = 'poster-fallback';
      fb.textContent = item.title;
      media.appendChild(fb);
    }

    if (item.rating) {
      const rating = document.createElement('span');
      rating.className = 'poster-rating';
      rating.textContent = `★ ${item.rating}`;
      media.appendChild(rating);
    }

    const favBtn = buildFavButton(item.id);
    favBtn.classList.add('poster-fav');
    media.appendChild(favBtn);

    const body = document.createElement('div');
    body.className = 'poster-body';
    const title = document.createElement('div');
    title.className = 'poster-title';
    title.textContent = item.title;
    const sub = document.createElement('div');
    sub.className = 'poster-sub';
    sub.textContent = [item.category, item.year].filter(Boolean).join(' · ');
    body.append(title, sub);

    card.append(media, body);
    return card;
  }

  function buildFavButton(itemId) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const active = state.favorites.has(itemId);
    btn.className = 'fav-btn' + (active ? ' active' : '');
    btn.title = active ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti';
    btn.textContent = active ? '★' : '☆';
    btn.onclick = (ev) => {
      ev.stopPropagation();
      if (state.favorites.has(itemId)) state.favorites.delete(itemId);
      else state.favorites.add(itemId);
      saveStorage();
      updateTabCounts();
      renderCatalog();
    };
    return btn;
  }

  function initials(text) {
    return String(text || 'TV')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || '')
      .join('')
      .toUpperCase() || 'TV';
  }

  // ── Series Episodes Modal ───────────────────────────────────────────────────
  async function openSeriesEpisodes(seriesItem) {
    const profile = getActiveProfile();
    if (!profile || profile.type !== 'XTREAM') {
      showBanner('Gli episodi delle Serie TV sono disponibili per le playlist Xtream Codes.', false);
      return;
    }

    el.episodesModalTitle.textContent = seriesItem.title;
    el.episodesModalMeta.textContent = seriesItem.category || 'Serie TV';
    el.seasonPills.innerHTML = '';
    el.episodesList.innerHTML = '<div class="loader-center"><div class="spinner"></div>Caricamento stagioni ed episodi...</div>';
    openModal(el.episodesModal);

    try {
      const base = normalizeServer(profile.serverUrl);
      const u = encodeURIComponent(profile.username);
      const p = encodeURIComponent(profile.password);
      const info = await fetchJson(`${base}/player_api.php?username=${u}&password=${p}&action=get_series_info&series_id=${encodeURIComponent(seriesItem.seriesId)}`);

      const seasonsObj = info && info.episodes ? info.episodes : {};
      const seasonKeys = Object.keys(seasonsObj).sort((a, b) => Number(a) - Number(b));
      if (seasonKeys.length === 0) {
        el.episodesList.innerHTML = '<div class="loader-center">Nessun episodio trovato per questa serie.</div>';
        return;
      }

      let selectedSeason = seasonKeys[0];
      const renderSeason = () => {
        el.seasonPills.innerHTML = '';
        seasonKeys.forEach((sKey) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cat-chip' + (sKey === selectedSeason ? ' active' : '');
          btn.textContent = `Stagione ${sKey}`;
          btn.onclick = () => {
            selectedSeason = sKey;
            renderSeason();
          };
          el.seasonPills.appendChild(btn);
        });

        const eps = Array.isArray(seasonsObj[selectedSeason]) ? seasonsObj[selectedSeason] : [];
        const playableList = eps.map((ep) => {
          const ext = String(ep.container_extension || 'mp4').replace(/^\./, '') || 'mp4';
          return {
            id: `xt_ep_${ep.id}`,
            kind: 'movies',
            title: `${seriesItem.title} · S${selectedSeason}E${ep.episode_num || ''}`,
            category: ep.title || `Episodio ${ep.episode_num || ''}`,
            streamUrl: `${base}/series/${u}/${p}/${ep.id}.${ext}`,
          };
        });

        el.episodesList.innerHTML = '';
        eps.forEach((ep, idx) => {
          const row = document.createElement('div');
          row.className = 'episode-row';
          row.onclick = () => {
            closeModal(el.episodesModal);
            openPlayer(playableList[idx], playableList, idx);
          };

          const badge = document.createElement('span');
          badge.className = 'ep-badge';
          badge.textContent = `S${selectedSeason}E${ep.episode_num || idx + 1}`;

          const epInfo = document.createElement('div');
          epInfo.className = 'ep-info';
          const t = document.createElement('div');
          t.className = 'ep-title';
          t.textContent = ep.title || `Episodio ${ep.episode_num || idx + 1}`;
          epInfo.appendChild(t);
          if (ep.info && ep.info.plot) {
            const plot = document.createElement('div');
            plot.className = 'ep-plot';
            plot.textContent = ep.info.plot;
            epInfo.appendChild(plot);
          }

          const playBadge = document.createElement('span');
          playBadge.className = 'btn btn-primary';
          playBadge.style.padding = '6px 12px';
          playBadge.style.fontSize = '12px';
          playBadge.textContent = '▶ Guarda';

          row.append(badge, epInfo, playBadge);
          el.episodesList.appendChild(row);
        });
      };

      renderSeason();
    } catch (err) {
      el.episodesList.innerHTML = `<div class="loader-center">Errore caricamento episodi: ${err.message || err}</div>`;
    }
  }

  // ── Universal Browser Video Player (HLS.js + mpegts.js + Native) ───────────
  function destroyPlayerEngines() {
    if (state.player.hls) {
      try { state.player.hls.destroy(); } catch {}
      state.player.hls = null;
    }
    if (state.player.mpegts) {
      try {
        state.player.mpegts.pause();
        state.player.mpegts.unload();
        state.player.mpegts.detachMediaElement();
        state.player.mpegts.destroy();
      } catch {}
      state.player.mpegts = null;
    }
    el.video.pause();
    el.video.removeAttribute('src');
    el.video.load();
  }

  function detectEnginesForItem(item) {
    const url = String(item.streamUrl || '').toLowerCase();
    const path = url.split('?')[0];
    if (path.endsWith('.m3u8') || path.endsWith('.m3u') || url.includes('output=m3u8') || url.includes('type=m3u8')) {
      return ['hls', 'native', 'mpegts'];
    }
    if (path.endsWith('.ts') || url.includes('output=ts') || url.includes('output=mpegts')) {
      return ['mpegts', 'hls', 'native'];
    }
    if (item.kind === 'live') {
      return ['hls', 'mpegts', 'native'];
    }
    return ['native', 'hls'];
  }

  function setPlayerStatus(text, isError = false) {
    el.playerStatus.textContent = text;
    el.playerStatus.classList.toggle('error', isError);
  }

  function openPlayer(item, list = [], index = -1) {
    state.player.currentItem = item;
    state.player.currentList = Array.isArray(list) ? list : [];
    state.player.currentIndex = index;
    state.player.engineOrder = detectEnginesForItem(item);
    state.player.engineIndex = 0;

    el.playerTitle.textContent = item.title || 'Riproduzione';
    el.playerSubtitle.textContent = item.category || '';
    const canZap = state.player.currentList.length > 1 && index >= 0;
    el.playerPrevBtn.classList.toggle('hidden', !canZap);
    el.playerNextBtn.classList.toggle('hidden', !canZap);

    openModal(el.playerModal);
    startPlaybackWithCurrentEngine();
  }

  function startPlaybackWithCurrentEngine() {
    destroyPlayerEngines();
    const item = state.player.currentItem;
    if (!item || !item.streamUrl) return;

    const engine = state.player.engineOrder[state.player.engineIndex] || 'native';
    const rawUrl = engine === 'mpegts' && item.fallbackTsUrl ? item.fallbackTsUrl : item.streamUrl;
    const playUrl = proxifyUrl(rawUrl);

    if (engine === 'hls' && window.Hls && window.Hls.isSupported()) {
      setPlayerStatus('Avvio motore HLS ad alte prestazioni...');
      const hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: item.kind === 'live',
        backBufferLength: 60,
        maxBufferLength: 30,
        manifestLoadingMaxRetry: 2,
      });
      state.player.hls = hls;
      hls.loadSource(playUrl);
      hls.attachMedia(el.video);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        setPlayerStatus('In riproduzione · Motore HLS');
        el.video.play().catch(() => {});
      });
      hls.on(window.Hls.Events.ERROR, (_, data) => {
        if (data && data.fatal) {
          tryNextEngine('HLS non compatibile o bloccato dal server');
        }
      });
      return;
    }

    if (engine === 'mpegts' && window.mpegts && window.mpegts.isSupported()) {
      setPlayerStatus('Avvio motore MPEG-TS Live...');
      const player = window.mpegts.createPlayer(
        { type: 'mpegts', isLive: item.kind === 'live', url: playUrl },
        { enableWorker: true, liveBufferLatencyChasing: true }
      );
      state.player.mpegts = player;
      player.attachMediaElement(el.video);
      player.load();
      player.play();
      player.on(window.mpegts.Events.ERROR, () => {
        tryNextEngine('Flusso MPEG-TS bloccato (CORS o formato)');
      });
      setPlayerStatus('In riproduzione · Motore MPEG-TS');
      return;
    }

    setPlayerStatus('Avvio motore nativo browser...');
    el.video.src = playUrl;
    el.video.onplaying = () => setPlayerStatus('In riproduzione · Motore Nativo');
    el.video.onerror = () => tryNextEngine('Stream non riproducibile direttamente');
    el.video.play().catch(() => {});
  }

  function tryNextEngine(reason) {
    if (state.player.engineIndex + 1 < state.player.engineOrder.length) {
      state.player.engineIndex++;
      startPlaybackWithCurrentEngine();
    } else {
      const mixedHint =
        window.location.protocol === 'https:' &&
        state.player.currentItem &&
        String(state.player.currentItem.streamUrl).startsWith('http://') &&
        !state.proxyUrl
          ? ' Il flusso è HTTP su pagina HTTPS: configura un Proxy personale nelle Impostazioni (⚙).'
          : ' Verifica la connessione o imposta un Proxy CORS nelle Impostazioni (⚙).';
      setPlayerStatus(`${reason}.${mixedHint}`, true);
    }
  }

  function zapChannel(delta) {
    if (state.player.currentList.length <= 1 || state.player.currentIndex < 0) return;
    const len = state.player.currentList.length;
    const nextIdx = (state.player.currentIndex + delta + len) % len;
    openPlayer(state.player.currentList[nextIdx], state.player.currentList, nextIdx);
  }

  // ── Modal Helpers ───────────────────────────────────────────────────────────
  function openModal(modal) {
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
    if (modal === el.playerModal) destroyPlayerEngines();
    const anyOpen = [el.sourceModal, el.settingsModal, el.episodesModal, el.playerModal].some(
      (m) => !m.classList.contains('hidden')
    );
    if (!anyOpen) document.body.classList.remove('modal-open');
  }

  function selectSourceTab(tabName) {
    el.sourceTabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.sourceTab === tabName));
    el.androidSyncForm.classList.toggle('hidden', tabName !== 'android');
    el.xtreamForm.classList.toggle('hidden', tabName !== 'xtream');
    el.m3uForm.classList.toggle('hidden', tabName !== 'm3u');
  }

  function setActiveTab(tabName, shouldRender = true) {
    state.tab = tabName;
    state.category = 'Tutti';
    state.pageLimit = PAGE_SIZE;
    el.navTabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
    if (shouldRender && getActiveProfile()) renderCatalog();
  }

  // ── Event Binding ───────────────────────────────────────────────────────────
  function bindEvents() {
    el.brandHomeBtn.onclick = () => {
      state.search = '';
      el.searchInput.value = '';
      setActiveTab('live');
    };

    el.navTabs.forEach((btn) => {
      btn.onclick = () => setActiveTab(btn.dataset.tab);
    });

    el.searchInput.addEventListener('input', () => {
      state.search = el.searchInput.value;
      state.pageLimit = PAGE_SIZE;
      if (getActiveProfile()) renderCatalog();
    });

    el.profileSelect.addEventListener('change', () => {
      state.activeProfileId = el.profileSelect.value;
      saveStorage();
      loadActiveProfileCatalog();
    });

    el.statusBannerClose.onclick = hideBanner;

    el.openSourceModalBtn.onclick = () => {
      renderSavedProfiles();
      openModal(el.sourceModal);
    };
    el.closeSourceModalBtn.onclick = () => closeModal(el.sourceModal);

    el.heroSyncAndroidBtn.onclick = () => {
      selectSourceTab('android');
      renderSavedProfiles();
      openModal(el.sourceModal);
    };
    el.heroAddXtreamBtn.onclick = () => {
      selectSourceTab('xtream');
      renderSavedProfiles();
      openModal(el.sourceModal);
    };
    el.heroAddM3uBtn.onclick = () => {
      selectSourceTab('m3u');
      renderSavedProfiles();
      openModal(el.sourceModal);
    };

    el.sourceTabs.forEach((btn) => {
      btn.onclick = () => selectSourceTab(btn.dataset.sourceTab);
    });

    el.androidSyncForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const decoded = decodeAndroidSyncCode(el.syncCodeInput.value);
      if (!decoded) {
        showBanner('Codice non valido. Copia il codice AETHER1-… o il link completo da Aether Android → Impostazioni → Aether Web.', true);
        return;
      }
      upsertProfile(decoded);
      el.syncCodeInput.value = '';
      renderProfileSelect();
      closeModal(el.sourceModal);
      showBanner(`Playlist "${decoded.name}" collegata da Aether Android!`);
      loadActiveProfileCatalog();
    });

    el.xtreamForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const profile = upsertProfile({
        name: el.xtName.value.trim() || 'Xtream',
        type: 'XTREAM',
        serverUrl: normalizeServer(el.xtServer.value),
        username: el.xtUser.value.trim(),
        password: el.xtPass.value,
      });
      el.xtreamForm.reset();
      renderProfileSelect();
      closeModal(el.sourceModal);
      showBanner(`Playlist Xtream "${profile.name}" salvata.`);
      loadActiveProfileCatalog();
    });

    el.m3uForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const name = el.m3uName.value.trim() || 'Playlist M3U';
      const url = el.m3uUrl.value.trim();
      const file = el.m3uFile.files && el.m3uFile.files[0];

      if (file) {
        const rawM3u = await file.text();
        upsertProfile({ name, type: 'M3U_INLINE', rawM3u });
      } else if (url) {
        upsertProfile({ name, type: 'M3U_URL', m3uUrl: url });
      } else {
        showBanner('Inserisci un URL M3U/M3U8 oppure seleziona un file locale.', true);
        return;
      }
      el.m3uForm.reset();
      renderProfileSelect();
      closeModal(el.sourceModal);
      loadActiveProfileCatalog();
    });

    el.openSettingsModalBtn.onclick = () => {
      el.proxyUrlInput.value = state.proxyUrl;
      openModal(el.settingsModal);
    };
    el.closeSettingsModalBtn.onclick = () => closeModal(el.settingsModal);
    el.clearProxyBtn.onclick = () => {
      el.proxyUrlInput.value = '';
      state.proxyUrl = '';
      saveStorage();
      closeModal(el.settingsModal);
      showBanner('Proxy rimosso.');
    };
    el.webSettingsForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      state.proxyUrl = el.proxyUrlInput.value.trim();
      saveStorage();
      closeModal(el.settingsModal);
      showBanner(state.proxyUrl ? 'Proxy salvato. Ricaricamento playlist...' : 'Impostazioni salvate.');
      if (getActiveProfile()) loadActiveProfileCatalog();
    });

    el.refreshCatalogBtn.onclick = () => loadActiveProfileCatalog();
    el.copySyncLinkBtn.onclick = async () => {
      const code = encodeProfileToSyncCode(getActiveProfile());
      if (!code) return;
      const fullUrl = `${window.location.origin}${window.location.pathname}#sync=${code}`;
      try {
        await navigator.clipboard.writeText(fullUrl);
        showBanner('Link sincronizzato copiato negli appunti! Puoi aprirlo su qualsiasi altro browser.');
      } catch {
        showBanner(`Codice di sincronizzazione: ${code}`);
      }
    };

    el.loadMoreBtn.onclick = () => {
      state.pageLimit += PAGE_SIZE;
      renderCatalog();
    };

    el.closeEpisodesModalBtn.onclick = () => closeModal(el.episodesModal);
    el.closePlayerModalBtn.onclick = () => closeModal(el.playerModal);
    el.playerPrevBtn.onclick = () => zapChannel(-1);
    el.playerNextBtn.onclick = () => zapChannel(1);
    el.playerRetryEngineBtn.onclick = () => {
      state.player.engineIndex = (state.player.engineIndex + 1) % Math.max(1, state.player.engineOrder.length);
      startPlaybackWithCurrentEngine();
    };
    el.playerPipBtn.onclick = () => {
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      else if (el.video.requestPictureInPicture) el.video.requestPictureInPicture().catch(() => {});
    };
    el.playerFullscreenBtn.onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else if (el.video.requestFullscreen) el.video.requestFullscreen().catch(() => {});
    };

    // Click backdrop to close modals
    [el.sourceModal, el.settingsModal, el.episodesModal, el.playerModal].forEach((modal) => {
      modal.addEventListener('click', (ev) => {
        if (ev.target === modal) closeModal(modal);
      });
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        [el.playerModal, el.episodesModal, el.sourceModal, el.settingsModal].forEach((m) => {
          if (!m.classList.contains('hidden')) closeModal(m);
        });
      } else if (!el.playerModal.classList.contains('hidden')) {
        if (ev.key === 'ArrowUp') zapChannel(-1);
        else if (ev.key === 'ArrowDown') zapChannel(1);
        else if (ev.key.toLowerCase() === 'f') el.playerFullscreenBtn.click();
      }
    });
  }

  // ── Bootstrap ───────────────────────────────────────────────────────────────
  function importFromUrlHashIfPresent() {
    const hash = window.location.hash || '';
    if (!hash.toLowerCase().includes('sync=')) return false;
    const decoded = decodeAndroidSyncCode(hash);
    if (!decoded) return false;
    upsertProfile(decoded);
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {}
    showBanner(`Playlist "${decoded.name}" importata automaticamente da Aether Android!`);
    return true;
  }

  function init() {
    loadStorage();
    bindEvents();
    importFromUrlHashIfPresent();
    renderProfileSelect();
    if (getActiveProfile()) {
      loadActiveProfileCatalog();
    } else {
      showOnboarding(true);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();

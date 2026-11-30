(() => {
  'use strict';

  const APP_VERSION = '4.0.5-Pro';
  const DATA_URL = './data/rugby_engine_output.json';
  const FALLBACK_URL = './rugby_engine_output.json';
  const APK_URL = 'https://github.com/Porotoo017/rugby-intelligence-engine/releases/download/v4.0-rugby-pro-max/Rugby-Pro-Max.apk';
  const IPA_URL = 'https://github.com/Porotoo017/rugby-intelligence-engine/releases/download/v4.0-rugby-pro-max/Rugby-Pro-Max-iOS.ipa';
  const WEB_ZIP_URL = 'https://github.com/Porotoo017/rugby-intelligence-engine/releases/download/v4.0-rugby-pro-max/Rugby-Pro-Max-Web.zip';

  const ESPN_LEAGUES = [
    ['289234', 'World Rugby'],
    ['180659', 'Six Nations'],
    ['242041', 'Super Rugby Pacific'],
    ['267979', 'Premiership Rugby'],
    ['270557', 'Top 14 Francia'],
    ['289262', 'Rugby Championship'],
    ['289271', 'Champions Cup']
  ];

  function loadConfig() {
    try {
      const raw = JSON.parse(localStorage.getItem('rugbyProMaxConfig') || '{}');
      return {
        themeMode: ['dark', 'light', 'auto'].includes(raw.themeMode) ? raw.themeMode : 'dark',
        favoriteTeam: typeof raw.favoriteTeam === 'string' && raw.favoriteTeam.trim() ? raw.favoriteTeam.trim() : 'Argentina',
        liveRefreshSec: [15, 30, 60].includes(Number(raw.liveRefreshSec)) ? Number(raw.liveRefreshSec) : 30
      };
    } catch (_) {
      return { themeMode: 'dark', favoriteTeam: 'Argentina', liveRefreshSec: 30 };
    }
  }

  const state = {
    data: null,
    config: loadConfig(),
    section: 'inicio',
    drawerOpen: false,
    isSyncing: false,
    syncError: null,
    fixtureGroup: 'all',
    fixtureCompId: 'all',
    fixtureStatus: 'all',
    fixtureSearch: '',
    standingsMode: 'intl', // 'intl' | 'urba'
    standingsCompId: '',
    urbaChampId: 2025176,
    urbaSubTab: 'standings', // 'standings' | 'clubs'
    teamsSubTab: 'all', // 'all' | 'urba' | 'ranking' | 'players'
    teamsSearch: '',
    rankGender: 'men',
    compareMode: 'teams', // 'teams' | 'players'
    cmpTeamA: '',
    cmpTeamB: '',
    cmpPlayerA: '',
    cmpPlayerB: '',
    newsCat: 'all',
    newsSearch: '',
    sheetMatchId: null,
    sheetTab: 'resumen', // 'resumen' | 'formaciones' | 'eventos' | 'envivo'
    lineupSide: 'home',
    weatherCache: {},
    deferredInstall: null,
    onboardingOpen: false,
    onboardingStep: 0
  };

  const els = {
    desktopRail: document.getElementById('desktopRail'),
    mobileDrawerBackdrop: document.getElementById('mobileDrawerBackdrop'),
    mobileDrawerPanel: document.getElementById('mobileDrawerPanel'),
    drawerToggleBtn: document.getElementById('drawerToggleBtn'),
    bottomMenuBtn: document.getElementById('bottomMenuBtn'),
    main: document.getElementById('appMain'),
    installBtn: document.getElementById('installBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    syncBar: document.getElementById('syncProgressBar'),
    offlineBar: document.getElementById('offlineBar'),
    detailSheet: document.getElementById('detailSheet'),
    detailPanel: document.getElementById('detailPanel'),
    playerSheet: document.getElementById('playerSheet'),
    playerPanel: document.getElementById('playerPanel'),
    onboardingOverlay: document.getElementById('onboardingOverlay')
  };

  function saveConfig() {
    try { localStorage.setItem('rugbyProMaxConfig', JSON.stringify(state.config)); } catch (_) {}
  }

  function applyTheme() {
    let useLight = state.config.themeMode === 'light';
    if (state.config.themeMode === 'auto' && window.matchMedia) {
      useLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    }
    document.documentElement.classList.toggle('daylight', useLight);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', useLight ? '#F4F7FA' : '#0B0F14');
  }
  applyTheme();
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (state.config.themeMode === 'auto') applyTheme();
    });
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function norm(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function initials(name) {
    const parts = String(name || 'RB').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
    return (parts[0][0] + (parts[1][0] || '') + (parts[2] ? parts[2][0] : '')).toUpperCase();
  }

  function cleanCoach(val) {
    const s = String(val || '').trim();
    if (!s || /^no disponible|n\/d|null|undefined$/i.test(s)) return '';
    return s;
  }

  function formatDateArg(ms) {
    if (!ms) return { dateArg: 'Programado', dayArg: 'Programado', timeArg: '' };
    const d = new Date(ms);
    const opts = { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false };
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', opts).formatToParts(d).map((p) => [p.type, p.value]));
    const dayArg = `${parts.day}/${parts.month}/${parts.year}`;
    const timeArg = `${parts.hour}:${parts.minute}`;
    return { dateArg: `${dayArg} · ${timeArg}`, dayArg, timeArg };
  }

  function normalizeDateSlash(str, tsSec) {
    const s = String(str || '').trim();
    if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s;
    if (tsSec) return formatDateArg(tsSec * 1000).dateArg;
    return s || 'Programado';
  }

  function renderTeamVisual(crestUrl, flagUrl, name, sizeClass = '') {
    const safeUrl = crestUrl && !String(crestUrl).includes('25912.png') ? esc(crestUrl) : '';
    const safeFlag = flagUrl ? esc(flagUrl) : '';
    const ini = esc(initials(name));
    const crestInner = safeUrl
      ? `<img src="${safeUrl}" alt="${esc(name)}" loading="lazy" referrerpolicy="no-referrer"
              onerror="this.style.display='none';this.nextElementSibling.style.display='inline-block';" />
         <span class="crest-fallback" style="display:none;">${ini}</span>`
      : `<span class="crest-fallback">${ini}</span>`;
    const flagCorner = safeFlag && safeFlag !== safeUrl
      ? `<img class="flag-badge" src="${safeFlag}" alt="Bandera ${esc(name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none';" />`
      : '';
    return `<div class="visual-lockup"><div class="crest-frame ${sizeClass}">${crestInner}</div>${flagCorner}</div>`;
  }

  function renderJerseySvg(kit, size = 40) {
    if (!kit || !kit.primaryHex) {
      return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-label="Camiseta no disponible">
        <path d="M18 8h8l6 6 6-6h8l14 9-6 12-7-4v33H17V25l-7 4-6-12 14-9z" stroke="rgba(159,176,195,0.55)" stroke-width="2.2" stroke-dasharray="4 3"/>
      </svg>`;
    }
    const uid = 'k_' + Math.random().toString(36).slice(2, 8);
    const p1 = esc(kit.primaryHex);
    const p2 = esc(kit.secondaryHex || '#FFFFFF');
    const pat = kit.pattern || 'solid';
    let fillExtra = '';
    if (pat === 'hoops') {
      fillExtra = `<rect x="0" y="18" width="64" height="7" fill="${p2}"/><rect x="0" y="31" width="64" height="7" fill="${p2}"/><rect x="0" y="44" width="64" height="7" fill="${p2}"/>`;
    } else if (pat === 'stripes') {
      fillExtra = `<rect x="21" y="0" width="6" height="64" fill="${p2}"/><rect x="37" y="0" width="6" height="64" fill="${p2}"/>`;
    } else if (pat === 'sash') {
      fillExtra = `<polygon points="10,56 50,8 58,14 18,62" fill="${p2}"/>`;
    } else if (pat === 'split') {
      fillExtra = `<rect x="32" y="0" width="32" height="64" fill="${p2}"/>`;
    }
    const shapeD = 'M18 8h8l6 6 6-6h8l14 9-6 12-7-4v33H17V25l-7 4-6-12 14-9z';
    return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-label="${esc(kit.label || 'Camiseta')}">
      <defs><clipPath id="${uid}"><path d="${shapeD}"/></clipPath></defs>
      <g clip-path="url(#${uid})">
        <rect x="0" y="0" width="64" height="64" fill="${p1}"/>
        ${fillExtra}
      </g>
      <path d="${shapeD}" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.8"/>
    </svg>`;
  }

  function renderPlayerMedallion(p, kit, isLarge = false) {
    const num = esc(p.jersey || '-');
    const cls = isLarge ? 'medallion lg' : 'medallion';
    const bgHex = kit && kit.primaryHex ? kit.primaryHex : '#17202C';
    if (p.photoUrl) {
      return `<div class="${cls}" style="border-color:${p.captain ? 'var(--gold)' : 'var(--green)'};">
        <img src="${esc(p.photoUrl)}" alt="${esc(p.name)}" loading="lazy" referrerpolicy="no-referrer"
             onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
        <div style="display:none;width:100%;height:100%;align-items:center;justify-content:center;background:${esc(bgHex)};font-family:var(--font-display);font-weight:800;font-size:${isLarge ? '1.6rem' : '1rem'};color:#fff;">${esc(initials(p.name))}</div>
        <span class="medallion-num">#${num}${p.captain ? ' ★' : ''}</span>
      </div>`;
    }
    return `<div class="${cls}" style="background:linear-gradient(145deg, ${esc(bgHex)}, #0B0F14);border-color:${p.captain ? 'var(--gold)' : 'var(--border-strong)'};">
      <span style="font-family:var(--font-display);font-weight:800;font-size:${isLarge ? '1.5rem' : '0.95rem'};color:#fff;">${esc(initials(p.name))}</span>
      <span class="medallion-num">#${num}${p.captain ? ' ★' : ''}</span>
    </div>`;
  }

  function findTeamMeta(teamName) {
    if (!state.data) return null;
    const target = norm(teamName);
    const dir = state.data.teamsDirectory || [];
    const hit = dir.find((t) => norm(t.name) === target || norm(t.key) === target);
    if (hit) return hit;
    const urbaClubs = (state.data.urba && state.data.urba.clubs) || [];
    return urbaClubs.find((c) => norm(c.name) === target || norm(c.key) === target) || null;
  }

  function getTeamKits(teamName) {
    const meta = findTeamMeta(teamName);
    return {
      homeKit: (meta && (meta.homeKit || meta.kit)) || null,
      awayKit: (meta && meta.awayKit) || null
    };
  }

  function computeLiveLabel(m) {
    if (!m || m.status !== 'live') return '';
    if (m.clockRunning && typeof m.clockSecs === 'number') {
      const elapsed = Math.min(180, Math.max(0, Math.floor((Date.now() - (m.clockSyncedAt || Date.now())) / 1000)));
      const tot = m.clockSecs + elapsed;
      const mmss = `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
      return `${m.periodLabel || 'EN VIVO'} · ${mmss}`;
    }
    return m.statusText || m.periodLabel || 'EN VIVO';
  }

  function countdownText(tsSec) {
    if (!tsSec) return '';
    const diff = tsSec * 1000 - Date.now();
    if (diff <= 0) return 'Próximo a iniciar';
    const totalMins = Math.floor(diff / 60000);
    const days = Math.floor(totalMins / 1440);
    const hours = Math.floor((totalMins % 1440) / 60);
    const mins = totalMins % 60;
    if (days > 0) return `En ${days}d ${hours}h`;
    if (hours > 0) return `En ${hours}h ${mins}m`;
    return `En ${mins}m`;
  }

  function formatStatusLabel(m) {
    if (m.status === 'live') return computeLiveLabel(m) || 'EN VIVO';
    if (m.status === 'finished') return m.statusText || 'Finalizado';
    return normalizeDateSlash(m.dateArg || m.dayArg, m.ts);
  }

  function isFavTeam(name) {
    const fav = norm(state.config.favoriteTeam);
    return fav && norm(name).includes(fav);
  }

  // ==================== LIVE CASCADE (World Rugby 15s/7s + ESPN + News) ====================
  function parseEspnEvents(events, fallbackLeagueId, fallbackLeagueName) {
    const out = [];
    if (!Array.isArray(events)) return out;
    for (const ev of events) {
      const comp = (ev.competitions && ev.competitions[0]) || {};
      const competitors = comp.competitors || [];
      if (competitors.length < 2) continue;
      const homeC = competitors.find((c) => c.homeAway === 'home') || competitors[0];
      const awayC = competitors.find((c) => c.homeAway === 'away') || competitors[1];
      const hName = (homeC.team && (homeC.team.displayName || homeC.team.shortDisplayName || homeC.team.name)) || 'Local';
      const aName = (awayC.team && (awayC.team.displayName || awayC.team.shortDisplayName || awayC.team.name)) || 'Visitante';
      const stObj = (comp.status && comp.status.type) || (ev.status && ev.status.type) || {};
      const stState = String(stObj.state || 'pre').toLowerCase();
      let st = 'scheduled';
      if (stState === 'in') st = 'live';
      else if (stState === 'post' || stObj.completed) st = 'finished';
      const tsMs = ev.date ? Date.parse(ev.date) : 0;
      const tm = formatDateArg(tsMs);
      const dispClk = (comp.status && comp.status.displayClock) || stObj.shortDetail || '';
      const clkSecs = typeof (comp.status && comp.status.clock) === 'number' ? Math.round(comp.status.clock) : null;
      const lName = (ev.league && ev.league.name) || fallbackLeagueName || 'Rugby Internacional';
      const venueObj = comp.venue || {};
      const hScore = st === 'scheduled' ? null : (homeC.score != null && homeC.score !== '' ? Number(homeC.score) : null);
      const aScore = st === 'scheduled' ? null : (awayC.score != null && awayC.score !== '' ? Number(awayC.score) : null);
      out.push({
        id: `espn:${ev.id}`,
        source: 'espn',
        eventId: String(ev.id),
        leagueId: String(fallbackLeagueId || (ev.league && ev.league.id) || 'espn'),
        leagueName: lName,
        leagueShort: lName,
        phase: (comp.notes && comp.notes[0] && comp.notes[0].headline) || '',
        group: /sevens|svns|7s/i.test(lName + ' ' + hName) ? 'sevens' : 'nations',
        category: 'Selecciones',
        status: st,
        periodLabel: st === 'live' ? (stObj.shortDetail || 'EN VIVO') : (st === 'finished' ? 'Finalizado' : 'Programado'),
        clockSecs: st === 'live' ? clkSecs : null,
        clockSyncedAt: Date.now(),
        clockRunning: st === 'live' && !/ht|halftime|entretiempo/i.test(dispClk),
        statusText: st === 'live' ? (dispClk || 'EN VIVO') : (st === 'finished' ? 'Finalizado' : tm.dateArg),
        isArgentina: /argentina|pumas|pampas|dogos/i.test(hName + ' ' + aName),
        venue: { name: venueObj.fullName || '', city: (venueObj.address && venueObj.address.city) || '' },
        ts: tsMs ? Math.floor(tsMs / 1000) : 0,
        ...tm,
        home: {
          name: hName,
          abbr: (homeC.team && homeC.team.abbreviation) || '',
          crestUrl: (homeC.team && homeC.team.logo) || '',
          flagUrl: '',
          score: hScore,
          lineup: []
        },
        away: {
          name: aName,
          abbr: (awayC.team && awayC.team.abbreviation) || '',
          crestUrl: (awayC.team && awayC.team.logo) || '',
          flagUrl: '',
          score: aScore,
          lineup: []
        },
        scoring: [],
        cards: [],
        officials: []
      });
    }
    return out;
  }

  async function overlayLiveFeeds() {
    if (!state.data) return;
    state.isSyncing = true;
    if (els.syncBar) els.syncBar.classList.remove('hidden');
    try {
      const now = Date.now();
      const dStart = new Date(now - 24 * 3600000).toISOString().slice(0, 10);
      const dEnd = new Date(now + 2 * 24 * 3600000).toISOString().slice(0, 10);
      const safeJson = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

      const wrUrl15 = `https://api.wr-rims-prod.pulselive.com/rugby/v3/match?startDate=${dStart}&endDate=${dEnd}&pageSize=80&sport=mru,wru&_t=${now}`;
      const wrUrl7 = `https://api.wr-rims-prod.pulselive.com/rugby/v3/match?startDate=${dStart}&endDate=${dEnd}&pageSize=80&sport=mrs,wrs&_t=${now}`;
      const espnPanelUrl = `https://site.api.espn.com/apis/site/v2/sports/rugby/scorepanel?_t=${now}`;

      const [wr15, wr7, espnPanel, newsEsRes, newsEnRes, ...espnBoards] = await Promise.all([
        safeJson(wrUrl15),
        safeJson(wrUrl7),
        safeJson(espnPanelUrl),
        safeJson(`https://api.wr-rims-prod.pulselive.com/content/worldrugby/text/es?pageSize=22&_t=${now}`),
        safeJson(`https://api.wr-rims-prod.pulselive.com/content/worldrugby/text/en?pageSize=22&_t=${now}`),
        ...ESPN_LEAGUES.map(([lid]) => safeJson(`https://site.api.espn.com/apis/site/v2/sports/rugby/${lid}/scoreboard?_t=${now}`))
      ]);

      const sig = (m) => {
        const hn = norm((m.home && m.home.name) || '').replace(/\s+/g, '');
        const an = norm((m.away && m.away.name) || '').replace(/\s+/g, '');
        const d = normalizeDateSlash(m.dayArg || m.dateArg, m.ts).split(' ')[0];
        return `${hn}|${an}|${d}`;
      };

      const incoming = [];
      for (const bundle of [wr15, wr7]) {
        const list = (bundle && bundle.content) || [];
        for (const m of list) {
          const tms = m.teams || [];
          if (tms.length < 2) continue;
          const stRaw = String(m.status || 'U').toUpperCase();
          const millis = (m.time && m.time.millis) || 0;
          let st = 'scheduled';
          if (['C', 'LFT', 'FT'].includes(stRaw)) st = 'finished';
          else if (stRaw.startsWith('L') || ['1H', '2H', 'HT', 'ET'].includes(stRaw)) {
            st = (millis && (now - millis) > 6 * 3600000) ? 'finished' : 'live';
          }
          const evLabel = (m.events && m.events[0] && m.events[0].label) || m.competition || 'World Rugby';
          const sport = String(m.sport || (m.events && m.events[0] && m.events[0].sport) || '').toLowerCase();
          const is7s = ['mrs', 'wrs'].includes(sport) || /sevens|svns|7s/i.test(evLabel + ' ' + tms[0].name);
          const tm = formatDateArg(millis);
          const sc = m.scores || [];
          const clkSecs = (m.clock && typeof m.clock.secs === 'number') ? m.clock.secs : null;
          const isHt = stRaw === 'LHT' || stRaw === 'HT';
          const clkRun = st === 'live' && !isHt && ['L1', 'L2', 'LET', 'L1ET', 'L2ET'].includes(stRaw);
          const pMap = { L1: '1er Tiempo', L2: '2do Tiempo', LHT: 'Entretiempo', LET: 'Tiempo extra' };
          const mmss = clkSecs != null ? `${String(Math.floor(Math.max(0, clkSecs) / 60)).padStart(2, '0')}:${String(Math.max(0, clkSecs) % 60).padStart(2, '0')}` : ((m.clock && m.clock.label) || '');
          incoming.push({
            id: `wr:${m.matchId}`,
            source: 'wr',
            eventId: String(m.matchId),
            leagueId: sport || 'wr',
            leagueName: evLabel,
            leagueShort: evLabel.replace("Men's Sevens Series 2027", 'SVNS 7s M').replace("Women's Sevens Series 2027", 'SVNS 7s F'),
            phase: String(m.eventPhase || '').replace(/Pool\s+Pool/g, 'Pool').trim(),
            group: is7s ? 'sevens' : 'nations',
            category: 'Selecciones',
            status: st,
            periodLabel: pMap[stRaw] || (st === 'live' ? 'EN VIVO' : (st === 'finished' ? 'Finalizado' : 'Programado')),
            clockSecs: st === 'live' ? clkSecs : null,
            clockSyncedAt: Date.now(),
            clockRunning: clkRun,
            statusText: st === 'live' ? (isHt ? 'Entretiempo' : `${pMap[stRaw] || 'EN VIVO'}${mmss ? ' · ' + mmss : ''}`) : (st === 'finished' ? 'Finalizado' : tm.dateArg),
            isArgentina: /argentina/i.test(tms[0].name + ' ' + tms[1].name),
            venue: m.venue || {},
            ts: Math.floor(millis / 1000),
            ...tm,
            home: { name: tms[0].name, abbr: tms[0].abbreviation || '', crestUrl: '', flagUrl: '', score: st === 'scheduled' ? null : (sc[0] ?? null), lineup: [] },
            away: { name: tms[1].name, abbr: tms[1].abbreviation || '', crestUrl: '', flagUrl: '', score: st === 'scheduled' ? null : (sc[1] ?? null), lineup: [] },
            scoring: [], cards: [], officials: []
          });
        }
      }

      if (espnPanel && Array.isArray(espnPanel.scores)) {
        for (const sblock of espnPanel.scores) {
          const lName = (sblock.leagues && sblock.leagues[0] && sblock.leagues[0].name) || 'Rugby Internacional';
          const lid = (sblock.leagues && sblock.leagues[0] && sblock.leagues[0].id) || 'espn';
          incoming.push(...parseEspnEvents(sblock.events || [], lid, lName));
        }
      }
      espnBoards.forEach((sb, idx) => {
        if (sb && Array.isArray(sb.events)) {
          const [lid, lName] = ESPN_LEAGUES[idx];
          incoming.push(...parseEspnEvents(sb.events, lid, lName));
        }
      });

      const liveWrSubset = incoming.filter((x) => x.status === 'live' && x.source === 'wr').slice(0, 8);
      if (liveWrSubset.length) {
        await Promise.all(liveWrSubset.map(async (lm) => {
          const [sm, tl] = await Promise.all([
            safeJson(`https://api.wr-rims-prod.pulselive.com/rugby/v3/match/${lm.eventId}/summary?_t=${Date.now()}`),
            safeJson(`https://api.wr-rims-prod.pulselive.com/rugby/v3/match/${lm.eventId}/timeline?_t=${Date.now()}`)
          ]);
          if (sm && sm.match) {
            const smM = sm.match;
            const smRaw = String(smM.status || '').toUpperCase();
            const smIsHt = smRaw === 'LHT' || smRaw === 'HT';
            const smClkSecs = (smM.clock && typeof smM.clock.secs === 'number') ? smM.clock.secs : null;
            if (smClkSecs !== null) {
              lm.clockSecs = smClkSecs;
              lm.clockSyncedAt = Date.now();
              lm.clockRunning = !smIsHt && ['L1', 'L2', 'LET', 'L1ET', 'L2ET'].includes(smRaw);
              const mmss = `${String(Math.floor(Math.max(0, smClkSecs) / 60)).padStart(2, '0')}:${String(Math.max(0, smClkSecs) % 60).padStart(2, '0')}`;
              const pMap2 = { L1: '1er Tiempo', L2: '2do Tiempo', LHT: 'Entretiempo', LET: 'Tiempo extra' };
              lm.periodLabel = pMap2[smRaw] || lm.periodLabel;
              lm.statusText = smIsHt ? 'Entretiempo' : `${lm.periodLabel} · ${mmss}`;
            }
            if (Array.isArray(smM.scores) && smM.scores.length >= 2) {
              lm.home.score = smM.scores[0];
              lm.away.score = smM.scores[1];
            }
            if (Array.isArray(sm.officials)) {
              lm.officials = sm.officials.map((o) => ({
                name: (o.official && o.official.name && o.official.name.display) || '',
                role: o.position || 'Oficial',
                country: (o.official && o.official.country) || ''
              })).filter((o) => o.name);
            }
          }
          if (tl && Array.isArray(tl.timeline)) {
            const sc = [];
            for (const ev of tl.timeline) {
              const tc = String(ev.type || '');
              const tlLbl = String(ev.typeLabel || '');
              if (tc === 'MS' || /miss|change match/i.test(tc + ' ' + tlLbl)) continue;
              const sk = ev.teamIndex === 1 ? 'away' : 'home';
              const minL = (ev.time && ev.time.label) || '';
              const tp = /try|T5/i.test(tc + tlLbl) ? 'Try' : (/conv|C2/i.test(tc + tlLbl) ? 'Conv' : (/pen|P3/i.test(tc + tlLbl) ? 'Penal' : (/drop|DG/i.test(tc + tlLbl) ? 'Drop' : (/red|RC/i.test(tc + tlLbl) ? 'Tarjeta Roja' : (/yellow|YC/i.test(tc + tlLbl) ? 'Tarjeta Amarilla' : '')))));
              if (tp) sc.push({ team: sk, teamName: lm[sk].name, type: tp, player: (ev.player && ev.player.name && ev.player.name.display) || '', minute: minL });
            }
            if (sc.length) lm.scoring = sc;
          }
        }));
      }

      const bySig = new Map();
      for (const m of (state.data.matches || [])) bySig.set(sig(m), m);
      for (const liveM of incoming) {
        const s = sig(liveM);
        const prev = bySig.get(s);
        if (prev) {
          const prevTot = (prev.home.score ?? -1) + (prev.away.score ?? -1);
          const newTot = (liveM.home.score ?? -1) + (liveM.away.score ?? -1);
          const keepNew = liveM.status === 'finished' || prev.status !== 'live' || (liveM.home.score != null && newTot >= prevTot);
          bySig.set(s, {
            ...prev,
            id: prev.id || liveM.id,
            eventId: liveM.eventId || prev.eventId,
            source: liveM.source || prev.source,
            status: liveM.status,
            periodLabel: liveM.periodLabel || prev.periodLabel,
            clockSecs: liveM.clockSecs ?? prev.clockSecs,
            clockSyncedAt: liveM.clockSyncedAt || prev.clockSyncedAt,
            clockRunning: liveM.clockRunning,
            statusText: liveM.statusText,
            officials: (liveM.officials && liveM.officials.length) ? liveM.officials : (prev.officials || []),
            scoring: (liveM.scoring && liveM.scoring.length) ? liveM.scoring : (prev.scoring || []),
            home: { ...prev.home, score: keepNew ? (liveM.home.score ?? prev.home.score) : prev.home.score },
            away: { ...prev.away, score: keepNew ? (liveM.away.score ?? prev.away.score) : prev.away.score }
          });
        } else {
          bySig.set(s, liveM);
        }
      }

      const merged = Array.from(bySig.values());
      state.data.matches = merged;
      state.data.statusCounts = {
        live: merged.filter((x) => x.status === 'live').length,
        scheduled: merged.filter((x) => x.status === 'scheduled').length,
        finished: merged.filter((x) => x.status === 'finished').length
      };

      const liveNews = [];
      for (const [bundle, lang] of [[newsEsRes, 'ES'], [newsEnRes, 'EN']]) {
        if (bundle && Array.isArray(bundle.content)) {
          for (const c of bundle.content) {
            if (!c.title) continue;
            const dInfo = formatDateArg(c.publishFrom || (c.date ? Date.parse(c.date) : 0));
            liveNews.push({
              id: `wr_live_${lang}_${c.id}`,
              title: c.title,
              summary: c.description || c.subtitle || c.title,
              url: (c.canonicalUrl || `https://www.world.rugby/news/${c.id}`).replace('http://', 'https://'),
              imageUrl: c.imageUrl || (c.leadMedia && c.leadMedia.imageUrl) || '',
              topicLabel: /svns|sevens|7s/i.test(c.title + ' ' + (c.description || '')) ? 'Seven / SVNS' : 'Internacional',
              dateArg: dInfo.dateArg
            });
          }
        }
      }
      if (liveNews.length) {
        const seenTitle = new Set();
        const combined = [];
        for (const n of [...liveNews, ...(state.data.news || [])]) {
          const tk = (n.title || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
          if (!tk || !seenTitle.has(tk)) {
            if (tk) seenTitle.add(tk);
            combined.push(n);
          }
        }
        state.data.news = combined;
      }

      render();
      if (state.sheetMatchId && !els.detailSheet.classList.contains('hidden')) {
        openMatchSheet(state.sheetMatchId, state.sheetTab);
      }
    } catch (_) {
    } finally {
      state.isSyncing = false;
      if (els.syncBar) els.syncBar.classList.add('hidden');
      scheduleNextPoll();
    }
  }

  async function enrichMatchDetails(m) {
    if (!m) return;
    const tasks = [];
    if (m.eventId && m.source === 'wr') {
      const base = `https://api.wr-rims-prod.pulselive.com/rugby/v3/match/${m.eventId}`;
      tasks.push(
        Promise.all([
          fetch(`${base}/summary?_t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch(`${base}/timeline?_t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch(`${base}/stats?_t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        ]).then(([sm, tl, stRes]) => {
          const pMap = {};
          if (sm) {
            if (Array.isArray(sm.officials)) {
              m.officials = sm.officials.map((o) => ({
                name: (o.official && o.official.name && o.official.name.display) || '',
                role: o.position || 'Oficial',
                country: (o.official && o.official.country) || ''
              })).filter((o) => o.name);
            }
            const tms = sm.teams || [];
            ['home', 'away'].forEach((sk, idx) => {
              const tb = tms[idx];
              const tlObj = tb && tb.teamList;
              if (tlObj && Array.isArray(tlObj.list) && tlObj.list.length) {
                const caps = new Set((tlObj.captainIds || []).map(String));
                m[sk].lineup = tlObj.list.map((e, i) => {
                  const pl = e.player || {};
                  const nm = (pl.name && pl.name.display) || '';
                  if (pl.id) pMap[String(pl.id)] = nm;
                  if (pl.altId) pMap[String(pl.altId)] = nm;
                  return {
                    jersey: String(e.number || (i + 1)),
                    name: nm,
                    position: e.positionLabel || '',
                    starter: Number(e.number || (i + 1)) <= 15,
                    captain: caps.has(String(pl.id)) || caps.has(String(pl.altId)),
                    caps: pl.caps || null,
                    age: pl.age && pl.age.years ? pl.age.years : null,
                    nationality: (pl.country && pl.country.name) || ''
                  };
                }).filter((x) => x.name);
              }
            });
          }
          if (tl && Array.isArray(tl.timeline)) {
            const sc = [];
            for (const ev of tl.timeline) {
              const tc = String(ev.type || '');
              const tlLbl = String(ev.typeLabel || '');
              if (tc === 'MS' || /miss|change match/i.test(tc + ' ' + tlLbl)) continue;
              const sk = ev.teamIndex === 1 ? 'away' : 'home';
              const pid = String(ev.playerId || ev.playerAltId || '');
              const minL = (ev.time && ev.time.label) || '';
              const tp = /try|T5/i.test(tc + tlLbl) ? 'Try' : (/conv|C2/i.test(tc + tlLbl) ? 'Conv' : (/pen|P3/i.test(tc + tlLbl) ? 'Penal' : (/drop|DG/i.test(tc + tlLbl) ? 'Drop' : (/red|RC/i.test(tc + tlLbl) ? 'Tarjeta Roja' : (/yellow|YC/i.test(tc + tlLbl) ? 'Tarjeta Amarilla' : '')))));
              if (tp) sc.push({ team: sk, teamName: m[sk].name, type: tp, player: pMap[pid] || '', minute: minL });
            }
            if (sc.length) m.scoring = sc;
          }
          if (stRes && Array.isArray(stRes.teamStats) && stRes.teamStats.length >= 2) {
            const hS = stRes.teamStats[0].stats || {};
            const aS = stRes.teamStats[1].stats || {};
            m.liveStats = {
              possessionHomePct: hS.possession != null ? Math.round(Number(hS.possession) * (Number(hS.possession) <= 1 ? 100 : 1)) : null,
              possessionAwayPct: aS.possession != null ? Math.round(Number(aS.possession) * (Number(aS.possession) <= 1 ? 100 : 1)) : null,
              territoryHomePct: hS.territory != null ? Math.round(Number(hS.territory) * (Number(hS.territory) <= 1 ? 100 : 1)) : null,
              territoryAwayPct: aS.territory != null ? Math.round(Number(aS.territory) * (Number(aS.territory) <= 1 ? 100 : 1)) : null,
              tacklesHome: hS.tacklesMade ?? hS.tackles ?? null,
              tacklesAway: aS.tacklesMade ?? aS.tackles ?? null,
              lineoutsWonHome: hS.lineoutsWon ?? null,
              lineoutsWonAway: aS.lineoutsWon ?? null,
              scrumsWonHome: hS.scrumsWon ?? null,
              scrumsWonAway: aS.scrumsWon ?? null,
              penaltiesHome: hS.penaltiesConceded ?? null,
              penaltiesAway: aS.penaltiesConceded ?? null,
              metresHome: hS.metresMade ?? null,
              metresAway: aS.metresMade ?? null
            };
          }
        })
      );
    }

    const city = (m.venue && (m.venue.city || m.venue.name)) || '';
    if (city) {
      const wKey = `${norm(city)}|${m.dayArg || ''}`;
      if (!state.weatherCache[wKey]) {
        tasks.push(
          fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=es&format=json`)
            .then((r) => (r.ok ? r.json() : null))
            .then(async (geo) => {
              const loc = geo && geo.results && geo.results[0];
              if (!loc) return;
              const wf = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,wind_speed_10m,weather_code&hourly=temperature_2m,apparent_temperature,precipitation_probability,wind_speed_10m,relative_humidity_2m,weather_code&timezone=auto&forecast_days=7`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
              if (!wf || !wf.current) return;
              const wmo = Number(wf.current.weather_code ?? 0);
              const cond = wmo === 0 ? 'Despejado' : wmo <= 3 ? 'Parcialmente nublado' : wmo < 50 ? 'Niebla' : wmo < 70 ? 'Lluvia / Llovizna' : wmo < 80 ? 'Nieve' : 'Tormenta';
              state.weatherCache[wKey] = {
                tempC: Math.round(wf.current.temperature_2m),
                feelsLikeC: Math.round(wf.current.apparent_temperature),
                humidityPct: Math.round(wf.current.relative_humidity_2m),
                rainPct: wf.current.precipitation_probability != null ? Math.round(wf.current.precipitation_probability) : 0,
                windKmh: Math.round(wf.current.wind_speed_10m),
                condition: cond
              };
            })
            .catch(() => {})
        );
      }
    }

    if (tasks.length) {
      await Promise.all(tasks);
      if (state.sheetMatchId === m.id && !els.detailSheet.classList.contains('hidden')) {
        openMatchSheet(m.id, state.sheetTab, true);
      }
    }
  }

  function loadOfflineSeedScript() {
    if (window.__RUGBY_OFFLINE_SEED__) return Promise.resolve(window.__RUGBY_OFFLINE_SEED__);
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = './data/rugby_offline_seed.js?v=4.0.5';
      s.onload = () => resolve(window.__RUGBY_OFFLINE_SEED__ || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }

  async function loadData(force = false) {
    state.isSyncing = true;
    state.syncError = null;
    if (els.syncBar) els.syncBar.classList.remove('hidden');
    if (force && els.refreshBtn) {
      els.refreshBtn.textContent = 'Actualizando...';
      els.refreshBtn.disabled = true;
    }
    const bust = `?t=${Date.now()}`;
    try {
      let loadedData = null;
      if (window.location.protocol !== 'file:') {
        let resp = await fetch(DATA_URL + bust, { cache: 'no-store' }).catch(() => null);
        if (!resp || !resp.ok) resp = await fetch(FALLBACK_URL + bust, { cache: 'no-store' }).catch(() => null);
        if (resp && resp.ok) loadedData = await resp.json();
      }
      if (!loadedData) {
        loadedData = await loadOfflineSeedScript();
      }
      if (!loadedData) throw new Error('Sin conexión o archivo local');
      state.data = loadedData;
      if (state.data && state.data.urba && Array.isArray(state.data.urba.championships) && state.data.urba.championships.length) {
        const exists = state.data.urba.championships.some((c) => c.id === state.urbaChampId);
        if (!exists) state.urbaChampId = state.data.urba.championships[0].id;
      }
      if (state.data && Array.isArray(state.data.competitions) && state.data.competitions.length && !state.standingsCompId) {
        const firstStd = state.data.competitions.find((c) => c.standings && c.standings.length);
        state.standingsCompId = (firstStd && firstStd.id) || state.data.competitions[0].id;
      }
      if (state.data && Array.isArray(state.data.teamsDirectory) && state.data.teamsDirectory.length && !state.cmpTeamA) {
        const arg = state.data.teamsDirectory.find((t) => norm(t.name) === 'argentina') || state.data.teamsDirectory[0];
        const nz = state.data.teamsDirectory.find((t) => norm(t.name) === 'new zealand') || state.data.teamsDirectory[1] || arg;
        state.cmpTeamA = arg.key;
        state.cmpTeamB = nz.key;
      }
      els.offlineBar.classList.add('hidden');
      render();
      overlayLiveFeeds();
    } catch (err) {
      state.syncError = `No se pudo sincronizar (${err.message})`;
      if (!state.data) {
        els.main.innerHTML = `<div class="empty-box">${esc(state.syncError)}. Revisá tu conexión y tocá Actualizar.</div>`;
      } else {
        els.offlineBar.classList.remove('hidden');
        render();
      }
    } finally {
      state.isSyncing = false;
      if (els.syncBar) els.syncBar.classList.add('hidden');
      if (els.refreshBtn) {
        els.refreshBtn.textContent = 'Actualizar';
        els.refreshBtn.disabled = false;
      }
    }
  }

  // ==================== NAVIGATION & DRAWER ====================
  const NAV_ITEMS = [
    { id: 'inicio', label: 'Inicio', group: 1, icon: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>' },
    { id: 'vivo', label: 'Partidos en vivo', group: 1, icon: '<circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/>' },
    { id: 'fixture', label: 'Fixture y resultados', group: 1, icon: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/>' },
    { id: 'tablas', label: 'Tabla de posiciones', group: 1, icon: '<path d="M4 6h16M4 12h16M4 18h10"/>' },
    { id: 'equipos', label: 'Equipos y planteles', group: 2, icon: '<path d="M12 2l7 4v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-4z"/>' },
    { id: 'comparacion', label: 'Comparación', group: 2, icon: '<path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01"/>' },
    { id: 'noticias', label: 'Noticias', group: 2, icon: '<path d="M4 5h16v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z"/><path d="M8 9h8M8 13h8M8 17h5"/>' },
    { id: 'configuracion', label: 'Configuración', group: 3, icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' }
  ];

  function renderDrawerHtml() {
    const liveCount = (state.data && state.data.statusCounts && state.data.statusCounts.live) || 0;
    const grp = (g) => NAV_ITEMS.filter((x) => x.group === g).map((item) => `
      <button class="drawer-item ${state.section === item.id ? 'active' : ''}" data-nav="${item.id}" type="button">
        <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">${item.icon}</svg>
        <span>${esc(item.label)}</span>
        ${item.id === 'vivo' && liveCount > 0 ? `<span class="drawer-badge">${liveCount}</span>` : ''}
      </button>`).join('');
    return `
      <div class="drawer-brand">
        <img src="./icons/icon-192.png" alt="Rugby Pro Max" />
        <div>
          <div class="drawer-brand-title">RUGBY PRO MAX</div>
          <div class="drawer-brand-sub">Edición Internacional · v4.0</div>
        </div>
      </div>
      ${grp(1)}
      <div class="drawer-divider"></div>
      ${grp(2)}
      <div class="drawer-divider"></div>
      ${grp(3)}`;
  }

  function setSection(sec) {
    state.section = sec;
    state.drawerOpen = false;
    if (els.mobileDrawerBackdrop) els.mobileDrawerBackdrop.classList.add('hidden');
    document.querySelectorAll('.bottom-nav [data-nav]').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === sec);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    render();
  }

  function toggleMobileDrawer(open) {
    state.drawerOpen = open != null ? open : !state.drawerOpen;
    if (els.mobileDrawerBackdrop) {
      els.mobileDrawerBackdrop.classList.toggle('hidden', !state.drawerOpen);
    }
  }

  // ==================== SHARED CARDS ====================
  function renderMatchCard(m) {
    const isLive = m.status === 'live';
    const isArg = Boolean(m.isArgentina) || isFavTeam(m.home.name) || isFavTeam(m.away.name);
    const hasScores = m.status !== 'scheduled' && m.home && m.away && m.home.score != null && m.away.score != null;
    const hScore = hasScores ? Number(m.home.score) : null;
    const aScore = hasScores ? Number(m.away.score) : null;
    const hWin = hasScores && hScore > aScore;
    const aWin = hasScores && aScore > hScore;
    const hMeta = findTeamMeta(m.home.name);
    const aMeta = findTeamMeta(m.away.name);
    const hFlag = m.home.flagUrl || (hMeta && hMeta.flagUrl) || '';
    const aFlag = m.away.flagUrl || (aMeta && aMeta.flagUrl) || '';
    const hCrest = m.home.crestUrl || (hMeta && hMeta.crestUrl) || '';
    const aCrest = m.away.crestUrl || (aMeta && aMeta.crestUrl) || '';
    const hCoachC = cleanCoach(m.home.coach);
    const aCoachC = cleanCoach(m.away.coach);
    const hSub = hCoachC ? `DT: ${hCoachC}` : (m.home.worldRank ? `Ranking #${m.home.worldRank}` : (hMeta && hMeta.division ? `URBA ${hMeta.division}` : ''));
    const aSub = aCoachC ? `DT: ${aCoachC}` : (m.away.worldRank ? `Ranking #${m.away.worldRank}` : (aMeta && aMeta.division ? `URBA ${aMeta.division}` : ''));
    const venueLabel = (m.venue && (m.venue.name || m.venue.city)) ? [m.venue.name, m.venue.city].filter(Boolean).join(', ') : (m.phase || 'Sede oficial');
    const stateClass = isLive ? 'state-live' : (m.status === 'scheduled' ? 'state-scheduled' : 'state-finished');
    const leagueTitle = m.phase ? `${m.leagueShort || m.leagueName} · ${m.phase}` : (m.leagueShort || m.leagueName);
    return `
      <button class="match-card ${isLive ? 'is-live' : ''} ${isArg ? 'is-arg' : ''}" data-match-id="${esc(m.id)}" type="button">
        <div class="card-kicker">
          <span class="kicker-league">${esc(leagueTitle)}</span>
          <span class="kicker-state ${stateClass}" ${isLive ? `data-live-clock="${esc(m.id)}"` : ''}>${esc(formatStatusLabel(m))}</span>
        </div>
        <div class="board-rows">
          <div class="board-row">
            <div class="team-left">
              ${renderTeamVisual(hCrest, hFlag, m.home.name)}
              <div class="team-info">
                <div class="team-name">${esc(m.home.name)}</div>
                ${hSub ? `<div class="team-sub">${esc(hSub)}</div>` : ''}
              </div>
            </div>
            <div class="row-score ${hWin ? 'win' : (!hasScores ? 'muted' : '')}">${hasScores ? esc(hScore) : '—'}</div>
          </div>
          <div class="board-row">
            <div class="team-left">
              ${renderTeamVisual(aCrest, aFlag, m.away.name)}
              <div class="team-info">
                <div class="team-name">${esc(m.away.name)}</div>
                ${aSub ? `<div class="team-sub">${esc(aSub)}</div>` : ''}
              </div>
            </div>
            <div class="row-score ${aWin ? 'win' : (!hasScores ? 'muted' : '')}">${hasScores ? esc(aScore) : '—'}</div>
          </div>
        </div>
        <div class="card-foot">
          <span class="foot-venue">${esc(venueLabel)}</span>
          <span class="foot-cta">${m.status === 'scheduled' && m.ts ? esc(countdownText(m.ts)) : 'Ficha Pro ›'}</span>
        </div>
      </button>`;
  }

  function renderNewsCard(n) {
    const hasImg = Boolean(n.imageUrl);
    return `
      <a class="news-card" href="${esc(n.url || '#')}" target="_blank" rel="noopener noreferrer">
        ${hasImg ? `<img class="news-img" src="${esc(n.imageUrl)}" alt="${esc(n.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none';" />` : ''}
        <div class="news-body">
          <div class="news-tag">${esc(n.topicLabel || 'Rugby Internacional')}${n.dateArg ? ` · ${esc(normalizeDateSlash(n.dateArg))}` : ''}</div>
          <div class="news-title">${esc(n.title)}</div>
          <p class="news-summary">${esc(n.summary || '')}</p>
        </div>
      </a>`;
  }

  // ==================== 8 SECTIONS (ANDROID 4.0 PARITY) ====================
  function renderInicio(d) {
    const matches = d.matches || [];
    const live = matches.filter((m) => m.status === 'live');
    const nowSec = Date.now() / 1000;
    const todayUpcoming = matches.filter((m) => m.status === 'scheduled' && m.ts && (m.ts - nowSec) > -1800 && (m.ts - nowSec) < 24 * 3600);
    const pumasXV = d.argentinaNextXV || matches.find((m) => m.isArgentina && m.group !== 'sevens' && m.status !== 'finished');
    const pumas7s = d.argentinaNext7s || matches.find((m) => m.isArgentina && m.group === 'sevens' && m.status !== 'finished');
    const coaches = (d.argentinaHub && d.argentinaHub.coaches) || { xv: 'Felipe Contepomi', sevens: 'Santiago Gómez Cora' };
    const topNews = (d.news || []).slice(0, 4);

    return `
      <section class="hero-banner">
        <img src="./assets/bg_rugby_action.jpg" alt="Rugby Pro Max 4.0" class="hero-banner-img" />
        <div class="hero-banner-scrim">
          <div>
            <div class="hero-eyebrow">Centro Internacional · Versión 4.0</div>
            <h1 class="hero-title">Rugby Pro Max</h1>
            <p class="hero-sub">Los Pumas XV (DT ${esc(coaches.xv)}) · Seven (DT ${esc(coaches.sevens)}) · URBA Buenos Aires &amp; Ligas Mundiales</p>
          </div>
          ${live.length ? `<div class="live-pill"><span class="live-dot"></span> ${live.length} EN VIVO</div>` : ''}
        </div>
      </section>

      <section class="glass-card ${live.length ? 'accent' : ''}" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
        <div>
          <div style="font-weight:700;font-size:0.98rem;">${live.length ? `${live.length} partidos jugándose ahora` : 'Jornada de hoy'}</div>
          <div style="font-size:0.8rem;color:var(--text-dim);margin-top:2px;">
            ${todayUpcoming.length ? `${todayUpcoming.length} partidos programados próximos` : (live.length ? 'Sincronización automática cada 5s con reloj al segundo' : `Seguimiento automático cada ${state.config.liveRefreshSec}s · Equipo favorito: ${esc(state.config.favoriteTeam)}`)}
          </div>
        </div>
        <button class="action-btn ${live.length ? 'primary' : ''}" data-nav="${live.length ? 'vivo' : 'fixture'}" type="button">
          ${live.length ? 'Ver En Vivo ›' : 'Ver Fixture ›'}
        </button>
      </section>

      <div class="section-head">
        <h2 class="section-title">Agenda Selección Argentina</h2>
        <span class="section-sub">XV &amp; HSBC SVNS 7s</span>
      </div>
      <div class="two-col-grid">
        ${pumasXV ? renderMatchCard(pumasXV) : '<div class="empty-box">Sin próximo partido programado de Los Pumas XV</div>'}
        ${pumas7s ? renderMatchCard(pumas7s) : '<div class="empty-box">Sin próximo partido programado de Los Pumas 7s</div>'}
      </div>

      <div class="section-head">
        <h2 class="section-title">Acceso Rápido</h2>
        <span class="section-sub">Navegación Pro Max 4.0</span>
      </div>
      <div class="quick-grid">
        <button class="quick-card" data-nav="vivo" type="button">
          <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/></svg>
          <span>En Vivo (${live.length})</span>
        </button>
        <button class="quick-card" data-nav="tablas" type="button">
          <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
          <span>Tablas &amp; URBA</span>
        </button>
        <button class="quick-card" data-nav="comparacion" type="button">
          <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01"/></svg>
          <span>Comparación</span>
        </button>
        <button class="quick-card" data-nav="configuracion" type="button">
          <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16"/></svg>
          <span>Apps &amp; Ajustes</span>
        </button>
      </div>

      ${live.length ? `
        <div class="section-head">
          <h2 class="section-title">En Cancha Ahora</h2>
          <button class="action-btn" data-nav="vivo" type="button">Ver todos ›</button>
        </div>
        <div class="cards-grid">${live.slice(0, 6).map(renderMatchCard).join('')}</div>` : ''}

      <div class="section-head">
        <h2 class="section-title">Últimas Noticias</h2>
        <button class="action-btn" data-nav="noticias" type="button">Ver todas ›</button>
      </div>
      <div class="news-grid">${topNews.map(renderNewsCard).join('')}</div>`;
  }

  function renderVivo(d) {
    const live = (d.matches || []).filter((m) => m.status === 'live');
    return `
      <section class="glass-card ${live.length ? 'accent' : ''}" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
        <div>
          <div class="hero-eyebrow" style="margin-bottom:2px;">Centro En Vivo al Segundo</div>
          <h1 class="section-title">Partidos en Vivo (${live.length})</h1>
          <div class="section-sub">Reloj oficial sincronizado cada 5s · Tocá cualquier partido para ver tries, estadísticas, árbitros, camisetas y clima del estadio</div>
        </div>
        ${live.length ? `<div class="live-pill"><span class="live-dot"></span> SINCRONIZANDO 5s</div>` : ''}
      </section>
      ${live.length
        ? `<div class="cards-grid">${live.map(renderMatchCard).join('')}</div>`
        : `<div class="empty-box">
             <p style="margin-bottom:12px;">No hay partidos disputándose en este exacto momento.</p>
             <button class="action-btn primary" data-nav="fixture" type="button">Explorar Fixture y Próximos Kickoffs ›</button>
           </div>`}`;
  }

  function renderFixture(d) {
    const all = d.matches || [];
    const comps = d.competitions || [];
    const groupFiltered = all.filter((m) => {
      if (state.fixtureGroup === 'arg') return m.isArgentina;
      if (state.fixtureGroup === 'cat-selecciones') return m.category === 'Selecciones';
      if (state.fixtureGroup === 'cat-clubes') return m.category === 'Clubes';
      if (state.fixtureGroup === 'cat-copas') return m.category === 'Copas';
      return true;
    });
    const compFiltered = state.fixtureCompId === 'all'
      ? groupFiltered
      : groupFiltered.filter((m) => m.compId === state.fixtureCompId || m.leagueId === state.fixtureCompId);
    const statusFiltered = state.fixtureStatus === 'all'
      ? compFiltered
      : compFiltered.filter((m) => m.status === state.fixtureStatus);
    const q = norm(state.fixtureSearch);
    const finalMatches = statusFiltered.filter((m) => {
      if (!q) return true;
      return norm(`${m.home.name} ${m.away.name} ${m.leagueName} ${m.phase} ${(m.venue && m.venue.city) || ''}`).includes(q);
    });
    const ordered = [...finalMatches].sort((a, b) => {
      const rank = (x) => (x.status === 'live' ? 0 : (x.status === 'scheduled' ? 1 : 2));
      const dRank = rank(a) - rank(b);
      if (dRank !== 0) return dRank;
      return a.status === 'finished' ? (b.ts || 0) - (a.ts || 0) : (a.ts || 0) - (b.ts || 0);
    });

    const groups = [
      ['all', 'Todos'],
      ['arg', 'Argentina / Pumas'],
      ['cat-selecciones', 'Selecciones'],
      ['cat-clubes', 'Clubes'],
      ['cat-copas', 'Copas']
    ];
    const statuses = [
      ['all', 'Todos'],
      ['live', 'En Vivo'],
      ['scheduled', 'Programados'],
      ['finished', 'Finalizados']
    ];

    return `
      <div class="section-head">
        <h1 class="section-title">Fixture y Resultados</h1>
        <span class="section-sub">${ordered.length} partidos · Fechas en dd/MM/yyyy ART</span>
      </div>
      <div class="filter-scroll">
        ${groups.map(([id, lbl]) => `<button class="seg-tab ${state.fixtureGroup === id ? 'active' : ''}" data-fg="${id}" type="button">${esc(lbl)}</button>`).join('')}
      </div>
      <div class="comp-rail">
        <button class="comp-btn ${state.fixtureCompId === 'all' ? 'active' : ''}" data-fc="all" type="button">
          <div class="comp-btn-title">Todas las competencias</div>
          <div class="comp-btn-meta">${groupFiltered.length} partidos</div>
        </button>
        ${comps.map((c) => `
          <button class="comp-btn ${state.fixtureCompId === c.id ? 'active' : ''}" data-fc="${esc(c.id)}" type="button">
            <div class="comp-btn-title">${esc(c.short || c.name)}</div>
            <div class="comp-btn-meta">${esc(c.category || '')}</div>
          </button>`).join('')}
      </div>
      <div class="sub-seg">
        ${statuses.map(([id, lbl]) => `<button class="sub-btn ${state.fixtureStatus === id ? 'active' : ''}" data-fs="${id}" type="button">${esc(lbl)}</button>`).join('')}
      </div>
      <input id="fixtureSearchInput" class="search-box" type="search" value="${esc(state.fixtureSearch)}" placeholder="Buscar equipo, club, torneo o estadio..." />
      ${ordered.length
        ? `<div class="cards-grid">${ordered.slice(0, 90).map(renderMatchCard).join('')}</div>`
        : `<div class="empty-box">No se encontraron partidos con los filtros actuales.</div>`}`;
  }

  function renderTablas(d) {
    const compsWithStandings = (d.competitions || []).filter((c) => c.standings && c.standings.length);
    const urba = d.urba || {};
    const urbaChamps = urba.championships || [];

    const modeTabs = `
      <div class="sub-seg">
        <button class="sub-btn ${state.standingsMode === 'intl' ? 'active' : ''}" data-std-mode="intl" type="button">Torneos Internacionales (${compsWithStandings.length})</button>
        <button class="sub-btn ${state.standingsMode === 'urba' ? 'active' : ''}" data-std-mode="urba" type="button">URBA Buenos Aires (${urbaChamps.length})</button>
      </div>`;

    if (state.standingsMode === 'urba') {
      const activeChamp = urbaChamps.find((c) => c.id === state.urbaChampId) || urbaChamps[0];
      const rows = (activeChamp && activeChamp.standings ? activeChamp.standings : []).map((r) => `
        <tr class="${r.pos === 4 ? 'playoff-cut' : ''} ${isFavTeam(r.name) ? 'fav-row' : ''}" data-urba-club-id="${r.clubId}" style="cursor:pointer;">
          <td class="mono-num" style="color:${r.pos <= 4 ? 'var(--gold)' : 'var(--text-dim)'};font-weight:700;">${r.pos}</td>
          <td>
            <div style="display:flex;align-items:center;gap:9px;min-width:140px;">
              ${renderTeamVisual(r.crestUrl, '', r.name, 'sm')}
              <span style="font-weight:600;">${esc(r.name)}</span>
            </div>
          </td>
          <td class="mono-num" style="font-weight:700;color:var(--gold);">${r.pts}</td>
          <td class="mono-num">${r.played}</td>
          <td class="mono-num">${r.won}</td>
          <td class="mono-num">${r.lost}</td>
          <td class="mono-num">${r.pf - r.pc >= 0 ? '+' : ''}${r.pf - r.pc}</td>
          <td class="mono-num">${r.bonus}</td>
        </tr>`).join('');

      return `
        <div class="section-head">
          <h1 class="section-title">Tablas de Posiciones</h1>
          <span class="section-sub">URBA Oficial · Top 14 a Desarrollo</span>
        </div>
        ${modeTabs}
        <div class="filter-scroll">
          ${urbaChamps.map((c) => `<button class="seg-tab ${activeChamp && c.id === activeChamp.id ? 'active' : ''}" data-uc="${c.id}" type="button">${esc(c.short)}</button>`).join('')}
        </div>
        ${activeChamp ? `
          <div class="table-wrap">
            <table class="rank-table">
              <thead><tr><th>#</th><th>Club</th><th>Pts</th><th>PJ</th><th>G</th><th>P</th><th>Dif</th><th>B</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>` : '<div class="empty-box">Sin tablas URBA disponibles.</div>'}`;
    }

    const activeComp = compsWithStandings.find((c) => c.id === state.standingsCompId) || compsWithStandings[0];
    const intlRows = (activeComp && activeComp.standings ? activeComp.standings : []).map((r) => `
      <tr class="${isFavTeam(r.teamName || r.name) ? 'fav-row' : ''}">
        <td class="mono-num" style="color:${r.pos <= 4 ? 'var(--gold)' : 'var(--text-dim)'};font-weight:700;">${r.pos}</td>
        <td>
          <div style="display:flex;align-items:center;gap:9px;min-width:140px;">
            ${renderTeamVisual(r.crestUrl, r.flagUrl, r.teamName || r.name, 'sm')}
            <span style="font-weight:600;">${esc(r.teamName || r.name)}</span>
          </div>
        </td>
        <td class="mono-num" style="font-weight:700;color:var(--gold);">${r.pts}</td>
        <td class="mono-num">${r.played}</td>
        <td class="mono-num">${r.won}</td>
        <td class="mono-num">${r.drawn || 0}</td>
        <td class="mono-num">${r.lost}</td>
        <td class="mono-num">${(r.diff != null ? r.diff : (r.pf - r.pc)) >= 0 ? '+' : ''}${r.diff != null ? r.diff : (r.pf - r.pc)}</td>
      </tr>`).join('');

    return `
      <div class="section-head">
        <h1 class="section-title">Tablas de Posiciones</h1>
        <span class="section-sub">Ligas &amp; Copas Internacionales · Favorito resaltado: ${esc(state.config.favoriteTeam)}</span>
      </div>
      ${modeTabs}
      <div class="comp-rail">
        ${compsWithStandings.map((c) => `
          <button class="comp-btn ${activeComp && c.id === activeComp.id ? 'active' : ''}" data-sc="${esc(c.id)}" type="button">
            <div class="comp-btn-title">${esc(c.short || c.name)}</div>
            <div class="comp-btn-meta">${esc(c.category || '')} · ${c.standings.length} eq</div>
          </button>`).join('')}
      </div>
      ${activeComp ? `
        <div class="table-wrap">
          <table class="rank-table">
            <thead><tr><th>#</th><th>Equipo</th><th>Pts</th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>Dif</th></tr></thead>
            <tbody>${intlRows}</tbody>
          </table>
        </div>` : '<div class="empty-box">No hay tablas internacionales disponibles.</div>'}`;
  }

  function renderEquipos(d) {
    const dir = d.teamsDirectory || [];
    const urbaClubs = (d.urba && d.urba.clubs) || [];
    const rankings = d.rankings || { men: [], women: [] };
    const q = norm(state.teamsSearch);

    const subTabs = [
      ['all', `Todos (${dir.length})`],
      ['urba', `URBA (${urbaClubs.length})`],
      ['ranking', 'Ranking Mundial'],
      ['players', 'Buscar Jugadores']
    ];

    let body = '';
    if (state.teamsSubTab === 'ranking') {
      const list = rankings[state.rankGender] || [];
      body = `
        <div class="sub-seg">
          <button class="sub-btn ${state.rankGender === 'men' ? 'active' : ''}" data-rg="men" type="button">Masculino</button>
          <button class="sub-btn ${state.rankGender === 'women' ? 'active' : ''}" data-rg="women" type="button">Femenino</button>
        </div>
        <div class="table-wrap">
          <table class="rank-table">
            <thead><tr><th>#</th><th>Selección</th><th>Puntos</th></tr></thead>
            <tbody>
              ${list.map((r) => `
                <tr class="${isFavTeam(r.team) ? 'fav-row' : ''}">
                  <td class="mono-num" style="color:${r.pos <= 4 ? 'var(--gold)' : 'var(--text-dim)'};font-weight:700;">${r.pos}</td>
                  <td>
                    <div style="display:flex;align-items:center;gap:9px;">
                      ${renderTeamVisual(r.crestUrl, r.flagUrl, r.team, 'sm')}
                      <span style="font-weight:600;">${esc(r.team)}</span>
                    </div>
                  </td>
                  <td class="mono-num" style="font-weight:700;color:var(--gold);">${Number(r.points || 0).toFixed(2)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (state.teamsSubTab === 'urba') {
      const filtered = urbaClubs.filter((c) => !q || norm(`${c.name} ${c.division} ${c.sede} ${c.cancha}`).includes(q));
      body = `
        <input id="teamsSearchInput" class="search-box" type="search" value="${esc(state.teamsSearch)}" placeholder="Buscar club de Buenos Aires, división o cancha..." />
        <div class="dir-grid">
          ${filtered.map((c) => `
            <button class="team-card" data-urba-club-id="${c.id}" type="button">
              ${renderTeamVisual(c.crestUrl, '', c.name, 'lg')}
              <div class="team-info">
                <div class="team-name">${esc(c.name)}</div>
                <div class="team-sub" style="color:var(--gold);">${esc(c.division)}${c.standingsPos ? ` · #${c.standingsPos} (${c.pts} pts)` : ''}</div>
                <div class="team-sub">${esc(c.cancha || c.sede || 'Buenos Aires')}</div>
              </div>
            </button>`).join('')}
        </div>`;
    } else if (state.teamsSubTab === 'players') {
      const entries = [];
      for (const t of dir) {
        const kit = t.homeKit || t.kit || null;
        for (const p of (t.roster || [])) {
          if (!q || norm(`${p.name} ${p.position} ${t.name}`).includes(q)) {
            entries.push({ teamKey: t.key, teamName: t.name, kit, p });
          }
        }
      }
      body = `
        <input id="teamsSearchInput" class="search-box" type="search" value="${esc(state.teamsSearch)}" placeholder="Buscar jugador por nombre, posición o selección/club..." />
        <div class="section-sub">${entries.length} jugadores encontrados</div>
        <div class="players-grid">
          ${entries.slice(0, 60).map((e) => `
            <button class="player-tile" data-player-team="${esc(e.teamKey)}" data-player-name="${esc(e.p.name)}" type="button">
              ${renderPlayerMedallion(e.p, e.kit, false)}
              <div class="team-info">
                <div class="team-name">${esc(e.p.name)}</div>
                <div class="team-sub" style="color:var(--gold);">${esc(e.p.position || 'Jugador')} · ${esc(e.teamName)}</div>
              </div>
            </button>`).join('')}
        </div>`;
    } else {
      const filtered = dir.filter((t) => !q || norm(`${t.name} ${(t.leagues || []).join(' ')} ${t.coach} ${t.stadium}`).includes(q));
      body = `
        <input id="teamsSearchInput" class="search-box" type="search" value="${esc(state.teamsSearch)}" placeholder="Buscar selección, franquicia o club internacional..." />
        <div class="dir-grid">
          ${filtered.slice(0, 90).map((t) => `
            <button class="team-card" data-dir-key="${esc(t.key)}" type="button">
              ${renderTeamVisual(t.crestUrl, t.flagUrl, t.name, 'lg')}
              <div class="team-info">
                <div class="team-name">${esc(t.name)}</div>
                <div class="team-sub" style="color:var(--gold);">${t.worldRank ? `Rank #${t.worldRank} · ` : ''}${esc((t.leagues || []).slice(0, 2).join(' · ') || 'Rugby Oficial')}</div>
                <div class="team-sub">${cleanCoach(t.coach) ? `DT: ${esc(cleanCoach(t.coach))}` : esc(t.stadium || 'Sede oficial')}</div>
              </div>
            </button>`).join('')}
        </div>`;
    }

    return `
      <div class="section-head">
        <h1 class="section-title">Equipos, Planteles y Jugadores</h1>
        <span class="section-sub">Camisetas oficiales, estadísticas y fichas biométricas</span>
      </div>
      <div class="filter-scroll">
        ${subTabs.map(([id, lbl]) => `<button class="seg-tab ${state.teamsSubTab === id ? 'active' : ''}" data-ts="${id}" type="button">${esc(lbl)}</button>`).join('')}
      </div>
      ${body}`;
  }

  function renderComparacion(d) {
    const dir = d.teamsDirectory || [];
    const matches = d.matches || [];
    const modeTabs = `
      <div class="sub-seg">
        <button class="sub-btn ${state.compareMode === 'teams' ? 'active' : ''}" data-cmp-mode="teams" type="button">Equipos y Clubes</button>
        <button class="sub-btn ${state.compareMode === 'players' ? 'active' : ''}" data-cmp-mode="players" type="button">Jugadores</button>
      </div>`;

    if (state.compareMode === 'players') {
      const allPlayers = [];
      for (const t of dir) {
        const kit = t.homeKit || t.kit || null;
        for (const p of (t.roster || [])) {
          allPlayers.push({ id: `${t.key}::${p.name}`, label: `${p.name} (${t.name})`, team: t, p, kit });
        }
      }
      if (!allPlayers.length) {
        return `<h1 class="section-title">Comparación</h1>${modeTabs}<div class="empty-box">No hay planteles cargados para comparar jugadores.</div>`;
      }
      const leftObj = allPlayers.find((x) => x.id === state.cmpPlayerA) || allPlayers[0];
      const rightObj = allPlayers.find((x) => x.id === state.cmpPlayerB) || allPlayers[Math.min(1, allPlayers.length - 1)];
      const rows = [
        ['Equipo', leftObj.team.name, rightObj.team.name],
        ['Posición', leftObj.p.position || 'N/D', rightObj.p.position || 'N/D'],
        ['Camiseta', `#${leftObj.p.jersey || '-'}`, `#${rightObj.p.jersey || '-'}`],
        ['Edad', leftObj.p.age ? `${leftObj.p.age} años` : 'N/D', rightObj.p.age ? `${rightObj.p.age} años` : 'N/D'],
        ['Altura', leftObj.p.height || 'N/D', rightObj.p.height || 'N/D'],
        ['Peso', leftObj.p.weight || 'N/D', rightObj.p.weight || 'N/D'],
        ['Caps int.', leftObj.p.caps ?? 'N/D', rightObj.p.caps ?? 'N/D'],
        ['Tries', leftObj.p.tries ?? 'N/D', rightObj.p.tries ?? 'N/D'],
        ['Puntos', leftObj.p.points ?? 'N/D', rightObj.p.points ?? 'N/D'],
        ['Tackles', leftObj.p.tackles ?? 'N/D', rightObj.p.tackles ?? 'N/D']
      ];
      return `
        <div class="section-head"><h1 class="section-title">Comparación Cara a Cara</h1><span class="section-sub">Biometría y rendimiento</span></div>
        ${modeTabs}
        <div class="two-col-grid">
          <div class="glass-card">
            <label class="section-sub">Jugador A</label>
            <select id="cmpPlayerASelect" class="select-box" style="margin-top:6px;">
              ${allPlayers.slice(0, 220).map((x) => `<option value="${esc(x.id)}" ${x.id === leftObj.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}
            </select>
            <div style="display:flex;align-items:center;gap:10px;margin-top:12px;">
              ${renderPlayerMedallion(leftObj.p, leftObj.kit, false)}
              <div><div style="font-weight:700;">${esc(leftObj.p.name)}</div><div class="section-sub">${esc(leftObj.team.name)}</div></div>
            </div>
          </div>
          <div class="glass-card">
            <label class="section-sub">Jugador B</label>
            <select id="cmpPlayerBSelect" class="select-box" style="margin-top:6px;">
              ${allPlayers.slice(0, 220).map((x) => `<option value="${esc(x.id)}" ${x.id === rightObj.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}
            </select>
            <div style="display:flex;align-items:center;gap:10px;margin-top:12px;">
              ${renderPlayerMedallion(rightObj.p, rightObj.kit, false)}
              <div><div style="font-weight:700;">${esc(rightObj.p.name)}</div><div class="section-sub">${esc(rightObj.team.name)}</div></div>
            </div>
          </div>
        </div>
        <div class="glass-card">
          ${rows.map(([lbl, a, b]) => `<div class="player-row"><span class="mono-num" style="font-weight:700;color:var(--green);">${esc(a)}</span><span style="color:var(--text-dim);font-size:0.78rem;">${esc(lbl)}</span><span class="mono-num" style="font-weight:700;color:var(--gold);">${esc(b)}</span></div>`).join('')}
        </div>`;
    }

    const leftT = dir.find((t) => t.key === state.cmpTeamA) || dir[0];
    const rightT = dir.find((t) => t.key === state.cmpTeamB) || dir[1] || dir[0];
    if (!leftT || !rightT) return `<div class="empty-box">Sin equipos para comparar.</div>`;
    const h2h = matches.filter((m) =>
      m.status === 'finished' &&
      ((norm(m.home.name) === norm(leftT.name) && norm(m.away.name) === norm(rightT.name)) ||
       (norm(m.home.name) === norm(rightT.name) && norm(m.away.name) === norm(leftT.name)))
    );
    let leftWins = 0, rightWins = 0, draws = 0;
    for (const m of h2h) {
      const hs = Number(m.home.score || 0), as = Number(m.away.score || 0);
      if (hs === as) draws++;
      else if ((norm(m.home.name) === norm(leftT.name) && hs > as) || (norm(m.away.name) === norm(leftT.name) && as > hs)) leftWins++;
      else rightWins++;
    }
    const tRows = [
      ['World Rugby Rank', leftT.worldRank ? `#${leftT.worldRank}` : 'Club', rightT.worldRank ? `#${rightT.worldRank}` : 'Club'],
      ['Head Coach', cleanCoach(leftT.coach) || 'Oficial', cleanCoach(rightT.coach) || 'Oficial'],
      ['Estadio', leftT.stadium || 'Sede oficial', rightT.stadium || 'Sede oficial'],
      ['Plantel', (leftT.roster && leftT.roster.length) || '—', (rightT.roster && rightT.roster.length) || '—'],
      ['Victorias H2H recientes', leftWins, rightWins]
    ];

    return `
      <div class="section-head"><h1 class="section-title">Comparación Cara a Cara</h1><span class="section-sub">Equipos, ranking e historial directo</span></div>
      ${modeTabs}
      <div class="two-col-grid">
        <div class="glass-card">
          <label class="section-sub">Equipo A</label>
          <select id="cmpTeamASelect" class="select-box" style="margin-top:6px;">
            ${dir.map((t) => `<option value="${esc(t.key)}" ${t.key === leftT.key ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select>
          <div style="display:flex;align-items:center;gap:10px;margin-top:12px;">
            ${renderTeamVisual(leftT.crestUrl, leftT.flagUrl, leftT.name, 'lg')}
            <div><div style="font-weight:700;">${esc(leftT.name)}</div><div class="section-sub">${esc((leftT.leagues || [])[0] || '')}</div></div>
          </div>
        </div>
        <div class="glass-card">
          <label class="section-sub">Equipo B</label>
          <select id="cmpTeamBSelect" class="select-box" style="margin-top:6px;">
            ${dir.map((t) => `<option value="${esc(t.key)}" ${t.key === rightT.key ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select>
          <div style="display:flex;align-items:center;gap:10px;margin-top:12px;">
            ${renderTeamVisual(rightT.crestUrl, rightT.flagUrl, rightT.name, 'lg')}
            <div><div style="font-weight:700;">${esc(rightT.name)}</div><div class="section-sub">${esc((rightT.leagues || [])[0] || '')}</div></div>
          </div>
        </div>
      </div>
      <div class="glass-card">
        <div style="font-weight:700;color:var(--gold);margin-bottom:8px;">Historial directo reciente (${h2h.length} cruces · ${draws} empates)</div>
        ${tRows.map(([lbl, a, b]) => `<div class="player-row"><span style="font-weight:700;color:var(--green);">${esc(a)}</span><span style="color:var(--text-dim);font-size:0.78rem;">${esc(lbl)}</span><span style="font-weight:700;color:var(--gold);">${esc(b)}</span></div>`).join('')}
      </div>
      ${h2h.length ? `<div class="cards-grid">${h2h.slice(0, 6).map(renderMatchCard).join('')}</div>` : ''}`;
  }

  function renderNoticias(d) {
    const news = d.news || [];
    const q = norm(state.newsSearch);
    const cats = ['all', 'Los Pumas', 'Seven / SVNS', 'URBA', 'Internacional'];
    const filtered = news.filter((n) => {
      const cat = String(n.topicLabel || n.category || 'Internacional');
      const okCat = state.newsCat === 'all' || norm(cat).includes(norm(state.newsCat));
      const okQ = !q || norm(`${n.title} ${n.summary} ${cat}`).includes(q);
      return okCat && okQ;
    });
    return `
      <div class="section-head">
        <h1 class="section-title">Noticias de Rugby</h1>
        <span class="section-sub">${filtered.length} notas oficiales actualizadas en tiempo real</span>
      </div>
      <div class="filter-scroll">
        ${cats.map((c) => `<button class="seg-tab ${state.newsCat === c ? 'active' : ''}" data-nc="${esc(c)}" type="button">${c === 'all' ? 'Todas' : esc(c)}</button>`).join('')}
      </div>
      <input id="newsSearchInput" class="search-box" type="search" value="${esc(state.newsSearch)}" placeholder="Buscar noticias de Los Pumas, URBA, Seven o torneos..." />
      ${filtered.length ? `<div class="news-grid">${filtered.slice(0, 40).map(renderNewsCard).join('')}</div>` : '<div class="empty-box">No hay noticias que coincidan con tu búsqueda.</div>'}`;
  }

  function renderConfiguracion() {
    const themes = [['dark', 'Oscuro'], ['light', 'Claro'], ['auto', 'Automático']];
    const freqs = [15, 30, 60];
    return `
      <div class="section-head">
        <h1 class="section-title">Configuración &amp; Descargas</h1>
        <span class="section-sub">Rugby Pro Max ${APP_VERSION}</span>
      </div>

      <div class="glass-card gold-accent">
        <div style="font-weight:700;color:var(--gold);font-size:1rem;margin-bottom:4px;">Instalar o Descargar Rugby Pro Max 4.0</div>
        <div style="font-size:0.82rem;color:var(--text-dim);margin-bottom:12px;">
          Llevá la última versión 4.0 en tu teléfono Android, iPhone o como App Web instalable directa.
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:9px;">
          <button id="settingsInstallPwaBtn" class="action-btn primary" type="button">Instalar App Web 4.0</button>
          <a href="${WEB_ZIP_URL}" download="Rugby-Pro-Max-Web.zip" class="action-btn">Descargar Web Portable (.ZIP v4.0)</a>
          <a href="${APK_URL}" download="Rugby-Pro-Max.apk" class="action-btn gold">Descargar Android (.APK v4.0)</a>
          <a href="${IPA_URL}" download="Rugby-Pro-Max-iOS.ipa" class="action-btn">Descargar iPhone (.IPA v4.0)</a>
        </div>
      </div>

      <div class="glass-card">
        <div style="font-weight:700;color:var(--green);margin-bottom:10px;">Apariencia y Equipo Favorito</div>
        <div class="sub-seg" style="margin-bottom:12px;">
          ${themes.map(([id, lbl]) => `<button class="sub-btn ${state.config.themeMode === id ? 'active' : ''}" data-cfg-theme="${id}" type="button">${esc(lbl)}</button>`).join('')}
        </div>
        <label class="section-sub">Equipo favorito (resaltado automático en tablas y partidos)</label>
        <input id="favTeamInput" class="search-box" style="margin-top:6px;" type="text" value="${esc(state.config.favoriteTeam)}" placeholder="Ej: Argentina, Newman, SIC, Hindú..." />
      </div>

      <div class="glass-card">
        <div style="font-weight:700;color:var(--gold);margin-bottom:4px;">Frecuencia de Actualización</div>
        <div class="section-sub" style="margin-bottom:10px;">Con partidos activos en vivo, el marcador y cronómetro sincronizan automáticamente cada 5 segundos.</div>
        <div class="sub-seg">
          ${freqs.map((s) => `<button class="sub-btn ${state.config.liveRefreshSec === s ? 'active' : ''}" data-cfg-freq="${s}" type="button">Cada ${s}s</button>`).join('')}
        </div>
      </div>

      <div class="glass-card">
        <div style="font-weight:700;margin-bottom:4px;">Experiencia Inicial</div>
        <div class="section-sub" style="margin-bottom:10px;">Podés recorrer las diapositivas de bienvenida de Rugby Pro Max 4.0 y elegir tu equipo favorito.</div>
        <button id="replayOnboardingBtn" class="action-btn" type="button">Ver guía de bienvenida 4.0</button>
      </div>

      <div class="glass-card">
        <div style="font-weight:700;margin-bottom:4px;">Privacidad y Seguridad</div>
        <div style="font-size:0.82rem;color:var(--text-dim);line-height:1.45;">
          Rugby Pro Max no recolecta datos personales, ubicación ni analíticas externas. Toda preferencia permanece exclusivamente en tu dispositivo.
        </div>
      </div>`;
  }

  // ==================== DETAIL SHEETS (MATCH, TEAM, PLAYER) ====================
  function openMatchSheet(matchId, forcedTab, skipEnrich = false) {
    if (!state.data) return;
    const m = (state.data.matches || []).find((x) => x.id === matchId);
    if (!m) return;
    state.sheetMatchId = matchId;
    if (forcedTab) state.sheetTab = forcedTab;

    if (!skipEnrich) enrichMatchDetails(m);

    const isLive = m.status === 'live';
    const hasScores = m.status !== 'scheduled' && m.home.score != null && m.away.score != null;
    const scoreMain = hasScores ? `${m.home.score} — ${m.away.score}` : 'vs';
    const scoreSub = isLive ? computeLiveLabel(m) : (m.status === 'finished' ? 'Finalizado' : normalizeDateSlash(m.dateArg, m.ts));
    const hMeta = findTeamMeta(m.home.name);
    const aMeta = findTeamMeta(m.away.name);
    const hKits = getTeamKits(m.home.name);
    const aKits = getTeamKits(m.away.name);
    const hKit = m.homeKit || hKits.homeKit;
    const aKit = m.awayKit || aKits.awayKit || aKits.homeKit;
    const hCrest = m.home.crestUrl || (hMeta && hMeta.crestUrl) || '';
    const aCrest = m.away.crestUrl || (aMeta && aMeta.crestUrl) || '';
    const hFlag = m.home.flagUrl || (hMeta && hMeta.flagUrl) || '';
    const aFlag = m.away.flagUrl || (aMeta && aMeta.flagUrl) || '';
    const city = (m.venue && (m.venue.city || m.venue.name)) || '';
    const weather = state.weatherCache[`${norm(city)}|${m.dayArg || ''}`];
    const hLineup = (m.home.lineup && m.home.lineup.length) ? m.home.lineup : ((hMeta && hMeta.roster) || []);
    const aLineup = (m.away.lineup && m.away.lineup.length) ? m.away.lineup : ((aMeta && aMeta.roster) || []);

    let tabBody = '';
    if (state.sheetTab === 'formaciones') {
      const sideList = state.lineupSide === 'home' ? hLineup : aLineup;
      const sideTeam = state.lineupSide === 'home' ? m.home.name : m.away.name;
      const sideKit = state.lineupSide === 'home' ? hKit : aKit;
      tabBody = `
        <div class="sub-seg">
          <button class="sub-btn ${state.lineupSide === 'home' ? 'active' : ''}" data-lineup-side="home" type="button">${esc(m.home.name)} (${hLineup.length})</button>
          <button class="sub-btn ${state.lineupSide === 'away' ? 'active' : ''}" data-lineup-side="away" type="button">${esc(m.away.name)} (${aLineup.length})</button>
        </div>
        ${sideList.length ? `
          <div class="players-grid">
            ${sideList.map((p) => `
              <button class="player-tile" data-match-player="${esc(p.name)}" data-player-side="${state.lineupSide}" type="button">
                ${renderPlayerMedallion(p, sideKit, false)}
                <div class="team-info">
                  <div class="team-name">${esc(p.name)}${p.captain ? ' (C)' : ''}</div>
                  <div class="team-sub">${esc(p.position || (p.starter ? 'Titular' : 'Suplente'))}${p.caps ? ` · ${p.caps} caps` : ''}</div>
                </div>
              </button>`).join('')}
          </div>` : `<div class="empty-box">Formación oficial de ${esc(sideTeam)} pendiente de confirmación (se publica ~30m antes del kickoff).</div>`}`;
    } else if (state.sheetTab === 'eventos') {
      const sc = m.scoring || [];
      const st = m.liveStats;
      const statBars = st ? [
        ['Posesión (%)', st.possessionHomePct, st.possessionAwayPct],
        ['Territorio (%)', st.territoryHomePct, st.territoryAwayPct],
        ['Tackles', st.tacklesHome, st.tacklesAway],
        ['Lineouts ganados', st.lineoutsWonHome, st.lineoutsWonAway],
        ['Scrums ganados', st.scrumsWonHome, st.scrumsWonAway],
        ['Penales concedidos', st.penaltiesHome, st.penaltiesAway],
        ['Metros ganados', st.metresHome, st.metresAway]
      ].filter((r) => r[1] != null && r[2] != null) : [];
      tabBody = `
        <div class="sheet-section">
          <h3>Cronología del Partido</h3>
          ${sc.length ? sc.map((s) => `
            <div class="player-row">
              <span><strong>${esc(s.type)}</strong> · ${esc(s.player || s.teamName)} <span style="color:var(--text-dim);">(${esc(s.teamName)})</span></span>
              <span class="mono-num" style="color:var(--gold);font-weight:700;">${esc(s.minute || '')}</span>
            </div>`).join('') : '<div class="section-sub">Aún no hay eventos registrados en la cronología.</div>'}
        </div>
        <div class="sheet-section">
          <h3>Estadísticas del Encuentro</h3>
          ${statBars.length ? statBars.map(([lbl, hv, av]) => {
            const tot = Math.max(1, Number(hv) + Number(av));
            const lp = Math.round((Number(hv) / tot) * 100);
            return `<div class="stat-bar-row">
              <div class="stat-bar-head"><span class="mono-num" style="color:var(--green);">${esc(hv)}</span><span style="color:var(--text-dim);">${esc(lbl)}</span><span class="mono-num" style="color:var(--gold);">${esc(av)}</span></div>
              <div class="stat-bar-track"><div class="stat-bar-left" style="width:${lp}%;"></div><div class="stat-bar-right" style="width:${100 - lp}%;"></div></div>
            </div>`;
          }).join('') : '<div class="section-sub">Las estadísticas en cancha estarán disponibles al iniciarse el encuentro.</div>'}
        </div>`;
    } else if (state.sheetTab === 'envivo') {
      const relNews = (state.data.news || []).filter((n) => {
        const txt = norm(`${n.title} ${n.summary}`);
        return txt.includes(norm(m.home.name)) || txt.includes(norm(m.away.name));
      }).slice(0, 4);
      tabBody = `
        <div class="sheet-section">
          <h3>Cobertura y Contexto</h3>
          <div class="player-row"><span>Competencia</span><span>${esc(m.leagueName)}${m.phase ? ` · ${esc(m.phase)}` : ''}</span></div>
          <div class="player-row"><span>Estado actual</span><span style="color:var(--gold);font-weight:700;">${esc(formatStatusLabel(m))}</span></div>
        </div>
        ${relNews.length ? `<div class="news-grid">${relNews.map(renderNewsCard).join('')}</div>` : ''}`;
    } else {
      const officials = m.officials || [];
      tabBody = `
        <div class="sheet-section">
          <h3>Clima del Estadio ${city ? `· ${esc(city)}` : ''}</h3>
          ${weather ? `
            <div class="weather-grid">
              <div class="weather-cell"><div class="weather-val">${weather.tempC}°C</div><div class="weather-lbl">${esc(weather.condition)}</div></div>
              <div class="weather-cell"><div class="weather-val">${weather.feelsLikeC}°C</div><div class="weather-lbl">Sensación</div></div>
              <div class="weather-cell"><div class="weather-val">${weather.rainPct}%</div><div class="weather-lbl">Prob. lluvia</div></div>
              <div class="weather-cell"><div class="weather-val">${weather.windKmh} km/h</div><div class="weather-lbl">Viento · Hum ${weather.humidityPct}%</div></div>
            </div>` : '<div class="section-sub">Pronóstico meteorológico no disponible para esta sede.</div>'}
        </div>
        <div class="sheet-section">
          <h3>Indumentaria Oficial y Entrenadores</h3>
          <div class="two-col-grid">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;">
              <div style="font-weight:700;font-size:0.86rem;">${esc(m.home.name)}</div>
              <div class="section-sub">DT: ${esc(cleanCoach(m.home.coach) || (hMeta && cleanCoach(hMeta.coach)) || 'Información no disponible')}</div>
              ${renderJerseySvg(hKit, 44)}
              <div class="section-sub" style="color:var(--green);">${hKit ? 'Titular Oficial' : 'Kit N/D'}</div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;">
              <div style="font-weight:700;font-size:0.86rem;">${esc(m.away.name)}</div>
              <div class="section-sub">DT: ${esc(cleanCoach(m.away.coach) || (aMeta && cleanCoach(aMeta.coach)) || 'Información no disponible')}</div>
              ${renderJerseySvg(aKit, 44)}
              <div class="section-sub" style="color:var(--gold);">${aKit ? (aKits.awayKit ? 'Suplente Oficial' : 'Titular Oficial') : 'Kit N/D'}</div>
            </div>
          </div>
        </div>
        <div class="sheet-section">
          <h3>Autoridades y Árbitros</h3>
          ${officials.length
            ? officials.map((o) => `<div class="player-row"><span>${esc(o.name)}${o.country ? ` (${esc(o.country)})` : ''}</span><span style="color:var(--gold);">${esc(o.role || 'Árbitro')}</span></div>`).join('')
            : (m.referee ? `<div class="player-row"><span>${esc(m.referee)}</span><span style="color:var(--gold);">Árbitro principal</span></div>` : '<div class="section-sub">Designación arbitral pendiente o no publicada.</div>')}
        </div>`;
    }

    els.detailPanel.innerHTML = `
      <div class="sheet-head">
        <div>
          <div style="font-size:0.75rem;font-weight:700;color:var(--gold);">${esc(m.leagueName)}${m.phase ? ` · ${esc(m.phase)}` : ''}</div>
          <h2 style="font-family:var(--font-display);font-size:1.48rem;font-weight:800;margin-top:2px;">${esc(m.home.name)} vs ${esc(m.away.name)}</h2>
          <div class="section-sub">${esc(normalizeDateSlash(m.dateArg, m.ts))}${city ? ` · ${esc([m.venue && m.venue.name, m.venue && m.venue.city].filter(Boolean).join(', '))}` : ''}</div>
        </div>
        <button class="action-btn" data-close-sheet="1" type="button">Cerrar</button>
      </div>
      <div class="sheet-scorebar">
        <div class="sheet-score-team">
          ${renderTeamVisual(hCrest, hFlag, m.home.name, 'lg')}
          <span class="sheet-score-name">${esc(m.home.name)}</span>
        </div>
        <div>
          <div class="sheet-score-val">${esc(scoreMain)}</div>
          <div class="sheet-score-sub" ${isLive ? `data-live-clock="${esc(m.id)}"` : ''}>${esc(scoreSub)}</div>
        </div>
        <div class="sheet-score-team">
          ${renderTeamVisual(aCrest, aFlag, m.away.name, 'lg')}
          <span class="sheet-score-name">${esc(m.away.name)}</span>
        </div>
      </div>
      <div class="filter-scroll">
        <button class="seg-tab ${state.sheetTab === 'resumen' ? 'active' : ''}" data-sheet-tab="resumen" type="button">Resumen</button>
        <button class="seg-tab ${state.sheetTab === 'formaciones' ? 'active' : ''}" data-sheet-tab="formaciones" type="button">Formaciones (${hLineup.length + aLineup.length})</button>
        <button class="seg-tab ${state.sheetTab === 'eventos' ? 'active' : ''}" data-sheet-tab="eventos" type="button">Eventos y Stats</button>
        <button class="seg-tab ${state.sheetTab === 'envivo' ? 'active' : ''}" data-sheet-tab="envivo" type="button">En Vivo &amp; Noticias</button>
      </div>
      ${tabBody}`;
    els.detailSheet.classList.remove('hidden');
  }

  function openTeamSheet(teamKeyOrUrbaId, isUrba = false) {
    if (!state.data) return;
    state.sheetMatchId = null;
    const t = isUrba
      ? (state.data.urba && state.data.urba.clubs || []).find((c) => String(c.id) === String(teamKeyOrUrbaId))
      : (state.data.teamsDirectory || []).find((x) => x.key === teamKeyOrUrbaId);
    if (!t) return;
    const dirMeta = isUrba ? findTeamMeta(t.name) : t;
    const homeKit = (dirMeta && (dirMeta.homeKit || dirMeta.kit)) || null;
    const awayKit = (dirMeta && dirMeta.awayKit) || null;
    const roster = (dirMeta && dirMeta.roster) || [];
    const teamMatches = (state.data.matches || []).filter((m) => norm(m.home.name) === norm(t.name) || norm(m.away.name) === norm(t.name)).slice(0, 6);

    els.detailPanel.innerHTML = `
      <div class="sheet-head">
        <div style="display:flex;align-items:center;gap:12px;">
          ${renderTeamVisual(t.crestUrl, t.flagUrl || '', t.name, 'xl')}
          <div>
            <div style="font-size:0.75rem;font-weight:700;color:var(--gold);">${esc(isUrba ? `URBA Buenos Aires · ${t.division}` : ((t.leagues || []).join(' · ') || 'Rugby Oficial'))}</div>
            <h2 style="font-family:var(--font-display);font-size:1.65rem;font-weight:800;">${esc(t.name)}</h2>
          </div>
        </div>
        <button class="action-btn" data-close-sheet="1" type="button">Cerrar</button>
      </div>
      <div class="kpi-strip">
        <div class="kpi-cell"><div class="kpi-num">${esc(cleanCoach(dirMeta && dirMeta.coach) || 'Oficial')}</div><div class="kpi-label">Head Coach</div></div>
        <div class="kpi-cell"><div class="kpi-num">${esc(t.cancha || (dirMeta && dirMeta.stadium) || 'Sede oficial')}</div><div class="kpi-label">Estadio / Cancha</div></div>
        <div class="kpi-cell"><div class="kpi-num accent">${(dirMeta && dirMeta.worldRank) ? `#${dirMeta.worldRank}` : (t.standingsPos ? `#${t.standingsPos}` : 'Oficial')}</div><div class="kpi-label">${(dirMeta && dirMeta.worldRank) ? 'World Rank' : 'Posición'}</div></div>
        <div class="kpi-cell"><div class="kpi-num green">${roster.length || '—'}</div><div class="kpi-label">Plantel</div></div>
      </div>
      ${(homeKit || awayKit) ? `
        <div class="sheet-section">
          <h3>Indumentaria Oficial</h3>
          <div class="two-col-grid">
            <div style="display:flex;align-items:center;gap:12px;">${renderJerseySvg(homeKit, 46)}<div><div style="font-weight:700;">Titular</div><div class="section-sub">${esc((homeKit && homeKit.label) || 'Oficial')}</div></div></div>
            <div style="display:flex;align-items:center;gap:12px;">${renderJerseySvg(awayKit, 46)}<div><div style="font-weight:700;">Suplente</div><div class="section-sub">${esc((awayKit && awayKit.label) || 'No disponible')}</div></div></div>
          </div>
        </div>` : ''}
      ${roster.length ? `
        <div class="sheet-section">
          <h3>Plantel Verificado (Tocá un jugador para ver biometría)</h3>
          <div class="players-grid">
            ${roster.map((p) => `
              <button class="player-tile" data-player-team="${esc((dirMeta && dirMeta.key) || '')}" data-player-name="${esc(p.name)}" type="button">
                ${renderPlayerMedallion(p, homeKit, false)}
                <div class="team-info">
                  <div class="team-name">${esc(p.name)}${p.captain ? ' (C)' : ''}</div>
                  <div class="team-sub">${esc(p.position || 'Jugador')}</div>
                </div>
              </button>`).join('')}
          </div>
        </div>` : ''}
      ${teamMatches.length ? `<div class="sheet-section"><h3>Partidos</h3><div class="cards-grid">${teamMatches.map(renderMatchCard).join('')}</div></div>` : ''}`;
    els.detailSheet.classList.remove('hidden');
  }

  function openPlayerSheet(player, teamName, kit, flagUrl) {
    if (!player) return;
    els.playerPanel.innerHTML = `
      <div class="sheet-head">
        <div style="display:flex;align-items:center;gap:14px;">
          ${renderPlayerMedallion(player, kit, true)}
          <div>
            <div style="font-size:0.75rem;font-weight:700;color:var(--green);">#${esc(player.jersey || '-')} ${player.captain ? '· ★ Capitán' : ''}</div>
            <h2 style="font-family:var(--font-display);font-size:1.6rem;font-weight:800;">${esc(player.name)}</h2>
            <div class="section-sub">${esc(player.position || 'Jugador')} · ${esc(teamName || '')}</div>
          </div>
        </div>
        <button class="action-btn" data-close-player="1" type="button">Volver</button>
      </div>
      <div class="sheet-section">
        <h3>Datos Personales y Biometría</h3>
        <div class="player-row"><span>Posición en cancha</span><strong>${esc(player.position || 'No disponible')}</strong></div>
        <div class="player-row"><span>Camiseta</span><strong>#${esc(player.jersey || '-')}</strong></div>
        <div class="player-row"><span>Altura</span><strong>${esc(player.height || 'No disponible')}</strong></div>
        <div class="player-row"><span>Peso</span><strong>${esc(player.weight || 'No disponible')}</strong></div>
        <div class="player-row"><span>Edad</span><strong>${player.age ? `${player.age} años` : 'No disponible'}</strong></div>
        <div class="player-row">
          <span>Nacionalidad</span>
          <span style="display:flex;align-items:center;gap:6px;font-weight:700;">
            ${(player.nationalityFlagUrl || flagUrl) ? `<img src="${esc(player.nationalityFlagUrl || flagUrl)}" alt="" style="width:18px;height:18px;border-radius:50%;object-fit:cover;" />` : ''}
            ${esc(player.nationality || 'No disponible')}
          </span>
        </div>
      </div>
      <div class="sheet-section">
        <h3>Estadísticas y Trayectoria</h3>
        <div class="player-row"><span>Rol habitual</span><strong>${player.starter === false ? 'Suplente' : 'Titular'}</strong></div>
        <div class="player-row"><span>Caps internacionales</span><strong>${player.caps != null ? esc(player.caps) : 'No disponible'}</strong></div>
        <div class="player-row"><span>Tries registrados</span><strong>${player.tries != null ? esc(player.tries) : 'No disponible'}</strong></div>
        <div class="player-row"><span>Puntos totales</span><strong>${player.points != null ? esc(player.points) : 'No disponible'}</strong></div>
        <div class="player-row"><span>Tackles</span><strong>${player.tackles != null ? esc(player.tackles) : 'No disponible'}</strong></div>
      </div>`;
    els.playerSheet.classList.remove('hidden');
  }

  // ==================== ONBOARDING 4.0 ====================
  function renderOnboarding() {
    if (!state.onboardingOpen) {
      els.onboardingOverlay.classList.add('hidden');
      return;
    }
    const slides = [
      ['RUGBY PRO MAX 4.0 · EN VIVO', 'Marcadores, reloj y estadísticas al segundo', 'Seguí cada try, conversión, tarjeta, camiseta oficial, clima del estadio y árbitro en tiempo real.'],
      ['PRECISIÓN PREVIA AL KICKOFF', 'Todo listo 30 minutos antes', 'Planteles confirmados, biometría de jugadores, tablas URBA 99 clubes y rankings mundiales siempre actualizados.'],
      ['TU EQUIPO FAVORITO', 'Personalizá tu experiencia', 'Elegí tu selección o club para destacarlo automáticamente en tablas, fixture y resultados.']
    ];
    const [eyebrow, title, desc] = slides[state.onboardingStep] || slides[0];
    const quickTeams = ['Argentina', 'Los Pumas 7s', 'Newman', 'SIC', 'Hindú', 'Pampas', 'Dogos XV', 'New Zealand', 'South Africa', 'France'];
    els.onboardingOverlay.innerHTML = `
      <img src="${state.onboardingStep === 1 ? './assets/bg_rugby_stadium.jpg' : './assets/bg_rugby_action.jpg'}" alt="" class="onboarding-bg" />
      <div class="onboarding-inner">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="display:flex;align-items:center;gap:10px;"><img src="./icons/icon-192.png" style="width:40px;height:40px;" alt="" /><strong style="font-family:var(--font-display);font-size:1.25rem;">RUGBY PRO MAX</strong></div>
          <button id="obSkipBtn" class="action-btn gold" type="button">Omitir</button>
        </div>
        <div>
          <div class="hero-eyebrow">${esc(eyebrow)}</div>
          <h2 class="hero-title" style="margin-bottom:10px;">${esc(title)}</h2>
          <p class="hero-sub">${esc(desc)}</p>
          ${state.onboardingStep === 2 ? `
            <div class="sub-seg" style="margin-top:16px;">
              ${quickTeams.map((t) => `<button class="sub-btn ${norm(state.config.favoriteTeam) === norm(t) ? 'active' : ''}" data-ob-fav="${esc(t)}" type="button">${esc(t)}</button>`).join('')}
            </div>` : ''}
        </div>
        <div style="display:flex;gap:10px;">
          ${state.onboardingStep > 0 ? '<button id="obPrevBtn" class="action-btn" style="flex:1;" type="button">Anterior</button>' : ''}
          <button id="obNextBtn" class="action-btn primary" style="flex:1.4;" type="button">${state.onboardingStep < 2 ? 'Siguiente' : 'Comenzar'}</button>
        </div>
      </div>`;
    els.onboardingOverlay.classList.remove('hidden');
  }

  // ==================== MASTER RENDER ====================
  function render() {
    const activeEl = document.activeElement;
    const focusedId = activeEl && activeEl.id ? activeEl.id : null;
    const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;

    const drawerHtml = renderDrawerHtml();
    if (els.desktopRail) els.desktopRail.innerHTML = drawerHtml;
    if (els.mobileDrawerPanel) els.mobileDrawerPanel.innerHTML = drawerHtml;

    if (!state.data) return;
    let html = '';
    if (state.section === 'inicio') html = renderInicio(state.data);
    else if (state.section === 'vivo') html = renderVivo(state.data);
    else if (state.section === 'fixture') html = renderFixture(state.data);
    else if (state.section === 'tablas') html = renderTablas(state.data);
    else if (state.section === 'equipos') html = renderEquipos(state.data);
    else if (state.section === 'comparacion') html = renderComparacion(state.data);
    else if (state.section === 'noticias') html = renderNoticias(state.data);
    else html = renderConfiguracion();

    els.main.innerHTML = html;

    if (focusedId) {
      const inp = document.getElementById(focusedId);
      if (inp && typeof inp.focus === 'function') {
        inp.focus();
        if (selStart != null && typeof inp.setSelectionRange === 'function') {
          inp.setSelectionRange(selStart, selStart);
        }
      }
    }
  }

  // ==================== EVENTS ====================
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-player]') || e.target === els.playerSheet) {
      els.playerSheet.classList.add('hidden');
      return;
    }
    if (e.target.closest('[data-close-sheet]') || e.target === els.detailSheet) {
      els.detailSheet.classList.add('hidden');
      state.sheetMatchId = null;
      return;
    }
    if (e.target === els.mobileDrawerBackdrop) {
      toggleMobileDrawer(false);
      return;
    }
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      e.preventDefault();
      setSection(navBtn.dataset.nav);
      return;
    }
    const sheetTab = e.target.closest('[data-sheet-tab]');
    if (sheetTab && state.sheetMatchId) {
      openMatchSheet(state.sheetMatchId, sheetTab.dataset.sheetTab, true);
      return;
    }
    const lineupBtn = e.target.closest('[data-lineup-side]');
    if (lineupBtn && state.sheetMatchId) {
      state.lineupSide = lineupBtn.dataset.lineupSide;
      openMatchSheet(state.sheetMatchId, 'formaciones', true);
      return;
    }
    const mpBtn = e.target.closest('[data-match-player]');
    if (mpBtn && state.sheetMatchId && state.data) {
      const m = (state.data.matches || []).find((x) => x.id === state.sheetMatchId);
      if (m) {
        const side = mpBtn.dataset.playerSide === 'away' ? 'away' : 'home';
        const tMeta = findTeamMeta(m[side].name);
        const list = (m[side].lineup && m[side].lineup.length) ? m[side].lineup : ((tMeta && tMeta.roster) || []);
        const pl = list.find((x) => x.name === mpBtn.dataset.matchPlayer);
        const kit = side === 'home' ? (m.homeKit || (tMeta && (tMeta.homeKit || tMeta.kit))) : (m.awayKit || (tMeta && (tMeta.awayKit || tMeta.homeKit)));
        openPlayerSheet(pl, m[side].name, kit, m[side].flagUrl || (tMeta && tMeta.flagUrl) || '');
      }
      return;
    }
    const tpBtn = e.target.closest('[data-player-team]');
    if (tpBtn && state.data) {
      const t = (state.data.teamsDirectory || []).find((x) => x.key === tpBtn.dataset.playerTeam);
      if (t) {
        const pl = (t.roster || []).find((x) => x.name === tpBtn.dataset.playerName);
        openPlayerSheet(pl, t.name, t.homeKit || t.kit || null, t.flagUrl || '');
      }
      return;
    }
    const fg = e.target.closest('[data-fg]');
    if (fg) { state.fixtureGroup = fg.dataset.fg; state.fixtureCompId = 'all'; render(); return; }
    const fc = e.target.closest('[data-fc]');
    if (fc) { state.fixtureCompId = fc.dataset.fc; render(); return; }
    const fs = e.target.closest('[data-fs]');
    if (fs) { state.fixtureStatus = fs.dataset.fs; render(); return; }
    const sm = e.target.closest('[data-std-mode]');
    if (sm) { state.standingsMode = sm.dataset.stdMode; render(); return; }
    const uc = e.target.closest('[data-uc]');
    if (uc) { state.urbaChampId = Number(uc.dataset.uc); render(); return; }
    const sc = e.target.closest('[data-sc]');
    if (sc) { state.standingsCompId = sc.dataset.sc; render(); return; }
    const ts = e.target.closest('[data-ts]');
    if (ts) { state.teamsSubTab = ts.dataset.ts; render(); return; }
    const rg = e.target.closest('[data-rg]');
    if (rg) { state.rankGender = rg.dataset.rg; render(); return; }
    const cm = e.target.closest('[data-cmp-mode]');
    if (cm) { state.compareMode = cm.dataset.cmpMode; render(); return; }
    const nc = e.target.closest('[data-nc]');
    if (nc) { state.newsCat = nc.dataset.nc; render(); return; }
    const th = e.target.closest('[data-cfg-theme]');
    if (th) { state.config.themeMode = th.dataset.cfgTheme; saveConfig(); applyTheme(); render(); return; }
    const fq = e.target.closest('[data-cfg-freq]');
    if (fq) { state.config.liveRefreshSec = Number(fq.dataset.cfgFreq); saveConfig(); scheduleNextPoll(); render(); return; }

    if (e.target.closest('#replayOnboardingBtn')) {
      state.onboardingStep = 0;
      state.onboardingOpen = true;
      renderOnboarding();
      return;
    }
    if (e.target.closest('#obSkipBtn')) { state.onboardingOpen = false; renderOnboarding(); return; }
    if (e.target.closest('#obPrevBtn')) { state.onboardingStep = Math.max(0, state.onboardingStep - 1); renderOnboarding(); return; }
    if (e.target.closest('#obNextBtn')) {
      if (state.onboardingStep < 2) { state.onboardingStep++; renderOnboarding(); }
      else { state.onboardingOpen = false; renderOnboarding(); render(); }
      return;
    }
    const obFav = e.target.closest('[data-ob-fav]');
    if (obFav) { state.config.favoriteTeam = obFav.dataset.obFav; saveConfig(); renderOnboarding(); return; }

    if (e.target.closest('#settingsInstallPwaBtn')) { triggerInstallFlow(); return; }

    const mCard = e.target.closest('[data-match-id]');
    if (mCard) { openMatchSheet(mCard.dataset.matchId, 'resumen'); return; }
    const uClub = e.target.closest('[data-urba-club-id]');
    if (uClub) { openTeamSheet(uClub.dataset.urbaClubId, true); return; }
    const dTeam = e.target.closest('[data-dir-key]');
    if (dTeam) { openTeamSheet(dTeam.dataset.dirKey, false); }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'fixtureSearchInput') { state.fixtureSearch = e.target.value; render(); }
    else if (e.target.id === 'teamsSearchInput') { state.teamsSearch = e.target.value; render(); }
    else if (e.target.id === 'newsSearchInput') { state.newsSearch = e.target.value; render(); }
    else if (e.target.id === 'favTeamInput') { state.config.favoriteTeam = e.target.value; saveConfig(); }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'cmpTeamASelect') { state.cmpTeamA = e.target.value; render(); }
    else if (e.target.id === 'cmpTeamBSelect') { state.cmpTeamB = e.target.value; render(); }
    else if (e.target.id === 'cmpPlayerASelect') { state.cmpPlayerA = e.target.value; render(); }
    else if (e.target.id === 'cmpPlayerBSelect') { state.cmpPlayerB = e.target.value; render(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.playerSheet.classList.contains('hidden')) els.playerSheet.classList.add('hidden');
      else if (!els.detailSheet.classList.contains('hidden')) { els.detailSheet.classList.add('hidden'); state.sheetMatchId = null; }
      else if (state.drawerOpen) toggleMobileDrawer(false);
    }
  });

  if (els.drawerToggleBtn) els.drawerToggleBtn.addEventListener('click', () => toggleMobileDrawer());
  if (els.bottomMenuBtn) els.bottomMenuBtn.addEventListener('click', () => toggleMobileDrawer(true));
  if (els.refreshBtn) els.refreshBtn.addEventListener('click', () => loadData(true));

  // ==================== INSTALL / PWA / APK / IPA ====================
  const isIosDevice = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const isStandalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

  if (!isStandalone && els.installBtn) {
    els.installBtn.classList.remove('hidden');
    els.installBtn.textContent = isIosDevice ? 'Instalar iPhone' : 'Instalar 4.0';
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstall = e;
    if (els.installBtn) {
      els.installBtn.classList.remove('hidden');
      els.installBtn.textContent = 'Instalar 4.0';
    }
  });

  async function triggerInstallFlow() {
    if (state.deferredInstall) {
      state.deferredInstall.prompt();
      await state.deferredInstall.userChoice;
      state.deferredInstall = null;
      return;
    }
    els.detailPanel.innerHTML = `
      <div class="sheet-head">
        <div>
          <div style="font-size:0.75rem;font-weight:700;color:var(--gold);">RUGBY PRO MAX · VERSIÓN 4.0</div>
          <h2 style="font-family:var(--font-display);font-size:1.5rem;font-weight:800;">Instalar en tu Dispositivo</h2>
        </div>
        <button class="action-btn" data-close-sheet="1" type="button">Cerrar</button>
      </div>
      <div class="sheet-section">
        <h3>${isIosDevice ? 'En iPhone / Safari (2 toques, sin PC)' : 'Desde tu Navegador (Chrome / Edge / Safari)'}</h3>
        <ol style="padding-left:20px;line-height:1.55;font-size:0.86rem;color:var(--text-soft);">
          ${isIosDevice
            ? '<li>Tocá el botón <strong>Compartir</strong> (cuadrado con flecha arriba) en Safari.</li><li>Elegí <strong>&ldquo;Agregar a pantalla de inicio&rdquo;</strong> y confirmá.</li>'
            : '<li>Abrí el menú del navegador (tres puntos) y elegí <strong>&ldquo;Instalar aplicación&rdquo;</strong> o <strong>&ldquo;Agregar a la pantalla principal&rdquo;</strong>.</li>'}
        </ol>
      </div>
      <div class="sheet-section">
        <h3>Descarga Directa Oficial v4.0.5</h3>
        <div style="display:flex;flex-wrap:wrap;gap:9px;">
          <a href="${APK_URL}" download="Rugby-Pro-Max.apk" class="action-btn gold">Android (.APK v4.0)</a>
          <a href="${IPA_URL}" download="Rugby-Pro-Max-iOS.ipa" class="action-btn primary">iPhone (.IPA v4.0)</a>
          <a href="${WEB_ZIP_URL}" download="Rugby-Pro-Max-Web.zip" class="action-btn">Web Portable (.ZIP v4.0)</a>
        </div>
      </div>`;
    els.detailSheet.classList.remove('hidden');
  }

  if (els.installBtn) els.installBtn.addEventListener('click', triggerInstallFlow);

  window.addEventListener('online', () => {
    els.offlineBar.classList.add('hidden');
    loadData(true);
  });
  window.addEventListener('offline', () => {
    els.offlineBar.classList.remove('hidden');
  });

  // ==================== SERVICE WORKER + DYNAMIC POLLING ====================
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    let reloadingForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadingForSw) return;
      reloadingForSw = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }

  let pollTimer = null;
  function scheduleNextPoll() {
    if (pollTimer) clearTimeout(pollTimer);
    const hasLive = Boolean(state.data && state.data.statusCounts && state.data.statusCounts.live > 0);
    const waitMs = hasLive ? 5000 : Math.max(15, state.config.liveRefreshSec) * 1000;
    pollTimer = setTimeout(() => { overlayLiveFeeds(); }, waitMs);
  }

  setInterval(() => {
    const nodes = document.querySelectorAll('[data-live-clock]');
    if (!nodes.length || !state.data || !Array.isArray(state.data.matches)) return;
    nodes.forEach((el) => {
      const m = state.data.matches.find((x) => x.id === el.getAttribute('data-live-clock'));
      if (m && m.status === 'live') {
        const lbl = computeLiveLabel(m);
        if (lbl) el.textContent = lbl;
      }
    });
  }, 1000);

  loadData(false);
})();

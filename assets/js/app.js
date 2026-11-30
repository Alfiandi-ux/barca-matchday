/* FCB Matchday — app logic */
(function () {
  'use strict';

  const DATA = window.BARCA_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif;color:#fff">Data tidak ditemukan. Pastikan file <code>assets/js/data.js</code> dimuat.</div>';
    return;
  }

  let { meta, fixtures, results, standings, news, players, squadMeta } = DATA;
  const WIB = 'Asia/Jakarta';
  const REMINDER_KEY = 'fcb-matchday-reminders-v1';
  const NOTIFIED_KEY = 'fcb-matchday-notified-v1';
  const REMINDER_LEAD_MS = 30 * 60 * 1000;
  const LIVE_REFRESH_MS = Math.max(30, Number(meta.liveRefreshSeconds) || 60) * 1000;
  const LIVE_URL = (window.FCBAndroid && meta.liveUrl)
    ? meta.liveUrl
    : './assets/data/live.json';
  const VIEWS = ['matchday', 'fixtures', 'results', 'table', 'squad', 'news'];
  const TITLES = {
    matchday: 'FCB Matchday — Tracker FC Barcelona',
    fixtures: 'Jadwal — FCB Matchday',
    results: 'Hasil — FCB Matchday',
    table: 'Klasemen — FCB Matchday',
    squad: 'Skuad & Statistik — FCB Matchday',
    news: 'Berita — FCB Matchday'
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const state = {
    next: null,
    fixtureComp: 'all',
    fixtureVenue: 'all',
    resultComp: 'all',
    squadPos: 'all',
    squadSort: 'goals',
    newsCat: 'all',
    newsQuery: ''
  };

  let countdownTimer = null;
  let matchCountdownTimer = null;
  let matchModalTimer = null;
  let toastTimer = null;
  let deferredInstall = null;
  let liveTimer = null;
  let liveInFlight = false;
  let liveLastUpdated = null;
  let currentMatchId = null;
  let lastMatchFocused = null;
  const webReminderTimers = new Map();

  const reminders = loadReminders();
  const notified = loadNotified();

  const fmtDateLong = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: WIB
  });
  const fmtDateShort = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', timeZone: WIB
  });
  const fmtMonthYear = new Intl.DateTimeFormat('id-ID', {
    month: 'long', year: 'numeric', timeZone: WIB
  });
  const fmtTime = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: WIB
  });
  const fmtNewsDate = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
  });

  const SHORT_NAMES = {
    'FC Barcelona': 'Barcelona',
    'Deportivo de La Coruña': 'Deportivo',
    'Atlético Madrid': 'Atlético',
    'Real Madrid': 'Real Madrid',
    'Manchester City': 'Man City',
    'Celta de Vigo': 'Celta',
    'Real Sociedad': 'Real Sociedad',
    'Sporting Lisbon': 'Sporting',
    'Como 1907': 'Como',
    'Valencia CF': 'Valencia',
    'Athletic Club': 'Athletic',
    'Real Betis': 'Betis',
    'Racing de Santander': 'Racing',
    'Rayo Vallecano': 'Rayo',
    'Paris Saint Germain': 'PSG',
    'Aston Villa': 'Aston Villa',
    'Al Ahly': 'Al Ahly',
    'FC Basel': 'Basel',
    'Birmingham City': 'Birmingham',
    'Nottingham Forest': 'Forest',
    'Málaga': 'Málaga',
    'Espanyol': 'Espanyol',
    'Osasuna': 'Osasuna',
    'Elche': 'Elche',
    'Alavés': 'Alavés',
    'Levante': 'Levante',
    'Sevilla': 'Sevilla',
    'Getafe': 'Getafe',
    'Villarreal': 'Villarreal',
    'Feyenoord': 'Feyenoord',
    'Galatasaray': 'Galatasaray',
    'Sabah': 'Sabah',
    'Udinese': 'Udinese'
  };

  const POSITIONS = {
    GK: { label: 'Kiper', short: 'GK', cls: 'gk' },
    DF: { label: 'Bek', short: 'DF', cls: 'df' },
    MF: { label: 'Gelandang', short: 'MF', cls: 'mf' },
    FW: { label: 'Penyerang', short: 'FW', cls: 'fw' }
  };

  /* ------------------------------------------------------------------ */
  /* Utilities                                                          */
  /* ------------------------------------------------------------------ */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
  }

  function shortName(name) {
    return SHORT_NAMES[name] || name || '';
  }

  function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
  }

  function parseDate(ts) {
    return new Date(Number(ts));
  }

  function dateParts(ts) {
    const date = parseDate(ts);
    const parts = {};
    new Intl.DateTimeFormat('id-ID', {
      day: '2-digit', month: 'short', weekday: 'short', timeZone: WIB
    }).formatToParts(date).forEach((part) => { parts[part.type] = part.value; });
    return {
      day: parts.day || '--',
      month: (parts.month || '---').replace('.', '').toUpperCase(),
      weekday: capitalize(parts.weekday || '')
    };
  }

  function monthLabel(ts) {
    return capitalize(fmtMonthYear.format(parseDate(ts)));
  }

  function timeLabel(fixture) {
    if (fixture.tba) return 'TBA';
    return fmtTime.format(parseDate(fixture.ts));
  }

  function newsDate(item) {
    if (item.published) {
      return fmtNewsDate.format(new Date(item.published + 'T00:00:00Z'));
    }
    return item.date || '';
  }

  function compInfo(comp, stage) {
    if (comp === 'La Liga') {
      return { label: 'LaLiga', short: 'LaLiga', mark: 'LL', cls: 'laliga' };
    }
    if (comp === 'UEFA Champions League') {
      return { label: 'Champions League', short: 'UCL', mark: 'UCL', cls: 'ucl' };
    }
    if (comp === 'Supercopa') {
      return { label: 'Supercopa', short: 'Supercopa', mark: 'SC', cls: 'other' };
    }
    if (!comp) {
      return { label: 'Persahabatan', short: 'Friendly', mark: 'FR', cls: 'other' };
    }
    return { label: comp, short: comp, mark: 'FCB', cls: 'other' };
  }

  function compMatches(item, filter) {
    if (filter === 'all') return true;
    if (filter === 'other') return !['La Liga', 'UEFA Champions League'].includes(item.comp);
    return item.comp === filter;
  }

  function badgeHTML(code, name, large) {
    const src = code ? `assets/img/${large ? 'badges-lg' : 'badges'}/${esc(code)}.png` : '';
    const fallback = esc((code || name || 'FCB').slice(0, 3).toUpperCase());
    return `<span class="badge" aria-hidden="true">` +
      (src ? `<img src="${src}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.hidden=false">` : '') +
      `<span class="badge__fallback" ${src ? 'hidden' : ''}>${fallback}</span></span>`;
  }

  function formPills(form) {
    return (form || []).map((item) => `<span class="form-pill form-pill--${esc(item)}">${esc(item)}</span>`).join('');
  }

  function reminderIconButton(id) {
    const active = reminders.has(id);
    const label = active ? 'Hapus pengingat' : 'Ingatkan saya';
    return `<button class="icon-btn icon-btn--sm ${active ? 'is-saved' : ''}" data-remind="${esc(id)}" ` +
      `aria-pressed="${active}" aria-label="${label}" title="${label}">` +
      `<svg><use href="#i-bell"></use></svg></button>`;
  }

  /* ------------------------------------------------------------------ */
  /* Live match helpers                                                 */
  /* ------------------------------------------------------------------ */

  function teamKey(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\b(fc|cf|club)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function isBarcaTeam(name) {
    const key = teamKey(name);
    return key === 'fc barcelona' || key === 'barcelona';
  }

  function eventMatches(match, event) {
    if (!match || !event) return false;
    if (match.id && event.id && match.id === event.id) return true;
    if (match.sourceId && event.sourceId && match.sourceId === event.sourceId) return true;
    return Math.abs(Number(match.ts) - Number(event.ts)) < 36 * 60 * 60 * 1000 &&
      teamKey(match.home) === teamKey(event.home) &&
      teamKey(match.away) === teamKey(event.away);
  }

  function findMatchById(id) {
    if (!id) return null;
    return fixtures.find((match) => match.id === id) ||
      results.find((match) => match.id === id) ||
      (state.next && state.next.id === id ? state.next : null);
  }

  function matchPhase(match) {
    if (!match) return { key: 'upcoming', label: 'AKAN DATANG' };
    const status = String(match.status || '').toLowerCase();
    if (['live', '1h', '2h', 'ht', 'et', 'bt', 'p'].includes(status)) {
      return { key: 'live', label: match.minute ? `LIVE ${match.minute}'` : 'LIVE' };
    }
    if (['postponed', 'cancelled', 'abandoned', 'awarded', 'walkover', 'suspended'].includes(status)) {
      const labels = {
        postponed: 'DITUNDA', cancelled: 'DIBATALKAN', abandoned: 'DIBATALKAN',
        awarded: 'DIBERIKAN', walkover: 'WALKOVER', suspended: 'DITANGGUHKAN'
      };
      return { key: 'off', label: labels[status] || status.toUpperCase() };
    }
    if (match.result || match.score || ['finished', 'ft', 'aet', 'pen'].includes(status)) {
      return { key: 'ft', label: 'SELESAI' };
    }
    if (match.tba) return { key: 'tba', label: 'TBA' };
    return { key: 'upcoming', label: 'AKAN DATANG' };
  }

  function normalizeLiveStatus(value, hasScore) {
    const raw = String(value || '').toUpperCase();
    const map = {
      FT: 'finished', AET: 'finished', PEN: 'finished', FINISHED: 'finished',
      NS: 'scheduled', SCHEDULED: 'scheduled', TBA: 'scheduled',
      PST: 'postponed', POSTPONED: 'postponed',
      CANC: 'cancelled', CANCELLED: 'cancelled',
      ABD: 'abandoned', ABANDONED: 'abandoned',
      AWD: 'awarded', AWARDED: 'awarded',
      WO: 'walkover', WALKOVER: 'walkover',
      SUSP: 'suspended', SUSPENDED: 'suspended',
      '1H': 'live', '2H': 'live', HT: 'live', ET: 'live', BT: 'live', P: 'live', LIVE: 'live'
    };
    if (map[raw]) return map[raw];
    if (raw) return raw.toLowerCase();
    return hasScore ? 'finished' : 'scheduled';
  }

  function scoreParts(match) {
    if (!match) return null;
    if (match.homeScore != null && match.awayScore != null) {
      return [match.homeScore, match.awayScore];
    }
    if (match.score && String(match.score).includes('-')) {
      return String(match.score).split('-').map((part) => Number(part.trim()));
    }
    return null;
  }

  function scoreText(match) {
    const parts = scoreParts(match);
    return parts ? `${parts[0]}–${parts[1]}` : '';
  }

  function deriveOutcome(match) {
    const parts = scoreParts(match);
    if (!parts || parts.some((part) => !Number.isFinite(part))) return;
    const barcaIsHome = teamKey(match.home) === teamKey('FC Barcelona');
    const barcaGoals = barcaIsHome ? parts[0] : parts[1];
    const oppGoals = barcaIsHome ? parts[1] : parts[0];
    match.barcaGoals = barcaGoals;
    match.oppGoals = oppGoals;
    match.opponent = barcaIsHome ? match.away : match.home;
    match.venueType = barcaIsHome ? 'Kandang' : 'Tandang';
    match.result = barcaGoals > oppGoals ? 'W' : barcaGoals < oppGoals ? 'L' : 'D';
    match.score = `${parts[0]} - ${parts[1]}`;
  }

  function applyLiveEvent(event) {
    if (!event || !Number.isFinite(Number(event.ts))) return;
    const barcaKey = teamKey('FC Barcelona');
    if (teamKey(event.home) !== barcaKey && teamKey(event.away) !== barcaKey) return;
    const hasScore = event.homeScore != null && event.awayScore != null;
    const normalized = {
      ...event,
      ts: Number(event.ts),
      comp: event.comp || 'La Liga',
      stage: event.stage || '',
      status: normalizeLiveStatus(event.status, hasScore),
      tba: false
    };
    if (!hasScore) {
      normalized.score = null;
      normalized.result = null;
      normalized.barcaGoals = null;
      normalized.oppGoals = null;
    }

    let existing = null;
    for (const list of [fixtures, results]) {
      const index = list.findIndex((match) => eventMatches(match, normalized));
      if (index >= 0) {
        existing = list.splice(index, 1)[0];
        break;
      }
    }

    const merged = { ...(existing || {}), ...normalized };
    deriveOutcome(merged);

    const isFinished = ['finished', 'awarded', 'walkover', 'ft', 'aet', 'pen'].includes(merged.status);
    if (isFinished) {
      if (!merged.result) deriveOutcome(merged);
      results.push(merged);
    } else {
      fixtures.push(merged);
    }
  }

  function mergeStandings(base, incoming) {
    if (!Array.isArray(incoming) || !incoming.length) return base;
    const map = new Map();
    for (const row of base || []) map.set(teamKey(row.team), { ...row });
    for (const row of incoming) {
      const key = teamKey(row.team);
      map.set(key, { ...(map.get(key) || {}), ...row });
    }
    const rows = [...map.values()].sort((a, b) => {
      const pts = (Number(b.pts) || 0) - (Number(a.pts) || 0);
      if (pts) return pts;
      const gd = (Number(b.gd) || 0) - (Number(a.gd) || 0);
      if (gd) return gd;
      const gf = (Number(b.gf) || 0) - (Number(a.gf) || 0);
      if (gf) return gf;
      return (Number(a.pos) || 999) - (Number(b.pos) || 999);
    });
    return rows.map((row, index) => ({ ...row, pos: index + 1 }));
  }

  function mergeLivePayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    const events = Array.isArray(payload.events) ? payload.events : [];
    for (const event of events) applyLiveEvent(event);

    fixtures.sort((a, b) => a.ts - b.ts);
    results.sort((a, b) => b.ts - a.ts);

    if (Array.isArray(payload.standings) && payload.standings.length) {
      standings = mergeStandings(standings, payload.standings);
    }
    if (payload.season && payload.season.league) {
      DATA.season = payload.season;
    }
    if (payload.updatedAt) {
      meta.liveUpdated = payload.updatedAt;
      liveLastUpdated = payload.updatedAt;
    }
    return true;
  }

  function updateLiveIndicator(stateName, label) {
    const element = $('#liveStatus');
    if (!element) return;
    const states = {
      idle: 'LIVE',
      loading: 'SYNC',
      fresh: 'LIVE',
      live: 'LIVE',
      offline: 'STATIS'
    };
    element.dataset.state = stateName;
    element.textContent = label || states[stateName] || 'LIVE';
    element.title = meta.liveUpdated
      ? `Data live diperbarui ${fmtTime.format(new Date(meta.liveUpdated))} WIB`
      : 'Data live dari TheSportsDB';
  }

  async function fetchLivePayload() {
    if (window.FCBAndroid && typeof window.FCBAndroid.fetchJson === 'function' && meta.liveUrl) {
      const text = window.FCBAndroid.fetchJson(meta.liveUrl);
      if (text) return JSON.parse(text);
    }
    const response = await fetch(`${LIVE_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async function refreshLive() {
    if (liveInFlight || document.hidden) return;
    liveInFlight = true;
    updateLiveIndicator('loading');
    try {
      const payload = await fetchLivePayload();
      if (payload && payload.updatedAt !== liveLastUpdated) {
        mergeLivePayload(payload);
        state.next = pickNextMatch();
        renderAll();
        refreshOpenMatchModal();
        syncAllReminders();
        updateLiveIndicator(hasLiveMatch() ? 'live' : 'fresh');
        toast('Data live diperbarui.');
      } else {
        updateLiveIndicator(hasLiveMatch() ? 'live' : 'fresh');
      }
    } catch (error) {
      updateLiveIndicator('offline');
    } finally {
      liveInFlight = false;
    }
  }

  function hasLiveMatch() {
    return fixtures.some((match) => matchPhase(match).key === 'live');
  }

  function startLiveRefresh() {
    refreshLive();
    window.clearInterval(liveTimer);
    liveTimer = window.setInterval(() => {
      refreshLive();
      checkDueWebReminders();
    }, LIVE_REFRESH_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshLive();
        checkDueWebReminders();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Storage                                                            */
  /* ------------------------------------------------------------------ */

  function loadReminders() {
    try {
      const raw = window.localStorage.getItem(REMINDER_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (error) {
      return new Set();
    }
  }

  function saveReminders() {
    try {
      window.localStorage.setItem(REMINDER_KEY, JSON.stringify(Array.from(reminders)));
    } catch (error) {
      /* localStorage bisa diblokir; pengingat tetap hidup selama sesi. */
    }
  }

  function loadNotified() {
    try {
      const raw = window.localStorage.getItem(NOTIFIED_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (error) {
      return new Set();
    }
  }

  function saveNotified() {
    try {
      window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify(Array.from(notified)));
    } catch (error) {
      /* abaikan */
    }
  }

  /* ------------------------------------------------------------------ */
  /* Toast                                                              */
  /* ------------------------------------------------------------------ */

  function toast(message) {
    const element = $('#toast');
    if (!element) return;
    element.textContent = message;
    element.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => element.classList.remove('is-visible'), 3400);
  }

  /* ------------------------------------------------------------------ */
  /* Matchday                                                           */
  /* ------------------------------------------------------------------ */

  function pickNextMatch() {
    const now = Date.now();
    const liveWindow = 2 * 60 * 60 * 1000;
    const upcoming = fixtures
      .filter((fixture) => !['cancelled', 'abandoned', 'walkover'].includes(fixture.status))
      .filter((fixture) => fixture.ts + liveWindow > now)
      .sort((a, b) => a.ts - b.ts);
    return upcoming[0] || results[0] || fixtures[fixtures.length - 1] || null;
  }

  function renderTicker() {
    const next = state.next;
    const league = DATA.season.league;
    const lastFive = results.filter((item) => item.comp).slice(0, 5);
    const wins = lastFive.filter((item) => item.result === 'W').length;
    const latest = news[0];
    const track = $('#tickerTrack');
    if (!track) return;

    let nextText = 'Jadwal belum tersedia';
    if (next) {
      const phase = matchPhase(next);
      const when = phase.key === 'live' || phase.key === 'ft'
        ? scoreText(next)
        : `${fmtDateShort.format(parseDate(next.ts))} · ${next.tba ? 'TBA' : `${timeLabel(next)} WIB`}`;
      nextText = `<b>${esc(shortName(next.home))} vs ${esc(shortName(next.away))}</b> · ${esc(when)}`;
    }
    const items = [
      `<span class="ticker__item">${next && matchPhase(next).key === 'live' ? 'LIVE' : 'Berikutnya'}: ${nextText}</span>`,
      `<span class="ticker__item">LaLiga: <b>#${league.pos}</b> · ${league.pts} poin · ${league.gd > 0 ? '+' : ''}${league.gd}</span>`,
      `<span class="ticker__item"><b class="up">${wins} kemenangan</b> dalam 5 laga terakhir</span>`,
      `<span class="ticker__item">Berita: <b>${esc(latest ? latest.title : '—')}</b></span>`
    ];

    track.innerHTML = items.join('');
  }

  function renderNextMatch() {
    const next = state.next;
    const card = $('#nextCard');
    if (!card) return;

    if (!next) {
      card.innerHTML = '<div class="empty"><strong>Belum ada jadwal</strong><span>Data pertandingan belum tersedia.</span></div>';
      return;
    }

    const homeIsBarca = isBarcaTeam(next.home);
    const isHome = homeIsBarca;
    const comp = compInfo(next.comp, next.stage);
    const date = fmtDateLong.format(parseDate(next.ts));
    const kickoff = next.tba ? 'TBA' : `${timeLabel(next)} WIB`;
    const phase = matchPhase(next);
    const score = scoreText(next);
    const isLive = phase.key === 'live';
    const isFinished = phase.key === 'ft';
    const active = reminders.has(next.id);
    const label = isLive ? 'Laga live' : isFinished ? 'Laga terakhir' : 'Laga berikutnya';
    const note = isLive
      ? 'Skor dan status diperbarui otomatis. Buka detail laga untuk informasi lengkap.'
      : isFinished
        ? 'Laga sudah selesai. Lihat detail atau Match Center untuk statistik lengkap.'
        : next.tba
          ? 'Tanggal sudah ada, waktu kick-off belum diumumkan. Cek kembali mendekati hari pertandingan.'
          : `Kick-off ${kickoff}. Hitung mundur diperbarui otomatis setiap detik.`;

    const middleHTML = score
      ? `<span class="teams__score">${esc(score)}</span><span class="teams__time">${isLive ? 'LIVE' : 'FT'}</span>`
      : `<span class="teams__vs">VS</span><span class="teams__time">${esc(kickoff)}</span>`;

    const countdownHTML = score
      ? `<div class="next-card__status">
           <span class="match-status match-status--${phase.key}">${esc(phase.label)}</span>
           <span>${isLive ? 'Skor diperbarui otomatis' : 'Laga selesai'}</span>
         </div>`
      : phase.key === 'off'
        ? `<div class="next-card__status">
             <span class="match-status match-status--off">${esc(phase.label)}</span>
             <span>Jadwal baru menyusul</span>
           </div>`
        : next.tba
          ? `<div class="countdown countdown--tba">
               <div class="countdown__box">
                 <span class="countdown__num">TBA</span>
                 <span class="countdown__label">Waktu kick-off menyusul</span>
               </div>
             </div>`
          : `<div class="countdown" aria-label="Hitung mundur kick-off">
               <div class="countdown__box"><span class="countdown__num" id="cd-d">0</span><span class="countdown__label">Hari</span></div>
               <div class="countdown__box"><span class="countdown__num" id="cd-h">00</span><span class="countdown__label">Jam</span></div>
               <div class="countdown__box"><span class="countdown__num" id="cd-m">00</span><span class="countdown__label">Menit</span></div>
               <div class="countdown__box"><span class="countdown__num" id="cd-s">00</span><span class="countdown__label">Detik</span></div>
             </div>`;

    card.innerHTML = `
      <div class="next-card__top">
        <span class="pill ${isLive ? 'pill--live' : 'pill--accent'}"><span class="pulse-dot"></span> ${esc(label)}</span>
        <span class="pill">${esc(comp.label)}${next.stage ? ' · ' + esc(next.stage) : ''}</span>
        <span class="pill pill--subtle">${isHome ? 'Kandang' : 'Tandang'}</span>
      </div>

      <div class="teams">
        <div class="team ${isBarcaTeam(next.home) ? 'team--barca' : ''}">
          <div class="team__badge">${badgeHTML(next.homeCode, next.home, true)}</div>
          <div class="team__name">${esc(shortName(next.home))}</div>
          <div class="team__role">Tuan rumah</div>
        </div>
        <div class="teams__middle">
          ${middleHTML}
        </div>
        <div class="team ${isBarcaTeam(next.away) ? 'team--barca' : ''}">
          <div class="team__badge">${badgeHTML(next.awayCode, next.away, true)}</div>
          <div class="team__name">${esc(shortName(next.away))}</div>
          <div class="team__role">Tandang</div>
        </div>
      </div>

      ${countdownHTML}

      <div class="match-meta">
        <div class="meta-item">
          <span class="meta-item__icon"><svg><use href="#i-calendar"></use></svg></span>
          <span class="meta-item__text">
            <strong>${esc(date)}</strong>
            <span>${esc(kickoff)} · ${isHome ? 'Kandang' : 'Tandang'}</span>
          </span>
        </div>
        <div class="meta-item">
          <span class="meta-item__icon"><svg><use href="#i-pin"></use></svg></span>
          <span class="meta-item__text">
            <strong>${esc(next.venue || 'Stadion belum diumumkan')}</strong>
            <span>${esc(comp.label)}${next.stage ? ' · ' + esc(next.stage) : ''}</span>
          </span>
        </div>
      </div>

      <div class="next-card__actions">
        <button class="btn btn--primary ${active ? 'is-saved' : ''}" data-remind="${esc(next.id)}" aria-pressed="${active}">
          <svg><use href="#i-bell"></use></svg>
          <span class="remind-label">${active ? 'Pengingat aktif' : 'Ingatkan saya'}</span>
        </button>
        <button class="btn btn--ghost" data-ics="${esc(next.id)}">
          <svg><use href="#i-download"></use></svg> Simpan .ics
        </button>
        <button class="btn btn--ghost" data-match="${esc(next.id)}">
          <svg><use href="#i-arrow"></use></svg> Detail laga
        </button>
        <a class="btn btn--ghost" href="${esc(next.url)}" target="_blank" rel="noopener noreferrer">
          Match Center <svg><use href="#i-external"></use></svg>
        </a>
      </div>
      <p class="next-card__note">${esc(note)}</p>
    `;

    if (score) {
      if (countdownTimer) {
        window.clearInterval(countdownTimer);
        countdownTimer = null;
      }
    } else {
      startCountdown();
    }
  }

  function startCountdown() {
    if (countdownTimer) {
      window.clearInterval(countdownTimer);
      countdownTimer = null;
    }

    const target = state.next.ts;
    const days = $('#cd-d');
    const hours = $('#cd-h');
    const minutes = $('#cd-m');
    const seconds = $('#cd-s');
    if (!days || !hours || !minutes || !seconds) return;

    const tick = () => {
      const diff = Math.max(0, target - Date.now());
      const dayValue = Math.floor(diff / 86400000);
      const hourValue = Math.floor((diff % 86400000) / 3600000);
      const minuteValue = Math.floor((diff % 3600000) / 60000);
      const secondValue = Math.floor((diff % 60000) / 1000);

      days.textContent = String(dayValue);
      hours.textContent = String(hourValue).padStart(2, '0');
      minutes.textContent = String(minuteValue).padStart(2, '0');
      seconds.textContent = String(secondValue).padStart(2, '0');

      if (diff <= 0 && countdownTimer) {
        window.clearInterval(countdownTimer);
        countdownTimer = null;
      }
    };

    tick();
    if (target > Date.now()) {
      countdownTimer = window.setInterval(tick, 1000);
    }
  }

  function renderFormCard() {
    const card = $('#formCard');
    if (!card) return;
    const lastFive = results.filter((item) => item.comp).slice(0, 5);
    const wins = lastFive.filter((item) => item.result === 'W').length;

    card.innerHTML = `
      <div class="card-head">
        <div>
          <h3>5 laga terakhir</h3>
          <span>Semua kompetisi</span>
        </div>
        <span class="pill pill--subtle">${wins}W</span>
      </div>
      <div class="form-pills">${formPills(lastFive.map((item) => item.result))}</div>
      <ul class="mini-results">
        ${lastFive.map((item) => `
          <li class="mini-result">
            <span class="mini-result__dot form-pill--${esc(item.result)}">${esc(item.result)}</span>
            <span class="mini-result__opp">
              ${item.venueType === 'Kandang' ? 'vs' : 'di'} ${esc(shortName(item.opponent))}
              <span class="mini-result__comp">${esc(compInfo(item.comp, item.stage).short)}</span>
            </span>
            <span class="mini-result__score">${item.barcaGoals}–${item.oppGoals}</span>
          </li>
        `).join('')}
      </ul>
    `;
  }

  function renderLeagueCard() {
    const card = $('#leagueCard');
    if (!card) return;
    const barca = standings.find((team) => isBarcaTeam(team.team));
    if (!barca) {
      card.innerHTML = '<div class="empty"><strong>Klasemen belum tersedia</strong><span>Data akan muncul setelah pembaruan berikutnya.</span></div>';
      return;
    }
    const topThree = standings.slice(0, 3);
    const second = standings[1];
    const gap = second ? barca.pts - second.pts : 0;

    card.innerHTML = `
      <div class="card-head">
        <div>
          <h3>LaLiga</h3>
          <span>${barca.mp} laga dimainkan</span>
        </div>
        <span class="pill pill--subtle">${barca.w}W ${barca.d}D ${barca.l}L</span>
      </div>
      <div class="league-hero">
        <div class="league-pos">
          <span class="league-pos__num">${barca.pos}</span>
          <small>Posisi</small>
        </div>
        <div class="league-points">
          <strong>${barca.pts}</strong>
          <span>Poin</span>
        </div>
      </div>
      <div class="league-mini">
        ${topThree.map((team) => `
          <div class="league-mini__row ${isBarcaTeam(team.team) ? 'is-barca' : ''}">
            <span class="league-mini__pos">${team.pos}</span>
            ${badgeHTML(team.code, team.team)}
            <span class="league-mini__name">${esc(shortName(team.team))}</span>
            <span class="league-mini__pts">${team.pts}</span>
          </div>
        `).join('')}
      </div>
      <p class="league-note">${gap > 0 ? `Unggul ${gap} poin dari ${esc(second.team)} di posisi kedua.` : 'Persaingan di puncak klasemen sangat ketat.'}</p>
    `;
  }

  function renderStatRibbon() {
    const ribbon = $('#statRibbon');
    if (!ribbon) return;
    const league = DATA.season.league;
    const ucl = DATA.season.ucl;
    const lastFive = results.filter((item) => item.comp).slice(0, 5);
    const wins = lastFive.filter((item) => item.result === 'W').length;

    const stats = [
      { label: 'Posisi LaLiga', value: `#${league.pos}`, sub: `${league.pts} poin dari ${league.mp} laga` },
      { label: 'Selisih gol', value: `${league.gd > 0 ? '+' : ''}${league.gd}`, sub: `${league.gf} mencetak · ${league.ga} kebobolan` },
      { label: '5 laga terakhir', value: `${wins}W`, sub: 'Semua kompetisi' },
      { label: 'Champions League', value: `${ucl.w}–${ucl.d}–${ucl.l}`, sub: `${ucl.mp} laga fase liga` }
    ];

    ribbon.innerHTML = stats.map((stat) => `
      <div class="stat">
        <span class="stat__label">${esc(stat.label)}</span>
        <span class="stat__value">${esc(stat.value)}</span>
        <span class="stat__sub">${esc(stat.sub)}</span>
      </div>
    `).join('');
  }

  function renderUpcoming() {
    const grid = $('#upcomingGrid');
    if (!grid) return;
    if (!state.next) {
      grid.innerHTML = '<div class="empty"><strong>Belum ada laga berikutnya</strong><span>Jadwal baru akan diperbarui setelah drawing.</span></div>';
      return;
    }
    const now = Date.now();
    const upcoming = fixtures
      .filter((fixture) => fixture.ts > state.next.ts)
      .filter((fixture) => !(matchPhase(fixture).key === 'upcoming' && fixture.ts + 3 * 60 * 60 * 1000 < now))
      .slice(0, 3);

    if (!upcoming.length) {
      grid.innerHTML = '<div class="empty"><strong>Belum ada laga berikutnya</strong><span>Jadwal baru akan diperbarui setelah drawing.</span></div>';
      return;
    }

    grid.innerHTML = upcoming.map((fixture) => {
      const comp = compInfo(fixture.comp, fixture.stage);
      const date = fmtDateShort.format(parseDate(fixture.ts));
      const weekday = dateParts(fixture.ts).weekday;
      const time = timeLabel(fixture);
      const active = reminders.has(fixture.id);
      return `
        <article class="upcoming">
          <div class="upcoming__top">
            <span class="upcoming__date">${esc(weekday)}, ${esc(date)}</span>
            <span class="upcoming__comp">${esc(comp.short)}</span>
          </div>
          <div class="upcoming__teams">
            <div class="upcoming__team ${isBarcaTeam(fixture.home) ? 'upcoming__team--barca' : ''}">
              ${badgeHTML(fixture.homeCode, fixture.home)}
              <span>${esc(shortName(fixture.home))}</span>
            </div>
            <div class="upcoming__team ${isBarcaTeam(fixture.away) ? 'upcoming__team--barca' : ''}">
              ${badgeHTML(fixture.awayCode, fixture.away)}
              <span>${esc(shortName(fixture.away))}</span>
            </div>
          </div>
          <div class="upcoming__bottom">
            <span class="upcoming__time"><b>${esc(time)}</b> ${fixture.tba ? '' : 'WIB'}</span>
            <span class="upcoming__actions">
              <button class="icon-btn icon-btn--sm" data-match="${esc(fixture.id)}" aria-label="Detail laga" title="Detail laga">
                <svg><use href="#i-arrow"></use></svg>
              </button>
              <button class="icon-btn icon-btn--sm ${active ? 'is-saved' : ''}" data-remind="${esc(fixture.id)}" aria-pressed="${active}" aria-label="${active ? 'Hapus pengingat' : 'Ingatkan saya'}" title="${active ? 'Hapus pengingat' : 'Ingatkan saya'}">
                <svg><use href="#i-bell"></use></svg>
              </button>
            </span>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderOpponent() {
    const card = $('#opponentCard');
    if (!card) return;
    const next = state.next;
    if (!next) {
      card.innerHTML = '<div class="empty"><strong>Belum ada lawan</strong><span>Profil lawan muncul setelah jadwal berikutnya tersedia.</span></div>';
      return;
    }
    const homeIsBarca = isBarcaTeam(next.home);
    const opponent = homeIsBarca ? next.away : next.home;
    const code = homeIsBarca ? next.awayCode : next.homeCode;
    const row = standings.find((team) => team.team === opponent);
    const comp = compInfo(next.comp, next.stage);

    if (!row) {
      card.innerHTML = `
        <div class="opponent__profile" style="grid-column:1/-1">
          <div class="opponent__badge">${badgeHTML(code, opponent, true)}</div>
          <div>
            <h3 class="opponent__name">${esc(opponent)}</h3>
            <p class="opponent__meta">Lawan berikutnya di ${esc(comp.label)}</p>
          </div>
        </div>
        <p class="opponent__note">Lawan ini tidak bermain di LaLiga, jadi data klasemen domestik tidak tersedia. Pantau Match Center resmi untuk informasi skuad dan performa terbaru.</p>
      `;
      return;
    }

    card.innerHTML = `
      <div class="opponent__profile">
        <div class="opponent__badge">${badgeHTML(code, opponent, true)}</div>
        <div>
          <h3 class="opponent__name">${esc(shortName(opponent))}</h3>
          <p class="opponent__meta">Peringkat ${row.pos} LaLiga · ${row.pts} poin · ${row.mp} laga</p>
          <div class="opponent__form">${formPills(row.form)}</div>
        </div>
      </div>
      <div class="opponent__stats">
        <div class="opponent__stat"><strong>${row.mp}</strong><span>Main</span></div>
        <div class="opponent__stat"><strong>${row.gf}</strong><span>Gol</span></div>
        <div class="opponent__stat"><strong>${row.ga}</strong><span>Kebobolan</span></div>
        <div class="opponent__stat"><strong>${row.gd > 0 ? '+' : ''}${row.gd}</strong><span>Selisih</span></div>
      </div>
      <p class="opponent__note">
        ${esc(shortName(opponent))} sedang berada di peringkat ${row.pos} dengan ${row.pts} poin.
        Lima laga terakhir: ${row.form.join(' · ')}. Barça akan bertindak sebagai ${homeIsBarca ? 'tuan rumah' : 'tim tamu'}.
      </p>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Fixtures                                                           */
  /* ------------------------------------------------------------------ */

  function renderFixtureFilters() {
    const container = $('#fixtureCompFilters');
    if (!container) return;
    const defs = [
      { key: 'all', label: 'Semua', count: fixtures.length },
      { key: 'La Liga', label: 'LaLiga', count: fixtures.filter((fixture) => fixture.comp === 'La Liga').length },
      { key: 'UEFA Champions League', label: 'Champions', count: fixtures.filter((fixture) => fixture.comp === 'UEFA Champions League').length },
      { key: 'other', label: 'Lainnya', count: fixtures.filter((fixture) => !['La Liga', 'UEFA Champions League'].includes(fixture.comp)).length }
    ];

    container.innerHTML = defs.map((item) => `
      <button class="chip ${state.fixtureComp === item.key ? 'is-active' : ''}" data-comp="${esc(item.key)}">
        ${esc(item.label)} <small>${item.count}</small>
      </button>
    `).join('');

    if (container.dataset.bound !== '1') {
      container.dataset.bound = '1';
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-comp]');
        if (!button) return;
        state.fixtureComp = button.dataset.comp;
        $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
        renderFixtures();
      });
    }

    const venueContainer = $('#fixtureVenueFilters');
    if (venueContainer && venueContainer.dataset.bound !== '1') {
      venueContainer.dataset.bound = '1';
      venueContainer.addEventListener('click', (event) => {
        const button = event.target.closest('[data-venue]');
        if (!button) return;
        state.fixtureVenue = button.dataset.venue;
        $$('.segmented__btn', venueContainer).forEach((chip) => chip.classList.toggle('is-active', chip === button));
        renderFixtures();
      });
    }
  }

  function renderFixtures() {
    const container = $('#fixtureList');
    if (!container) return;

    const now = Date.now();
    const filtered = fixtures.filter((fixture) => {
      if (matchPhase(fixture).key === 'upcoming' && fixture.ts + 3 * 60 * 60 * 1000 < now) return false;
      if (!compMatches(fixture, state.fixtureComp)) return false;
      if (state.fixtureVenue === 'home' && !isBarcaTeam(fixture.home)) return false;
      if (state.fixtureVenue === 'away' && !isBarcaTeam(fixture.away)) return false;
      return true;
    });

    const countText = `${filtered.length} laga`;
    const count = $('#fixtureCount');
    const headCount = $('#fixtureHeadCount');
    if (count) count.textContent = countText;
    if (headCount) headCount.textContent = `${filtered.length}`;

    if (!filtered.length) {
      container.innerHTML = '<div class="empty"><strong>Tidak ada laga untuk filter ini</strong><span>Coba pilih kompetisi atau kandang/tandang lain.</span></div>';
      return;
    }

    const groups = new Map();
    filtered.forEach((fixture) => {
      const key = monthLabel(fixture.ts);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(fixture);
    });

    container.innerHTML = Array.from(groups.entries()).map(([month, items]) => `
      <div class="month-head">${esc(month)}</div>
      ${items.map(fixtureRow).join('')}
    `).join('');
  }

  function fixtureRow(fixture) {
    const date = dateParts(fixture.ts);
    const comp = compInfo(fixture.comp, fixture.stage);
    const time = timeLabel(fixture);
    const active = reminders.has(fixture.id);
    const homeBarca = isBarcaTeam(fixture.home);
    const awayBarca = isBarcaTeam(fixture.away);

    return `
      <article class="fixture ${active ? 'is-reminded' : ''}" data-fixture="${esc(fixture.id)}">
        <div class="fixture__date">
          <span class="fixture__day">${esc(date.day)}</span>
          <span class="fixture__month">${esc(date.month)}</span>
          <span class="fixture__weekday">${esc(date.weekday)}</span>
        </div>
        <div class="fixture__comp">
          <span class="comp-mark comp-mark--${comp.cls}">${esc(comp.mark)}</span>
          <div class="fixture__comp-text">
            <strong>${esc(comp.label)}</strong>
            <small>${esc(fixture.stage || comp.short)}</small>
          </div>
        </div>
        <div class="fixture__teams">
          <div class="fixture__team ${homeBarca ? 'is-barca' : ''}">
            ${badgeHTML(fixture.homeCode, fixture.home)}
            <span>${esc(shortName(fixture.home))}</span>
          </div>
          <span class="fixture__vs">vs</span>
          <div class="fixture__team fixture__team--away ${awayBarca ? 'is-barca' : ''}">
            ${badgeHTML(fixture.awayCode, fixture.away)}
            <span>${esc(shortName(fixture.away))}</span>
          </div>
        </div>
        <div class="fixture__where">
          <svg><use href="#i-pin"></use></svg>
          <span>${esc(fixture.venue || 'TBA')}</span>
        </div>
        <div class="fixture__time ${fixture.tba ? 'is-tba' : ''}">
          <strong>${esc(time)}</strong>
          <small>${fixture.tba ? 'Waktu menyusul' : 'WIB'}</small>
        </div>
        <div class="fixture__actions">
          ${reminderIconButton(fixture.id)}
          <button class="icon-btn icon-btn--sm" data-match="${esc(fixture.id)}" aria-label="Detail laga" title="Detail laga">
            <svg><use href="#i-arrow"></use></svg>
          </button>
          <button class="icon-btn icon-btn--sm" data-ics="${esc(fixture.id)}" aria-label="Unduh kalender" title="Unduh .ics">
            <svg><use href="#i-download"></use></svg>
          </button>
          <a class="icon-btn icon-btn--sm" href="${esc(fixture.url)}" target="_blank" rel="noopener noreferrer" aria-label="Buka Match Center" title="Match Center">
            <svg><use href="#i-external"></use></svg>
          </a>
        </div>
      </article>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Results                                                            */
  /* ------------------------------------------------------------------ */

  function renderResultFilters() {
    const container = $('#resultCompFilters');
    if (!container) return;
    const defs = [
      { key: 'all', label: 'Semua', count: results.length },
      { key: 'La Liga', label: 'LaLiga', count: results.filter((item) => item.comp === 'La Liga').length },
      { key: 'UEFA Champions League', label: 'Champions', count: results.filter((item) => item.comp === 'UEFA Champions League').length },
      { key: 'other', label: 'Lainnya', count: results.filter((item) => !['La Liga', 'UEFA Champions League'].includes(item.comp)).length }
    ];

    container.innerHTML = defs.map((item) => `
      <button class="chip ${state.resultComp === item.key ? 'is-active' : ''}" data-result-comp="${esc(item.key)}">
        ${esc(item.label)} <small>${item.count}</small>
      </button>
    `).join('');

    if (container.dataset.bound !== '1') {
      container.dataset.bound = '1';
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-result-comp]');
        if (!button) return;
        state.resultComp = button.dataset.resultComp;
        $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
        renderResults();
      });
    }
  }

  function renderResults() {
    const container = $('#resultList');
    if (!container) return;

    const filtered = results.filter((item) => compMatches(item, state.resultComp));
    const count = $('#resultCount');
    if (count) count.textContent = `${filtered.length} laga dimainkan`;

    const lastFive = results.filter((item) => item.comp).slice(0, 5);
    const headForm = $('#resultsHeadForm');
    if (headForm) headForm.innerHTML = formPills(lastFive.map((item) => item.result));

    if (!filtered.length) {
      container.innerHTML = '<div class="empty"><strong>Belum ada hasil</strong><span>Hasil akan muncul setelah pertandingan selesai.</span></div>';
      return;
    }

    const groups = new Map();
    filtered.forEach((item) => {
      const key = monthLabel(item.ts);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });

    container.innerHTML = Array.from(groups.entries()).map(([month, items]) => `
      <div class="month-head">${esc(month)}</div>
      ${items.map(resultRow).join('')}
    `).join('');
  }

  function resultRow(item) {
    const date = dateParts(item.ts);
    const comp = compInfo(item.comp, item.stage);
    const [homeGoals, awayGoals] = (item.score || '0 - 0').split('-').map((value) => value.trim());
    const homeBarca = isBarcaTeam(item.home);
    const awayBarca = isBarcaTeam(item.away);

    return `
      <article class="result">
        <div class="result__outcome result__outcome--${esc(item.result)}" title="${item.result === 'W' ? 'Menang' : item.result === 'L' ? 'Kalah' : 'Imbang'}">
          ${esc(item.result)}
        </div>
        <div class="result__date">
          ${esc(date.day)} ${esc(date.month)}
          <small>${esc(date.weekday)} · ${esc(comp.short)}</small>
        </div>
        <div class="result__comp">
          <b>${esc(comp.label)}</b>
          ${esc(item.stage || '')}
        </div>
        <div class="result__match">
          <div class="result__team ${homeBarca ? 'is-barca' : ''}">
            ${badgeHTML(item.homeCode, item.home)}
            <span>${esc(shortName(item.home))}</span>
          </div>
          <div class="result__score">
            <strong>${esc(homeGoals)}</strong><span>–</span><strong>${esc(awayGoals)}</strong>
          </div>
          <div class="result__team result__team--away ${awayBarca ? 'is-barca' : ''}">
            ${badgeHTML(item.awayCode, item.away)}
            <span>${esc(shortName(item.away))}</span>
          </div>
        </div>
        <div class="result__venue">${esc(item.venue || '')}</div>
        <span class="result__actions">
          <button class="icon-btn icon-btn--sm" data-match="${esc(item.id)}" aria-label="Detail laga" title="Detail laga">
            <svg><use href="#i-arrow"></use></svg>
          </button>
          <a class="icon-btn icon-btn--sm" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Buka Match Center" title="Match Center">
            <svg><use href="#i-external"></use></svg>
          </a>
        </span>
      </article>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Standings                                                          */
  /* ------------------------------------------------------------------ */

  function renderStandings() {
    const body = $('#standingsBody');
    if (!body) return;
    const barca = standings.find((team) => isBarcaTeam(team.team));

    const updated = $('#standingsUpdated');
    if (updated) updated.textContent = `Diperbarui ${meta.standingsUpdated}`;

    body.innerHTML = standings.map((team) => {
      const zone = team.pos <= 4 ? 'ucl' : team.pos === 5 ? 'uel' : team.pos >= 18 ? 'rel' : '';
      return `
        <tr class="${isBarcaTeam(team.team) ? 'is-barca' : ''}">
          <td>
            <span class="pos-cell">
              <i class="zone-dot ${zone ? 'zone-dot--' + zone : ''}"></i>${team.pos}
            </span>
          </td>
          <td>
            <div class="team-cell">
              ${badgeHTML(team.code, team.team)}
              <span class="team-cell__name">${esc(shortName(team.team))}</span>
            </div>
          </td>
          <td>${team.mp}</td>
          <td>${team.w}</td>
          <td>${team.d}</td>
          <td>${team.l}</td>
          <td class="col-optional">${team.gf}</td>
          <td class="col-optional">${team.ga}</td>
          <td>${team.gd > 0 ? '+' : ''}${team.gd}</td>
          <td class="col-pts">${team.pts}</td>
          <td>
            <span class="form-mini">
              ${team.form.map((result) => `<span class="form-pill--${esc(result)}">${esc(result)}</span>`).join('')}
            </span>
          </td>
        </tr>
      `;
    }).join('');

    const headPill = $('.table-card__head .pill');
    if (headPill && barca) headPill.textContent = `${barca.pts} poin · ${barca.gd > 0 ? '+' : ''}${barca.gd}`;
  }

  /* ------------------------------------------------------------------ */
  /* Squad & player stats                                               */
  /* ------------------------------------------------------------------ */

  let modalTimer = null;
  let lastFocused = null;

  function squadTotals() {
    return players.reduce((totals, player) => {
      totals.goals += player.goals;
      totals.assists += player.assists;
      totals.yellow += player.yellow;
      totals.red += player.red;
      totals.cleanSheets += player.cleanSheets || 0;
      totals.ratingWeighted += player.rating * player.minutes;
      totals.minutes += player.minutes;
      return totals;
    }, {
      goals: 0, assists: 0, yellow: 0, red: 0, cleanSheets: 0,
      ratingWeighted: 0, minutes: 0
    });
  }

  function playerMetric(player) {
    if (player.pos === 'GK') return player.saves || 0;
    if (player.pos === 'DF') return player.tackles || 0;
    if (player.pos === 'MF') return player.keyPasses || 0;
    return player.goals;
  }

  function playerMetricLabel(player) {
    if (player.pos === 'GK') return `${player.saves || 0} penyelamatan`;
    if (player.pos === 'DF') return `${player.tackles || 0} tekel`;
    if (player.pos === 'MF') return `${player.keyPasses || 0} peluang diciptakan`;
    return `${player.goals} gol`;
  }

  function ratingClass(rating) {
    if (rating >= 7.8) return 'player-rating--top';
    if (rating >= 7.2) return 'player-rating--good';
    return '';
  }

  function shirtHTML(player, size) {
    const pos = POSITIONS[player.pos] || POSITIONS.MF;
    return `<span class="player-shirt player-shirt--${pos.cls} ${size === 'lg' ? 'player-shirt--lg' : ''}">` +
      `<svg aria-hidden="true"><use href="#i-shirt"></use></svg>` +
      `<b>${esc(player.num)}</b>` +
      `</span>`;
  }

  function renderSquadSummary() {
    const ribbon = $('#squadSummary');
    if (!ribbon) return;
    const totals = squadTotals();
    const matches = squadMeta.matches || 23;
    const avgRating = totals.minutes ? totals.ratingWeighted / totals.minutes : 0;
    const topRated = players.slice().sort((a, b) => b.rating - a.rating)[0];

    const stats = [
      {
        label: 'Gol skuad',
        value: String(totals.goals),
        sub: `${matches} laga · ${(totals.goals / matches).toFixed(1)} per laga`
      },
      {
        label: 'Assist',
        value: String(totals.assists),
        sub: `${(totals.assists / matches).toFixed(1)} per laga · ${players.filter((player) => player.assists > 0).length} pemain`
      },
      {
        label: 'Clean sheet',
        value: String(totals.cleanSheets),
        sub: `Dari ${matches} laga semua kompetisi`
      },
      {
        label: 'Rating rata-rata',
        value: avgRating.toFixed(1),
        sub: `Tertinggi: ${topRated.name} (${topRated.rating.toFixed(1)})`
      }
    ];

    ribbon.innerHTML = stats.map((stat) => `
      <div class="stat">
        <span class="stat__label">${esc(stat.label)}</span>
        <span class="stat__value">${esc(stat.value)}</span>
        <span class="stat__sub">${esc(stat.sub)}</span>
      </div>
    `).join('');

    const count = $('#squadCount');
    if (count) count.textContent = String(players.length);
    const metaLabel = $('#squadMetaLabel');
    if (metaLabel) metaLabel.textContent = `${matches} laga dimainkan`;
  }

  function leaderCard(title, subtitle, key) {
    const sorted = players.slice().sort((a, b) => b[key] - a[key] || b.goals - a.goals).slice(0, 5);
    const max = sorted[0] ? sorted[0][key] : 1;
    const unit = key === 'goals' ? 'gol' : 'assist';

    return `
      <article class="card leader-card">
        <div class="card-head">
          <div>
            <h3>${esc(title)}</h3>
            <span>${esc(subtitle)}</span>
          </div>
          <span class="pill pill--subtle">${esc(unit)}</span>
        </div>
        <ol class="leader-list">
          ${sorted.map((player, index) => `
            <li>
              <button class="leader-row" type="button" data-player="${esc(player.id)}" aria-label="Detail ${esc(player.name)}">
                <span class="leader-row__rank">${index + 1}</span>
                ${shirtHTML(player)}
                <span class="leader-row__name">
                  ${esc(player.name)}
                  <small>${esc(POSITIONS[player.pos].label)}</small>
                </span>
                <span class="leader-row__bar" aria-hidden="true">
                  <i style="width:${Math.max(6, Math.round((player[key] / max) * 100))}%"></i>
                </span>
                <b>${esc(player[key])}</b>
              </button>
            </li>
          `).join('')}
        </ol>
      </article>
    `;
  }

  function renderSquadLeaders() {
    const container = $('#squadLeaders');
    if (!container) return;
    container.innerHTML =
      leaderCard('Top skor', 'Gol di semua kompetisi', 'goals') +
      leaderCard('Top assist', 'Umpan gol di semua kompetisi', 'assists');
  }

  function renderSquadFilters() {
    const container = $('#squadPosFilters');
    if (!container) return;
    const defs = [{ key: 'all', label: 'Semua', count: players.length }].concat(
      Object.keys(POSITIONS).map((key) => ({
        key,
        label: POSITIONS[key].label,
        count: players.filter((player) => player.pos === key).length
      }))
    );

    container.innerHTML = defs.map((item) => `
      <button class="chip ${state.squadPos === item.key ? 'is-active' : ''}" data-squad-pos="${esc(item.key)}">
        ${esc(item.label)} <small>${item.count}</small>
      </button>
    `).join('');

    if (container.dataset.bound !== '1') {
      container.dataset.bound = '1';
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-squad-pos]');
        if (!button) return;
        state.squadPos = button.dataset.squadPos;
        $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
        renderPlayers();
      });
    }

    const sortContainer = $('#squadSort');
    if (sortContainer && sortContainer.dataset.bound !== '1') {
      sortContainer.dataset.bound = '1';
      sortContainer.addEventListener('click', (event) => {
        const button = event.target.closest('[data-sort]');
        if (!button) return;
        state.squadSort = button.dataset.sort;
        $$('.segmented__btn', sortContainer).forEach((item) => item.classList.toggle('is-active', item === button));
        renderPlayers();
      });
    }
  }

  function playerCard(player) {
    const pos = POSITIONS[player.pos] || POSITIONS.MF;
    const metric = playerMetric(player);
    const maxMetric = Math.max(...players.map(playerMetric), 1);
    const share = Math.max(3, Math.round((metric / maxMetric) * 100));
    const armband = player.captain ? '<i class="player-card__armband" title="Kapten">C</i>' : '';
    const vice = player.vice ? '<i class="player-card__armband player-card__armband--vice" title="Wakil kapten">V</i>' : '';

    return `
      <button class="player-card player-card--${pos.cls}" type="button" data-player="${esc(player.id)}" aria-label="Detail statistik ${esc(player.name)}">
        <div class="player-card__top">
          ${shirtHTML(player)}
          <span class="player-card__id">
            <span class="player-card__name"><span class="player-card__name-text">${esc(player.name)}</span>${armband}${vice}</span>
            <span class="player-card__role">${esc(player.flag)} ${esc(player.role)} · ${player.age} th</span>
          </span>
          <span class="player-rating ${ratingClass(player.rating)}">${player.rating.toFixed(1)}</span>
        </div>
        <div class="player-card__stats">
          <span><b>${player.apps}</b><small>Main</small></span>
          <span><b>${player.goals}</b><small>Gol</small></span>
          <span><b>${player.assists}</b><small>Assist</small></span>
          <span><b>${player.minutes.toLocaleString('id-ID')}</b><small>Menit</small></span>
        </div>
        <div class="player-card__foot">
          <span class="player-card__bar" aria-hidden="true"><i style="width:${share}%"></i></span>
          <span>${esc(playerMetricLabel(player))}</span>
        </div>
      </button>
    `;
  }

  function renderPlayers() {
    const grid = $('#playerGrid');
    if (!grid) return;

    const sorters = {
      goals: (a, b) => b.goals - a.goals || b.assists - a.assists,
      assists: (a, b) => b.assists - a.assists || b.goals - a.goals,
      minutes: (a, b) => b.minutes - a.minutes,
      rating: (a, b) => b.rating - a.rating || b.minutes - a.minutes
    };
    const sortLabels = { goals: 'gol', assists: 'assist', minutes: 'menit bermain', rating: 'rating' };
    const filtered = players
      .filter((player) => state.squadPos === 'all' || player.pos === state.squadPos)
      .sort(sorters[state.squadSort] || sorters.goals);

    const meta = $('#squadListMeta');
    if (meta) {
      meta.textContent = `${filtered.length} pemain · diurutkan menurut ${sortLabels[state.squadSort] || 'gol'}`;
    }

    if (!filtered.length) {
      grid.innerHTML = '<div class="empty"><strong>Tidak ada pemain untuk filter ini</strong><span>Coba pilih posisi lain.</span></div>';
      return;
    }

    grid.innerHTML = filtered.map(playerCard).join('');
  }

  function meterRow(label, value, max, suffix) {
    const pct = max ? Math.max(4, Math.round((value / max) * 100)) : 0;
    return `
      <div class="meter-row">
        <span class="meter-row__label">${esc(label)}</span>
        <span class="meter-row__track" aria-hidden="true"><i style="width:${pct}%"></i></span>
        <b>${esc(value)}${suffix ? `<small>${esc(suffix)}</small>` : ''}</b>
      </div>
    `;
  }

  function playerDetailStats(player) {
    if (player.pos === 'GK') {
      return [
        ['Penyelamatan', player.saves || 0],
        ['Clean sheet', player.cleanSheets || 0],
        ['Kebobolan', player.conceded || 0]
      ];
    }
    if (player.pos === 'DF') {
      return [
        ['Tekel', player.tackles || 0],
        ['Intersep', player.interceptions || 0],
        ['Akurasi umpan', `${player.passAcc || 0}%`]
      ];
    }
    if (player.pos === 'MF') {
      return [
        ['Peluang diciptakan', player.keyPasses || 0],
        ['Akurasi umpan', `${player.passAcc || 0}%`],
        ['Tekel', player.tackles || 0]
      ];
    }
    return [
      ['Tembakan', player.shots || 0],
      ['Peluang diciptakan', player.keyPasses || 0],
      ['Dribel sukses', player.dribbles || 0]
    ];
  }

  function playerModalHTML(player) {
    const pos = POSITIONS[player.pos] || POSITIONS.MF;
    const maxGoals = Math.max(...players.map((item) => item.goals), 1);
    const maxAssists = Math.max(...players.map((item) => item.assists), 1);
    const maxMinutes = Math.max(...players.map((item) => item.minutes), 1);
    const roleTag = player.captain ? 'Kapten' : player.vice ? 'Wakil kapten' : pos.label;
    const details = playerDetailStats(player);

    return `
      <div class="player-hero player-hero--${pos.cls}">
        ${shirtHTML(player, 'lg')}
        <div class="player-hero__copy">
          <span class="player-hero__eyebrow">${esc(pos.label)} · #${esc(player.num)}</span>
          <h2 id="playerModalTitle">${esc(player.name)}</h2>
          <p>${esc(player.flag)} ${esc(player.country)} · ${player.age} tahun · ${esc(roleTag)}</p>
        </div>
        <span class="player-rating player-rating--lg ${ratingClass(player.rating)}">${player.rating.toFixed(1)}</span>
      </div>

      <div class="player-modal__stats">
        <div><b>${player.apps}</b><span>Main</span></div>
        <div><b>${player.starts}</b><span>Starter</span></div>
        <div><b>${player.minutes.toLocaleString('id-ID')}</b><span>Menit</span></div>
        <div><b>${player.goals}</b><span>Gol</span></div>
        <div><b>${player.assists}</b><span>Assist</span></div>
        <div><b>${player.yellow}${player.red ? ' / ' + player.red : ''}</b><span>Kartu</span></div>
      </div>

      <div class="player-modal__section">
        <h3>Kontribusi musim ini</h3>
        ${meterRow('Gol', player.goals, maxGoals)}
        ${meterRow('Assist', player.assists, maxAssists)}
        ${meterRow('Menit bermain', player.minutes, maxMinutes, "'")}
        ${meterRow('Rating', player.rating.toFixed(1), 10)}
      </div>

      <div class="player-modal__section">
        <h3>Statistik ${esc(pos.label.toLowerCase())}</h3>
        <div class="detail-grid">
          ${details.map(([label, value]) => `
            <div class="detail-stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>
          `).join('')}
        </div>
      </div>

      <p class="player-modal__note">
        Data musim ${esc(meta.season)} · ${esc(squadMeta.updated)} · Sumber: ${esc(squadMeta.source)}
      </p>
    `;
  }

  function openPlayerModal(id) {
    const player = players.find((item) => item.id === id);
    const modal = $('#playerModal');
    const body = $('#playerModalBody');
    if (!player || !modal || !body) return;

    window.clearTimeout(modalTimer);
    lastFocused = document.activeElement;
    body.innerHTML = playerModalHTML(player);
    modal.hidden = false;
    document.body.classList.add('is-modal-open');
    const closeButton = $('.player-modal__close', modal);
    if (closeButton) closeButton.focus();
    window.requestAnimationFrame(() => modal.classList.add('is-open'));
  }

  function closePlayerModal() {
    const modal = $('#playerModal');
    const body = $('#playerModalBody');
    if (!modal || modal.hidden) return;
    modal.classList.remove('is-open');
    document.body.classList.remove('is-modal-open');
    window.clearTimeout(modalTimer);
    modalTimer = window.setTimeout(() => {
      modal.hidden = true;
      if (body) body.innerHTML = '';
    }, 180);
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  /* ------------------------------------------------------------------ */
  /* Match detail modal                                                 */
  /* ------------------------------------------------------------------ */

  function matchFormFor(team) {
    const row = standings.find((item) => item.team === team);
    return row ? row.form : [];
  }

  function matchDetailHTML(match) {
    const phase = matchPhase(match);
    const score = scoreText(match);
    const comp = compInfo(match.comp, match.stage);
    const homeIsBarca = isBarcaTeam(match.home);
    const date = fmtDateLong.format(parseDate(match.ts));
    const kickoff = match.tba ? 'TBA' : `${timeLabel(match)} WIB`;
    const homeForm = matchFormFor(match.home);
    const awayForm = matchFormFor(match.away);
    const active = reminders.has(match.id);
    const countdown = phase.key === 'upcoming' && !score && !match.tba
      ? `<div class="match-detail__countdown" aria-label="Hitung mundur kick-off">
           <div><b id="md-d">0</b><span>Hari</span></div>
           <div><b id="md-h">00</b><span>Jam</span></div>
           <div><b id="md-m">00</b><span>Menit</span></div>
           <div><b id="md-s">00</b><span>Detik</span></div>
         </div>`
      : '';

    const metaRows = [
      ['Kompetisi', comp.label],
      ['Fase', match.stage || '—'],
      ['Venue', match.venue || 'Belum diumumkan'],
      ['Status', phase.label]
    ];
    if (match.referee) metaRows.push(['Wasit', match.referee]);
    if (match.attendance) metaRows.push(['Penonton', Number(match.attendance).toLocaleString('id-ID')]);

    const eventRows = Array.isArray(match.events) && match.events.length
      ? `<div class="match-detail__section">
           <h3>Jalannya pertandingan</h3>
           <ol class="match-timeline">
             ${match.events.map((event) => `
               <li>
                 <b>${esc(event.minute != null ? `${event.minute}'` : '•')}</b>
                 <span>${esc(event.player || event.detail || event.type || 'Kejadian')}</span>
                 ${event.team ? `<small>${esc(shortName(event.team))}</small>` : ''}
               </li>
             `).join('')}
           </ol>
         </div>`
      : '';

    const statRows = match.stats && typeof match.stats === 'object'
      ? `<div class="match-detail__section">
           <h3>Statistik laga</h3>
           ${Object.entries(match.stats).map(([label, values]) => {
             if (!Array.isArray(values) || values.length < 2) return '';
             const [homeValue, awayValue] = values;
             const max = Math.max(Number(homeValue) || 0, Number(awayValue) || 0, 1);
             return `<div class="match-stat">
               <span>${esc(homeValue)}</span>
               <div class="match-stat__bars">
                 <i style="width:${Math.round((Number(homeValue) || 0) / max * 100)}%"></i>
                 <i style="width:${Math.round((Number(awayValue) || 0) / max * 100)}%"></i>
               </div>
               <span>${esc(awayValue)}</span>
               <small>${esc(label)}</small>
             </div>`;
           }).join('')}
         </div>`
      : '';

    const lineupRows = match.lineups && (match.lineups.home || match.lineups.away)
      ? `<div class="match-detail__section">
           <h3>Starting XI</h3>
           <div class="match-lineups">
             <div><b>${esc(shortName(match.home))}</b>${(match.lineups.home || []).map((name) => `<span>${esc(name)}</span>`).join('')}</div>
             <div><b>${esc(shortName(match.away))}</b>${(match.lineups.away || []).map((name) => `<span>${esc(name)}</span>`).join('')}</div>
           </div>
         </div>`
      : '';

    const detailNote = (!match.events && !match.stats && !match.lineups)
      ? `<p class="match-detail__note">Statistik detail (lineup, possession, shots) tersedia di Match Center resmi. Data live di sini mencakup skor, status, venue, dan form terbaru.</p>`
      : '';

    return `
      <div class="match-detail__top">
        <span class="pill">${esc(comp.label)}${match.stage ? ' · ' + esc(match.stage) : ''}</span>
        <span class="match-status match-status--${phase.key}">${esc(phase.label)}</span>
      </div>

      <h2 id="matchModalTitle">${esc(shortName(match.home))} vs ${esc(shortName(match.away))}</h2>
      <p class="match-detail__date">${esc(date)} · ${esc(kickoff)}${match.venue ? ' · ' + esc(match.venue) : ''}</p>

      <div class="match-detail__board">
        <div class="match-detail__team ${homeIsBarca ? 'is-barca' : ''}">
          ${badgeHTML(match.homeCode, match.home, true)}
          <strong>${esc(shortName(match.home))}</strong>
          <small>Tuan rumah</small>
        </div>
        <div class="match-detail__middle">
          ${score ? `<b>${esc(score)}</b><small>${esc(phase.label)}</small>` : `<b>VS</b><small>${esc(kickoff)}</small>`}
        </div>
        <div class="match-detail__team ${!homeIsBarca ? 'is-barca' : ''}">
          ${badgeHTML(match.awayCode, match.away, true)}
          <strong>${esc(shortName(match.away))}</strong>
          <small>Tandang</small>
        </div>
      </div>

      ${countdown}

      <div class="match-detail__meta">
        ${metaRows.map(([label, value]) => `
          <div><span>${esc(label)}</span><b>${esc(value)}</b></div>
        `).join('')}
      </div>

      <div class="match-detail__section">
        <h3>Form 5 laga</h3>
        <div class="match-detail__form">
          <div>
            <span>${esc(shortName(match.home))}</span>
            <div class="form-pills">${homeForm.length ? formPills(homeForm) : '<i class="muted">Belum ada data</i>'}</div>
          </div>
          <div>
            <span>${esc(shortName(match.away))}</span>
            <div class="form-pills">${awayForm.length ? formPills(awayForm) : '<i class="muted">Belum ada data</i>'}</div>
          </div>
        </div>
      </div>

      ${eventRows}
      ${statRows}
      ${lineupRows}
      ${detailNote}

      <div class="match-detail__actions">
        ${['ft', 'off', 'live'].includes(phase.key) ? '' : `
          <button class="btn btn--primary ${active ? 'is-saved' : ''}" data-remind="${esc(match.id)}" aria-pressed="${active}">
            <svg><use href="#i-bell"></use></svg>
            <span class="remind-label">${active ? 'Pengingat aktif' : 'Ingatkan saya'}</span>
          </button>
        `}
        <button class="btn btn--ghost" data-ics="${esc(match.id)}">
          <svg><use href="#i-download"></use></svg> Simpan .ics
        </button>
        ${match.video ? `<a class="btn btn--ghost" href="${esc(match.video)}" target="_blank" rel="noopener noreferrer">Highlight <svg><use href="#i-external"></use></svg></a>` : ''}
        <a class="btn btn--ghost" href="${esc(match.url)}" target="_blank" rel="noopener noreferrer">
          Match Center <svg><use href="#i-external"></use></svg>
        </a>
      </div>
      <p class="match-detail__source">Sumber: ${esc(match.source || 'fcbarcelona.com')}${match.minute ? ` · menit ${esc(match.minute)}` : ''}</p>
    `;
  }

  function startMatchModalCountdown(match) {
    if (matchCountdownTimer) {
      window.clearInterval(matchCountdownTimer);
      matchCountdownTimer = null;
    }
    if (!match || scoreText(match) || match.tba) return;

    const days = $('#md-d');
    const hours = $('#md-h');
    const minutes = $('#md-m');
    const seconds = $('#md-s');
    if (!days || !hours || !minutes || !seconds) return;

    const target = Number(match.ts);
    const tick = () => {
      const diff = Math.max(0, target - Date.now());
      days.textContent = String(Math.floor(diff / 86400000));
      hours.textContent = String(Math.floor((diff % 86400000) / 3600000)).padStart(2, '0');
      minutes.textContent = String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0');
      seconds.textContent = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
      if (diff <= 0 && matchCountdownTimer) {
        window.clearInterval(matchCountdownTimer);
        matchCountdownTimer = null;
        refreshLive();
      }
    };
    tick();
    if (target > Date.now()) matchCountdownTimer = window.setInterval(tick, 1000);
  }

  function refreshOpenMatchModal() {
    if (!currentMatchId) return;
    const modal = $('#matchModal');
    const body = $('#matchModalBody');
    const match = findMatchById(currentMatchId);
    if (!modal || modal.hidden || !body || !match) return;
    body.innerHTML = matchDetailHTML(match);
    syncReminderButtons();
    startMatchModalCountdown(match);
  }

  function openMatchModal(id) {
    const match = findMatchById(id);
    const modal = $('#matchModal');
    const body = $('#matchModalBody');
    if (!match || !modal || !body) return;

    lastMatchFocused = document.activeElement;
    closePlayerModal();
    window.clearTimeout(matchModalTimer);
    currentMatchId = id;
    body.innerHTML = matchDetailHTML(match);
    modal.hidden = false;
    document.body.classList.add('is-modal-open');
    syncReminderButtons();
    startMatchModalCountdown(match);
    const closeButton = $('.player-modal__close', modal);
    if (closeButton) closeButton.focus();
    window.requestAnimationFrame(() => modal.classList.add('is-open'));
  }

  function closeMatchModal() {
    const modal = $('#matchModal');
    const body = $('#matchModalBody');
    if (!modal || modal.hidden) return;
    modal.classList.remove('is-open');
    document.body.classList.remove('is-modal-open');
    window.clearInterval(matchCountdownTimer);
    matchCountdownTimer = null;
    currentMatchId = null;
    window.clearTimeout(matchModalTimer);
    matchModalTimer = window.setTimeout(() => {
      modal.hidden = true;
      if (body) body.innerHTML = '';
    }, 180);
    if (lastMatchFocused && typeof lastMatchFocused.focus === 'function') lastMatchFocused.focus();
  }

  /* Dipakai wrapper Android untuk tombol kembali perangkat. */
  window.androidBack = function () {
    const matchModal = $('#matchModal');
    if (matchModal && !matchModal.hidden) {
      closeMatchModal();
      return 'handled';
    }
    const modal = $('#playerModal');
    if (modal && !modal.hidden) {
      closePlayerModal();
      return 'handled';
    }
    const active = $('.view.is-active');
    if (active && active.id !== 'view-matchday') {
      setView('matchday');
      return 'handled';
    }
    return 'exit';
  };

  /* ------------------------------------------------------------------ */
  /* News                                                               */
  /* ------------------------------------------------------------------ */

  function renderNewsFilters() {
    const container = $('#newsFilters');
    if (!container) return;
    const categories = Array.from(new Set(news.map((item) => item.category))).filter(Boolean);
    const defs = [{ key: 'all', label: 'Semua', count: news.length }].concat(
      categories.map((category) => ({
        key: category,
        label: category,
        count: news.filter((item) => item.category === category).length
      }))
    );

    container.innerHTML = defs.map((item) => `
      <button class="chip ${state.newsCat === item.key ? 'is-active' : ''}" data-news-cat="${esc(item.key)}">
        ${esc(item.label)} <small>${item.count}</small>
      </button>
    `).join('');

    if (container.dataset.bound !== '1') {
      container.dataset.bound = '1';
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-news-cat]');
        if (!button) return;
        state.newsCat = button.dataset.newsCat;
        $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
        renderNews();
      });
    }

    const search = $('#newsSearch');
    if (search && search.dataset.bound !== '1') {
      search.dataset.bound = '1';
      search.addEventListener('input', () => {
        state.newsQuery = search.value;
        renderNews();
      });
    }
  }

  function renderNews() {
    const featuredContainer = $('#featuredNews');
    const grid = $('#newsGrid');
    const empty = $('#newsEmpty');
    if (!featuredContainer || !grid) return;

    const query = state.newsQuery.trim().toLowerCase();
    const filtered = news.filter((item) => {
      if (state.newsCat !== 'all' && item.category !== state.newsCat) return false;
      if (!query) return true;
      const haystack = [item.title, item.summary, item.desc, item.category].join(' ').toLowerCase();
      return haystack.includes(query);
    });

    if (!filtered.length) {
      featuredContainer.innerHTML = '';
      grid.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }

    if (empty) empty.hidden = true;
    const [featured, ...rest] = filtered;
    featuredContainer.innerHTML = featuredNewsCard(featured);
    grid.innerHTML = rest.map(newsCard).join('');
  }

  function featuredNewsCard(item) {
    return `
      <a class="news-hero" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
        <div class="news-hero__media">
          <img src="${esc(item.imgHero || item.img)}" alt="${esc(item.title)}" loading="eager" onerror="this.style.display='none'">
        </div>
        <div class="news-hero__body">
          <div class="news-hero__meta">
            <span class="news-tag">${esc(item.category)}</span>
            <span>${esc(newsDate(item))}</span>
          </div>
          <h2>${esc(item.title)}</h2>
          <p>${esc(item.summary)}</p>
          <span class="news-hero__cta">Baca di situs resmi <svg><use href="#i-external"></use></svg></span>
        </div>
      </a>
    `;
  }

  function newsCard(item) {
    return `
      <a class="news-card" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
        <div class="news-card__media">
          <img src="${esc(item.imgCard || item.img)}" alt="${esc(item.title)}" loading="lazy" onerror="this.style.display='none'">
          <span class="news-tag">${esc(item.category)}</span>
        </div>
        <div class="news-card__body">
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.summary)}</p>
          <div class="news-card__meta">
            <span>${esc(newsDate(item))}</span>
            <svg><use href="#i-external"></use></svg>
          </div>
        </div>
      </a>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Reminders & calendar                                               */
  /* ------------------------------------------------------------------ */

  function syncReminderButtons() {
    $$('[data-remind]').forEach((button) => {
      const active = reminders.has(button.dataset.remind);
      button.classList.toggle('is-saved', active);
      button.setAttribute('aria-pressed', String(active));
      const label = button.querySelector('.remind-label');
      if (label) label.textContent = active ? 'Pengingat aktif' : 'Ingatkan saya';
      const title = active ? 'Hapus pengingat' : 'Ingatkan saya';
      button.setAttribute('title', title);
      if (!label) button.setAttribute('aria-label', title);
    });

    $$('[data-fixture]').forEach((element) => {
      element.classList.toggle('is-reminded', reminders.has(element.dataset.fixture));
    });
  }

  function reminderPayload(match) {
    const comp = compInfo(match.comp, match.stage);
    const kickoff = match.tba ? 'TBA' : `${timeLabel(match)} WIB`;
    return {
      id: match.id,
      title: `${shortName(match.home)} vs ${shortName(match.away)}`,
      body: `${comp.label} · ${fmtDateShort.format(parseDate(match.ts))} · ${kickoff}`,
      triggerAt: Math.max(Date.now() + 5000, Number(match.ts) - REMINDER_LEAD_MS)
    };
  }

  function requestNotificationPermission() {
    if (window.FCBAndroid && typeof window.FCBAndroid.requestNotificationPermission === 'function') {
      window.FCBAndroid.requestNotificationPermission();
      return;
    }
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }

  async function showWebNotification(payload) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const options = {
      body: payload.body,
      tag: payload.id,
      icon: 'assets/img/icon-192.png',
      badge: 'assets/img/icon-192.png',
      data: { url: './index.html#matchday' },
      renotify: true
    };
    try {
      if ('serviceWorker' in navigator) {
        const registration = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((resolve) => window.setTimeout(() => resolve(null), 1500))
        ]);
        if (registration && typeof registration.showNotification === 'function') {
          await registration.showNotification(payload.title, options);
          return true;
        }
      }
      new Notification(payload.title, options);
      return true;
    } catch (error) {
      return false;
    }
  }

  function cancelWebReminder(id) {
    const timer = webReminderTimers.get(id);
    if (timer) window.clearTimeout(timer);
    webReminderTimers.delete(id);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((registration) => registration.getNotifications({ tag: id }))
        .then((items) => items.forEach((item) => item.close()))
        .catch(() => {});
    }
  }

  function scheduleWebReminder(payload) {
    cancelWebReminder(payload.id);
    const delay = payload.triggerAt - Date.now();
    if (delay <= 0 || delay > 6 * 60 * 60 * 1000) return;
    const timer = window.setTimeout(() => {
      showWebNotification(payload).then((shown) => {
        if (shown) {
          notified.add(payload.id);
          saveNotified();
        }
      });
      webReminderTimers.delete(payload.id);
    }, delay);
    webReminderTimers.set(payload.id, timer);
  }

  function checkDueWebReminders() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = Date.now();
    for (const id of reminders) {
      if (notified.has(id)) continue;
      const match = findMatchById(id);
      if (!match) continue;
      const triggerAt = Number(match.ts) - REMINDER_LEAD_MS;
      if (now >= triggerAt && now < Number(match.ts) + 2 * 60 * 60 * 1000) {
        showWebNotification(reminderPayload(match)).then((shown) => {
          if (shown) {
            notified.add(id);
            saveNotified();
          }
        });
      }
    }
  }

  function syncReminderSchedule(match, active) {
    if (!match) return;
    const payload = reminderPayload(match);
    if (window.FCBAndroid && typeof window.FCBAndroid.scheduleReminder === 'function') {
      if (active) {
        window.FCBAndroid.scheduleReminder(payload.id, payload.title, payload.body, payload.triggerAt);
      } else if (typeof window.FCBAndroid.cancelReminder === 'function') {
        window.FCBAndroid.cancelReminder(payload.id);
      }
      return;
    }
    if (active) scheduleWebReminder(payload);
    else cancelWebReminder(payload.id);
  }

  function syncAllReminders() {
    for (const id of reminders) {
      const match = findMatchById(id);
      if (!match) continue;
      const phase = matchPhase(match);
      if (phase.key !== 'upcoming' && phase.key !== 'tba') {
        syncReminderSchedule(match, false);
        continue;
      }
      syncReminderSchedule(match, true);
    }
    checkDueWebReminders();
  }

  function toggleReminder(id) {
    if (!id) return;
    const match = findMatchById(id);
    if (!match) return;

    if (reminders.has(id)) {
      reminders.delete(id);
      syncReminderSchedule(match, false);
      toast('Pengingat dihapus.');
    } else {
      reminders.add(id);
      requestNotificationPermission();
      syncReminderSchedule(match, true);
      const label = `${shortName(match.home)} vs ${shortName(match.away)}`;
      toast(`Pengingat disimpan: ${label}. Notifikasi 30 menit sebelum kick-off.`);
    }

    saveReminders();
    syncReminderButtons();
  }

  function escapeICS(value) {
    return String(value || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function icsStamp(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function slug(value) {
    return String(value || 'match')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function downloadICS(fixture) {
    const start = new Date(fixture.ts);
    const end = new Date(fixture.ts + 2 * 60 * 60 * 1000);
    const comp = compInfo(fixture.comp, fixture.stage);
    const summary = `${fixture.home} vs ${fixture.away} — ${comp.label}`;
    const description = [
      `${comp.label}${fixture.stage ? ' · ' + fixture.stage : ''}`,
      fixture.tba ? 'Waktu kick-off belum diumumkan.' : `Kick-off: ${timeLabel(fixture)} WIB`,
      `Sumber: ${fixture.url}`
    ].join('\n');

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//FCB Matchday//ID',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:fcb-${fixture.id}@fcb-matchday`,
      `DTSTAMP:${icsStamp(new Date())}`,
      `DTSTART:${icsStamp(start)}`,
      `DTEND:${icsStamp(end)}`,
      `SUMMARY:${escapeICS(summary)}`,
      `LOCATION:${escapeICS(fixture.venue || '')}`,
      `DESCRIPTION:${escapeICS(description)}`,
      `URL:${fixture.url}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT30M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeICS(summary)}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ];

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const filename = `fcb-${slug(fixture.home)}-${slug(fixture.away)}.ics`;

    // Wrapper Android tidak bisa mengunduh lewat <a download>, jadi simpan via jembatan native.
    if (window.FCBAndroid && typeof window.FCBAndroid.saveFile === 'function') {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        window.FCBAndroid.saveFile(filename, 'text/calendar', base64);
      };
      reader.onerror = () => toast('Gagal menyiapkan file kalender.');
      reader.readAsDataURL(blob);
      return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('File kalender diunduh. Buka untuk menambahkan ke kalender.');
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                         */
  /* ------------------------------------------------------------------ */

  function setView(name, options) {
    const opts = options || {};
    const view = VIEWS.includes(name) ? name : 'matchday';

    VIEWS.forEach((key) => {
      const panel = document.getElementById('view-' + key);
      const active = key === view;
      if (panel) {
        panel.classList.toggle('is-active', active);
        panel.hidden = !active;
      }
    });

    $$('.tab').forEach((tab) => {
      const active = tab.dataset.view === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });

    $$('.bottom-nav__item').forEach((item) => {
      item.classList.toggle('is-active', item.dataset.view === view);
    });

    document.title = TITLES[view];

    if (opts.scroll !== false) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    }

    try {
      if (window.location.hash !== '#' + view) {
        window.history.replaceState(null, '', '#' + view);
      }
    } catch (error) {
      /* file:// di beberapa browser membatasi History API. */
    }
  }

  function bindNavigation() {
    document.addEventListener('click', (event) => {
      const closeMatch = event.target.closest('[data-close-match]');
      if (closeMatch) {
        event.preventDefault();
        closeMatchModal();
        return;
      }

      const closePlayer = event.target.closest('[data-close-player]');
      if (closePlayer) {
        event.preventDefault();
        closePlayerModal();
        return;
      }

      const matchButton = event.target.closest('[data-match]');
      if (matchButton) {
        event.preventDefault();
        openMatchModal(matchButton.dataset.match);
        return;
      }

      const playerButton = event.target.closest('[data-player]');
      if (playerButton) {
        event.preventDefault();
        openPlayerModal(playerButton.dataset.player);
        return;
      }

      const viewButton = event.target.closest('[data-view]');
      if (viewButton) {
        event.preventDefault();
        setView(viewButton.dataset.view);
        return;
      }

      const viewLink = event.target.closest('[data-view-link]');
      if (viewLink) {
        event.preventDefault();
        setView(viewLink.dataset.viewLink);
        return;
      }

      const remind = event.target.closest('[data-remind]');
      if (remind) {
        event.preventDefault();
        toggleReminder(remind.dataset.remind);
        return;
      }

      const ics = event.target.closest('[data-ics]');
      if (ics) {
        event.preventDefault();
        const match = findMatchById(ics.dataset.ics);
        if (match) downloadICS(match);
      }
    });

    window.addEventListener('hashchange', () => {
      setView(window.location.hash.replace('#', ''), { scroll: false });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeMatchModal();
        closePlayerModal();
        return;
      }
      if (event.key !== 'Tab') return;

      const matchModal = $('#matchModal');
      const playerModal = $('#playerModal');
      const modal = matchModal && !matchModal.hidden
        ? matchModal
        : (playerModal && !playerModal.hidden ? playerModal : null);
      if (!modal) return;

      const focusables = $$('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
        .filter((element) => element.getClientRects().length > 0);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    const tabList = $('.tabs__inner');
    if (tabList) {
      tabList.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const tabs = $$('.tab', tabList);
        const current = tabs.findIndex((tab) => tab.classList.contains('is-active'));
        let nextIndex = current;
        if (event.key === 'ArrowRight') nextIndex = (current + 1) % tabs.length;
        if (event.key === 'ArrowLeft') nextIndex = (current - 1 + tabs.length) % tabs.length;
        if (event.key === 'Home') nextIndex = 0;
        if (event.key === 'End') nextIndex = tabs.length - 1;
        event.preventDefault();
        tabs[nextIndex].focus();
        setView(tabs[nextIndex].dataset.view);
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Clock, meta, install, SW                                           */
  /* ------------------------------------------------------------------ */

  function startClock() {
    const clock = $('#liveClock');
    if (!clock) return;
    const formatter = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: WIB
    });
    const tick = () => { clock.textContent = formatter.format(new Date()); };
    tick();
    window.setInterval(tick, 10000);
  }

  function updateMeta() {
    const generated = $('#generatedAt');
    if (generated) generated.textContent = meta.generatedLabel;
    const year = $('#year');
    if (year) year.textContent = new Date().getFullYear();
  }

  function bindInstall() {
    const button = $('#installBtn');
    if (!button) return;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstall = event;
      button.hidden = false;
    });

    button.addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      await deferredInstall.userChoice;
      deferredInstall = null;
      button.hidden = true;
    });

    window.addEventListener('appinstalled', () => {
      deferredInstall = null;
      button.hidden = true;
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!window.location.protocol.startsWith('http')) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        /* offline mode tidak tersedia, aplikasi tetap berjalan online. */
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                               */
  /* ------------------------------------------------------------------ */

  function renderAll() {
    state.next = pickNextMatch();
    renderTicker();
    renderNextMatch();
    renderFormCard();
    renderLeagueCard();
    renderStatRibbon();
    renderUpcoming();
    renderOpponent();
    renderFixtureFilters();
    renderFixtures();
    renderResultFilters();
    renderResults();
    renderStandings();
    renderSquadSummary();
    renderSquadLeaders();
    renderSquadFilters();
    renderPlayers();
    renderNewsFilters();
    renderNews();
    updateMeta();
    syncReminderButtons();
    updateLiveIndicator(hasLiveMatch() ? 'live' : (meta.liveUpdated ? 'fresh' : 'idle'));
  }

  function init() {
    renderAll();
    bindNavigation();
    startClock();
    bindInstall();
    registerServiceWorker();
    syncAllReminders();
    startLiveRefresh();

    const initial = window.location.hash.replace('#', '');
    setView(initial || 'matchday', { scroll: false });
  }

  init();
})();

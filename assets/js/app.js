/* FCB Matchday — app logic */
(function () {
  'use strict';

  const DATA = window.BARCA_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif;color:#fff">Data tidak ditemukan. Pastikan file <code>assets/js/data.js</code> dimuat.</div>';
    return;
  }

  const { meta, fixtures, results, standings, news, players, squadMeta } = DATA;
  const WIB = 'Asia/Jakarta';
  const REMINDER_KEY = 'fcb-matchday-reminders-v1';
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
  let toastTimer = null;
  let deferredInstall = null;

  const reminders = loadReminders();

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
    const upcoming = fixtures.filter((fixture) => fixture.ts + liveWindow > now);
    return upcoming[0] || fixtures[fixtures.length - 1];
  }

  function renderTicker() {
    const next = state.next;
    const league = DATA.season.league;
    const lastFive = results.filter((item) => item.comp).slice(0, 5);
    const wins = lastFive.filter((item) => item.result === 'W').length;
    const latest = news[0];
    const track = $('#tickerTrack');
    if (!track) return;

    const nextTime = next.tba ? 'TBA' : `${timeLabel(next)} WIB`;
    const items = [
      `<span class="ticker__item">Berikutnya: <b>${esc(shortName(next.home))} vs ${esc(shortName(next.away))}</b> · ${esc(fmtDateShort.format(parseDate(next.ts)))} · ${esc(nextTime)}</span>`,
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

    const homeIsBarca = next.home === 'FC Barcelona';
    const isHome = homeIsBarca;
    const comp = compInfo(next.comp, next.stage);
    const date = fmtDateLong.format(parseDate(next.ts));
    const kickoff = next.tba ? 'TBA' : `${timeLabel(next)} WIB`;
    const note = next.tba
      ? 'Tanggal sudah ada, waktu kick-off belum diumumkan. Cek kembali mendekati hari pertandingan.'
      : `Kick-off ${kickoff}. Hitung mundur diperbarui otomatis setiap detik.`;
    const active = reminders.has(next.id);
    const countdownHTML = next.tba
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
        <span class="pill pill--accent"><span class="pulse-dot"></span> Laga berikutnya</span>
        <span class="pill">${esc(comp.label)}${next.stage ? ' · ' + esc(next.stage) : ''}</span>
        <span class="pill pill--subtle">${isHome ? 'Kandang' : 'Tandang'}</span>
      </div>

      <div class="teams">
        <div class="team ${next.home === 'FC Barcelona' ? 'team--barca' : ''}">
          <div class="team__badge">${badgeHTML(next.homeCode, next.home, true)}</div>
          <div class="team__name">${esc(shortName(next.home))}</div>
          <div class="team__role">Tuan rumah</div>
        </div>
        <div class="teams__middle">
          <span class="teams__vs">VS</span>
          <span class="teams__time">${esc(kickoff)}</span>
        </div>
        <div class="team ${next.away === 'FC Barcelona' ? 'team--barca' : ''}">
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
        <a class="btn btn--ghost" href="${esc(next.url)}" target="_blank" rel="noopener noreferrer">
          Match Center <svg><use href="#i-external"></use></svg>
        </a>
      </div>
      <p class="next-card__note">${esc(note)}</p>
    `;

    startCountdown();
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
    const barca = standings.find((team) => team.team === 'FC Barcelona');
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
          <div class="league-mini__row ${team.team === 'FC Barcelona' ? 'is-barca' : ''}">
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
    const upcoming = fixtures.filter((fixture) => fixture.ts > state.next.ts).slice(0, 3);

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
            <div class="upcoming__team ${fixture.home === 'FC Barcelona' ? 'upcoming__team--barca' : ''}">
              ${badgeHTML(fixture.homeCode, fixture.home)}
              <span>${esc(shortName(fixture.home))}</span>
            </div>
            <div class="upcoming__team ${fixture.away === 'FC Barcelona' ? 'upcoming__team--barca' : ''}">
              ${badgeHTML(fixture.awayCode, fixture.away)}
              <span>${esc(shortName(fixture.away))}</span>
            </div>
          </div>
          <div class="upcoming__bottom">
            <span class="upcoming__time"><b>${esc(time)}</b> ${fixture.tba ? '' : 'WIB'}</span>
            <button class="icon-btn icon-btn--sm ${active ? 'is-saved' : ''}" data-remind="${esc(fixture.id)}" aria-pressed="${active}" aria-label="${active ? 'Hapus pengingat' : 'Ingatkan saya'}" title="${active ? 'Hapus pengingat' : 'Ingatkan saya'}">
              <svg><use href="#i-bell"></use></svg>
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderOpponent() {
    const card = $('#opponentCard');
    if (!card) return;
    const next = state.next;
    const homeIsBarca = next.home === 'FC Barcelona';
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

    container.addEventListener('click', (event) => {
      const button = event.target.closest('[data-comp]');
      if (!button) return;
      state.fixtureComp = button.dataset.comp;
      $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
      renderFixtures();
    });

    const venueContainer = $('#fixtureVenueFilters');
    if (venueContainer) {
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

    const filtered = fixtures.filter((fixture) => {
      if (!compMatches(fixture, state.fixtureComp)) return false;
      if (state.fixtureVenue === 'home' && fixture.home !== 'FC Barcelona') return false;
      if (state.fixtureVenue === 'away' && fixture.away !== 'FC Barcelona') return false;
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
    const homeBarca = fixture.home === 'FC Barcelona';
    const awayBarca = fixture.away === 'FC Barcelona';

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

    container.addEventListener('click', (event) => {
      const button = event.target.closest('[data-result-comp]');
      if (!button) return;
      state.resultComp = button.dataset.resultComp;
      $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
      renderResults();
    });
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
    const homeBarca = item.home === 'FC Barcelona';
    const awayBarca = item.away === 'FC Barcelona';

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
        <a class="icon-btn icon-btn--sm" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Buka Match Center" title="Match Center">
          <svg><use href="#i-external"></use></svg>
        </a>
      </article>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Standings                                                          */
  /* ------------------------------------------------------------------ */

  function renderStandings() {
    const body = $('#standingsBody');
    if (!body) return;
    const barca = standings.find((team) => team.team === 'FC Barcelona');

    const updated = $('#standingsUpdated');
    if (updated) updated.textContent = `Diperbarui ${meta.standingsUpdated}`;

    body.innerHTML = standings.map((team) => {
      const zone = team.pos <= 4 ? 'ucl' : team.pos === 5 ? 'uel' : team.pos >= 18 ? 'rel' : '';
      return `
        <tr class="${team.team === 'FC Barcelona' ? 'is-barca' : ''}">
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

    container.addEventListener('click', (event) => {
      const button = event.target.closest('[data-squad-pos]');
      if (!button) return;
      state.squadPos = button.dataset.squadPos;
      $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
      renderPlayers();
    });

    const sortContainer = $('#squadSort');
    if (sortContainer) {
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

  /* Dipakai wrapper Android untuk tombol kembali perangkat. */
  window.androidBack = function () {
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

    container.addEventListener('click', (event) => {
      const button = event.target.closest('[data-news-cat]');
      if (!button) return;
      state.newsCat = button.dataset.newsCat;
      $$('.chip', container).forEach((chip) => chip.classList.toggle('is-active', chip === button));
      renderNews();
    });

    const search = $('#newsSearch');
    if (search) {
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

  function toggleReminder(id) {
    if (!id) return;
    const fixture = fixtures.find((item) => item.id === id);
    if (!fixture) return;

    if (reminders.has(id)) {
      reminders.delete(id);
      toast('Pengingat dihapus.');
    } else {
      reminders.add(id);
      const label = `${shortName(fixture.home)} vs ${shortName(fixture.away)}`;
      toast(`Pengingat disimpan: ${label}.`);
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
      const closePlayer = event.target.closest('[data-close-player]');
      if (closePlayer) {
        event.preventDefault();
        closePlayerModal();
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
        const fixture = fixtures.find((item) => item.id === ics.dataset.ics);
        if (fixture) downloadICS(fixture);
      }
    });

    window.addEventListener('hashchange', () => {
      setView(window.location.hash.replace('#', ''), { scroll: false });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closePlayerModal();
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

  function init() {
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
    bindNavigation();
    startClock();
    updateMeta();
    bindInstall();
    registerServiceWorker();
    syncReminderButtons();

    const initial = window.location.hash.replace('#', '');
    setView(initial || 'matchday', { scroll: false });
  }

  init();
})();

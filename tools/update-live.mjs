#!/usr/bin/env node
/**
 * Ambil data live FC Barcelona dari TheSportsDB lalu tulis ke
 * assets/data/live.json. Dijalankan oleh GitHub Actions secara berkala.
 *
 * Pemakaian:
 *   node tools/update-live.mjs
 *   node tools/update-live.mjs --dry-run
 *   THESPORTSDB_KEY=123 TEAM_ID=133739 LEAGUE_ID=4335 SEASON=2026-2027 \
 *     node tools/update-live.mjs
 *
 * Data statis di assets/js/data.js tetap menjadi fallback. File live.json
 * hanya berisi tambalan (events, standings, season) yang di-merge di klien.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'assets/js/data.js');
const OUT_FILE = path.join(ROOT, 'assets/data/live.json');

const API_BASE = 'https://www.thesportsdb.com/api/v1/json';
const KEY = process.env.THESPORTSDB_KEY || '123';
const TEAM_ID = process.env.TEAM_ID || '133739'; // FC Barcelona (soccer)
const LEAGUE_ID = process.env.LEAGUE_ID || '4335'; // Spanish La Liga
const SEASON = process.env.SEASON || '2026-2027';
const MAX_RETRY_WAIT = Number(process.env.MAX_RETRY_WAIT || 90);

/* ------------------------------------------------------------------ */
/* Nama tim & kode badge                                              */
/* ------------------------------------------------------------------ */

const TEAM_ALIASES = {
  'barcelona': 'FC Barcelona',
  'deportivo de a coruna': 'Deportivo de La Coruña',
  'deportivo la coruna': 'Deportivo de La Coruña',
  'celta vigo': 'Celta de Vigo',
  'atletico madrid': 'Atlético Madrid',
  'deportivo alaves': 'Alavés',
  'alaves': 'Alavés',
  'malaga': 'Málaga',
  'valencia': 'Valencia CF',
  'real betis': 'Real Betis',
  'athletic bilbao': 'Athletic Club',
  'athletic club': 'Athletic Club',
  'sporting cp': 'Sporting Lisbon',
  'paris saint-germain': 'Paris Saint Germain',
  'paris saint germain': 'Paris Saint Germain',
  'bayern munich': 'Bayern Munich',
  'internazionale': 'Inter Milan',
  'ac milan': 'AC Milan',
  'club brugge': 'Club Brugge',
  'sl benfica': 'Benfica',
  'fc porto': 'Porto',
  'juventus': 'Juventus',
  'chelsea': 'Chelsea',
  'arsenal': 'Arsenal',
  'liverpool': 'Liverpool',
  'tottenham hotspur': 'Tottenham',
  'newcastle united': 'Newcastle',
  'borussia dortmund': 'Borussia Dortmund',
  'bayer leverkusen': 'Bayer Leverkusen',
  'atalanta': 'Atalanta',
  'ssc napoli': 'Napoli',
  'olympique marseille': 'Marseille',
  'as monaco': 'Monaco',
  'psv': 'PSV',
  'feyenoord': 'Feyenoord',
  'galatasaray': 'Galatasaray',
  'sabah': 'Sabah',
  'al ahly': 'Al Ahly',
  'fc basel': 'FC Basel',
  'udinese': 'Udinese',
  'nottingham forest': 'Nottingham Forest',
  'birmingham city': 'Birmingham City',
  'aston villa': 'Aston Villa',
  'como 1907': 'Como 1907',
  'como': 'Como 1907'
};

function normalizeName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(fc|cf|club|de futbol|football club)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function loadStaticData() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(DATA_FILE, 'utf8'), sandbox, { filename: DATA_FILE });
  return sandbox.window.BARCA_DATA;
}

const staticData = loadStaticData();

const teamIndex = new Map();
for (const team of staticData.standings || []) {
  teamIndex.set(normalizeName(team.team), { name: team.team, code: team.code });
}
for (const match of [...(staticData.fixtures || []), ...(staticData.results || [])]) {
  if (match.home) teamIndex.set(normalizeName(match.home), { name: match.home, code: match.homeCode });
  if (match.away) teamIndex.set(normalizeName(match.away), { name: match.away, code: match.awayCode });
}

function appTeamName(name) {
  const key = normalizeName(name);
  return TEAM_ALIASES[key] || teamIndex.get(key)?.name || String(name || '').trim();
}

function teamCode(name) {
  const key = normalizeName(name);
  if (TEAM_ALIASES[key]) {
    const mapped = teamIndex.get(normalizeName(TEAM_ALIASES[key]));
    if (mapped?.code) return mapped.code;
  }
  if (teamIndex.get(key)?.code) return teamIndex.get(key).code;
  const letters = String(name || '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
  return letters || 'FCB';
}

/* ------------------------------------------------------------------ */
/* Mapping TheSportsDB -> model aplikasi                              */
/* ------------------------------------------------------------------ */

const STATUS_MAP = {
  NS: 'scheduled',
  FT: 'finished',
  AET: 'finished',
  PEN: 'finished',
  PST: 'postponed',
  CANC: 'cancelled',
  ABD: 'abandoned',
  AWD: 'awarded',
  WO: 'walkover',
  SUSP: 'suspended',
  INT: 'suspended',
  '1H': 'live',
  '2H': 'live',
  HT: 'live',
  ET: 'live',
  BT: 'live',
  P: 'live',
  LIVE: 'live'
};

function normalizeComp(league) {
  const value = String(league || '');
  if (/la liga/i.test(value)) return 'La Liga';
  if (/champions league/i.test(value)) return 'UEFA Champions League';
  if (/super ?copa|super cup/i.test(value)) return 'Supercopa';
  if (/copa del rey/i.test(value)) return 'Copa del Rey';
  return value;
}

function eventRound(event) {
  const fromInt = Number(event.intRound);
  if (Number.isFinite(fromInt) && fromInt > 0) return fromInt;
  const match = /matchday\s*(\d+)/i.exec(event.stage || '');
  return match ? Number(match[1]) : 0;
}

function eventStatus(event) {
  const mapped = STATUS_MAP[String(event.strStatus || '').toUpperCase()];
  if (mapped) return mapped;
  return event.intHomeScore != null && event.intAwayScore != null ? 'finished' : 'scheduled';
}

function storedStatus(value) {
  const raw = String(value || '').toUpperCase();
  return STATUS_MAP[raw] || raw.toLowerCase();
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function eventTimestamp(event) {
  const raw = event.strTimestamp || `${event.dateEvent || ''}T${event.strTime || '00:00:00'}`;
  const parsed = Date.parse(raw.endsWith('Z') ? raw : raw + 'Z');
  return Number.isFinite(parsed) ? parsed : null;
}

function samePair(match, home, away) {
  return normalizeName(match.home) === normalizeName(home) &&
    normalizeName(match.away) === normalizeName(away);
}

function findStaticMatch(home, away, ts) {
  const candidates = [...(staticData.fixtures || []), ...(staticData.results || [])];
  return candidates.find((match) =>
    samePair(match, home, away) && Math.abs(Number(match.ts) - ts) < 36 * 60 * 60 * 1000
  );
}

function barcaOutcome(home, away, homeScore, awayScore) {
  if (homeScore == null || awayScore == null) return null;
  const barcaIsHome = normalizeName(home) === normalizeName('FC Barcelona');
  const barcaGoals = barcaIsHome ? homeScore : awayScore;
  const oppGoals = barcaIsHome ? awayScore : homeScore;
  return {
    barcaGoals,
    oppGoals,
    opponent: barcaIsHome ? away : home,
    venueType: barcaIsHome ? 'Kandang' : 'Tandang',
    result: barcaGoals > oppGoals ? 'W' : barcaGoals < oppGoals ? 'L' : 'D'
  };
}

function isBarcaEvent(event) {
  if (!event) return false;
  const homeId = String(event.idHomeTeam || '');
  const awayId = String(event.idAwayTeam || '');
  if (homeId === String(TEAM_ID) || awayId === String(TEAM_ID)) return true;
  const barca = normalizeName('FC Barcelona');
  return normalizeName(event.strHomeTeam) === barca || normalizeName(event.strAwayTeam) === barca;
}

function sameEvent(a, b) {
  return normalizeName(a.home) === normalizeName(b.home) &&
    normalizeName(a.away) === normalizeName(b.away) &&
    Math.abs(Number(a.ts) - Number(b.ts)) < 36 * 60 * 60 * 1000;
}

function mapEvent(event) {
  const ts = eventTimestamp(event);
  if (!ts) return null;
  const home = appTeamName(event.strHomeTeam);
  const away = appTeamName(event.strAwayTeam);
  const staticMatch = findStaticMatch(home, away, ts);
  const homeScore = numberOrNull(event.intHomeScore);
  const awayScore = numberOrNull(event.intAwayScore);
  const outcome = barcaOutcome(home, away, homeScore, awayScore);
  const status = eventStatus(event);
  const comp = normalizeComp(event.strLeague);
  const stage = event.intRound ? `Matchday ${event.intRound}` : (event.strGroup || event.strStage || '');

  return {
    id: staticMatch?.id || `tsd-${event.idEvent}`,
    sourceId: event.idEvent,
    ts,
    home,
    away,
    homeCode: teamCode(home),
    awayCode: teamCode(away),
    comp,
    stage,
    venue: event.strVenue || staticMatch?.venue || '',
    status,
    homeScore,
    awayScore,
    ...(outcome || {}),
    minute: numberOrNull(event.intMinute ?? event.strProgress),
    video: event.strVideo || null,
    referee: event.strOfficial || null,
    attendance: numberOrNull(event.intSpectators),
    url: staticMatch?.url || 'https://www.fcbarcelona.com/en/football/first-team/schedule',
    source: 'TheSportsDB'
  };
}

function parseForm(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^WDL]/g, '')
    .split('')
    .slice(0, 5);
}

function mapStanding(row) {
  const team = appTeamName(row.strTeam);
  const gf = numberOrNull(row.intGoalsFor) ?? 0;
  const ga = numberOrNull(row.intGoalsAgainst) ?? 0;
  return {
    pos: numberOrNull(row.intRank) ?? 0,
    team,
    code: teamCode(team),
    pts: numberOrNull(row.intPoints) ?? 0,
    mp: numberOrNull(row.intPlayed) ?? 0,
    w: numberOrNull(row.intWin) ?? 0,
    d: numberOrNull(row.intDraw) ?? 0,
    l: numberOrNull(row.intLoss) ?? 0,
    gf,
    ga,
    gd: numberOrNull(row.intGoalDifference) ?? (gf - ga),
    form: parseForm(row.strForm)
  };
}

function mapStandings(table) {
  return (table || [])
    .map(mapStanding)
    .filter((row) => row.team)
    .sort((a, b) => a.pos - b.pos);
}

/**
 * Free key TheSportsDB hanya mengembalikan 5 baris teratas. Gabungkan baris
 * live ke klasemen dasar (static/previous) agar tabel tetap 20 tim.
 */
function mergeStandings(base, incoming) {
  if (!Array.isArray(incoming) || !incoming.length) return base || [];
  const map = new Map();
  for (const row of base || []) map.set(normalizeName(row.team), { ...row });
  for (const row of incoming) {
    const key = normalizeName(row.team);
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

function seasonFromStandings(standings) {
  const season = JSON.parse(JSON.stringify(staticData.season || {}));
  const barca = standings.find((row) => normalizeName(row.team) === normalizeName('FC Barcelona'));
  if (barca) {
    season.league = {
      pos: barca.pos,
      pts: barca.pts,
      mp: barca.mp,
      w: barca.w,
      d: barca.d,
      l: barca.l,
      gf: barca.gf,
      ga: barca.ga,
      gd: barca.gd,
      form: barca.form
    };
  }
  return season;
}

/* ------------------------------------------------------------------ */
/* HTTP                                                               */
/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'FCB-Matchday/1.0' }
      });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after')) || 120;
        const wait = Math.min(retryAfter, MAX_RETRY_WAIT) * 1000;
        lastError = new Error(`rate limited (429), retry in ${wait / 1000}s`);
        if (attempt < 2) await sleep(wait);
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status} untuk ${url}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 2) await sleep(1500 * (attempt + 1));
    }
  }
  throw lastError || new Error(`Gagal mengambil ${url}`);
}

function eventList(payload, key) {
  return Array.isArray(payload?.[key]) ? payload[key] : [];
}

function dedupeEvents(events) {
  const map = new Map();
  for (const event of events) {
    if (!event) continue;
    const key = event.sourceId || `${event.ts}-${normalizeName(event.home)}-${normalizeName(event.away)}`;
    map.set(key, event);
  }
  return [...map.values()].sort((a, b) => a.ts - b.ts);
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */

async function collectLiveData(previous = null) {
  const base = `${API_BASE}/${KEY}`;
  const errors = [];

  const safe = async (label, url) => {
    try {
      return await fetchJson(url);
    } catch (error) {
      errors.push(`${label}: ${error.message}`);
      return null;
    }
  };

  const [nextPayload, lastPayload, tablePayload] = await Promise.all([
    safe('eventsnext', `${base}/eventsnext.php?id=${TEAM_ID}`),
    safe('eventslast', `${base}/eventslast.php?id=${TEAM_ID}`),
    safe('lookuptable', `${base}/lookuptable.php?l=${LEAGUE_ID}&s=${SEASON}`)
  ]);

  const rawEvents = [
    ...eventList(nextPayload, 'events'),
    ...eventList(lastPayload, 'results')
  ].filter(isBarcaEvent);

  // Tentukan matchday berikutnya dari jadwal statis, lalu ambil tiga
  // matchday. Jangan memakai matchday terjauh dari eventsnext: laga tunda
  // (mis. putaran 23 dimainkan Desember) bisa membuat kita melewati
  // putaran 15-22.
  const now = Date.now();
  const staticUpcomingRounds = (staticData.fixtures || [])
    .filter((match) => /la liga/i.test(match.comp || '') && Number(match.ts) + 2 * 60 * 60 * 1000 > now)
    .map(eventRound)
    .filter((round) => round > 0);
  const playedRounds = [
    ...eventList(lastPayload, 'results'),
    ...(staticData.results || [])
  ]
    .filter((event) => /la liga/i.test(event.strLeague || event.comp || ''))
    .filter((event) => !event.strStatus || eventStatus(event) === 'finished')
    .map(eventRound)
    .filter((round) => round > 0);

  let baseRound = staticUpcomingRounds.length ? Math.min(...staticUpcomingRounds) : 0;
  if (!baseRound && playedRounds.length) baseRound = Math.max(...playedRounds) + 1;
  if (baseRound) {
    const rounds = [baseRound, baseRound + 1, baseRound + 2].filter((round) => round >= 1 && round <= 38);
    const roundPayloads = await Promise.all(
      rounds.map((round) => safe(`eventsround-${round}`, `${base}/eventsround.php?id=${LEAGUE_ID}&r=${round}&s=${SEASON}`))
    );
    for (const payload of roundPayloads) {
      rawEvents.push(...eventList(payload, 'events').filter(isBarcaEvent));
    }
  }

  const events = dedupeEvents(rawEvents.map(mapEvent));
  const liveStandings = mapStandings(eventList(tablePayload, 'table'));
  if (!events.length && !liveStandings.length) {
    throw new Error(`Tidak ada data live. ${errors.join(' | ')}`);
  }

  const baseStandings = (previous && Array.isArray(previous.standings) && previous.standings.length)
    ? previous.standings
    : (staticData.standings || []);
  const standings = liveStandings.length
    ? mergeStandings(baseStandings, liveStandings)
    : baseStandings;
  const season = seasonFromStandings(standings);

  return {
    updatedAt: new Date().toISOString(),
    source: 'TheSportsDB',
    events,
    standings,
    season
  };
}

function comparable(payload) {
  return JSON.stringify({
    events: payload.events || [],
    standings: payload.standings || [],
    season: payload.season || {}
  });
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');

  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8'));
  } catch (error) {
    previous = null;
  }

  const payload = await collectLiveData(previous);

  // TheSportsDB kadang tidak mengembalikan laga yang baru selesai dari
  // eventsnext/eventslast. Pertahankan hasil lama yang masih relevan agar
  // laga tersebut tidak muncul lagi sebagai jadwal tanpa skor.
  if (previous && Array.isArray(previous.events) && previous.events.length) {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const retained = previous.events
      .filter((event) => {
        if (!event || !Number.isFinite(Number(event.ts))) return false;
        if (storedStatus(event.status) !== 'finished') return false;
        if (Number(event.ts) < cutoff) return false;
        return !payload.events.some((fresh) => sameEvent(event, fresh));
      })
      .map((event) => ({ ...event, status: 'finished' }));
    if (retained.length) {
      payload.events = dedupeEvents([...payload.events, ...retained]);
    }
  }

  if (previous && comparable(previous) === comparable(payload)) {
    console.log('Data live tidak berubah; live.json tidak ditulis.');
    return;
  }

  if (dryRun) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2) + '\n');
  console.log(`live.json diperbarui: ${payload.events.length} event, ${payload.standings.length} tim.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
  });
}

export {
  appTeamName,
  teamCode,
  mapEvent,
  mapStandings,
  mergeStandings,
  normalizeComp,
  eventStatus,
  eventRound,
  isBarcaEvent,
  collectLiveData,
  parseForm,
  seasonFromStandings
};

// stats.js — pure aggregation of sends. No DOM, no bridge; covered by tests/.

export const RESULTS = ['flash', 'sent', 'tried'];

/** Stands in for the difficulty of a boulder without a rating (`gradeId: null`). Never stored in a gym. */
export const NO_GRADE = { id: null, name: 'No rating', color: '#8b8a84' };

/** How a grade is written: 'colour', 'number' (1, 2, …) or 'font' (6A+). The last two have a rank in `number`. */
export const gradeKind = (g) => (g.font ? 'font' : g.number ? 'number' : 'colour');

/** A top is a completed boulder: flashed or sent. Every time counts, repeats of a route too. */
export function isTop(send) {
  return send.result === 'flash' || send.result === 'sent';
}

// --- Routes: one boulder on the wall, with a send for each time it was logged ---

/** Sends of one route share this key. A route's first send has no `routeId`. */
export const routeKey = (send) => send.routeId || send.id;

const byTime = (a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0);

/** Ids of the send that first topped each route. Pass all sends: a repeat may fall in a later range. */
export function firstTopIds(sends) {
  const first = new Map();
  for (const s of sends.filter(isTop).sort(byTime)) {
    if (!first.has(routeKey(s))) first.set(routeKey(s), s.id);
  }
  return new Set(first.values());
}

/**
 * The routes on the wall on `day`: first logged by then and not yet marked gone. A past day also
 * keeps whatever was logged that day. Each is { key, logs, last, best, onDay }, `logs` oldest first
 * and only up to `day`.
 */
export function routesOn(sends, day, today) {
  const groups = new Map();
  for (const s of sends) {
    if (s.date > day) continue;
    const key = routeKey(s);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const out = [];
  for (const [key, list] of groups) {
    const logs = list.sort(byTime);
    const last = logs.at(-1);
    const onDay = logs.some((s) => s.date === day);
    const gone = logs.some((s) => s.goneOn && s.goneOn <= day);
    if (gone && !(onDay && day < today)) continue;
    const best = logs.some((s) => s.result === 'flash') ? 'flash'
      : logs.some((s) => s.result === 'sent') ? 'sent' : 'tried';
    out.push({ key, logs, last, best, onDay });
  }
  return out;
}

/**
 * Per-grade counts for a list of sends, in grade order (easiest first).
 * Only grades with at least one send are returned.
 */
export function gradeCounts(sends, grades) {
  const rows = grades.map((g) => ({ grade: g, flash: 0, sent: 0, tried: 0 }));
  const byId = new Map(rows.map((r) => [r.grade.id, r]));
  for (const s of sends) {
    const row = byId.get(s.gradeId);
    if (row && RESULTS.includes(s.result)) row[s.result]++;
  }
  return rows.filter((r) => r.flash + r.sent + r.tried > 0);
}

/** Local YYYY-MM-DD. Never toISOString(): that is UTC and shifts days after midnight. */
export function localIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseIso(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + n);
  return localIso(d);
}

/** Monday of the ISO week containing iso. */
export function weekStart(iso) {
  const d = parseIso(iso);
  const dow = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - dow);
  return localIso(d);
}

export function monthStart(iso) {
  return `${iso.slice(0, 7)}-01`;
}

/**
 * Buckets of tops per grade for the last `count` weeks or months ending at `today`.
 * Returns [{ start, label, total, byGrade: { gradeId: n } }], oldest first.
 */
export function topBuckets(sends, period, count, today) {
  const keyOf = period === 'month' ? monthStart : weekStart;
  const buckets = [];
  let cursor = keyOf(today);
  for (let i = 0; i < count; i++) {
    buckets.unshift({ start: cursor, total: 0, byGrade: {} });
    if (period === 'month') {
      const d = parseIso(cursor);
      d.setMonth(d.getMonth() - 1);
      cursor = localIso(d);
    } else {
      cursor = addDays(cursor, -7);
    }
  }
  const index = new Map(buckets.map((b, i) => [b.start, i]));
  for (const s of sends) {
    if (!isTop(s)) continue;
    const i = index.get(keyOf(s.date));
    if (i === undefined) continue;
    const b = buckets[i];
    b.total++;
    b.byGrade[s.gradeId] = (b.byGrade[s.gradeId] || 0) + 1;
  }
  return buckets;
}

/**
 * Where a grade stands at its own gym, from 0 (easiest) to 1 (hardest): the middle of its share of the
 * scale, so a gym with 6 grades compares with one of 9. `grades` is that gym's list, easiest first; only
 * grades of the same kind (colours, numbers or Font) count. Null for a grade that is not on it.
 */
export function gradeLevel(gradeId, grades) {
  const grade = grades.find((g) => g.id === gradeId);
  if (!grade) return null;
  const scale = grades.filter((g) => gradeKind(g) === gradeKind(grade));
  return (scale.indexOf(grade) + 0.5) / scale.length;
}

/** Lowest, median and highest level per period, over `tops` as [{ date, level }]. Same periods as `topBuckets`. */
export function levelBuckets(tops, period, count, today) {
  const keyOf = period === 'month' ? monthStart : weekStart;
  return topBuckets([], period, count, today).map(({ start }) => {
    const levels = tops.filter((t) => keyOf(t.date) === start).map((t) => t.level).sort((a, b) => a - b);
    const mid = levels.length / 2;
    return {
      start,
      count: levels.length,
      low: levels[0] ?? null,
      median: levels.length ? (levels[Math.ceil(mid) - 1] + levels[Math.floor(mid)]) / 2 : null,
      high: levels.at(-1) ?? null
    };
  });
}

/**
 * Headline numbers over a set of sends. `grades` is ordered easiest → hardest. The flash rate is
 * `flashes` of `firstTops`, so repeats don't lower it; `firsts` comes from all sends.
 */
export function summary(sends, grades, firsts = firstTopIds(sends)) {
  const tops = sends.filter(isTop);
  const days = new Set(sends.map((s) => s.date));
  const rank = new Map(grades.map((g, i) => [g.id, i]));
  let hardest = null;
  for (const s of tops) {
    const r = rank.get(s.gradeId);
    if (r !== undefined && (hardest === null || r > hardest)) hardest = r;
  }
  return {
    sessions: days.size,
    tops: tops.length,
    firstTops: tops.filter((s) => firsts.has(s.id)).length,
    flashes: tops.filter((s) => s.result === 'flash' && firsts.has(s.id)).length,
    hardest: hardest === null ? null : grades[hardest]
  };
}

/**
 * How often the user climbs. A climbing day has any logged boulder, tries included.
 * `days` are the last 7 days and `weeks` the last 12 (Monday start), both oldest first; `count` is the
 * climbing days among the 7. `average` is days per week over the finished weeks since the first log,
 * so the running week and the time before using the app don't lower it (null without such a week).
 */
export function frequency(sends, today) {
  const dates = new Set(sends.map((s) => s.date));
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    return { date, climbed: dates.has(date), sends: sends.filter((s) => s.date === date) };
  });
  const thisWeek = weekStart(today);
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const start = addDays(thisWeek, 7 * (i - 11));
    return { start, days: Array.from({ length: 7 }, (_, d) => addDays(start, d)).filter((d) => dates.has(d) && d <= today).length };
  });
  const first = [...dates].sort()[0];
  const done = first ? weeks.slice(0, -1).filter((w) => w.start >= weekStart(first)) : [];
  return {
    days,
    count: days.filter((d) => d.climbed).length,
    weeks,
    average: done.length ? done.reduce((sum, w) => sum + w.days, 0) / done.length : null
  };
}

/** Axis scale with whole-number ticks: the smallest 1/2/5 step that needs at most 5 ticks. */
export function niceScale(n) {
  for (let mag = 1; ; mag *= 10) {
    for (const m of [1, 2, 5]) {
      const step = m * mag;
      const ticks = Math.max(2, Math.ceil(n / step));
      if (ticks <= 5) return { max: ticks * step, ticks };
    }
  }
}

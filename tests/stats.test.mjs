import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_GRADE, gradeCounts, topBuckets, summary, weekStart, addDays, frequency, gradeLevel, levelBuckets } from '../js/stats.js';

const grades = [{ id: 'y', name: 'Yellow' }, { id: 'b', name: 'Blue' }, { id: 'r', name: 'Red' }];
const s = (date, gradeId, result) => ({ date, gradeId, result });

test('gradeCounts splits by result in grade order and skips empty grades', () => {
  const rows = gradeCounts([s('2026-11-24', 'r', 'sent'), s('2026-11-24', 'y', 'flash'), s('2026-11-24', 'r', 'tried')], grades);
  assert.deepEqual(rows.map((r) => [r.grade.id, r.flash, r.sent, r.tried]), [['y', 1, 0, 0], ['r', 0, 1, 1]]);
});

test('week math uses Monday starts across month boundaries', () => {
  assert.equal(weekStart('2026-11-24'), '2026-11-23');
  assert.equal(weekStart('2026-11-01'), '2026-10-26');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
});

test('topBuckets counts only tops, per grade, in the right bucket', () => {
  const sends = [
    s('2026-11-24', 'b', 'sent'), s('2026-11-23', 'b', 'flash'), s('2026-11-22', 'r', 'sent'),
    s('2026-11-24', 'r', 'tried'), s('2025-01-01', 'r', 'sent')
  ];
  const weeks = topBuckets(sends, 'week', 3, '2026-11-24');
  assert.deepEqual(weeks.map((w) => w.start), ['2026-11-09', '2026-11-16', '2026-11-23']);
  assert.deepEqual(weeks[2].byGrade, { b: 2 });
  assert.deepEqual(weeks[1].byGrade, { r: 1 });
  const months = topBuckets(sends, 'month', 2, '2026-11-24');
  assert.deepEqual(months.map((m) => [m.start, m.total]), [['2026-10-01', 0], ['2026-11-01', 3]]);
});

test('summary finds the hardest top by grade order, ignoring tries', () => {
  const out = summary([s('2026-11-24', 'b', 'sent'), s('2026-11-24', 'r', 'tried'), s('2026-11-20', 'y', 'flash')], grades);
  assert.deepEqual({ ...out, hardest: out.hardest.id }, { sessions: 2, tops: 2, firstTops: 2, flashes: 1, hardest: 'b' });
  assert.equal(summary([], grades).hardest, null);
});

test('boulders without a rating count as tops but never as the hardest', () => {
  const sends = [s('2026-11-24', null, 'flash'), s('2026-11-24', null, 'tried'), s('2026-11-24', 'y', 'sent')];
  assert.deepEqual(gradeCounts(sends, [NO_GRADE, ...grades]).map((r) => [r.grade.name, r.flash, r.sent, r.tried]),
    [['No rating', 1, 0, 1], ['Yellow', 0, 1, 0]]);
  const [week] = topBuckets(sends, 'week', 1, '2026-11-24');
  assert.equal(week.total, 2);
  assert.equal(week.byGrade[NO_GRADE.id], 1);
  const out = summary(sends, grades);
  assert.deepEqual([out.tops, out.flashes, out.hardest.id], [2, 1, 'y']);
  assert.equal(summary([s('2026-11-24', null, 'sent')], grades).hardest, null);
});

test('chart axis uses whole-number ticks that fit the data', async () => {
  const { niceScale } = await import('../js/stats.js');
  assert.deepEqual(niceScale(0), { max: 2, ticks: 2 });
  assert.deepEqual(niceScale(4), { max: 4, ticks: 4 });
  assert.deepEqual(niceScale(9), { max: 10, ticks: 5 });
  assert.deepEqual(niceScale(25), { max: 25, ticks: 5 });
  assert.deepEqual(niceScale(26), { max: 30, ticks: 3 });
  assert.deepEqual(niceScale(130), { max: 150, ticks: 3 });
});

test('frequency counts climbing days, tries included, over 7 days and 12 weeks', () => {
  // 2026-12-24 is a Thursday.
  const f = frequency([
    s('2026-12-08', 'y', 'sent'), s('2026-12-10', 'y', 'sent'), s('2026-12-17', 'y', 'sent'),
    s('2026-12-19', 'y', 'flash'), s('2026-12-19', 'b', 'sent'), s('2026-12-22', 'r', 'tried')
  ], '2026-12-24');
  assert.deepEqual(f.days.map((d) => d.climbed), [false, true, false, false, true, false, false]);
  assert.equal(f.days[0].date, '2026-12-18');
  assert.equal(f.count, 2);
  assert.equal(f.weeks.length, 12);
  assert.deepEqual(f.weeks.slice(-3).map((w) => [w.start, w.days]), [['2026-12-07', 2], ['2026-12-14', 2], ['2026-12-21', 1]]);
  // Only the finished weeks since the first log: not the empty ones before it, nor the running week.
  assert.equal(f.average, 2);
});

test('frequency has no average before a week is finished, and counts breaks as zero', () => {
  assert.equal(frequency([], '2026-12-24').average, null);
  assert.equal(frequency([s('2026-12-22', 'y', 'sent')], '2026-12-24').average, null);
  assert.equal(frequency([s('2026-12-08', 'y', 'sent')], '2026-12-24').average, 0.5);
  // A first log from before the window: all 11 finished weeks count.
  assert.equal(frequency([s('2025-01-01', 'y', 'sent'), s('2026-12-15', 'y', 'sent')], '2026-12-24').average, 1 / 11);
});

test('a grade is placed on its own gym\'s scale, so scales of different length line up', () => {
  const colours = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
  const numbers = Array.from({ length: 9 }, (_, i) => ({ id: `n${i + 1}`, number: i + 1 }));
  assert.equal(gradeLevel('n5', numbers), 0.5);
  assert.equal(gradeLevel('a', colours), 0.5 / 6);
  const third = (id, list) => Math.floor(gradeLevel(id, list) * 3);
  assert.deepEqual(colours.map((g) => third(g.id, colours)), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(numbers.map((g) => third(g.id, numbers)), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
  // Grades of the other style don't stretch the scale, and no rating has no place on it.
  assert.equal(gradeLevel('n5', [...colours, ...numbers]), 0.5);
  assert.equal(gradeLevel('n5', [...numbers, { id: 'f1', number: 1, font: true }]), 0.5);
  assert.equal(gradeLevel(null, numbers), null);
});

test('levels per week give the range and the median', () => {
  const at = (date, level) => ({ date, level });
  const b = levelBuckets([at('2026-12-22', 0.9), at('2026-12-21', 0.1), at('2026-12-23', 0.5), at('2026-12-15', 0.2), at('2026-12-16', 0.4)], 'week', 3, '2026-12-24');
  assert.deepEqual(b.map((x) => x.count), [0, 2, 3]);
  assert.deepEqual([b[2].low, b[2].median, b[2].high], [0.1, 0.5, 0.9]);
  assert.ok(Math.abs(b[1].median - 0.3) < 1e-9);
  assert.equal(b[0].median, null);
});

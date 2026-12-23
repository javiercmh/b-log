// gyms.js — built-in gym layouts offered in Setup. Each entry is a layout file (see AGENTS.md),
// loaded exactly like an uploaded one. Add a gym by appending its layout here.
// `id` is permanent; bump `revision` whenever a gym's layout changes so the app offers the update.
// Walls are matched across revisions by `code` (else name): keep a wall's code to keep its history.
// When renaming a gym, list its old names in `formerNames` so layouts loaded under them still match.

export const BUILT_IN_GYMS = [
  {
    format: 'b-log-layout',
    version: 1,
    id: 'rocktown',
    revision: 5,
    name: 'RockTown Kaiserslautern',
    formerNames: ['Rocktown'],
    cols: 26,
    rows: 100,
    // Difficulty levels from easiest to hardest
    grades: [
      { name: 'Blue', color: '#3b82f6' },
      { name: 'Green', color: '#22c55e' },
      { name: 'Red', color: '#ef4444' },
      { name: 'Yellow', color: '#facc15' },
      { name: 'Black', color: '#1f2937' },
      { name: 'White', color: '#f8fafc' }
    ],
    // Traced from satellite + interior photos, turned upright: west end at the top, parking side
    // on the left. 1 grid unit ≈ 0.8 m. 2nd floor (above the West Cave) sits cleanly in y = 0..16
    // above the 1st floor outline (y = 20..100) so walls and pins never overlap.
    outline: [[26, 20], [26, 100], [10, 98], [8, 72], [0, 59], [0, 24]],
    zones: [
      // 2nd floor deck (above West Cave)
      { kind: 'floor', label: '2F · ABOVE CAVE', labelPos: [13, 15.0], points: [[26, 0], [26, 16], [0, 16], [0, 4]] },
      { kind: 'mat', points: [[8, 4], [17, 3], [18, 4], [22, 2], [25, 3], [25, 12], [8, 12]] },
      { kind: 'area', label: 'Yoga', color: '#a855f7', points: [[1, 5], [7, 5], [7, 12], [1, 12]] },
      // 1st floor climbing mats
      { kind: 'mat', points: [[0, 24], [26, 20], [26, 62], [18, 62], [16, 40], [11, 40], [11, 52], [0, 52]] },
      { kind: 'mat', points: [[17, 65], [26, 65], [26, 98], [15, 98], [15, 70]] },
      // 1st floor walking / seating / entrance corridor
      {
        kind: 'walkway',
        label: 'WALKING AREA',
        labelPos: [13.8, 51],
        rotate: -90,
        points: [[11, 40], [16, 40], [18, 62], [26, 62], [26, 65], [17, 65], [15, 70], [15, 98], [26, 98], [26, 100], [10, 98], [8, 72], [0, 59], [0, 52], [11, 52]]
      },
      // Named non-climbing areas
      { kind: 'area', label: 'Bistro', color: '#f59e0b', points: [[6, 61], [14, 61], [14, 70], [6, 70]] },
      { kind: 'area', label: 'ENTRANCE', color: '#4ade80', labelPos: [15, 98.6], points: [[11, 98], [19, 98], [19, 99.5], [11, 99.5]] }
    ],
    walls: [
      // 2nd floor (above West Cave)
      { code: '2F-1', name: '2F West Wall & Alcove', color: '#facc15', labelPos: [15.0, 6.2], points: [[8, 4], [17, 3], [18, 4], [22, 2], [25, 3]] },
      { code: '2F-2', name: '2F North Wall', color: '#fb923c', labelPos: [21.8, 7.2], points: [[25, 3], [25, 11]] },
      // 1st floor (Main Hall, West → East)
      // Floor seams as a ruler, one carpet strip (~2 m) = 2.5 units; walls are traced from floor photos.
      // North side and cave, seam n at y = 61 - 2.5n (seam 0 = east end of W6, seam 10 = cave mouth):
      // the wall under the W2 barrel runs parallel to seam 10, just beyond it; W2 and W5 meet between
      // seams 7 and 6, and W5's west face crosses seam 6. The cave is 2.5 strips wide, with its side
      // walls square to the mouth, a slightly angled back wall and a chamfered back right corner.
      // South side, counted east from the cave mouth: W3's top wall runs from the cave corner to the
      // seam at the back; the W4 barrel is 4 strips along and about 2 across; its mat ends at 6.5.
      // East end, seam 0 = top of W7 (y = 65), 4 units past W6, with an end face on both sides of the
      // gap: W8 ends at seam 12 (y = 95), the mats at seam 13 (y = 98).
      { code: 'W1', name: 'West Cave', color: '#f97316', labelPos: [16.0, 32], points: [[13, 34], [13, 29], [18, 28], [19, 29], [19, 35]] },
      { code: 'W2', name: 'Cave Barrel & North', color: '#ef4444', labelPos: [22.2, 32.6], points: [[19, 35], [22, 35], [22, 36], [24, 40], [25, 43], [24, 44]] },
      { code: 'W3', name: 'South Blue/Grey Bay', color: '#eab308', labelPos: [5.4, 40], points: [[13, 34], [2, 36], [2, 44]] },
      { code: 'W4', name: 'South Big Wave', color: '#f43f5e', labelPos: [5.2, 46.5], points: [[2, 44], [7, 44], [9, 45], [9, 48], [7, 49], [2, 49]] },
      { code: 'W5', name: 'North Narrow Prow', color: '#22c55e', labelPos: [22.0, 47.5], points: [[24, 44], [20, 47], [21, 48], [25, 49]] },
      { code: 'W6', name: 'North Faceted & Corner', color: '#06b6d4', labelPos: [21.2, 56], points: [[25, 49], [23, 56], [24, 61], [19, 61]] },
      { code: 'W7', name: 'East Overhang', color: '#3b82f6', labelPos: [18.6, 77], points: [[19, 65], [25, 65], [25, 72], [23, 74], [21, 76], [21, 81], [24, 82], [24, 84]] },
      { code: 'W8', name: 'Fußball Dome', color: '#a855f7', labelPos: [17.6, 87], points: [[24, 84], [21, 85], [20, 87], [21, 89], [24, 90], [24, 95]] }
    ]
  }
];

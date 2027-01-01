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
  },
  {
    format: 'b-log-layout',
    version: 1,
    id: 'boulder-monkeys',
    revision: 3,
    name: 'Boulder Monkeys Wien',
    cols: 44,
    rows: 81,
    // Font grades on a tag at the top hold, in capitals, with a plain 4 as the easiest seen (wall photo, January
    // 2027; bouldermonkeys.at/erstbesuch). The hardest is that of the older 1–9 sign (BM_Skala-Web.jpg, March 2025),
    // which revisions 1 and 2 used.
    gradeFont: '8A+',
    regraded: { revision: 3, from: 'number' },
    // Traced from the gym's "Schraubplan" (January 2027), turned a quarter anticlockwise so it stands
    // upright with the entrance at the bottom: the plan's left end is at the bottom, its bottom edge on
    // the right. Revisions 1 and 2 had it the other way up.
    // 1 grid unit = 12 px of the 1080 px wide plan, roughly 0.85 m. Walls follow the climbing face.
    // MW2 is the wheel, a round board on the inner wall. The back of Apex has no holds upstairs (Wukong's
    // was not seen in photos); below the Traverse is the children's cave, which the Schraubplan leaves out.
    outline: [[12, 81], [12, 19], [0, 19], [0, 0], [29, 0], [29, 50], [44, 53], [41, 69], [41, 81]],
    zones: [
      // Main hall: King Louie to Big Foot, Apex + Wukong, Traverse, Monkey-Wheel
      { kind: 'mat', points: [[12, 81], [12, 77], [15, 77], [16, 75], [16, 70], [14, 59], [14, 58], [13, 39], [13, 37], [14, 33], [13, 28], [14, 21], [16, 21], [17, 21], [17, 24], [18, 59], [19, 67], [21, 81]] },
      { kind: 'mat', points: [[23, 63], [20, 53], [20, 48], [21, 46], [19, 45], [19, 36], [20, 34], [19, 28], [19, 21], [23, 21], [23, 27], [24, 29], [24, 36], [22, 37], [22, 42], [24, 43], [24, 46], [23, 49], [23, 53], [27, 62]] },
      { kind: 'mat', points: [[26, 56], [25, 52], [26, 46], [25, 43], [24, 42], [24, 38], [26, 36], [26, 29], [25, 26], [23, 25], [23, 14], [26, 14], [26, 20], [27, 23], [27, 52], [37, 54], [38, 56]] },
      { kind: 'mat', points: [[33, 64], [33, 61], [32, 59], [32, 56], [38, 56], [37, 54], [42, 55], [41, 62], [39, 64]] },
      // Back hall: Tensionboard, then Silberrücken and Top Out + Höhle
      { kind: 'mat', points: [[0, 10], [0, 0], [9, 0], [9, 10]] },
      { kind: 'mat', points: [[16, 10], [16, 8], [13, 7], [13, 2], [16, 1], [28, 1], [28, 5], [27, 7], [27, 13], [25, 13], [25, 10], [23, 5], [20, 7], [20, 9], [21, 10], [24, 10], [24, 13], [23, 12]] },
      { kind: 'area', label: 'ENTRANCE', labelPos: [31, 73], points: [[21, 81], [19, 67], [29, 63], [41, 65], [41, 81]] }
    ],
    walls: [
      { code: 'KL', name: 'King Louie', color: '#ea8f10', labelPos: [18.5, 68], points: [[12, 77], [15, 77], [16, 75], [16, 70], [14, 59], [14, 58]] },
      { code: 'BA', name: 'Bananarama', color: '#f7b750', labelPos: [16.5, 49], points: [[14, 58], [13, 39]] },
      { code: 'BF', name: 'Big Foot', color: '#e64f43', labelPos: [16.5, 30], points: [[13, 39], [13, 37], [14, 33], [13, 28], [14, 21], [16, 21]] },
      { code: 'AP', name: 'Apex', color: '#b38d70', labelPos: [20.5, 51], points: [[27, 62], [23, 53], [23, 49], [24, 46], [24, 43], [22, 42], [22, 38]] },
      { code: 'WU', name: 'Wukong', color: '#6f3541', labelPos: [21, 31], points: [[22, 38], [22, 37], [24, 36], [24, 29], [23, 27], [23, 21], [21, 21]] },
      { code: 'TR', name: 'Traverse (upper floor)', color: '#88c3dc', labelPos: [30, 37], points: [[27, 52], [27, 23], [26, 20], [26, 14]] },
      { code: 'MW', name: 'Monkey-Wheel', color: '#8fa045', labelPos: [39.5, 58], points: [[27, 52], [42, 55], [41, 62], [39, 64]] },
      { code: 'MW2', name: 'Boulder Monkey Wheel', color: '#8fa045', labelPos: [34.5, 59.5], points: [[32, 57], [37, 57]] },
      { code: 'SI', name: 'Silberrücken', color: '#006f6b', labelPos: [17, 4.5], points: [[16, 10], [16, 8], [13, 7], [13, 2], [16, 1]] },
      { code: 'TO', name: 'Top Out + Höhle', color: '#1ba1a1', labelPos: [25.5, 7], points: [[24, 13], [24, 10], [21, 10], [20, 9], [20, 7], [23, 5], [25, 10], [25, 13], [27, 13], [27, 7], [28, 5], [28, 1]] },
      { code: 'TB', name: 'Tensionboard', color: '#e6d5c1', labelPos: [5, 5], points: [[2, 7], [2, 3]] }
    ]
  }
];

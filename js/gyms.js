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
    revision: 2,
    name: 'Boulder Monkeys Wien',
    cols: 44,
    rows: 81,
    // Graded with numbers on the top hold: 1 = 4a–5a, 2 = 5a–5b, 3 = 5b–5c, 4 = 5c–6a, 5 = 6a–6b,
    // 6 = 6b–6c, 7 = 6c–7a, 8 = 7a–7b+, 9 = 7b+–8a+ (bouldermonkeys.at, BM_Skala-Web.jpg).
    gradeNumbers: 9,
    // Traced from the gym's "Schraubplan" (January 2027), turned a quarter clockwise so it stands
    // upright: the plan's left end is at the top, its bottom edge (entrance) on the left.
    // 1 grid unit = 12 px of the 1080 px wide plan, roughly 0.85 m. Walls follow the climbing face.
    // MW2 is the wheel, a round board on the inner wall. The back of Apex has no holds upstairs (Wukong's
    // was not seen in photos); below the Traverse is the children's cave, which the Schraubplan leaves out.
    outline: [[32, 0], [32, 62], [44, 62], [44, 81], [15, 81], [15, 31], [0, 28], [3, 12], [3, 0]],
    zones: [
      // Main hall: King Louie to Big Foot, Apex + Wukong, Traverse, Monkey-Wheel
      { kind: 'mat', points: [[32, 0], [32, 4], [29, 4], [28, 6], [28, 11], [30, 22], [30, 23], [31, 42], [31, 44], [30, 48], [31, 53], [30, 60], [28, 60], [27, 60], [27, 57], [26, 22], [25, 14], [23, 0]] },
      { kind: 'mat', points: [[21, 18], [24, 28], [24, 33], [23, 35], [25, 36], [25, 45], [24, 47], [25, 53], [25, 60], [21, 60], [21, 54], [20, 52], [20, 45], [22, 44], [22, 39], [20, 38], [20, 35], [21, 32], [21, 28], [17, 19]] },
      { kind: 'mat', points: [[18, 25], [19, 29], [18, 35], [19, 38], [20, 39], [20, 43], [18, 45], [18, 52], [19, 55], [21, 56], [21, 67], [18, 67], [18, 61], [17, 58], [17, 29], [7, 27], [6, 25]] },
      { kind: 'mat', points: [[11, 17], [11, 20], [12, 22], [12, 25], [6, 25], [7, 27], [2, 26], [3, 19], [5, 17]] },
      // Back hall: Tensionboard, then Silberrücken and Top Out + Höhle
      { kind: 'mat', points: [[44, 71], [44, 81], [35, 81], [35, 71]] },
      { kind: 'mat', points: [[28, 71], [28, 73], [31, 74], [31, 79], [28, 80], [16, 80], [16, 76], [17, 74], [17, 68], [19, 68], [19, 71], [21, 76], [24, 74], [24, 72], [23, 71], [20, 71], [20, 68], [21, 69]] },
      { kind: 'area', label: 'ENTRANCE', labelPos: [13, 8], points: [[23, 0], [25, 14], [15, 18], [3, 16], [3, 0]] }
    ],
    walls: [
      { code: 'KL', name: 'King Louie', color: '#ea8f10', labelPos: [25.5, 13], points: [[32, 4], [29, 4], [28, 6], [28, 11], [30, 22], [30, 23]] },
      { code: 'BA', name: 'Bananarama', color: '#f7b750', labelPos: [27.5, 32], points: [[30, 23], [31, 42]] },
      { code: 'BF', name: 'Big Foot', color: '#e64f43', labelPos: [27.5, 51], points: [[31, 42], [31, 44], [30, 48], [31, 53], [30, 60], [28, 60]] },
      { code: 'AP', name: 'Apex', color: '#b38d70', labelPos: [23.5, 30], points: [[17, 19], [21, 28], [21, 32], [20, 35], [20, 38], [22, 39], [22, 43]] },
      { code: 'WU', name: 'Wukong', color: '#6f3541', labelPos: [23, 50], points: [[22, 43], [22, 44], [20, 45], [20, 52], [21, 54], [21, 60], [23, 60]] },
      { code: 'TR', name: 'Traverse (upper floor)', color: '#88c3dc', labelPos: [14, 44], points: [[17, 29], [17, 58], [18, 61], [18, 67]] },
      { code: 'MW', name: 'Monkey-Wheel', color: '#8fa045', labelPos: [4.5, 23], points: [[17, 29], [2, 26], [3, 19], [5, 17]] },
      { code: 'MW2', name: 'Boulder Monkey Wheel', color: '#8fa045', labelPos: [9.5, 21.5], points: [[12, 24], [7, 24]] },
      { code: 'SI', name: 'Silberrücken', color: '#006f6b', labelPos: [27, 76.5], points: [[28, 71], [28, 73], [31, 74], [31, 79], [28, 80]] },
      { code: 'TO', name: 'Top Out + Höhle', color: '#1ba1a1', labelPos: [18.5, 74], points: [[20, 68], [20, 71], [23, 71], [24, 72], [24, 74], [21, 76], [19, 71], [19, 68], [17, 68], [17, 74], [16, 76], [16, 80]] },
      { code: 'TB', name: 'Tensionboard', color: '#e6d5c1', labelPos: [39, 76], points: [[42, 74], [42, 78]] }
    ]
  }
];

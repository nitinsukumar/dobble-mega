import { type Conditions, type Note, type Puzzle, type Travel } from './bellwether.ts';

export interface StormTower extends Puzzle {
  conditions: Conditions;
  solution: Puzzle['solution'] & { waitMs: number };
}

type Swipe = [waitMs: number, endPct: number, ms: number];

type Hit = [note: Note, travel: Travel, tick: number];

function tower(
  id: string, title: string, anchors: Puzzle['anchors'], startPct: number, conditions: Conditions,
  swipe: Swipe, hits: Hit[], miss?: Swipe,
): StormTower {
  const [waitMs, endPct, ms] = swipe;
  const [missWait, missEnd, missMs] = miss ?? [0, endPct, ms];
  return {
    id, title, tier: 'Hard', anchors, startPct, conditions,
    goal: hits.map(([note, travel]) => ({ note, travel: startPct === 50 ? 'either' : travel })),
    solution: { waitMs, endPct, ms, trace: hits.map(([note, travel, tick]) => ({ note, travel, tick })) },
    exampleMiss: { waitMs: missWait, endPct: missEnd, ms: missMs },
  };
}

// Separate from the frozen daily and Versus pack. Progress uses these stable IDs.
export const STORM_TOWERS: readonly StormTower[] = [
  tower('S1', 'First swing', [[51, 172], [177, 179], [247, 165], [113, 163]], 0,
    { angle: 0.38, omega: 0.85, breeze: 0, gust: 0 }, [850, 55, 650],
    [['C', 'back', 31], ['A', 'out', 140], ['E', 'out', 200], ['G', 'out', 278]]),
  tower('S2', 'Return stroke', [[182, 160], [241, 193], [65, 159], [138, 198]], 100,
    { angle: -0.28, omega: -0.64, breeze: 0, gust: 0 }, [450, 20, 650],
    [['E', 'back', 50], ['C', 'out', 140], ['A', 'out', 195], ['G', 'out', 306]]),
  tower('S3', 'Draft', [[231, 168], [159, 171], [49, 181], [104, 156]], 0,
    { angle: 0.28, omega: 0.64, breeze: -100, gust: 0 }, [550, 65, 650],
    [['G', 'back', 51], ['A', 'out', 133], ['E', 'out', 209], ['C', 'out', 280]]),
  tower('S4', 'Windward', [[240, 159], [201, 157], [150, 172], [79, 185]], 100,
    { angle: -0.38, omega: -0.85, breeze: 130, gust: 0 }, [650, 40, 1250],
    [['C', 'out', 179], ['G', 'out', 259], ['A', 'out', 308], ['E', 'back', 514]]),
  tower('S5', 'Wind shift', [[213, 156], [155, 173], [261, 155], [102, 164]], 100,
    { angle: -0.38, omega: 0, breeze: 130, gust: 210 }, [1050, 40, 850],
    [['G', 'out', 86], ['E', 'out', 150], ['A', 'out', 188], ['C', 'back', 340]]),
  tower('S6', 'Squall', [[71, 168], [254, 177], [196, 176], [135, 143]], 0,
    { angle: 0.28, omega: 0.85, breeze: -130, gust: 190 }, [750, 85, 1100],
    [['C', 'back', 51], ['G', 'out', 252], ['E', 'out', 304], ['A', 'back', 557]]),
  tower('S7', 'The fifth bell', [[31, 173], [124, 148], [231, 191], [65, 156], [181, 193]], 0,
    { angle: 0.21, omega: -0.85, breeze: 0, gust: 0 }, [450, 65, 450],
    [['C', 'back', 21], ['A', 'out', 53], ['D', 'out', 162], ['G', 'out', 201]], [0, 100, 270]),
  tower('S8', 'Pick a side', [[122, 161], [77, 198], [174, 156], [36, 174], [216, 189]], 50,
    { angle: -0.29, omega: -0.85, breeze: 80, gust: 0 }, [550, 5, 1150],
    [['D', 'back', 89], ['G', 'out', 159], ['E', 'out', 263], ['A', 'out', 329]], [0, 100, 270]),
  tower('S9', 'Crossing', [[104, 186], [203, 201], [152, 167], [64, 163], [240, 192]], 50,
    { angle: -0.21, omega: 0, breeze: -80, gust: 200 }, [650, 15, 650],
    [['E', 'back', 16], ['G', 'out', 121], ['C', 'out', 160], ['A', 'out', 209]], [650, 100, 270]),
  tower('S10', 'Crossgust', [[70, 209], [279, 170], [224, 174], [128, 144], [185, 185]], 50,
    { angle: -0.21, omega: -0.85, breeze: -80, gust: -200 }, [550, 80, 450],
    [['D', 'out', 125], ['G', 'out', 169], ['E', 'out', 225], ['A', 'back', 452]], [0, 0, 270]),
];

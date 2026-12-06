export interface Pos {
  r: number;
  c: number;
}

/** lineH clears its row, lineV its column, bomb a 3x3 area, golden every piece of one colour. */
export type Special = 'none' | 'lineH' | 'lineV' | 'bomb' | 'golden';

/** 'piece' is a player tile; 'ball' is a football the player must bring down to the goal line. */
export type TileKind = 'piece' | 'ball';

export interface Tile {
  id: number;
  kind: TileKind;
  /** 0..colors-1 for pieces, -1 for golden balls and footballs. */
  color: number;
  special: Special;
  /**
   * Layers of ice the piece is frozen in (0 or missing: free). A frozen piece can't be swapped and doesn't
   * fall. It still matches: a match that includes it, or a blast that hits it, cracks one layer.
   */
  frozen?: number;
}

/**
 * Things that can be placed on the board:
 * - ice: a sheet of ice under the piece. Clearing the piece on top (by a match or a blast) cracks a layer.
 * - frozen: the piece in this cell starts frozen in a block of ice (see Tile.frozen).
 * - stone: fills the cell instead of a piece. Matches next to it and blasts that hit it break it.
 * - bus: the team that only defends parks its bus here. It fills BUS_WIDTH cells of a row, from (r, c)
 *   to the right, and each match next to it or blast that hits it knocks one defender off (one hp).
 */
export type ObstacleType = 'ice' | 'frozen' | 'stone' | 'bus';

export interface BoardItem {
  type: ObstacleType;
  r: number;
  c: number;
  /** Layers (ice, frozen), hits (stone) or defenders (bus) it takes to clear. */
  hp: number;
}

/** A level's board: the shape of the pitch and what is placed on it. */
export interface BoardDef {
  /** One string per row, one character per cell: '#' is a cell, '.' is outside the shape. */
  shape: string[];
  items: BoardItem[];
}

export type Goal =
  | { type: 'collect'; color: number; count: number }
  | { type: 'balls'; count: number }
  | { type: 'score'; target: number }
  /** Ice sheets cleared (every layer). */
  | { type: 'ice'; count: number }
  /** Frozen players set free. */
  | { type: 'frozen'; count: number }
  /** Stones broken. */
  | { type: 'stone'; count: number }
  /** Buses driven off. */
  | { type: 'bus'; count: number };

/**
 * Winning times for a level, in seconds. Until the game server tracks real players these are estimates
 * from simulated players; later the server will send the real numbers.
 */
export interface SpeedTimes {
  /** The average time players take to win. */
  average: number;
  /** Only the fastest 10% of wins are quicker than this. */
  top10: number;
  /** The fastest win so far. */
  record: number;
}

/** How hard a level plays, as simulated players find it (see content/simulate.ts). */
export type Difficulty = 'easy' | 'medium' | 'hard' | 'very hard';

export interface LevelDef {
  id: number;
  name: string;
  rows: number;
  cols: number;
  /** Number of player tile types on the board (4-6). */
  colors: number;
  /** Move limit: run out of moves before the goals are done and the level is lost. */
  moves: number;
  /**
   * Winning times from simulated players. Kept for the records and the admin panel's numbers: the game shows no
   * clock and a win's score doesn't depend on its time any more.
   */
  times: SpeedTimes;
  goals: Goal[];
  /** Total score (match points and unused-move points) needed for 1, 2 and 3 stars. */
  stars: [number, number, number];
  /** How many footballs can be on the board at once. */
  ballsOnBoard?: number;
  intro?: string;
  /** Shown on the level map. Missing: no label. */
  difficulty?: Difficulty;
  /** Shape and obstacles. Missing: a full rows x cols board with nothing on it. */
  board?: BoardDef;
}

export interface GoalState {
  goal: Goal;
  progress: number;
  target: number;
}

export type BlastKind = 'row' | 'col' | 'bomb' | 'color' | 'cross' | 'bigCross' | 'bigBomb' | 'all';

export interface Activation {
  kind: BlastKind;
  pos: Pos;
  /** Chain depth: 0 for the first blast of a move, +1 for each special it sets off. */
  wave: number;
  color?: number;
}

export interface Blast extends Activation {
  targets: Pos[];
}

export interface RemovedTile {
  id: number;
  pos: Pos;
  color: number;
  special: Special;
  kind: TileKind;
  /** 0 = cleared by a match; higher = cleared by a blast, in chain order. */
  wave: number;
  /** Distance from the blast that cleared it (0 for matched tiles). */
  dist: number;
  /** Set when the tile slides into a new special piece created at this cell. */
  mergeTo?: Pos;
}

/** Damage to an obstacle during a clear. */
export interface Hit {
  type: ObstacleType;
  /** Stone or bus: the obstacle's id. Frozen: the frozen tile's id. Ice: 0. */
  id: number;
  /** The cell hit. For a bus, its leftmost cell. */
  pos: Pos;
  /** Layers, hits or defenders left: 0 means it is gone. */
  hp: number;
  /** Same timing as RemovedTile.wave. */
  wave: number;
  dist: number;
}

/** A stone or bus on the board. */
export interface Block {
  id: number;
  type: 'stone' | 'bus';
  /** Top-left cell. A bus covers `w` cells to the right of it. */
  r: number;
  c: number;
  w: number;
  hp: number;
  maxHp: number;
}

export interface CreatedSpecial {
  tile: Tile;
  pos: Pos;
}

/** Where a falling tile is at the end of a gravity tick. */
export interface PathPoint {
  r: number;
  c: number;
  /** Tick number, counted from 1 for each fall step. */
  t: number;
}

export interface FallMove {
  id: number;
  from: Pos;
  to: Pos;
  /** Cells the tile passes through on its way, ending at `to`. Diagonal steps slide around obstacles. */
  path?: PathPoint[];
}

export interface Spawn {
  tile: Tile;
  to: Pos;
  /** Row the new tile starts from (negative = above the board). */
  fromRow: number;
  /** As FallMove.path: the first point is the cell where the tile enters the board. */
  path?: PathPoint[];
}

export type Step =
  | { kind: 'swap'; a: Pos; b: Pos; ids: [number, number] }
  | { kind: 'transform'; tiles: { id: number; pos: Pos; special: Special }[] }
  | {
      kind: 'clear';
      combo: number;
      removed: RemovedTile[];
      created: CreatedSpecial[];
      blasts: Blast[];
      /** Obstacles damaged in this clear. */
      hits?: Hit[];
      points: number;
      score: number;
      goals: number[];
    }
  | { kind: 'fall'; moves: FallMove[]; spawns: Spawn[] }
  | { kind: 'goal'; removed: RemovedTile[]; points: number; score: number; goals: number[] }
  /** No move was left: pieces swapped places, and `recolor` lists any that turned into other players. */
  | { kind: 'shuffle'; moves: FallMove[]; recolor?: { id: number; color: number }[] };

export interface MoveResult {
  valid: boolean;
  steps: Step[];
}

/** Every player action, in order, so a level can be replayed and verified. */
export type HistoryEntry =
  | { type: 'swap' | 'force'; a: Pos; b: Pos }
  | { type: 'smash' | 'kick'; a: Pos }
  | { type: 'extraMoves'; count: number };

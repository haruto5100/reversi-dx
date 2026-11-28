/**
 * 盤面ユーティリティ・合法手判定・パス/終了判定。
 * すべて純粋関数で、引数の Board を変更しない。
 */
import { BOARD_SIZE, CORNER_POSITIONS } from '../config/constants';
import type { Board, Cell, GameEndReason, HandCard, Player, Position, StoneType } from './types';

export const EMPTY_CELL: Cell = Object.freeze({ owner: null, stoneType: 'normal', hp: 0 });

/** 8 方向（挟み込み・爆発範囲）。 */
export const DIRECTIONS_8: ReadonlyArray<readonly [dr: number, dc: number]> = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], /*    */ [0, 1],
  [1, -1], [1, 0], [1, 1],
];

/** 上下左右 4 方向（クロス石の配置時効果）。 */
export const DIRECTIONS_4: ReadonlyArray<readonly [dr: number, dc: number]> = [
  [-1, 0], [1, 0], [0, -1], [0, 1],
];

// ---------------------------------------------------------------------------
// 基本操作
// ---------------------------------------------------------------------------

export function opponentOf(player: Player): Player {
  return player === 'black' ? 'white' : 'black';
}

export function inBounds(row: number, col: number): boolean {
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

export function isCorner(pos: Position): boolean {
  return CORNER_POSITIONS.some((c) => c.row === pos.row && c.col === pos.col);
}

/** row * BOARD_SIZE + col */
export function posKey(pos: Position): number {
  return pos.row * BOARD_SIZE + pos.col;
}

export function getCell(board: Board, pos: Position): Cell {
  const cell = board[pos.row]?.[pos.col];
  if (!cell) throw new RangeError(`Position out of bounds: (${pos.row}, ${pos.col})`);
  return cell;
}

/** 行配列を複製した編集用ボード（Cell 自体は不変オブジェクトなので共有してよい）。 */
export function toMutableBoard(board: Board): Cell[][] {
  return board.map((row) => row.slice());
}

/** 1 マスだけ差し替えた新しい盤面を返す。 */
export function setCell(board: Board, pos: Position, cell: Cell): Board {
  getCell(board, pos); // 範囲チェック
  return board.map((row, r) => (r === pos.row ? row.map((c, ci) => (ci === pos.col ? cell : c)) : row));
}

export function createEmptyBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => EMPTY_CELL));
}

/** 中央 4 マスに白黒を交差配置した初期盤面（標準オセロと同じ: d4=白, e4=黒, d5=黒, e5=白）。 */
export function createInitialBoard(): Board {
  const mid = BOARD_SIZE / 2;
  const stone = (owner: Player): Cell => ({ owner, stoneType: 'normal', hp: 1 });
  let board = createEmptyBoard();
  board = setCell(board, { row: mid - 1, col: mid - 1 }, stone('white'));
  board = setCell(board, { row: mid - 1, col: mid }, stone('black'));
  board = setCell(board, { row: mid, col: mid - 1 }, stone('black'));
  board = setCell(board, { row: mid, col: mid }, stone('white'));
  return board;
}

export function allPositions(): Position[] {
  const out: Position[] = [];
  for (let row = 0; row < BOARD_SIZE; row++) for (let col = 0; col < BOARD_SIZE; col++) out.push({ row, col });
  return out;
}

export function countStones(board: Board): Record<Player, number> {
  const counts: Record<Player, number> = { black: 0, white: 0 };
  for (const row of board) for (const cell of row) if (cell.owner) counts[cell.owner]++;
  return counts;
}

export function isBoardFull(board: Board): boolean {
  return board.every((row) => row.every((c) => c.owner !== null));
}

// ---------------------------------------------------------------------------
// 合法手判定
// ---------------------------------------------------------------------------

/** Step B: 8 方向の標準挟み込みで挟める相手石。 */
export function findSandwichedStones(board: Board, pos: Position, player: Player): Position[] {
  const opp = opponentOf(player);
  const out: Position[] = [];
  for (const [dr, dc] of DIRECTIONS_8) {
    const line: Position[] = [];
    let r = pos.row + dr;
    let c = pos.col + dc;
    while (inBounds(r, c)) {
      const owner = getCell(board, { row: r, col: c }).owner;
      if (owner === opp) {
        line.push({ row: r, col: c });
      } else {
        if (owner === player && line.length > 0) out.push(...line);
        break;
      }
      r += dr;
      c += dc;
    }
  }
  return out;
}

/** Step A: クロス石の配置時効果で対象になる上下左右の相手石。 */
export function findCrossTargets(board: Board, pos: Position, player: Player): Position[] {
  const opp = opponentOf(player);
  const out: Position[] = [];
  for (const [dr, dc] of DIRECTIONS_4) {
    const r = pos.row + dr;
    const c = pos.col + dc;
    if (inBounds(r, c) && getCell(board, { row: r, col: c }).owner === opp) out.push({ row: r, col: c });
  }
  return out;
}

/**
 * 石を置いたときに最初に反転キューへ積まれるマス（Step A → Step B の順、重複除去済み）。
 * 同じマスが複数方向から挟まれても 1 ヒットのみ（ロック石が一度に 2 ダメージを受けない）。
 * 置けないマス（範囲外・既に石がある）の場合は空配列。
 */
export function getInitialHitTargets(board: Board, pos: Position, player: Player, stoneType: StoneType): Position[] {
  if (!inBounds(pos.row, pos.col) || getCell(board, pos).owner !== null) return [];
  const candidates = stoneType === 'cross'
    ? [...findCrossTargets(board, pos, player), ...findSandwichedStones(board, pos, player)]
    : findSandwichedStones(board, pos, player);
  const seen = new Set<number>();
  return candidates.filter((p) => {
    const k = posKey(p);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * 合法手判定: 1 枚以上の相手石にヒット（反転 or ロックのヒビ）を与えられるか。
 * ヒットは必ず「相手石の hp 減少」という盤面変化を起こすため、
 * 「反転できる / 変化を起こせる」と同値になる。
 */
export function isLegalMove(board: Board, pos: Position, player: Player, stoneType: StoneType): boolean {
  return getInitialHitTargets(board, pos, player, stoneType).length > 0;
}

export function getLegalMoves(board: Board, player: Player, stoneType: StoneType): Position[] {
  return allPositions().filter((p) => isLegalMove(board, p, player, stoneType));
}

export interface HandMoveOption {
  readonly handIndex: number;
  readonly card: HandCard;
  readonly moves: ReadonlyArray<Position>;
}

/** 手札の各カードについて合法手を列挙する（UI のドットマーカー表示用）。 */
export function getLegalMovesForHand(board: Board, player: Player, hand: ReadonlyArray<HandCard>): HandMoveOption[] {
  const cache = new Map<StoneType, Position[]>();
  return hand.map((card, handIndex) => {
    let moves = cache.get(card.stoneType);
    if (!moves) {
      moves = getLegalMoves(board, player, card.stoneType);
      cache.set(card.stoneType, moves);
    }
    return { handIndex, card, moves };
  });
}

/** 手札のいずれかのカードで置ける場所があるか。 */
export function hasAnyLegalMove(board: Board, player: Player, hand: ReadonlyArray<HandCard>): boolean {
  // normal/bomb/lock は同じ判定、cross はその上位集合なので最大 2 種類の判定で済む。
  const types = new Set<StoneType>(hand.map((c) => (c.stoneType === 'cross' ? 'cross' : 'normal')));
  for (const t of types) {
    for (const p of allPositions()) if (isLegalMove(board, p, player, t)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// パス / 終了判定
// ---------------------------------------------------------------------------

export type TurnStartJudgement =
  | { readonly kind: 'play' }
  | { readonly kind: 'pass' }
  | { readonly kind: 'game_over'; readonly reason: GameEndReason };

/**
 * 手番開始時の判定。
 * - 盤面が埋まっている → 終了
 * - 手番側に合法手がある → 通常プレイ
 * - 手番側になく相手にある → パス
 * - 両者ともない → 終了
 */
export function judgeTurnStart(
  board: Board,
  current: Player,
  hands: Readonly<Record<Player, ReadonlyArray<HandCard>>>,
): TurnStartJudgement {
  if (isBoardFull(board)) return { kind: 'game_over', reason: 'board_full' };
  if (hasAnyLegalMove(board, current, hands[current])) return { kind: 'play' };
  const opp = opponentOf(current);
  if (hasAnyLegalMove(board, opp, hands[opp])) return { kind: 'pass' };
  return { kind: 'game_over', reason: 'no_moves' };
}

/**
 * Hard AI（DOM 非依存・純粋関数）。
 *
 * - 先読み: 自分の手 → 相手の応手 → 自分の次の手 … をアルファベータ探索する（既定 3 手、終盤は 5 手）。
 * - 評価関数: マスの位置の価値（角・辺が高く、空き角に隣接する X/C マスが低い）、
 *             着手可能数の差、石数の差（終盤ほど重視）、HP 満タンのロック石。
 * - 特殊石: 連鎖（ボムの誘爆・ロックの耐久）は core の resolveHits でそのまま計算するので、
 *           「相手に誘爆される手」は探索の中で自然に避けられる。
 * - 公平性: 相手の手札と、自分が次に引くカードは見えない前提。
 *           探索の 2 手目以降は「通常石を置く」とみなす（手札の 55% が通常石で、ボム・ロックも置いた瞬間の効果は通常石と同じ）。
 * - タクティクス: 毎ターン検討し、発動後の探索結果が「消費 MP × tacticsGainPerMp」以上良くなるときだけ使う。
 */
import { AI_HARD, BOARD_SIZE, LOCK_INITIAL_HP, STONE_INITIAL_HP, TACTICS_COST } from '../config/constants';
import { getInitialHitTargets, opponentOf, toMutableBoard } from '../core/board';
import { resolveHits } from '../core/chain';
import { getCurrentLegalMoves } from '../core/game';
import { applyTactics } from '../core/tactics';
import type { Board, GameState, Player, Position, StoneType, TacticsAction } from '../core/types';

export type RandomFn = () => number;

export interface HardChoice {
  readonly handIndex: number;
  readonly pos: Position;
  readonly score: number;
}

const LAST = BOARD_SIZE - 1;
const CORNERS: ReadonlyArray<Position> = [
  { row: 0, col: 0 },
  { row: 0, col: LAST },
  { row: LAST, col: 0 },
  { row: LAST, col: LAST },
];

// ---------------------------------------------------------------------------
// 盤面の操作（探索用。GameState を作らず Board だけで高速に進める）
// ---------------------------------------------------------------------------

/** 石を置いて連鎖まで解決した盤面。置けなければ null。 */
function play(board: Board, pos: Position, player: Player, stoneType: StoneType): Board | null {
  const targets = getInitialHitTargets(board, pos, player, stoneType);
  if (targets.length === 0) return null;
  const work = toMutableBoard(board);
  work[pos.row]![pos.col] = { owner: player, stoneType, hp: STONE_INITIAL_HP[stoneType] };
  return resolveHits(work, player, targets).board;
}

/** 通常石で置けるマス（探索の 2 手目以降で使う）。 */
function normalMoves(board: Board, player: Player): Position[] {
  const out: Position[] = [];
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      if (board[row]![col]!.owner !== null) continue;
      if (getInitialHitTargets(board, { row, col }, player, 'normal').length > 0) out.push({ row, col });
    }
  }
  return out;
}

function countEmpty(board: Board): number {
  let n = 0;
  for (const row of board) for (const c of row) if (c.owner === null) n++;
  return n;
}

// ---------------------------------------------------------------------------
// 評価関数
// ---------------------------------------------------------------------------

/** マスの位置の価値。角が埋まった後は、その角に隣接する X/C マスの減点をなくす。 */
function positionalValue(board: Board, row: number, col: number): number {
  const v = AI_HARD.positional[row]![col]!;
  if (v >= 0) return v;
  for (const c of CORNERS) {
    if (Math.abs(c.row - row) <= 1 && Math.abs(c.col - col) <= 1 && board[c.row]![c.col]!.owner !== null) return 4;
  }
  return v;
}

function terminalScore(board: Board, me: Player): number {
  let diff = 0;
  for (const row of board) for (const c of row) if (c.owner) diff += c.owner === me ? 1 : -1;
  return Math.sign(diff) * AI_HARD.weights.win + diff;
}

/** 盤面を me から見て評価する。 */
export function evaluateHard(board: Board, me: Player): number {
  const w = AI_HARD.weights;
  const empties = countEmpty(board);
  const discWeight = empties <= AI_HARD.endgameEmpties ? w.discLate : w.discEarly;
  let score = 0;
  for (let row = 0; row < BOARD_SIZE; row++) {
    for (let col = 0; col < BOARD_SIZE; col++) {
      const c = board[row]![col]!;
      if (!c.owner) continue;
      const sign = c.owner === me ? 1 : -1;
      score += sign * (positionalValue(board, row, col) + discWeight);
      if (c.stoneType === 'lock' && c.hp >= LOCK_INITIAL_HP) score += sign * w.lock;
    }
  }
  const myMoves = normalMoves(board, me).length;
  const oppMoves = normalMoves(board, opponentOf(me)).length;
  // どちらも置けない＝終局（全滅させた場合など）。深さの上限に達していても勝敗で評価する
  if (myMoves === 0 && oppMoves === 0) return terminalScore(board, me);
  score += (myMoves - oppMoves) * w.mobility;
  return score;
}

// ---------------------------------------------------------------------------
// 探索
// ---------------------------------------------------------------------------

/** 位置の価値が高い順に並べる（アルファベータの枝刈りが効きやすくなる）。 */
function orderMoves(board: Board, moves: Position[]): Position[] {
  return moves.sort((a, b) => positionalValue(board, b.row, b.col) - positionalValue(board, a.row, a.col));
}

/** me から見た評価値を返すミニマックス（アルファベータ）。 */
function search(board: Board, toMove: Player, depth: number, alpha: number, beta: number, me: Player, passed: boolean): number {
  if (depth <= 0) return evaluateHard(board, me);
  const moves = normalMoves(board, toMove);
  if (moves.length === 0) {
    if (passed || countEmpty(board) === 0) return terminalScore(board, me);
    return search(board, opponentOf(toMove), depth - 1, alpha, beta, me, true); // パス
  }
  const maximizing = toMove === me;
  let best = maximizing ? -Infinity : Infinity;
  for (const pos of orderMoves(board, moves)) {
    const next = play(board, pos, toMove, 'normal');
    if (!next) continue;
    const v = search(next, opponentOf(toMove), depth - 1, alpha, beta, me, false);
    if (maximizing) {
      if (v > best) best = v;
      if (best > alpha) alpha = best;
    } else {
      if (v < best) best = v;
      if (best < beta) beta = best;
    }
    if (alpha >= beta) break;
  }
  return best;
}

/** 局面に応じた探索の深さ。 */
function depthFor(board: Board, rootBranching: number): number {
  if (countEmpty(board) <= AI_HARD.endgameEmpties) return AI_HARD.endgameDepth;
  return rootBranching > AI_HARD.maxRootBranching ? Math.max(2, AI_HARD.depth - 1) : AI_HARD.depth;
}

/**
 * 手番プレイヤーの最善手（手札の石種ごとの合法手をすべて比較）。
 * depth を省略すると局面に応じて自動で決める。
 */
export function bestMoveHard(state: GameState, random: RandomFn, depth?: number): HardChoice | null {
  if (state.status !== 'playing') return null;
  const me = state.currentPlayer;
  const hand = state.players[me].hand;
  // 同じ石種・同じマスの候補は 1 つにまとめる
  const seen = new Set<string>();
  const roots: { handIndex: number; pos: Position; stoneType: StoneType }[] = [];
  for (const opt of getCurrentLegalMoves(state)) {
    const stoneType = hand[opt.handIndex]!.stoneType;
    for (const pos of opt.moves) {
      const key = `${stoneType}:${pos.row},${pos.col}`;
      if (seen.has(key)) continue;
      seen.add(key);
      roots.push({ handIndex: opt.handIndex, pos, stoneType });
    }
  }
  if (roots.length === 0) return null;
  const d = depth ?? depthFor(state.board, roots.length);

  let best: HardChoice | null = null;
  let alpha = -Infinity;
  for (const r of roots) {
    const next = play(state.board, r.pos, me, r.stoneType);
    if (!next) continue;
    const v = search(next, opponentOf(me), d - 1, alpha, Infinity, me, false) + random() * AI_HARD.weights.noise;
    if (!best || v > best.score) {
      best = { handIndex: r.handIndex, pos: r.pos, score: v };
      alpha = Math.max(alpha, v - AI_HARD.weights.noise); // 乱数ぶんの余裕を残して枝刈り
    }
  }
  return best;
}

/**
 * タクティクスの選択（使わない場合は null）。
 * options は ai.ts の listTacticsOptions（強化は「狙われている石・角」に絞り込み済み、手札交換は含まない）。
 */
export function chooseTacticsHard(state: GameState, options: ReadonlyArray<TacticsAction>, random: RandomFn): TacticsAction | null {
  if (options.length === 0) return null;
  const baseline = bestMoveHard(state, random, AI_HARD.tacticsDepth)?.score ?? -Infinity;
  let best: { action: TacticsAction; gain: number } | null = null;
  for (const action of options) {
    const r = applyTactics(state, action);
    if (!r.ok || r.state.currentPlayer !== state.currentPlayer || r.state.status !== 'playing') continue;
    const after = bestMoveHard(r.state, random, AI_HARD.tacticsDepth);
    if (!after) continue;
    const gain = after.score - baseline - TACTICS_COST[action.id] * AI_HARD.tacticsGainPerMp;
    if (!best || gain > best.gain) best = { action, gain };
  }
  return best && best.gain > 0 ? best.action : null;
}

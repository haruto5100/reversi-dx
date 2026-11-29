/**
 * CPU AI（DOM 非依存・純粋関数）。
 *  - Easy  : 合法手からランダム選択（タクティクス不使用）
 *  - Normal: 簡易評価関数（角・反転枚数・ボム誘爆リスク）＋ 効果が MP に見合うときだけタクティクス（検討確率 30%）
 *  - Hard  : 先読み探索（hard.ts）＋ 毎ターン検討し効果が MP に見合うときだけタクティクス
 *
 * 乱数は引数 `random`（[0,1) を返す関数）で注入する。テストでは固定シード関数を渡せる。
 */
import { AI_TACTICS_GAIN_PER_MP, AI_TACTICS_PROBABILITY, AI_WEIGHTS, BOARD_SIZE, RTA_CPU_DIFFICULTY, TACTICS_COST } from '../config/constants';
import {
  countStones,
  getCell,
  getInitialHitTargets,
  getLegalMoves,
  isCorner,
  opponentOf,
  posKey,
} from '../core/board';
import { applyPlacement, resolveHits } from '../core/chain';
import { getCurrentLegalMoves } from '../core/game';
import { applyTactics, canUseTactics, getTacticsTargets } from '../core/tactics';
import { bestMoveHard, chooseTacticsHard } from './hard';
import type { Board, CpuDifficulty, GameState, Player, Position, TacticsAction } from '../core/types';

export type RandomFn = () => number;

export interface PlacementChoice {
  readonly handIndex: number;
  readonly pos: Position;
}

const pick = <T>(items: ReadonlyArray<T>, random: RandomFn): T | undefined =>
  items[Math.floor(random() * items.length)];

// ---------------------------------------------------------------------------
// 評価
// ---------------------------------------------------------------------------

/** 空き角に隣接するマスか（X/C マス）。 */
function isNextToEmptyCorner(board: Board, pos: Position): boolean {
  const last = BOARD_SIZE - 1;
  for (const corner of [{ row: 0, col: 0 }, { row: 0, col: last }, { row: last, col: 0 }, { row: last, col: last }]) {
    if (getCell(board, corner).owner !== null) continue;
    if (Math.abs(corner.row - pos.row) <= 1 && Math.abs(corner.col - pos.col) <= 1 && !isCorner(pos)) return true;
  }
  return false;
}

/**
 * 相手が次に打ったときの最大被反転数と、角を取られうるか。
 * 相手の手札は「見えない」前提で、通常石とクロス石の両方を想定する。
 */
function opponentThreat(board: Board, me: Player): { maxFlips: number; cornerAvailable: boolean } {
  const opp = opponentOf(me);
  let maxFlips = 0;
  let cornerAvailable = false;
  for (const type of ['normal', 'cross'] as const) {
    for (const pos of getLegalMoves(board, opp, type)) {
      if (isCorner(pos)) cornerAvailable = true;
      const targets = getInitialHitTargets(board, pos, opp, type);
      const r = resolveHits(board, opp, targets);
      if (r.flippedCount > maxFlips) maxFlips = r.flippedCount;
    }
  }
  return { maxFlips, cornerAvailable };
}

/** 盤面を「me」から見て静的評価する。 */
function evaluateBoard(board: Board, me: Player): number {
  const c = countStones(board);
  let score = (c[me] - c[opponentOf(me)]) * AI_WEIGHTS.stone;
  const last = BOARD_SIZE - 1;
  for (const corner of [{ row: 0, col: 0 }, { row: 0, col: last }, { row: last, col: 0 }, { row: last, col: last }]) {
    const owner = getCell(board, corner).owner;
    if (owner === me) score += AI_WEIGHTS.corner;
    else if (owner !== null) score -= AI_WEIGHTS.corner;
  }
  return score;
}

/** 1 手（配置）の評価値。threat=true で相手の反撃（ボム誘爆など）まで読む。 */
function scorePlacement(state: GameState, choice: PlacementChoice, withThreat: boolean): number {
  const me = state.currentPlayer;
  const r = applyPlacement(state, choice.handIndex, choice.pos);
  if (!r.ok) return Number.NEGATIVE_INFINITY;
  const board = r.state.board;
  let score = evaluateBoard(board, me);
  if (isNextToEmptyCorner(state.board, choice.pos)) score -= AI_WEIGHTS.cornerAdjacent;
  if (withThreat) {
    const t = opponentThreat(board, me);
    score -= t.maxFlips * AI_WEIGHTS.threat;
    if (t.cornerAvailable) score -= AI_WEIGHTS.cornerThreat;
  }
  return score;
}

function allChoices(state: GameState): PlacementChoice[] {
  return getCurrentLegalMoves(state).flatMap((o) => o.moves.map((pos) => ({ handIndex: o.handIndex, pos })));
}

function bestPlacement(
  state: GameState,
  random: RandomFn,
  withThreat: boolean,
): { choice: PlacementChoice; score: number } | null {
  let best: { choice: PlacementChoice; score: number } | null = null;
  for (const choice of allChoices(state)) {
    const score = scorePlacement(state, choice, withThreat) + random() * AI_WEIGHTS.noise;
    if (!best || score > best.score) best = { choice, score };
  }
  return best;
}

// ---------------------------------------------------------------------------
// 公開 API
// ---------------------------------------------------------------------------

/** 石配置の選択。合法手がなければ null（通常は自動パス済みなので起こらない）。 */
export function choosePlacement(state: GameState, difficulty: CpuDifficulty, random: RandomFn = Math.random): PlacementChoice | null {
  if (state.status !== 'playing') return null;
  if (difficulty === 'easy') return pick(allChoices(state), random) ?? null;
  if (difficulty === 'hard') {
    const c = bestMoveHard(state, random);
    return c ? { handIndex: c.handIndex, pos: c.pos } : null;
  }
  return bestPlacement(state, random, true)?.choice ?? null;
}

/** 相手が次の手番で（反転・ヒビ問わず）ダメージを与えうる自分の石。fortify の候補絞り込みに使う。 */
function threatenedStones(board: Board, me: Player): Set<number> {
  const opp = opponentOf(me);
  const out = new Set<number>();
  for (const type of ['normal', 'cross'] as const) {
    for (const pos of getLegalMoves(board, opp, type)) {
      const r = resolveHits(board, opp, getInitialHitTargets(board, pos, opp, type));
      for (const e of r.events) if (e.type === 'stone_flipped' || e.type === 'lock_cracked') out.add(posKey(e.pos));
    }
  }
  return out;
}

/**
 * タクティクス候補の列挙。
 * fortify は全自石を候補にすると重いので「相手に狙われている石」と「角」に絞る。
 * redraw は結果が乱数次第で先読みできない（すると CPU がズルになる）ため AI は使わない。
 */
export function listTacticsOptions(state: GameState): TacticsAction[] {
  const out: TacticsAction[] = [];
  for (const id of ['detonate', 'defuse'] as const) {
    if (canUseTactics(state, id)) for (const target of getTacticsTargets(state, id)) out.push({ id, target });
  }
  if (canUseTactics(state, 'fortify')) {
    const threatened = threatenedStones(state.board, state.currentPlayer);
    for (const target of getTacticsTargets(state, 'fortify')) {
      if (threatened.has(posKey(target)) || isCorner(target)) out.push({ id: 'fortify', target });
    }
  }
  return out;
}

export interface TacticsPolicy {
  /** タクティクスを検討する確率（既定 AI_TACTICS_PROBABILITY）。 */
  readonly probability?: number;
  /** 使用に必要な評価値の上昇量（消費 MP 1 あたり。既定 AI_TACTICS_GAIN_PER_MP）。 */
  readonly minGainPerMp?: number;
}

/**
 * タクティクスの選択（使わない場合は null）。
 * Normal は確率的に検討し、各候補を「発動後の最善配置の評価値（相手の反撃込み）」で比較する。
 * MP は増えないので、使わない場合より「消費 MP × AI_TACTICS_GAIN_PER_MP」以上良くなるときだけ使う。
 */
export function chooseTactics(
  state: GameState,
  difficulty: CpuDifficulty,
  random: RandomFn = Math.random,
  policy: TacticsPolicy = {},
): TacticsAction | null {
  if (difficulty === 'easy' || state.status !== 'playing' || state.tacticsUsedThisTurn) return null;
  if (difficulty === 'hard') return chooseTacticsHard(state, listTacticsOptions(state), random);
  if (random() >= (policy.probability ?? AI_TACTICS_PROBABILITY)) return null;
  const options = listTacticsOptions(state);
  if (options.length === 0) return null;

  const baseline = bestPlacement(state, random, true)?.score ?? Number.NEGATIVE_INFINITY;
  const gainPerMp = policy.minGainPerMp ?? AI_TACTICS_GAIN_PER_MP;
  let best: { action: TacticsAction; gain: number } | null = null;
  for (const action of options) {
    const r = applyTactics(state, action);
    if (!r.ok) continue;
    const score = bestPlacement(r.state, random, true)?.score; // 置けなくなる手（自動パス）は除外
    if (score === undefined || r.state.currentPlayer !== state.currentPlayer) continue;
    const gain = score - baseline - TACTICS_COST[action.id] * gainPerMp;
    if (!best || gain > best.gain) best = { action, gain };
  }
  return best && best.gain > 0 ? best.action : null;
}

/** CPU 側の難易度（RTA は RTA_CPU_DIFFICULTY 固定）。 */
export function cpuDifficultyOf(state: GameState): CpuDifficulty {
  return state.mode.kind === 'vs_cpu' ? state.mode.difficulty : RTA_CPU_DIFFICULTY;
}

/** そのプレイヤーが CPU か。 */
export function isCpuPlayer(state: GameState, player: Player): boolean {
  return state.mode.kind !== 'local' && state.mode.cpuPlayer === player;
}

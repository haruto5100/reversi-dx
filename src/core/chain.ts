/**
 * 反転・連鎖解決（キュー処理）と、石配置による状態更新。
 */
import {
  BOARD_SIZE,
  HAND_SIZE,
  HIT_DAMAGE,
  HP_AFTER_FLIP,
  RULESETS,
  MAX_CHAIN_STEPS,
  STONE_INITIAL_HP,
} from '../config/constants';
import { DIRECTIONS_8, getInitialHitTargets, inBounds, opponentOf, posKey, toMutableBoard } from './board';
import { drawCard } from './deck';
import type { ActionResult, Board, Cell, GameState, Player, Position, TurnEvent } from './types';

export interface ChainOptions {
  /** ボム石の反転時に誘爆を起こすか（既定 true）。 */
  readonly triggerBombs?: boolean;
  /** このターン既に爆発済みのマス。ここに含まれるマスは再爆発しない。 */
  readonly alreadyExploded?: ReadonlyArray<number>;
}

export interface ChainResult {
  readonly board: Board;
  readonly events: ReadonlyArray<TurnEvent>;
  /** 所有者が変わった石の総数（= コンボ数）。 */
  readonly flippedCount: number;
  /** 解決後の「このターン爆発済み」マス一覧（入力 alreadyExploded を含む）。 */
  readonly exploded: ReadonlyArray<number>;
}

interface QueueItem {
  readonly pos: Position;
  readonly depth: number;
}

/**
 * Step C: 連鎖ループ。
 * キューから 1 マスずつ取り出し、手番プレイヤーから見た相手石に 1 ダメージを与える。
 *  - hp > 0 が残る（ロック石の 1 回目）→ 所有者そのまま、lock_cracked
 *  - hp <= 0 → 所有者を手番プレイヤーへ、hp を HP_AFTER_FLIP にリセット、stone_flipped
 *    さらにボム石なら（このターン未爆発に限り）周囲 8 マスの相手石をキューへ追加
 *
 * 取り出し時点で既に空き/自分の石になっているマスは何もしない（多重キューイングに対して安全）。
 */
export function resolveHits(
  board: Board,
  player: Player,
  initialTargets: ReadonlyArray<Position>,
  options: ChainOptions = {},
): ChainResult {
  const triggerBombs = options.triggerBombs ?? true;
  const exploded = new Set<number>(options.alreadyExploded ?? []);
  const opp = opponentOf(player);
  const work = toMutableBoard(board);
  const events: TurnEvent[] = [];
  const queue: QueueItem[] = initialTargets.map((pos) => ({ pos, depth: 0 }));
  let flippedCount = 0;

  for (let head = 0; head < queue.length; head++) {
    if (head >= MAX_CHAIN_STEPS) {
      throw new Error(`Chain resolution exceeded MAX_CHAIN_STEPS (${MAX_CHAIN_STEPS}); possible infinite loop`);
    }
    const { pos, depth } = queue[head]!;
    const row = work[pos.row]!;
    const cell = row[pos.col]!;
    if (cell.owner !== opp) continue;

    const hpAfter = cell.hp - HIT_DAMAGE;
    if (hpAfter > 0) {
      row[pos.col] = { ...cell, hp: hpAfter };
      events.push({ type: 'lock_cracked', pos, owner: cell.owner, hpBefore: cell.hp, hpAfter, chainDepth: depth });
      continue;
    }

    row[pos.col] = { owner: player, stoneType: cell.stoneType, hp: HP_AFTER_FLIP };
    flippedCount++;
    events.push({
      type: 'stone_flipped',
      pos,
      from: cell.owner,
      to: player,
      stoneType: cell.stoneType,
      chainDepth: depth,
      combo: flippedCount,
    });

    const key = posKey(pos);
    if (cell.stoneType === 'bomb' && triggerBombs && !exploded.has(key)) {
      exploded.add(key);
      const affected: Position[] = [];
      for (const [dr, dc] of DIRECTIONS_8) {
        const r = pos.row + dr;
        const c = pos.col + dc;
        if (inBounds(r, c) && work[r]![c]!.owner === opp) affected.push({ row: r, col: c });
      }
      events.push({ type: 'bomb_exploded', pos, chainDepth: depth, affected });
      for (const p of affected) queue.push({ pos: p, depth: depth + 1 });
    }
  }

  return { board: work, events, flippedCount, exploded: [...exploded] };
}

/**
 * 石配置フェーズ〜連鎖解決〜手札補充までを適用する。MP は増えない。手番交代は game.ts が行う。
 * 入力 state は変更せず、新しい state と発生イベント列を返す。
 */
export function applyPlacement(state: GameState, handIndex: number, pos: Position): ActionResult {
  if (state.status !== 'playing') {
    return { ok: false, error: { code: 'game_finished', message: 'ゲームは終了しています' } };
  }
  const player = state.currentPlayer;
  const ps = state.players[player];
  const card = ps.hand[handIndex];
  if (!Number.isInteger(handIndex) || !card) {
    return { ok: false, error: { code: 'invalid_card', message: `手札インデックスが不正です: ${handIndex}` } };
  }
  if (!inBounds(pos.row, pos.col)) {
    return { ok: false, error: { code: 'out_of_bounds', message: `盤外です: (${pos.row}, ${pos.col})` } };
  }
  const targets = getInitialHitTargets(state.board, pos, player, card.stoneType);
  if (targets.length === 0) {
    return { ok: false, error: { code: 'illegal_move', message: `そこには置けません: (${pos.row}, ${pos.col})` } };
  }

  // 配置
  const placed: Cell = { owner: player, stoneType: card.stoneType, hp: STONE_INITIAL_HP[card.stoneType] };
  const boardWithStone = toMutableBoard(state.board);
  boardWithStone[pos.row]![pos.col] = placed;
  const events: TurnEvent[] = [{ type: 'stone_placed', player, pos, card, handIndex, cell: placed }];

  // 反転・連鎖
  const chain = resolveHits(boardWithStone, player, targets, { alreadyExploded: state.explodedThisTurn });
  events.push(...chain.events);

  // 手札補充（同じスロットに補充し、UI のカード位置を安定させる）
  const drawn = drawCard(state.rngState, state.nextCardId, RULESETS[state.ruleset].spawnWeights);
  const hand = ps.hand.map((c, i) => (i === handIndex ? drawn.card : c));
  if (hand.length !== HAND_SIZE) throw new Error(`Hand size invariant violated: ${hand.length}`);
  events.push({ type: 'card_drawn', player, card: drawn.card, handIndex });

  const next: GameState = {
    ...state,
    board: chain.board,
    explodedThisTurn: chain.exploded,
    rngState: drawn.rngState,
    nextCardId: drawn.nextCardId,
    players: {
      ...state.players,
      [player]: {
        ...ps,
        hand,
        maxCombo: Math.max(ps.maxCombo, chain.flippedCount),
        placements: ps.placements + 1,
      },
    },
  };
  return { ok: true, state: next, events };
}

/** デバッグ用: posKey の逆変換。 */
export function keyToPos(key: number): Position {
  return { row: Math.floor(key / BOARD_SIZE), col: key % BOARD_SIZE };
}

/**
 * タクティクス（MP 消費の作戦コマンド）。
 * MP はゲーム開始時の予算のみで増えないため、どのタクティクスにいつ MP を割くかが戦略になる。
 * ここでは盤面・手札・MP・使用フラグの更新のみ行い、パス判定等の手番進行は game.ts が担当する。
 *
 *   detonate（起爆）: 自分のボム石を起爆し、周囲 8 マスの相手石に 1 ダメージ（誘爆あり）。ボムは通常石に戻る。
 *   fortify （強化）: 自分の石 1 つをロック石（HP 満タン）にする。ヒビの入ったロック石の修復にも使える。
 *   defuse  （解除）: 相手の特殊石 1 つを通常石に戻す（ボムの誘爆・ロックの耐久・クロスを無効化）。
 *   redraw  （手札交換）: 手札をすべて捨てて引き直す。
 */
import { HAND_SIZE, LOCK_INITIAL_HP, RULESETS, TACTICS_COST, TACTICS_USES_PER_GAME } from '../config/constants';
import { DIRECTIONS_8, allPositions, getCell, inBounds, opponentOf, posKey, setCell } from './board';
import { resolveHits } from './chain';
import { drawHand } from './deck';
import type {
  ActionError,
  ActionResult,
  Cell,
  GameState,
  Player,
  Position,
  TacticsAction,
  TacticsId,
  TargetedTacticsId,
  TurnEvent,
} from './types';

export const TACTICS_IDS: ReadonlyArray<TacticsId> = ['detonate', 'fortify', 'defuse', 'redraw'];

/** 盤面のマスを対象に取るタクティクスか。 */
export function isTargetedTactics(id: TacticsId): id is TargetedTacticsId {
  return id !== 'redraw';
}

// ---------------------------------------------------------------------------
// 対象判定（UI のハイライト・AI の候補列挙にも使う）
// ---------------------------------------------------------------------------

/** そのマスが、手番プレイヤーにとって指定タクティクスの有効な対象か。 */
export function isValidTacticsTarget(state: GameState, id: TargetedTacticsId, pos: Position): boolean {
  if (!inBounds(pos.row, pos.col)) return false;
  const me = state.currentPlayer;
  const cell = getCell(state.board, pos);
  switch (id) {
    case 'detonate':
      return cell.owner === me && cell.stoneType === 'bomb' && !state.explodedThisTurn.includes(posKey(pos));
    case 'fortify':
      return cell.owner === me && !(cell.stoneType === 'lock' && cell.hp >= LOCK_INITIAL_HP);
    case 'defuse':
      return cell.owner === opponentOf(me) && cell.stoneType !== 'normal';
  }
}

export function getTacticsTargets(state: GameState, id: TargetedTacticsId): Position[] {
  return allPositions().filter((p) => isValidTacticsTarget(state, id, p));
}

/** そのプレイヤーがこのゲームで使えるタクティクスの残り回数（無制限なら null）。 */
export function remainingTacticsUses(state: GameState, player: Player = state.currentPlayer): number | null {
  if (TACTICS_USES_PER_GAME === null) return null;
  return Math.max(0, TACTICS_USES_PER_GAME - state.players[player].tacticsUsed);
}

/** 発動可否（状態・MP・回数・対象の有無）。 */
export function canUseTactics(state: GameState, id: TacticsId): boolean {
  if (state.status !== 'playing' || !RULESETS[state.ruleset].tacticsEnabled) return false;
  if (state.tacticsUsedThisTurn || remainingTacticsUses(state) === 0) return false;
  if (state.players[state.currentPlayer].mp < TACTICS_COST[id]) return false;
  return isTargetedTactics(id) ? getTacticsTargets(state, id).length > 0 : true;
}

const TARGET_ERROR: Record<TargetedTacticsId, string> = {
  detonate: '自分のボム石を選んでください',
  fortify: '自分の石を選んでください（HP 満タンのロック石は対象外）',
  defuse: '相手の特殊石（ボム/ロック/クロス）を選んでください',
};

export function validateTactics(state: GameState, action: TacticsAction): ActionError | null {
  if (state.status !== 'playing') return { code: 'game_finished', message: 'ゲームは終了しています' };
  if (!RULESETS[state.ruleset].tacticsEnabled) {
    return { code: 'tactics_disabled', message: 'このルールではタクティクスを使えません' };
  }
  if (state.tacticsUsedThisTurn) {
    return { code: 'tactics_already_used', message: 'タクティクスは 1 ターンに 1 回までです' };
  }
  if (remainingTacticsUses(state) === 0) {
    return { code: 'tactics_limit_reached', message: `タクティクスは 1 ゲームに ${TACTICS_USES_PER_GAME} 回までです` };
  }
  const cost = TACTICS_COST[action.id];
  const mp = state.players[state.currentPlayer].mp;
  if (mp < cost) return { code: 'insufficient_mp', message: `MP が足りません（必要 ${cost} / 残り ${mp}）` };

  if (action.id !== 'redraw') {
    const { row, col } = action.target;
    if (!inBounds(row, col)) return { code: 'out_of_bounds', message: `盤外です: (${row}, ${col})` };
    if (!isValidTacticsTarget(state, action.id, action.target)) {
      return { code: 'invalid_target', message: TARGET_ERROR[action.id] };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 適用
// ---------------------------------------------------------------------------

/**
 * タクティクスを適用する（MP 消費・使用フラグ設定込み、手番進行なし）。
 * 合法手は盤面から都度計算する設計のため、返された state に対して board.ts の
 * getLegalMoves / getLegalMovesForHand を呼べば自動的に再計算される。
 */
export function applyTactics(state: GameState, action: TacticsAction): ActionResult {
  const error = validateTactics(state, action);
  if (error) return { ok: false, error };

  const player = state.currentPlayer;
  const ps = state.players[player];
  const cost = TACTICS_COST[action.id];
  const mp = ps.mp - cost;
  const events: TurnEvent[] = [
    { type: 'tactics_activated', player, action, cost },
    { type: 'mp_changed', player, before: ps.mp, after: mp, reason: 'tactics_cost' },
  ];

  let { board, explodedThisTurn, rngState, nextCardId } = state;
  let hand = ps.hand;

  const convert = (pos: Position, after: Cell, reason: 'detonate' | 'fortify' | 'defuse') => {
    const before = getCell(board, pos);
    board = setCell(board, pos, after);
    events.push({ type: 'stone_converted', pos, before, after, reason });
  };

  switch (action.id) {
    case 'detonate': {
      const { target } = action;
      const opp = opponentOf(player);
      const affected = DIRECTIONS_8.map(([dr, dc]) => ({ row: target.row + dr, col: target.col + dc })).filter(
        (p) => inBounds(p.row, p.col) && getCell(board, p).owner === opp,
      );
      events.push({ type: 'bomb_exploded', pos: target, chainDepth: 0, affected });
      convert(target, { owner: player, stoneType: 'normal', hp: 1 }, 'detonate');
      const chain = resolveHits(board, player, affected, { alreadyExploded: [...explodedThisTurn, posKey(target)] });
      board = chain.board;
      explodedThisTurn = chain.exploded;
      events.push(...chain.events);
      break;
    }
    case 'fortify':
      convert(action.target, { owner: player, stoneType: 'lock', hp: LOCK_INITIAL_HP }, 'fortify');
      break;
    case 'defuse': {
      const cell = getCell(board, action.target);
      convert(action.target, { owner: cell.owner, stoneType: 'normal', hp: 1 }, 'defuse');
      break;
    }
    case 'redraw': {
      const drawn = drawHand(rngState, nextCardId, HAND_SIZE, RULESETS[state.ruleset].spawnWeights);
      hand = drawn.hand;
      rngState = drawn.rngState;
      nextCardId = drawn.nextCardId;
      hand.forEach((card, handIndex) => events.push({ type: 'card_drawn', player, card, handIndex }));
      break;
    }
  }

  const next: GameState = {
    ...state,
    board,
    explodedThisTurn,
    rngState,
    nextCardId,
    tacticsUsedThisTurn: true,
    players: { ...state.players, [player]: { ...ps, mp, hand, tacticsUsed: ps.tacticsUsed + 1 } },
  };
  return { ok: true, state: next, events };
}

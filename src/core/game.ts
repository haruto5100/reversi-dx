/**
 * ゲーム進行（生成・手番交代・パス・終了）。UI/AI から呼ぶ高レベル API。
 *
 *   const r1 = activateTactics(state, { id: 'row_shift', row: 3 }); // 任意・1 ターン 1 回
 *   const r2 = playStone(r1.state, handIndex, pos);           // 必須。手番交代/パス/終了まで進む
 */
import { FIRST_PLAYER, HAND_SIZE, INITIAL_MP, SCORE_PER_MAX_COMBO, SCORE_PER_STONE } from '../config/constants';
import { countStones, createInitialBoard, getLegalMovesForHand, judgeTurnStart, opponentOf } from './board';
import type { HandMoveOption } from './board';
import { applyPlacement } from './chain';
import { drawHand } from './deck';
import { seedRng } from './rng';
import { applyTactics } from './tactics';
import type {
  ActionResult,
  GameEndReason,
  GameMode,
  GameResult,
  GameState,
  Player,
  PlayerState,
  Position,
  TacticsAction,
  TurnEvent,
} from './types';

export interface CreateGameOptions {
  readonly mode: GameMode;
  /** 乱数シード。同じシードなら同じ手札・メテオ結果になる。 */
  readonly seed: number;
  readonly firstPlayer?: Player;
}

export function createGame(options: CreateGameOptions): GameState {
  let rng = seedRng(options.seed);
  let id = 1;
  const make = (): PlayerState => {
    const d = drawHand(rng, id, HAND_SIZE);
    rng = d.rngState;
    id = d.nextCardId;
    return { mp: INITIAL_MP, hand: d.hand, maxCombo: 0, placements: 0, tacticsUsed: 0 };
  };
  const black = make();
  const white = make();
  return {
    board: createInitialBoard(),
    currentPlayer: options.firstPlayer ?? FIRST_PLAYER,
    players: { black, white },
    mode: options.mode,
    turnNumber: 1,
    tacticsUsedThisTurn: false,
    explodedThisTurn: [],
    status: 'playing',
    result: null,
    rngState: rng,
    nextCardId: id,
  };
}

/** 現在の手番プレイヤーの、手札ごとの合法手。 */
export function getCurrentLegalMoves(state: GameState): HandMoveOption[] {
  if (state.status !== 'playing') return [];
  return getLegalMovesForHand(state.board, state.currentPlayer, state.players[state.currentPlayer].hand);
}

export function computeResult(state: GameState, reason: GameEndReason): GameResult {
  const stoneCounts = countStones(state.board);
  const winner: GameResult['winner'] =
    stoneCounts.black === stoneCounts.white ? 'draw' : stoneCounts.black > stoneCounts.white ? 'black' : 'white';
  return { winner, reason, stoneCounts };
}

/** スコアアタックの得点: 石数 × SCORE_PER_STONE + 最大コンボ × SCORE_PER_MAX_COMBO。 */
export function computeScore(state: GameState, player: Player): number {
  return countStones(state.board)[player] * SCORE_PER_STONE + state.players[player].maxCombo * SCORE_PER_MAX_COMBO;
}

function finish(state: GameState, reason: GameEndReason, events: TurnEvent[]): GameState {
  const result = computeResult(state, reason);
  events.push({ type: 'game_over', result });
  return { ...state, status: 'finished', result };
}

function switchTurn(state: GameState, events: TurnEvent[]): GameState {
  const to = opponentOf(state.currentPlayer);
  const turnNumber = state.turnNumber + 1;
  events.push({ type: 'turn_changed', from: state.currentPlayer, to, turnNumber });
  return { ...state, currentPlayer: to, turnNumber, tacticsUsedThisTurn: false, explodedThisTurn: [] };
}

/**
 * 現在の手番が打てるか確認し、打てなければ自動パス（両者打てなければ終了）。
 * パスは最大 1 回で十分（judgeTurnStart が相手に手があることを確認済みのため）。
 */
function settleTurnStart(state: GameState, events: TurnEvent[]): GameState {
  const hands = { black: state.players.black.hand, white: state.players.white.hand };
  const j = judgeTurnStart(state.board, state.currentPlayer, hands);
  switch (j.kind) {
    case 'play':
      return state;
    case 'game_over':
      return finish(state, j.reason, events);
    case 'pass':
      events.push({ type: 'turn_passed', player: state.currentPlayer });
      return switchTurn(state, events);
  }
}

function isTurnLimitReached(state: GameState): boolean {
  if (state.mode.kind !== 'score_attack') return false;
  return state.players[state.mode.humanPlayer].placements >= state.mode.turnLimit;
}

/** 石を置き、連鎖解決 → MP → 補充 → 手番交代（必要なら自動パス / 終了）まで進める。 */
export function playStone(state: GameState, handIndex: number, pos: Position): ActionResult {
  const placed = applyPlacement(state, handIndex, pos);
  if (!placed.ok) return placed;
  const events = [...placed.events];
  let next = placed.state;

  if (isTurnLimitReached(next)) {
    next = finish(next, 'turn_limit', events);
  } else {
    next = switchTurn(next, events);
    next = settleTurnStart(next, events);
  }
  return { ok: true, state: next, events };
}

/**
 * タクティクスを発動する。発動後に手番側の合法手が無くなった場合は自動パス（両者無ければ終了）。
 * 合法手の再計算は getCurrentLegalMoves(result.state) で行える。
 */
export function activateTactics(state: GameState, action: TacticsAction): ActionResult {
  const applied = applyTactics(state, action);
  if (!applied.ok) return applied;
  const events = [...applied.events];
  const next = settleTurnStart(applied.state, events);
  return { ok: true, state: next, events };
}

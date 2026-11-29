/**
 * Reversi DX のコア型定義。
 * すべて readonly とし、状態更新は常に新しいオブジェクトを返す前提で扱う。
 */

// ---------------------------------------------------------------------------
// 基本型
// ---------------------------------------------------------------------------

export type Player = 'black' | 'white';

export type StoneType = 'normal' | 'bomb' | 'lock' | 'cross';

export type TacticsId = 'detonate' | 'fortify' | 'defuse' | 'redraw';

export interface Position {
  readonly row: number;
  readonly col: number;
}

/**
 * 盤面の 1 マス。
 * - 空きマスは `owner: null`, `stoneType: 'normal'`, `hp: 0` で表す（EMPTY_CELL）。
 * - ロック石は `hp: 2` で配置され、`hp: 1` は「ヒビ状態」。
 */
export interface Cell {
  readonly owner: Player | null;
  readonly stoneType: StoneType;
  readonly hp: number;
}

/** board[row][col] */
export type Board = ReadonlyArray<ReadonlyArray<Cell>>;

export interface HandCard {
  /** ゲーム内で一意な ID（UI のキーやアニメーション追跡に使う）。 */
  readonly id: number;
  readonly stoneType: StoneType;
}

// ---------------------------------------------------------------------------
// モード / プレイヤー状態
// ---------------------------------------------------------------------------

export type CpuDifficulty = 'easy' | 'normal' | 'hard';

/** ルールセット（dx = 特殊石＋タクティクス / classic = 通常のリバーシ）。 */
export type Ruleset = 'dx' | 'classic';

export type GameMode =
  | { readonly kind: 'vs_cpu'; readonly difficulty: CpuDifficulty; readonly cpuPlayer: Player }
  /** RTA: 開始から終局までの時間を競う（計測は UI 層。条件は RTA_RULESET / RTA_CPU_DIFFICULTY で固定）。 */
  | { readonly kind: 'rta'; readonly cpuPlayer: Player }
  /** 二人対戦（同じ端末で交互に操作。CPU なし）。 */
  | { readonly kind: 'local' };

export interface PlayerState {
  readonly mp: number;
  readonly hand: ReadonlyArray<HandCard>;
  /** 1 回の石配置で発生した反転数の最大値（最大コンボ）。 */
  readonly maxCombo: number;
  /** 石を置いた回数。 */
  readonly placements: number;
  /** このゲームでタクティクスを使った回数。 */
  readonly tacticsUsed: number;
}

export type GameStatus = 'playing' | 'finished';

export type GameEndReason = 'no_moves' | 'board_full';

export interface GameResult {
  readonly winner: Player | 'draw';
  readonly reason: GameEndReason;
  readonly stoneCounts: Readonly<Record<Player, number>>;
}

export interface GameState {
  readonly board: Board;
  readonly currentPlayer: Player;
  readonly players: Readonly<Record<Player, PlayerState>>;
  readonly mode: GameMode;
  readonly ruleset: Ruleset;
  /** 手番が切り替わるたびに +1（パスを含む）。1 始まり。 */
  readonly turnNumber: number;
  /** このターン既にタクティクスを使ったか（1 ターン 1 回まで）。 */
  readonly tacticsUsedThisTurn: boolean;
  /** このターン既に爆発したマス（row * BOARD_SIZE + col）。ターン切替でリセット。 */
  readonly explodedThisTurn: ReadonlyArray<number>;
  readonly status: GameStatus;
  readonly result: GameResult | null;
  /** 決定論的乱数の内部状態（同じ state からは常に同じ結果になる＝Undo/シミュレーション可能）。 */
  readonly rngState: number;
  readonly nextCardId: number;
}

// ---------------------------------------------------------------------------
// アクション
// ---------------------------------------------------------------------------

export type TacticsAction =
  /** 自分のボム石を起爆し、周囲 8 マスの相手石に 1 ダメージ（連鎖あり）。ボムは通常石に戻る。 */
  | { readonly id: 'detonate'; readonly target: Position }
  /** 自分の石をロック石（HP 満タン）にする。 */
  | { readonly id: 'fortify'; readonly target: Position }
  /** 相手の特殊石（ボム/ロック/クロス）を通常石に戻す。 */
  | { readonly id: 'defuse'; readonly target: Position }
  /** 手札をすべて捨てて引き直す。 */
  | { readonly id: 'redraw' };

/** 盤面のマスを対象に取るタクティクス。 */
export type TargetedTacticsId = Extract<TacticsAction, { target: Position }>['id'];

export type ActionErrorCode =
  | 'game_finished'
  | 'invalid_card'
  | 'out_of_bounds'
  | 'illegal_move'
  | 'tactics_already_used'
  | 'tactics_limit_reached'
  | 'tactics_disabled'
  | 'insufficient_mp'
  | 'invalid_target';

export interface ActionError {
  readonly code: ActionErrorCode;
  readonly message: string;
}

export type ActionResult =
  | { readonly ok: true; readonly state: GameState; readonly events: ReadonlyArray<TurnEvent> }
  | { readonly ok: false; readonly error: ActionError };

// ---------------------------------------------------------------------------
// TurnEvent（UI がこの順に再生する）
// ---------------------------------------------------------------------------

/**
 * 1 アクションで発生した出来事を発生順に並べたもの。
 * `chainDepth` は連鎖の深さ（0 = 配置・挟み込み・タクティクス直撃、1 以降 = 爆発による誘爆）。
 */
export type TurnEvent =
  | {
      readonly type: 'stone_placed';
      readonly player: Player;
      readonly pos: Position;
      readonly card: HandCard;
      readonly handIndex: number;
      readonly cell: Cell;
    }
  | {
      readonly type: 'lock_cracked';
      readonly pos: Position;
      readonly owner: Player;
      readonly hpBefore: number;
      readonly hpAfter: number;
      readonly chainDepth: number;
    }
  | {
      readonly type: 'stone_flipped';
      readonly pos: Position;
      readonly from: Player;
      readonly to: Player;
      readonly stoneType: StoneType;
      readonly chainDepth: number;
      /** この解決内での通し反転番号（1 始まり）。SE の音階上昇などに使う。 */
      readonly combo: number;
    }
  | {
      readonly type: 'bomb_exploded';
      readonly pos: Position;
      readonly chainDepth: number;
      /** 爆発でキューに追加されたマス。 */
      readonly affected: ReadonlyArray<Position>;
    }
  | {
      readonly type: 'mp_changed';
      readonly player: Player;
      readonly before: number;
      readonly after: number;
      readonly reason: 'tactics_cost';
    }
  | {
      readonly type: 'card_drawn';
      readonly player: Player;
      readonly card: HandCard;
      readonly handIndex: number;
    }
  | {
      readonly type: 'tactics_activated';
      readonly player: Player;
      readonly action: TacticsAction;
      readonly cost: number;
    }
  | {
      /** タクティクスによる石の種類の変化（所有者は変わらない）。 */
      readonly type: 'stone_converted';
      readonly pos: Position;
      readonly before: Cell;
      readonly after: Cell;
      readonly reason: 'detonate' | 'fortify' | 'defuse';
    }
  | { readonly type: 'turn_passed'; readonly player: Player }
  | { readonly type: 'turn_changed'; readonly from: Player; readonly to: Player; readonly turnNumber: number }
  | { readonly type: 'game_over'; readonly result: GameResult };

export type TurnEventType = TurnEvent['type'];

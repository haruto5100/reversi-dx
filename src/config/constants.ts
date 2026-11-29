/**
 * ゲームバランス・ルールに関わる定数。
 * バランス調整は原則としてこのファイルだけを触れば済むように設計している。
 */
import type { CpuDifficulty, Player, Ruleset, StoneType, TacticsId } from '../core/types';

// ---------------------------------------------------------------------------
// 盤面
// ---------------------------------------------------------------------------

/** 盤面の一辺のマス数（8×8）。 */
export const BOARD_SIZE = 8;

/** 四隅（flip_one / meteor の対象外）。 */
export const CORNER_POSITIONS: ReadonlyArray<{ readonly row: number; readonly col: number }> = [
  { row: 0, col: 0 },
  { row: 0, col: BOARD_SIZE - 1 },
  { row: BOARD_SIZE - 1, col: 0 },
  { row: BOARD_SIZE - 1, col: BOARD_SIZE - 1 },
];

/** 先手プレイヤー。 */
export const FIRST_PLAYER: Player = 'black';

// ---------------------------------------------------------------------------
// MP
// ---------------------------------------------------------------------------

/**
 * MP の予算。各プレイヤーはゲーム開始時にこの値を持ち、ゲーム中に増えることはない。
 * タクティクスを使うたびに消費し、配分（何をいつ使うか）が戦略になる。
 */
export const MAX_MP = 10;

/** ゲーム開始時の MP（= 予算の全額）。 */
export const INITIAL_MP = MAX_MP;

// ---------------------------------------------------------------------------
// 石・手札
// ---------------------------------------------------------------------------

/** 手札の枚数（常にこの枚数を保持する）。 */
export const HAND_SIZE = 3;

/**
 * 手札補充時の石種出現重み（合計は 100 である必要はないが、%で管理しやすいよう 100 にしている）。
 */
export const STONE_SPAWN_WEIGHTS: Readonly<Record<StoneType, number>> = {
  normal: 55,
  bomb: 15,
  lock: 15,
  cross: 15,
};

/** ロック石の初期 HP。 */
export const LOCK_INITIAL_HP = 2;

/** 石種ごとの配置時 HP。 */
export const STONE_INITIAL_HP: Readonly<Record<StoneType, number>> = {
  normal: 1,
  bomb: 1,
  lock: LOCK_INITIAL_HP,
  cross: 1,
};

/** 反転（所有者変更）直後にリセットされる HP。 */
export const HP_AFTER_FLIP = 1;

/** 1 回のヒット（挟み込み・爆発）で与えるダメージ。 */
export const HIT_DAMAGE = 1;

// ---------------------------------------------------------------------------
// タクティクス
// ---------------------------------------------------------------------------

/**
 * タクティクスの消費 MP。MP は増えないため、合計 MAX_MP の中での配分になる。
 *   detonate: 自分のボム石を起爆（攻め）
 *   fortify : 自分の石をロック石化（守り）
 *   defuse  : 相手の特殊石を通常石に戻す（対策）
 *   redraw  : 手札を引き直す（調整）
 */
export const TACTICS_COST: Readonly<Record<TacticsId, number>> = {
  detonate: 5,
  fortify: 3,
  defuse: 3,
  redraw: 2,
};

/**
 * 1 ゲーム中に各プレイヤーがタクティクスを使える回数（null = 無制限。MP 予算だけで制限する）。
 * 1 ターン 1 回の制限は別途常に有効。
 */
export const TACTICS_USES_PER_GAME: number | null = null;

// ---------------------------------------------------------------------------
// ルールセット / モード
// ---------------------------------------------------------------------------

export interface RulesetConfig {
  /** 手札補充の石種出現重み。 */
  readonly spawnWeights: Readonly<Record<StoneType, number>>;
  /** タクティクスを使えるか。 */
  readonly tacticsEnabled: boolean;
  /** 開始時の MP。 */
  readonly initialMp: number;
}

/**
 * ルールセット。
 *   dx     : 特殊石 + MP タクティクス（本作の標準ルール）
 *   classic: 通常石のみ・タクティクスなしの標準的なリバーシ
 */
export const RULESETS: Readonly<Record<Ruleset, RulesetConfig>> = {
  dx: { spawnWeights: STONE_SPAWN_WEIGHTS, tacticsEnabled: true, initialMp: INITIAL_MP },
  classic: { spawnWeights: { normal: 1, bomb: 0, lock: 0, cross: 0 }, tacticsEnabled: false, initialMp: 0 },
};

/** RTA モードの固定条件（ルール・CPU 難易度）。記録の公平性のため選択不可にしている。 */
export const RTA_RULESET: Ruleset = 'dx';
export const RTA_CPU_DIFFICULTY: CpuDifficulty = 'easy';

/** RTA の記録を残す件数。 */
export const RTA_RECORD_LIMIT = 5;

// ---------------------------------------------------------------------------
// 安全装置
// ---------------------------------------------------------------------------

/**
 * 連鎖解決 1 回あたりのキュー処理上限。
 * 正常なルール下では到達し得ない値（初期ヒット 64 + 爆発 64×8）より大きく取り、
 * 想定外のバグで無限ループした場合に例外で検知するための保険。
 */
export const MAX_CHAIN_STEPS = BOARD_SIZE * BOARD_SIZE * 16;

// ---------------------------------------------------------------------------
// 演出（UI 層が参照する。core のロジックには影響しない）
// ---------------------------------------------------------------------------

/** 連鎖反転アニメーションの 1 マスあたり遅延（ms）。 */
export const CHAIN_FLIP_DELAY_MS = 60;

// ---------------------------------------------------------------------------
// CPU AI
// ---------------------------------------------------------------------------

/** Normal AI が各ターンにタクティクスを検討する確率。 */
export const AI_TACTICS_PROBABILITY = 0.3;

/**
 * Normal AI がタクティクスを使うのに必要な評価値の上昇量（消費 MP 1 あたり）。
 * MP は増えないので、効果が薄い場面では温存させる。
 */
export const AI_TACTICS_GAIN_PER_MP = 6;

/** Normal AI の評価関数の重み。 */
export const AI_WEIGHTS = {
  /** 自分の石 1 枚の価値（反転数の評価）。 */
  stone: 10,
  /** 角を取る価値。 */
  corner: 120,
  /** 空き角に隣接する X / C マスに置く減点。 */
  cornerAdjacent: 40,
  /** 次の相手手番で最大何枚返されうるか（ボム誘爆リスク）1 枚あたりの減点。 */
  threat: 7,
  /** 相手に角を取られうる場合の減点。 */
  cornerThreat: 80,
  /** 同点の手をばらけさせる乱数幅。 */
  noise: 3,
} as const;

/** CPU の思考待ち時間（ms、UI 層が参照）。 */
export const CPU_THINK_DELAY_MS = 550;

/**
 * Hard AI の設定。
 * 自分の手 → 相手の応手 → 自分の次の手…と先読み（アルファベータ探索）し、
 * 位置の価値・着手可能数・石数を組み合わせた評価関数で最善手を選ぶ。
 */
export const AI_HARD = {
  /** 通常の探索の深さ（手数。自分 → 相手 → 自分 = 3）。 */
  depth: 3,
  /** 終盤（空きマスがこの数以下）はさらに深く読む。 */
  endgameEmpties: 10,
  endgameDepth: 5,
  /** 1 局面あたりの候補が多すぎるときは深さを 1 減らす（応答速度のため）。 */
  maxRootBranching: 24,
  /** タクティクス検討時の探索の深さ。 */
  tacticsDepth: 2,
  /** タクティクスを使うのに必要な評価値の上昇量（消費 MP 1 あたり）。 */
  tacticsGainPerMp: 5,
  /** 評価関数の重み。 */
  weights: {
    /** 着手可能数の差 1 あたり。 */
    mobility: 6,
    /** 石数の差 1 あたり（序盤・中盤）。 */
    discEarly: 1,
    /** 石数の差 1 あたり（終盤＝空きマスが endgameEmpties 以下）。 */
    discLate: 12,
    /** HP 満タンのロック石 1 つあたりのボーナス。 */
    lock: 4,
    /** 終局時の勝ち負け。 */
    win: 10000,
    /** 同点の手をばらけさせる乱数幅。 */
    noise: 1.5,
  },
  /** マスの位置の価値（角が高く、空き角に隣接する X/C マスが低い。角が埋まると X/C の減点は消える）。 */
  positional: [
    [120, -25, 20, 8, 8, 20, -25, 120],
    [-25, -45, -4, -2, -2, -4, -45, -25],
    [20, -4, 6, 3, 3, 6, -4, 20],
    [8, -2, 3, 1, 1, 3, -2, 8],
    [8, -2, 3, 1, 1, 3, -2, 8],
    [20, -4, 6, 3, 3, 6, -4, 20],
    [-25, -45, -4, -2, -2, -4, -45, -25],
    [120, -25, 20, 8, 8, 20, -25, 120],
  ] as ReadonlyArray<ReadonlyArray<number>>,
} as const;

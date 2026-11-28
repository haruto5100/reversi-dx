import { createGame } from '../src/core/game';
import type { Board, Cell, GameState, HandCard, Player, StoneType } from '../src/core/types';

/**
 * 盤面をテキストから作る。各行は空白区切りの 8 トークン。
 *   .    空き
 *   B/W  通常石（黒/白）
 *   Bb   ボム   Bl ロック(hp2)   Bl1 ロック(hp1=ヒビ)   Bc クロス
 */
export function parseBoard(rows: string[]): Board {
  if (rows.length !== 8) throw new Error('need 8 rows');
  return rows.map((line) => {
    const tokens = line.trim().split(/\s+/);
    if (tokens.length !== 8) throw new Error(`need 8 tokens: "${line}"`);
    return tokens.map(parseCell);
  });
}

function parseCell(t: string): Cell {
  if (t === '.') return { owner: null, stoneType: 'normal', hp: 0 };
  const owner: Player = t[0] === 'B' ? 'black' : t[0] === 'W' ? 'white' : (() => { throw new Error(`bad token ${t}`); })();
  const kind = t[1];
  const type: StoneType = kind === 'b' ? 'bomb' : kind === 'l' ? 'lock' : kind === 'c' ? 'cross' : 'normal';
  const hp = type === 'lock' ? Number(t.slice(2) || 2) : 1;
  return { owner, stoneType: type, hp };
}

export function hand(...types: StoneType[]): HandCard[] {
  return types.map((stoneType, i) => ({ id: 1000 + i, stoneType }));
}

/** 任意の盤面・手札・MP でゲーム状態を作る。 */
export function makeState(opts: {
  board: Board;
  current?: Player;
  blackHand?: StoneType[];
  whiteHand?: StoneType[];
  blackMp?: number;
  whiteMp?: number;
  seed?: number;
  mode?: GameState['mode'];
}): GameState {
  const base = createGame({
    mode: opts.mode ?? { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' },
    seed: opts.seed ?? 42,
  });
  return {
    ...base,
    board: opts.board,
    currentPlayer: opts.current ?? 'black',
    players: {
      black: { ...base.players.black, hand: hand(...(opts.blackHand ?? ['normal', 'normal', 'normal'])), mp: opts.blackMp ?? 0 },
      white: { ...base.players.white, hand: hand(...(opts.whiteHand ?? ['normal', 'normal', 'normal'])), mp: opts.whiteMp ?? 0 },
    },
  };
}

/** オブジェクトを再帰的に freeze（イミュータブル性の検証用）。 */
export function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
  }
  return obj;
}

export const P = (row: number, col: number) => ({ row, col });

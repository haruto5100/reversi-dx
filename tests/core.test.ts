import { describe, expect, it } from 'vitest';
import { HAND_SIZE, MAX_MP, TACTICS_COST, TACTICS_USES_PER_GAME } from '../src/config/constants';
import {
  countStones,
  createInitialBoard,
  getCell,
  getLegalMoves,
  isLegalMove,
  judgeTurnStart,
  posKey,
} from '../src/core/board';
import { resolveHits } from '../src/core/chain';
import { TACTICS_IDS, canUseTactics, getTacticsTargets, remainingTacticsUses } from '../src/core/tactics';
import { activateTactics, createGame, getCurrentLegalMoves, playStone } from '../src/core/game';
import type { ActionResult, GameState, TurnEvent } from '../src/core/types';
import { P, deepFreeze, hand, makeState, parseBoard } from './helpers';

const E = '. . . . . . . .';

function ok(r: ActionResult): { state: GameState; events: ReadonlyArray<TurnEvent> } {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r;
}
const ofType = <T extends TurnEvent['type']>(events: ReadonlyArray<TurnEvent>, type: T) =>
  events.filter((e): e is Extract<TurnEvent, { type: T }> => e.type === type);

// ---------------------------------------------------------------------------
describe('初期盤面と標準ルール', () => {
  it('中央 4 マスが交差配置され、黒の合法手は 4 つ', () => {
    const b = createInitialBoard();
    expect(getCell(b, P(3, 3)).owner).toBe('white');
    expect(getCell(b, P(3, 4)).owner).toBe('black');
    expect(getCell(b, P(4, 3)).owner).toBe('black');
    expect(getCell(b, P(4, 4)).owner).toBe('white');
    expect(countStones(b)).toEqual({ black: 2, white: 2 });
    const moves = getLegalMoves(b, 'black', 'normal').map(posKey).sort((a, b) => a - b);
    expect(moves).toEqual([P(2, 3), P(3, 2), P(4, 5), P(5, 4)].map(posKey).sort((a, b) => a - b));
  });

  it('複数方向の挟み込みをすべて反転し、閉じていない方向は反転しない', () => {
    const board = parseBoard([
      E,
      '. . . B . . . .',
      '. . . W . . . .',
      'B W W . . . . .',
      '. . . . W . . .',
      E, E, E,
    ]);
    const s = makeState({ board });
    const { state, events } = ok(playStone(s, 0, P(3, 3)));
    expect(ofType(events, 'stone_flipped').map((e) => posKey(e.pos)).sort()).toEqual(
      [P(2, 3), P(3, 1), P(3, 2)].map(posKey).sort(),
    );
    expect(getCell(state.board, P(4, 4)).owner).toBe('white'); // 斜めは閉じていない
    expect(state.players.black.mp).toBe(0); // MP は反転では増えない
    expect(state.currentPlayer).toBe('white');
  });

  it('石があるマス・何も挟めないマスには置けない', () => {
    const s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' }, seed: 1 });
    const r1 = playStone(s, 0, P(3, 3));
    const r2 = playStone(s, 0, P(0, 0));
    const r3 = playStone(s, 0, P(9, 0));
    const r4 = playStone(s, 5, P(2, 3));
    expect(r1.ok || r1.error.code).toBe('illegal_move');
    expect(r2.ok || r2.error.code).toBe('illegal_move');
    expect(r3.ok || r3.error.code).toBe('out_of_bounds');
    expect(r4.ok || r4.error.code).toBe('invalid_card');
  });
});

// ---------------------------------------------------------------------------
describe('ロック石（2 段階反転）', () => {
  const board = parseBoard([E, E, E, 'B Wl . . . . . .', E, E, E, E]);

  it('1 回目はヒビ（owner 不変・hp 2→1）、合法手扱いだが MP は増えない', () => {
    const s = makeState({ board });
    expect(isLegalMove(board, P(3, 2), 'black', 'normal')).toBe(true);
    const { state, events } = ok(playStone(s, 0, P(3, 2)));
    const cell = getCell(state.board, P(3, 1));
    expect(cell).toEqual({ owner: 'white', stoneType: 'lock', hp: 1 });
    expect(ofType(events, 'lock_cracked')).toEqual([
      { type: 'lock_cracked', pos: P(3, 1), owner: 'white', hpBefore: 2, hpAfter: 1, chainDepth: 0 },
    ]);
    expect(ofType(events, 'stone_flipped')).toHaveLength(0);
    expect(ofType(events, 'mp_changed')).toHaveLength(0);
    expect(state.players.black.mp).toBe(0);
    // ヒビ状態は手番が変わっても維持される
    expect(state.currentPlayer).toBe('white');
  });

  it('2 回目のヒットで owner が反転し hp は 1 にリセット', () => {
    const cracked = resolveHits(board, 'black', [P(3, 1)]).board;
    const r = resolveHits(cracked, 'black', [P(3, 1)]);
    expect(getCell(r.board, P(3, 1))).toEqual({ owner: 'black', stoneType: 'lock', hp: 1 });
    expect(r.flippedCount).toBe(1);
  });

  it('クロス隣接と挟み込みで同じロック石が重なっても 1 ヒットのみ', () => {
    const s = makeState({ board, blackHand: ['cross', 'normal', 'normal'] });
    const { state, events } = ok(playStone(s, 0, P(3, 2)));
    expect(ofType(events, 'lock_cracked')).toHaveLength(1);
    expect(getCell(state.board, P(3, 1)).owner).toBe('white');
  });

  it('配置したロック石は hp 2 で置かれる', () => {
    const b2 = parseBoard([E, E, E, 'B W . . . . . .', E, E, E, E]);
    const { state } = ok(playStone(makeState({ board: b2, blackHand: ['lock', 'normal', 'normal'] }), 0, P(3, 2)));
    expect(getCell(state.board, P(3, 2))).toEqual({ owner: 'black', stoneType: 'lock', hp: 2 });
  });
});

// ---------------------------------------------------------------------------
describe('クロス石', () => {
  const board = parseBoard([E, '. . . . . . B .', '. . . W . . . .', '. . . W . . . .', E, E, E, E]);

  it('挟めなくても上下左右に相手石があれば合法、斜めは対象外', () => {
    expect(isLegalMove(board, P(3, 4), 'black', 'normal')).toBe(false);
    expect(isLegalMove(board, P(3, 4), 'black', 'cross')).toBe(true);
    const s = makeState({ board, blackHand: ['cross', 'normal', 'normal'] });
    const { state } = ok(playStone(s, 0, P(3, 4)));
    expect(getCell(state.board, P(3, 3)).owner).toBe('black');
    expect(getCell(state.board, P(2, 3)).owner).toBe('white'); // 斜め隣
  });

  it('手札にクロスがあるときだけ合法なマスはパス判定にも反映される', () => {
    const lonely = parseBoard([E, E, E, '. . . W . . . .', E, E, '. . . . . . . B', E]);
    const hands = { black: hand('normal', 'normal', 'normal'), white: hand('normal', 'normal', 'normal') };
    expect(judgeTurnStart(lonely, 'black', hands).kind).toBe('game_over');
    expect(judgeTurnStart(lonely, 'black', { ...hands, black: hand('normal', 'cross', 'bomb') }).kind).toBe('play');
  });
});

// ---------------------------------------------------------------------------
describe('ボム石の連鎖とループ防止', () => {
  it('反転したボムが周囲 8 マスの相手石を誘爆させ、誘爆先のボムも連鎖する', () => {
    const board = parseBoard([
      E,
      E,
      'W . . . . . . .',
      'B Wb . . . . . .',
      '. Wb . . . . . .',
      'W W . . . . . .',
      E,
      E,
    ]);
    const { state, events } = ok(playStone(makeState({ board }), 0, P(3, 2)));
    const explosions = ofType(events, 'bomb_exploded');
    expect(explosions.map((e) => posKey(e.pos))).toEqual([posKey(P(3, 1)), posKey(P(4, 1))]);
    expect(explosions[1]!.chainDepth).toBe(1);
    for (const p of [P(2, 0), P(3, 1), P(4, 1), P(5, 0), P(5, 1)]) expect(getCell(state.board, p).owner).toBe('black');
    expect(state.players.black.maxCombo).toBe(5);
    // 反転の combo 番号は 1 から連番
    expect(ofType(events, 'stone_flipped').map((e) => e.combo)).toEqual([1, 2, 3, 4, 5]);
  });

  it('盤面全体がボムでも各マス 1 回しか爆発せず停止する', () => {
    const all = 'Wb Wb Wb Wb Wb Wb Wb Wb';
    const board = parseBoard(['B Wb . Wb Wb Wb Wb Wb', all, all, all, all, all, all, all]);
    const { state, events } = ok(playStone(makeState({ board }), 0, P(0, 2)));
    const explosions = ofType(events, 'bomb_exploded');
    expect(explosions).toHaveLength(62);
    expect(new Set(explosions.map((e) => posKey(e.pos))).size).toBe(62);
    expect(ofType(events, 'stone_flipped')).toHaveLength(62);
    expect(countStones(state.board)).toEqual({ black: 64, white: 0 });
    expect(state.status).toBe('finished');
    expect(state.result?.reason).toBe('board_full');
  });

  it('このターン既に爆発済みのマスは再爆発しない（ターン単位のガード）', () => {
    const board = parseBoard([E, E, E, 'B Wb . . . . . .', '. W . . . . . .', E, E, E]);
    const guarded = resolveHits(board, 'black', [P(3, 1)], { alreadyExploded: [posKey(P(3, 1))] });
    expect(guarded.events.some((e) => e.type === 'bomb_exploded')).toBe(false);
    expect(getCell(guarded.board, P(4, 1)).owner).toBe('white');
    const normal = resolveHits(board, 'black', [P(3, 1)]);
    expect(getCell(normal.board, P(4, 1)).owner).toBe('black');
    expect(normal.exploded).toEqual([posKey(P(3, 1))]);
  });

  it('2 つの爆発に巻き込まれたロック石は同一ターンで 2 ヒット＝反転する', () => {
    const board = parseBoard([E, E, E, 'B Wb Wl . . . . .', '. . Wb . . . . .', '. . . B . . . .', E, E]);
    // (3,1) を直接ヒット → (3,1) 爆発で Wl に 1 ヒット＆ (4,2) 誘爆 → (4,2) 爆発で Wl に 2 ヒット目
    const r = resolveHits(board, 'black', [P(3, 1)]);
    expect(getCell(r.board, P(3, 2))).toEqual({ owner: 'black', stoneType: 'lock', hp: 1 });
    expect(ofType(r.events, 'lock_cracked')).toHaveLength(1);
  });

  it('ボム自身を置いても爆発しない', () => {
    const board = parseBoard([E, E, E, 'B W . W . . . .', E, E, E, E]);
    const { events } = ok(playStone(makeState({ board, blackHand: ['bomb', 'normal', 'normal'] }), 0, P(3, 2)));
    expect(ofType(events, 'bomb_exploded')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
describe('MP と手札補充', () => {
  const board = parseBoard([E, E, E, 'B W W W . . . .', E, E, E, E]);

  it('MP は開始時に上限まであり、石を置いて反転させても増えない', () => {
    const fresh = createGame({ mode: { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' }, seed: 1 });
    expect(fresh.players.black.mp).toBe(MAX_MP);
    expect(fresh.players.white.mp).toBe(MAX_MP);
    const { state, events } = ok(playStone(makeState({ board, blackMp: 4 }), 0, P(3, 4)));
    expect(ofType(events, 'stone_flipped')).toHaveLength(3);
    expect(state.players.black.mp).toBe(4);
    expect(ofType(events, 'mp_changed')).toHaveLength(0);
  });

  it('使ったスロットに新しいカードが補充され、常に 3 枚', () => {
    const s = makeState({ board, blackHand: ['normal', 'bomb', 'lock'] });
    const { state, events } = ok(playStone(s, 1, P(3, 4)));
    const h = state.players.black.hand;
    expect(h).toHaveLength(HAND_SIZE);
    expect(h[0]).toEqual(s.players.black.hand[0]);
    expect(h[2]).toEqual(s.players.black.hand[2]);
    expect(h[1]!.id).toBe(s.nextCardId);
    expect(state.nextCardId).toBe(s.nextCardId + 1);
    expect(ofType(events, 'card_drawn')[0]?.handIndex).toBe(1);
    expect(getCell(state.board, P(3, 4)).stoneType).toBe('bomb');
  });

  it('イベント順: 配置 → 反転 → 補充 → 手番交代', () => {
    const b2 = parseBoard([E, E, E, 'B W W W . . . .', E, '. W B . . . . .', E, E]);
    const { events } = ok(playStone(makeState({ board: b2 }), 0, P(3, 4)));
    expect(events.map((e) => e.type)).toEqual([
      'stone_placed', 'stone_flipped', 'stone_flipped', 'stone_flipped', 'card_drawn', 'turn_changed',
    ]);
  });
});

// ---------------------------------------------------------------------------
describe('タクティクス', () => {
  const withMp = (st: GameState, mp: number): GameState => ({ ...st, players: { ...st.players, black: { ...st.players.black, mp } } });

  it('detonate: 自分のボムを起爆して周囲の相手石に 1 ダメージ（ロックはヒビ、ボムは誘爆）、起爆したボムは通常石に戻る', () => {
    const board = parseBoard([
      E,
      '. W Wl W . . . .',
      '. W Bb Wb . . . .',
      '. W W W W . . .',
      E, E, E,
      '. . . . . . . B',
    ]);
    const s = makeState({ board, blackMp: 10 });
    const { state, events } = ok(activateTactics(s, { id: 'detonate', target: P(2, 2) }));
    expect(getCell(state.board, P(2, 2))).toEqual({ owner: 'black', stoneType: 'normal', hp: 1 });
    // ロック石は (2,2) の起爆と (2,3) の誘爆で 2 ヒット → 反転（HP は 1 にリセット）
    expect(getCell(state.board, P(1, 2))).toEqual({ owner: 'black', stoneType: 'lock', hp: 1 });
    expect(ofType(events, 'lock_cracked')).toHaveLength(1);
    for (const p of [P(1, 1), P(1, 3), P(2, 1), P(3, 1), P(3, 2), P(3, 3), P(2, 3)]) expect(getCell(state.board, p).owner).toBe('black');
    expect(getCell(state.board, P(3, 4)).owner).toBe('black'); // (2,3) のボムが誘爆
    expect(ofType(events, 'bomb_exploded').map((e) => posKey(e.pos))).toEqual([posKey(P(2, 2)), posKey(P(2, 3))]);
    expect(state.players.black.mp).toBe(10 - TACTICS_COST.detonate);
    expect(state.explodedThisTurn).toContain(posKey(P(2, 2)));
    expect(events.slice(0, 4).map((e) => e.type)).toEqual(['tactics_activated', 'mp_changed', 'bomb_exploded', 'stone_converted']);
    // 相手のボム・自分の通常石は対象外
    expect(activateTactics(s, { id: 'detonate', target: P(2, 3) })).toMatchObject({ ok: false, error: { code: 'invalid_target' } });
    expect(activateTactics(s, { id: 'detonate', target: P(7, 7) })).toMatchObject({ ok: false, error: { code: 'invalid_target' } });
  });

  it('fortify: 自分の石をロック石(HP2)にする。ヒビの修復にも使え、HP 満タンのロック石・相手の石は対象外', () => {
    const board = parseBoard([E, E, E, '. W B Bl1 Bl . . .', E, E, E, E]);
    const s = makeState({ board, blackMp: 10 });
    const f = ok(activateTactics(s, { id: 'fortify', target: P(3, 2) }));
    expect(getCell(f.state.board, P(3, 2))).toEqual({ owner: 'black', stoneType: 'lock', hp: 2 });
    expect(ofType(f.events, 'stone_converted')[0]).toMatchObject({ reason: 'fortify', before: { stoneType: 'normal' } });
    const repaired = ok(activateTactics(s, { id: 'fortify', target: P(3, 3) }));
    expect(getCell(repaired.state.board, P(3, 3)).hp).toBe(2);
    expect(activateTactics(s, { id: 'fortify', target: P(3, 4) })).toMatchObject({ ok: false, error: { code: 'invalid_target' } });
    expect(activateTactics(s, { id: 'fortify', target: P(3, 1) })).toMatchObject({ ok: false, error: { code: 'invalid_target' } });
  });

  it('fortify した石は相手の挟み込みを 1 回耐える', () => {
    const board = parseBoard([E, E, E, '. W B . . . . .', E, E, E, E]);
    const f = ok(activateTactics(makeState({ board, blackMp: 10 }), { id: 'fortify', target: P(3, 2) })).state;
    const whiteTurn: GameState = { ...f, currentPlayer: 'white', tacticsUsedThisTurn: false };
    const r = ok(playStone(whiteTurn, 0, P(3, 3)));
    expect(getCell(r.state.board, P(3, 2))).toEqual({ owner: 'black', stoneType: 'lock', hp: 1 });
  });

  it('defuse: 相手の特殊石を通常石に戻す（ボムは誘爆しなくなる）', () => {
    const board = parseBoard([E, E, E, 'B Wb W . . . . .', '. W . . . . . .', E, E, E]);
    const s = makeState({ board, blackMp: 10 });
    const d = ok(activateTactics(s, { id: 'defuse', target: P(3, 1) }));
    expect(getCell(d.state.board, P(3, 1))).toEqual({ owner: 'white', stoneType: 'normal', hp: 1 });
    const after = ok(playStone(d.state, 0, P(3, 3)));
    expect(ofType(after.events, 'bomb_exploded')).toHaveLength(0);
    expect(getCell(after.state.board, P(4, 1)).owner).toBe('white'); // 誘爆していない
    // 通常石・自分の石は対象外
    expect(activateTactics(s, { id: 'defuse', target: P(3, 2) })).toMatchObject({ ok: false, error: { code: 'invalid_target' } });
    expect(activateTactics(s, { id: 'defuse', target: P(3, 0) })).toMatchObject({ ok: false, error: { code: 'invalid_target' } });
  });

  it('redraw: 手札 3 枚を新しいカードに引き直し、同じ state なら同じ結果（決定論的）', () => {
    const s = makeState({ board: createInitialBoard(), blackMp: 10 });
    const a = ok(activateTactics(s, { id: 'redraw' }));
    const b = ok(activateTactics(s, { id: 'redraw' }));
    const hand = a.state.players.black.hand;
    expect(hand).toHaveLength(HAND_SIZE);
    expect(hand.map((c) => c.id)).toEqual([s.nextCardId, s.nextCardId + 1, s.nextCardId + 2]);
    expect(ofType(a.events, 'card_drawn').map((e) => e.handIndex)).toEqual([0, 1, 2]);
    expect(a.state).toEqual(b.state);
    expect(a.state.players.black.mp).toBe(10 - TACTICS_COST.redraw);
  });

  it('MP 不足・1 ターン 2 回目は拒否、予算を使い切ると以降は使えない', () => {
    const board = parseBoard([E, E, E, '. W B B . . . .', E, E, E, E]);
    const s = makeState({ board, blackMp: TACTICS_COST.fortify - 1 });
    expect(activateTactics(s, { id: 'fortify', target: P(3, 2) })).toMatchObject({ ok: false, error: { code: 'insufficient_mp' } });
    expect(canUseTactics(s, 'fortify')).toBe(false);

    const rich = withMp(s, TACTICS_COST.fortify + TACTICS_COST.redraw);
    const once = ok(activateTactics(rich, { id: 'fortify', target: P(3, 2) })).state;
    expect(activateTactics(once, { id: 'redraw' })).toMatchObject({ ok: false, error: { code: 'tactics_already_used' } });
    const twice = ok(activateTactics({ ...once, tacticsUsedThisTurn: false }, { id: 'redraw' })).state;
    expect(twice.players.black.mp).toBe(0);
    expect(TACTICS_IDS.some((id) => canUseTactics({ ...twice, tacticsUsedThisTurn: false }, id))).toBe(false);
  });

  it.runIf(TACTICS_USES_PER_GAME !== null)('1 ゲームの使用回数上限に達すると以降のターンでも使えない（相手側の回数は別）', () => {
    const limit = TACTICS_USES_PER_GAME!;
    let s = makeState({ board: createInitialBoard(), blackMp: 100, whiteMp: 100 });
    for (let i = 0; i < limit; i++) s = { ...ok(activateTactics(s, { id: 'redraw' })).state, tacticsUsedThisTurn: false };
    expect(remainingTacticsUses(s, 'black')).toBe(0);
    expect(activateTactics(s, { id: 'redraw' })).toMatchObject({ ok: false, error: { code: 'tactics_limit_reached' } });
    expect(canUseTactics({ ...s, currentPlayer: 'white' }, 'redraw')).toBe(true);
  });

  it('タクティクス後に合法手が無ければ自動パス（両者なければ終了）', () => {
    // 黒は白を挟めず置けない状態。タクティクスは石配置の前なので発動はでき、その後に自動パスされる
    const board = parseBoard([E, E, E, 'W B . . . . . .', E, E, E, E]);
    const t = ok(activateTactics(makeState({ board, blackMp: 10 }), { id: 'fortify', target: P(3, 1) }));
    expect(ofType(t.events, 'turn_passed')).toEqual([{ type: 'turn_passed', player: 'black' }]);
    expect(t.state.currentPlayer).toBe('white');
    expect(getCurrentLegalMoves(t.state)[0]!.moves.map(posKey)).toEqual([posKey(P(3, 2))]);
  });
});

describe('パス・終了・モード', () => {
  it('相手に合法手がなければ自動パスして手番が戻る', () => {
    const board = parseBoard(['B W . . . . . .', E, E, E, E, 'B W . . . . . .', E, E]);
    const { state, events } = ok(playStone(makeState({ board }), 0, P(0, 2)));
    expect(ofType(events, 'turn_passed')).toEqual([{ type: 'turn_passed', player: 'white' }]);
    expect(state.currentPlayer).toBe('black');
    expect(state.status).toBe('playing');
  });

  it('通常ルール: 手札は常に通常石、MP 0、タクティクスは使えない', () => {
    const s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' }, ruleset: 'classic', seed: 7 });
    expect(s.ruleset).toBe('classic');
    expect(s.players.black.mp).toBe(0);
    expect(s.players.black.hand.every((c) => c.stoneType === 'normal')).toBe(true);
    expect(TACTICS_IDS.some((id) => canUseTactics({ ...s, players: { ...s.players, black: { ...s.players.black, mp: 99 } } }, id))).toBe(false);
    expect(activateTactics({ ...s, players: { ...s.players, black: { ...s.players.black, mp: 99 } } }, { id: 'redraw' }))
      .toMatchObject({ ok: false, error: { code: 'tactics_disabled' } });
    // 何手進めても補充されるのは通常石のみ
    let st = s;
    for (let i = 0; i < 20 && st.status === 'playing'; i++) {
      const opt = getCurrentLegalMoves(st).find((o) => o.moves.length > 0)!;
      st = ok(playStone(st, opt.handIndex, opt.moves[0]!)).state;
      for (const p of ['black', 'white'] as const) expect(st.players[p].hand.every((c) => c.stoneType === 'normal')).toBe(true);
    }
    for (const row of st.board) for (const c of row) expect(c.stoneType).toBe('normal');
  });

  it('DX ルールが既定で、開始時の MP は上限', () => {
    const s = createGame({ mode: { kind: 'rta', cpuPlayer: 'black' }, seed: 7 });
    expect(s.ruleset).toBe('dx');
    expect(s.players.white.mp).toBe(MAX_MP);
  });
});

// ---------------------------------------------------------------------------
describe('イミュータブル性・決定論・ランダム対局ファズ', () => {
  it('入力 state を一切変更しない（deep freeze しても動作する）', () => {
    const s = deepFreeze(makeState({ board: createInitialBoard(), blackMp: 10 }));
    const snapshot = JSON.stringify(s);
    ok(activateTactics(s, { id: 'redraw' }));
    ok(activateTactics(s, { id: 'fortify', target: P(3, 4) }));
    ok(playStone(s, 0, P(2, 3)));
    expect(JSON.stringify(s)).toBe(snapshot);
  });

  /** シード付きランダム対局を最後まで進め、不変条件をチェックする。 */
  function randomPlayout(seed: number): GameState {
    let state = createGame({ mode: { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' }, seed });
    let r = seed >>> 0;
    const rand = (n: number) => {
      r = (Math.imul(r ^ (r >>> 13), 0x5bd1e995) + 0x9e3779b9) >>> 0;
      return r % n;
    };
    for (let step = 0; step < 500 && state.status === 'playing'; step++) {
      if (!state.tacticsUsedThisTurn && rand(4) === 0) {
        const ids = TACTICS_IDS.filter((id) => canUseTactics(state, id));
        const id = ids[rand(ids.length + 1)];
        if (id === 'redraw') state = ok(activateTactics(state, { id })).state;
        else if (id) {
          const targets = getTacticsTargets(state, id);
          state = ok(activateTactics(state, { id, target: targets[rand(targets.length)]! })).state;
        }
        if (state.status !== 'playing') break;
      }
      const options = getCurrentLegalMoves(state).filter((o) => o.moves.length > 0);
      expect(options.length).toBeGreaterThan(0); // playing 中は必ず合法手がある（自動パス済み）
      const opt = options[rand(options.length)]!;
      state = ok(playStone(state, opt.handIndex, opt.moves[rand(opt.moves.length)]!)).state;

      for (const p of ['black', 'white'] as const) {
        expect(state.players[p].hand).toHaveLength(HAND_SIZE);
        expect(state.players[p].mp).toBeGreaterThanOrEqual(0);
        expect(state.players[p].mp).toBeLessThanOrEqual(MAX_MP);
      }
      for (const row of state.board) for (const c of row) {
        if (c.owner === null) expect(c.hp).toBe(0);
        else expect(c.hp).toBeGreaterThanOrEqual(1);
        if (c.owner !== null && c.stoneType !== 'lock') expect(c.hp).toBe(1);
      }
    }
    return state;
  }

  it('100 局のランダム対局がすべて終了し、不変条件を満たす', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const end = randomPlayout(seed);
      expect(end.status).toBe('finished');
      expect(end.result).not.toBeNull();
    }
  }, 30_000); // 重いファズなので並列実行時のタイムアウトに余裕を持たせる

  it('同じシードなら同じ対局結果になる', () => {
    expect(randomPlayout(2024)).toEqual(randomPlayout(2024));
  });
});

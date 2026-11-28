import { describe, expect, it } from 'vitest';
import { chooseTactics, choosePlacement, isCpuPlayer, listTacticsOptions } from '../src/ai/ai';
import { getCell, isLegalMove, posKey } from '../src/core/board';
import { activateTactics, createGame, playStone } from '../src/core/game';
import { GameStorage, LocalStorageAdapter, MemoryStorageAdapter } from '../src/storage/storage';
import { P, makeState, parseBoard } from './helpers';

const E = '. . . . . . . .';
const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
};

describe('AI', () => {
  it('Easy は常に合法手を返し、タクティクスを使わない', () => {
    const s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' }, seed: 3 });
    const c = choosePlacement(s, 'easy', seeded(1))!;
    const card = s.players.black.hand[c.handIndex]!;
    expect(isLegalMove(s.board, c.pos, 'black', card.stoneType)).toBe(true);
    expect(chooseTactics({ ...s, players: { ...s.players, black: { ...s.players.black, mp: 10 } } }, 'easy', () => 0)).toBeNull();
  });

  it('Normal は角が取れるなら角を取る', () => {
    const board = parseBoard(['. W B . . . . .', E, E, E, E, E, E, E]);
    const c = choosePlacement(makeState({ board }), 'normal', seeded(2))!;
    expect(posKey(c.pos)).toBe(posKey(P(0, 0)));
  });

  it('Normal はボム誘爆で大量に返されるリスクのある手を避ける', () => {
    // 候補は (4,2) と (6,4)。どちらも 1 枚返しだが、(6,4) を選ぶと白が (4,2) に置いて
    // 列を挟み → (2,2) のボムが誘爆して黒の塊がまとめて返される。(4,2) なら列が埋まり安全。
    const board = parseBoard([
      '. . W . . . . .',
      '. B B B . . . .',
      '. B Bb B . . . .',
      '. B B B . . . .',
      E,
      '. . W . . . . .',
      '. . B . . W B .',
      '. . B . . . . .',
    ]);
    const s = makeState({ board });
    for (let seed = 1; seed <= 10; seed++) {
      const c = choosePlacement(s, 'normal', seeded(seed))!;
      expect(posKey(c.pos)).toBe(posKey(P(4, 2)));
    }
  });

  it('Normal は効果の大きいタクティクス（囲まれた自分のボムの起爆）を選び、確率判定に外れれば使わない', () => {
    const board = parseBoard([
      E,
      E,
      '. . W W W . . .',
      '. . W Bb W . . .',
      '. . W W W . . .',
      E,
      '. . . . . . W B',
      E,
    ]);
    const s = makeState({ board, blackMp: 10 });
    const t = chooseTactics(s, 'normal', () => 0);
    expect(t).toEqual({ id: 'detonate', target: P(3, 3) });
    expect(activateTactics(s, t!).ok).toBe(true);
    expect(chooseTactics(s, 'normal', () => 0.99)).toBeNull(); // 検討確率に外れる
    expect(chooseTactics(s, 'easy', () => 0)).toBeNull();
    // MP が足りなければ起爆は候補に入らない
    const poor = makeState({ board, blackMp: 4 });
    expect(listTacticsOptions(poor).some((o) => o.id === 'detonate')).toBe(false);
  });

  it('Normal は効果が MP に見合わない場面ではタクティクスを温存する', () => {
    const s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'normal', cpuPlayer: 'white' }, seed: 9 });
    expect(chooseTactics(s, 'normal', () => 0)).toBeNull(); // 初期盤面では強化・解除・起爆とも価値が低い
  });

  it('Normal 同士で最後まで対局できる', () => {
    let s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'normal', cpuPlayer: 'white' }, seed: 77 });
    const rnd = seeded(77);
    for (let i = 0; i < 200 && s.status === 'playing'; i++) {
      const t = chooseTactics(s, 'normal', rnd);
      if (t) {
        const r = activateTactics(s, t);
        if (r.ok) s = r.state;
        if (s.status !== 'playing') break;
      }
      const c = choosePlacement(s, 'normal', rnd)!;
      const r = playStone(s, c.handIndex, c.pos);
      if (!r.ok) throw new Error(r.error.message);
      s = r.state;
    }
    expect(s.status).toBe('finished');
  });

  it('isCpuPlayer はモードに応じて判定する', () => {
    const vs = createGame({ mode: { kind: 'vs_cpu', difficulty: 'easy', cpuPlayer: 'white' }, seed: 1 });
    const sa = createGame({ mode: { kind: 'score_attack', turnLimit: 15, humanPlayer: 'black' }, seed: 1 });
    expect(isCpuPlayer(vs, 'white')).toBe(true);
    expect(isCpuPlayer(vs, 'black')).toBe(false);
    expect(isCpuPlayer(sa, 'white')).toBe(true);
    expect(getCell(sa.board, P(3, 3)).owner).toBe('white');
  });
});

describe('Storage', () => {
  it('ハイスコアは降順・上位5件で保存され、ランクを返す', () => {
    const gs = new GameStorage(new MemoryStorageAdapter());
    const mk = (score: number) => ({ score, stones: 10, maxCombo: 3, date: '2026-11-28T00:00:00.000Z' });
    for (const sc of [500, 1500, 900, 300, 1200]) gs.addHighScore(mk(sc));
    expect(gs.addHighScore(mk(1000)).rank).toBe(3);
    expect(gs.addHighScore(mk(100)).rank).toBeNull();
    expect(gs.loadHighScores().map((e) => e.score)).toEqual([1500, 1200, 1000, 900, 500]);
  });

  it('壊れたデータや例外を投げるストレージでも落ちない', () => {
    const broken = new MemoryStorageAdapter();
    broken.setItem('reversi-dx:v1:highscores', '{not json');
    broken.setItem('reversi-dx:v1:settings', '[1,2]');
    const gs = new GameStorage(broken);
    expect(gs.loadHighScores()).toEqual([]);
    expect(gs.loadSettings()).toEqual({ muted: false });

    const throwing = new LocalStorageAdapter({
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('denied'); },
    });
    const gs2 = new GameStorage(throwing);
    expect(() => gs2.saveSettings({ muted: true })).not.toThrow();
    expect(gs2.loadSettings()).toEqual({ muted: false });
  });

  it('設定を保存・読み込みできる', () => {
    const gs = new GameStorage(new MemoryStorageAdapter());
    gs.saveSettings({ muted: true });
    expect(gs.loadSettings()).toEqual({ muted: true });
  });
});

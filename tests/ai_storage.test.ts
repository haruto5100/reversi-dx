import { describe, expect, it } from 'vitest';
import { chooseTactics, choosePlacement, cpuDifficultyOf, isCpuPlayer, listTacticsOptions } from '../src/ai/ai';
import { getCell, isLegalMove, posKey } from '../src/core/board';
import { activateTactics, createGame, playStone } from '../src/core/game';
import { GameStorage, LocalStorageAdapter, MemoryStorageAdapter, formatTime } from '../src/storage/storage';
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

  it('isCpuPlayer / cpuDifficultyOf はモードに応じて判定する（RTA は Easy 固定）', () => {
    const vs = createGame({ mode: { kind: 'vs_cpu', difficulty: 'normal', cpuPlayer: 'black' }, seed: 1 });
    const rta = createGame({ mode: { kind: 'rta', cpuPlayer: 'white' }, seed: 1 });
    expect(isCpuPlayer(vs, 'black')).toBe(true);
    expect(isCpuPlayer(vs, 'white')).toBe(false);
    expect(isCpuPlayer(rta, 'white')).toBe(true);
    expect(cpuDifficultyOf(vs)).toBe('normal');
    expect(cpuDifficultyOf(rta)).toBe('easy');
    expect(getCell(rta.board, P(3, 3)).owner).toBe('white');
    const local = createGame({ mode: { kind: 'local' }, seed: 1 });
    expect(isCpuPlayer(local, 'black')).toBe(false);
    expect(isCpuPlayer(local, 'white')).toBe(false);
});
});

describe('Hard AI', () => {
  it('角が取れるなら角を取る', () => {
    const board = parseBoard(['. W B . . . . .', E, E, E, E, E, E, E]);
    for (let seed = 1; seed <= 5; seed++) {
      const c = choosePlacement(makeState({ board }), 'hard', seeded(seed))!;
      expect(posKey(c.pos)).toBe(posKey(P(0, 0)));
    }
  });

  it('相手に角を渡す X マスは避ける', () => {
    // b2 (1,1) に置くと白が a1 (0,0) を取れる。d6 (5,3) は安全な手
    const board = parseBoard([
      E,
      '. . W . . . . .',
      '. . B W . . . .',
      '. . . B W . . .',
      '. . . W B . . .',
      E,
      E,
      E,
    ]);
    const s = makeState({ board });
    const c = choosePlacement(s, 'hard', seeded(3))!;
    expect(posKey(c.pos)).not.toBe(posKey(P(1, 1)));
  });

  it('囲まれた自分のボムがあれば起爆を選ぶ（毎ターン検討する）', () => {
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
    expect(chooseTactics(s, 'hard', seeded(1))).toEqual({ id: 'detonate', target: P(3, 3) });
  });

  it('Hard 同士で最後まで対局でき、1 手の思考は 1 秒未満', () => {
    let s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'hard', cpuPlayer: 'white' }, seed: 11 });
    const rnd = seeded(11);
    let maxMs = 0;
    for (let i = 0; i < 200 && s.status === 'playing'; i++) {
      const t0 = Date.now();
      const t = chooseTactics(s, 'hard', rnd);
      if (t) {
        const r = activateTactics(s, t);
        if (r.ok) s = r.state;
        if (s.status !== 'playing') break;
      }
      const c = choosePlacement(s, 'hard', rnd)!;
      maxMs = Math.max(maxMs, Date.now() - t0);
      const r = playStone(s, c.handIndex, c.pos);
      if (!r.ok) throw new Error(r.error.message);
      s = r.state;
    }
    expect(s.status).toBe('finished');
    expect(maxMs).toBeLessThan(1000);
  }, 60_000);

  it('Hard は Normal に勝ち越す（先後入れ替えで 10 局・固定シード）', () => {
    let hardWins = 0;
    for (let g = 0; g < 10; g++) {
      const hardColor = g % 2 === 0 ? 'black' : 'white';
      let s = createGame({ mode: { kind: 'vs_cpu', difficulty: 'hard', cpuPlayer: 'white' }, seed: 100 + g });
      const rnd = seeded(100 + g);
      for (let i = 0; i < 200 && s.status === 'playing'; i++) {
        const level = s.currentPlayer === hardColor ? 'hard' : 'normal';
        const t = chooseTactics(s, level, rnd);
        if (t) {
          const r = activateTactics(s, t);
          if (r.ok) s = r.state;
          if (s.status !== 'playing') break;
        }
        const c = choosePlacement(s, level, rnd)!;
        const r = playStone(s, c.handIndex, c.pos);
        if (!r.ok) throw new Error(r.error.message);
        s = r.state;
      }
      if (s.result?.winner === hardColor) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(6); // 回帰防止用。強さの評価は npm run balance -- 30 hard（約8割勝ち）で行う
  }, 60_000);
});

describe('Storage', () => {
  const rec = (timeMs: number) => ({ timeMs, result: 'win' as const, stones: 40, opponentStones: 24, date: '2026-11-28T00:00:00.000Z' });

  it('RTA 記録は速い順・上位 5 件で保存され、順位を返す', () => {
    const gs = new GameStorage(new MemoryStorageAdapter());
    for (const t of [90_000, 60_000, 120_000, 75_000, 100_000]) gs.addRtaRecord(rec(t));
    expect(gs.addRtaRecord(rec(70_000)).rank).toBe(2);
    expect(gs.addRtaRecord(rec(500_000)).rank).toBeNull();
    expect(gs.loadRtaRecords().map((r) => r.timeMs)).toEqual([60_000, 70_000, 75_000, 90_000, 100_000]);
  });

  it('壊れたデータや例外を投げるストレージでも落ちない', () => {
    const broken = new MemoryStorageAdapter();
    broken.setItem('reversi-dx:v1:rta', '{not json');
    broken.setItem('reversi-dx:v1:settings', '[1,2]');
    const gs = new GameStorage(broken);
    expect(gs.loadRtaRecords()).toEqual([]);
    expect(gs.loadSettings()).toEqual({ muted: false, ruleset: 'dx' });

    const throwing = new LocalStorageAdapter({
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('denied'); },
    });
    const gs2 = new GameStorage(throwing);
    expect(() => gs2.saveSettings({ muted: true, ruleset: 'classic' })).not.toThrow();
    expect(gs2.loadSettings()).toEqual({ muted: false, ruleset: 'dx' });
  });

  it('設定（サウンド・ルール）を保存・読み込みでき、不正な値は既定値に戻る', () => {
    const mem = new MemoryStorageAdapter();
    const gs = new GameStorage(mem);
    gs.saveSettings({ muted: true, ruleset: 'classic' });
    expect(gs.loadSettings()).toEqual({ muted: true, ruleset: 'classic' });
    mem.setItem('reversi-dx:v1:settings', JSON.stringify({ muted: 'yes', ruleset: 'hard' }));
    expect(gs.loadSettings()).toEqual({ muted: false, ruleset: 'dx' });
  });

  it('formatTime は m:ss.cc 形式', () => {
    expect(formatTime(0)).toBe('0:00.00');
    expect(formatTime(83_456)).toBe('1:23.45');
    expect(formatTime(3_600_000)).toBe('60:00.00');
  });
});

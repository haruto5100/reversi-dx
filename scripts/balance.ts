/**
 * バランス検証用の対局シミュレータ。
 *   npm run balance            # 既定の対局数
 *   npm run balance -- 200     # 1 マッチアップあたりの対局数を指定
 *
 * constants.ts を書き換えてから再実行し、指標の変化を比べる使い方を想定している。
 */

// vite-node（Node.js）上で動かすスクリプト。@types/node を入れずに済むよう、使う分だけ宣言する
declare const process: { readonly argv: ReadonlyArray<string>; exit(code?: number): never };
import { chooseTactics, choosePlacement } from '../src/ai/ai';
import { MAX_MP, STONE_SPAWN_WEIGHTS, TACTICS_COST } from '../src/config/constants';
import { countStones } from '../src/core/board';
import { TACTICS_IDS, canUseTactics } from '../src/core/tactics';
import { activateTactics, createGame, playStone } from '../src/core/game';
import type { CpuDifficulty, GameMode, GameState, Player, Ruleset, TacticsId, TurnEvent } from '../src/core/types';

/** aggressive = Normal の評価で、少しでも得なら毎ターンタクティクスを使う（MP を早く使い切る人間の代理） */
type Brain = CpuDifficulty | 'aggressive';

interface GameStats {
  winner: Player | 'draw';
  reason: string;
  turns: number;
  placements: number;
  flips: number;
  explosions: number;
  cracks: number;
  maxChain: number;
  tactics: Record<TacticsId, number>;
  /** 終局時に残っていた MP（黒・白の合計） */
  mpLeft: number;
  affordable: Record<TacticsId, number>;
  placementTurns: number;
  margin: number;
  aiMs: number[];
}

const zero = (): Record<TacticsId, number> => ({ detonate: 0, fortify: 0, defuse: 0, redraw: 0 });

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function playGame(seed: number, mode: GameMode, brains: Record<Player, Brain>, ruleset: Ruleset): GameStats {
  let s: GameState = createGame({ mode, seed, ruleset });
  const rnd = seeded(seed * 7919 + 1);
  const st: GameStats = {
    winner: 'draw', reason: '', turns: 0, placements: 0, flips: 0, explosions: 0, cracks: 0, maxChain: 0,
    tactics: zero(), mpLeft: 0,
    affordable: zero(), placementTurns: 0, margin: 0, aiMs: [],
  };
  const tally = (events: ReadonlyArray<TurnEvent>) => {
    let flips = 0;
    for (const e of events) {
      if (e.type === 'stone_flipped') flips++;
      if (e.type === 'bomb_exploded') st.explosions++;
      if (e.type === 'lock_cracked') st.cracks++;
      if (e.type === 'stone_placed') st.placements++;
    }
    return flips;
  };

  for (let guard = 0; guard < 300 && s.status === 'playing'; guard++) {
    const me = s.currentPlayer;
    const brain = brains[me];
    st.placementTurns++;
    for (const id of TACTICS_IDS) if (canUseTactics(s, id)) st.affordable[id]++; // MP・回数制限込み

    const t0 = performance.now();
    const tactic = brain === 'aggressive' ? chooseTactics(s, 'normal', rnd, { probability: 1, minGainPerMp: 0 }) : chooseTactics(s, brain, rnd);
    if (tactic) {
      const r = activateTactics(s, tactic);
      if (r.ok) {
        st.tactics[tactic.id]++;
        st.flips += tally(r.events);
        s = r.state;
        if (s.status !== 'playing' || s.currentPlayer !== me) {
          st.aiMs.push(performance.now() - t0);
          continue;
        }
      }
    }
    const c = choosePlacement(s, brain === 'aggressive' ? 'normal' : brain, rnd);
    st.aiMs.push(performance.now() - t0);
    if (!c) throw new Error('no move');
    const r = playStone(s, c.handIndex, c.pos);
    if (!r.ok) throw new Error(r.error.message);
    const flips = tally(r.events);
    st.flips += flips;
    st.maxChain = Math.max(st.maxChain, flips);
    s = r.state;
  }
  const counts = countStones(s.board);
  st.winner = s.result?.winner ?? 'draw';
  st.reason = s.result?.reason ?? 'guard';
  st.turns = s.turnNumber;
  st.margin = counts.black - counts.white;
  st.mpLeft = s.players.black.mp + s.players.white.mp;
  return st;
}

const pct = (n: number, d: number) => `${d ? ((100 * n) / d).toFixed(1) : '0.0'}%`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const quant = (xs: number[], q: number) => {
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
};

function report(label: string, games: GameStats[]): void {
  const n = games.length;
  const wins = { black: 0, white: 0, draw: 0 };
  const reasons: Record<string, number> = {};
  for (const g of games) {
    wins[g.winner]++;
    reasons[g.reason] = (reasons[g.reason] ?? 0) + 1;
  }
  const sum = <K extends keyof GameStats>(k: K) => games.reduce((a, g) => a + (g[k] as number), 0);
  const placements = sum('placements');
  const turns = sum('placementTurns');
  const tactics = zero();
  const affordable = zero();
  for (const g of games) for (const id of TACTICS_IDS) {
    tactics[id] += g.tactics[id];
    affordable[id] += g.affordable[id];
  }
  const ms = games.flatMap((g) => g.aiMs);
  console.log(`\n=== ${label} (${n} games) ===`);
  console.log(`勝率  黒 ${pct(wins.black, n)} / 白 ${pct(wins.white, n)} / 引分 ${pct(wins.draw, n)}   石差(黒-白) 平均 ${avg(games.map((g) => g.margin)).toFixed(1)}`);
  console.log(`終局理由 ${Object.entries(reasons).map(([k, v]) => `${k}:${pct(v, n)}`).join(' ')}   平均手番数 ${avg(games.map((g) => g.turns)).toFixed(1)}`);
  console.log(`1配置あたり反転 ${(sum('flips') / placements).toFixed(2)}   1局の爆発 ${(sum('explosions') / n).toFixed(1)}   ヒビ ${(sum('cracks') / n).toFixed(1)}   最大連鎖 平均 ${avg(games.map((g) => g.maxChain)).toFixed(1)} / p90 ${quant(games.map((g) => g.maxChain), 0.9)}`);
  console.log(`終局時の残りMP(1人平均) ${(sum('mpLeft') / n / 2).toFixed(1)} / ${MAX_MP}   使用可能だった手番率 ${TACTICS_IDS.map((id) => `${id} ${pct(affordable[id], turns)}`).join(' ')}`);
  console.log(`タクティクス使用/局 ${TACTICS_IDS.map((id) => `${id} ${(tactics[id] / n).toFixed(2)}`).join(' ')}`);
  console.log(`AI思考時間 平均 ${avg(ms).toFixed(1)}ms / p99 ${quant(ms, 0.99).toFixed(1)}ms / 最大 ${Math.max(...ms).toFixed(1)}ms`);
}

const N = Number(process.argv[2] ?? 100);
console.log(`STONE_SPAWN_WEIGHTS=${JSON.stringify(STONE_SPAWN_WEIGHTS)} TACTICS_COST=${JSON.stringify(TACTICS_COST)} MAX_MP=${MAX_MP}`);
const only = process.argv[3]; // 'quick' なら主要マッチアップのみ、'hard' なら Hard の検証のみ
const vs = (difficulty: CpuDifficulty): GameMode => ({ kind: 'vs_cpu', difficulty, cpuPlayer: 'white' });
const run = (label: string, mode: GameMode, brains: Record<Player, Brain>, ruleset: Ruleset = 'dx') =>
  report(label, Array.from({ length: N }, (_, i) => playGame(1000 + i, mode, brains, ruleset)));

if (only === 'hard') {
  // Hard の強さの確認（色の有利不利を打ち消すため先後を入れ替えて両方測る）
  run('Hard(黒) vs Normal(白)', vs('hard'), { black: 'hard', white: 'normal' });
  run('Normal(黒) vs Hard(白)', vs('hard'), { black: 'normal', white: 'hard' });
  run('ランダム人間(黒) vs CPU Hard', vs('hard'), { black: 'easy', white: 'hard' });
  run('通常ルール: Hard(黒) vs Normal(白)', vs('hard'), { black: 'hard', white: 'normal' }, 'classic');
  process.exit(0);
}
if (!only) run('Easy vs Easy（先手有利の確認）', vs('easy'), { black: 'easy', white: 'easy' });
run('Normal vs Normal（先手有利の確認）', vs('normal'), { black: 'normal', white: 'normal' });
run('ランダム人間(黒) vs CPU Normal', vs('normal'), { black: 'easy', white: 'normal' });
run('積極使用(黒) vs Normal（タクティクスの強さの確認）', vs('normal'), { black: 'aggressive', white: 'normal' });
if (!only) run('通常ルール: Normal vs Normal（先手有利の確認）', vs('normal'), { black: 'normal', white: 'normal' }, 'classic');
if (!only) run('RTA 条件: ランダム(黒) vs Easy（手番数＝タイムの目安）', { kind: 'rta', cpuPlayer: 'white' }, { black: 'easy', white: 'easy' });

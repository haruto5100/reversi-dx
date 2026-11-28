/**
 * 純粋関数の決定論的乱数（mulberry32）。
 * 乱数状態を GameState に持たせることで、同じ state からの操作は常に同じ結果になり、
 * Undo・リプレイ・AI のシミュレーションが容易になる。
 */

/** 任意の数値シードから 32bit の乱数状態を作る。 */
export function seedRng(seed: number): number {
  // 小数・負数・NaN も受け付け、32bit 符号なし整数に正規化する。
  const n = Number.isFinite(seed) ? Math.floor(seed) : 0;
  return n >>> 0;
}

/** [0, 1) の乱数と次の状態を返す。 */
export function nextRandom(state: number): readonly [value: number, nextState: number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next];
}

/** [0, maxExclusive) の整数乱数と次の状態を返す。 */
export function nextInt(state: number, maxExclusive: number): readonly [value: number, nextState: number] {
  const [r, next] = nextRandom(state);
  return [Math.floor(r * maxExclusive), next];
}

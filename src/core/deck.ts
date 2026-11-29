/**
 * 手札補充（確率テーブルからの抽選）。
 */
import { STONE_SPAWN_WEIGHTS } from '../config/constants';
import { nextRandom } from './rng';
import type { HandCard, StoneType } from './types';

const STONE_TYPES: ReadonlyArray<StoneType> = ['normal', 'bomb', 'lock', 'cross'];

/** 重み付きテーブルから石種を 1 つ抽選する。 */
export function drawStoneType(
  rngState: number,
  weights: Readonly<Record<StoneType, number>> = STONE_SPAWN_WEIGHTS,
): { readonly stoneType: StoneType; readonly rngState: number } {
  const total = STONE_TYPES.reduce((sum, t) => sum + Math.max(0, weights[t]), 0);
  const [r, next] = nextRandom(rngState);
  if (total <= 0) return { stoneType: 'normal', rngState: next };

  let threshold = r * total;
  for (const t of STONE_TYPES) {
    const w = Math.max(0, weights[t]);
    if (threshold < w) return { stoneType: t, rngState: next };
    threshold -= w;
  }
  return { stoneType: 'normal', rngState: next };
}

/** カードを 1 枚引く。 */
export function drawCard(
  rngState: number,
  nextCardId: number,
  weights: Readonly<Record<StoneType, number>> = STONE_SPAWN_WEIGHTS,
): { readonly card: HandCard; readonly rngState: number; readonly nextCardId: number } {
  const drawn = drawStoneType(rngState, weights);
  return {
    card: { id: nextCardId, stoneType: drawn.stoneType },
    rngState: drawn.rngState,
    nextCardId: nextCardId + 1,
  };
}

/** count 枚引いて手札を作る。 */
export function drawHand(
  rngState: number,
  nextCardId: number,
  count: number,
  weights: Readonly<Record<StoneType, number>> = STONE_SPAWN_WEIGHTS,
): { readonly hand: ReadonlyArray<HandCard>; readonly rngState: number; readonly nextCardId: number } {
  const hand: HandCard[] = [];
  let rng = rngState;
  let id = nextCardId;
  for (let i = 0; i < count; i++) {
    const d = drawCard(rng, id, weights);
    hand.push(d.card);
    rng = d.rngState;
    id = d.nextCardId;
  }
  return { hand, rngState: rng, nextCardId: id };
}

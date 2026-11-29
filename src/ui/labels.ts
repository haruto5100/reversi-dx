import type { Cell, Player, StoneType, TacticsId } from '../core/types';

export const PLAYER_LABEL: Record<Player, string> = { black: '黒', white: '白' };

export const STONE_LABEL: Record<StoneType, string> = {
  normal: '通常石',
  bomb: 'ボム石',
  lock: 'ロック石',
  cross: 'クロス石',
};

export const STONE_DESC: Record<StoneType, string> = {
  normal: '標準の石',
  bomb: '裏返ると爆発し、周り8マスの相手石も裏返す',
  lock: '1回目はヒビだけ。2回目で裏返る',
  cross: '置くと上下左右の相手石も反転',
};

export const TACTICS_LABEL: Record<TacticsId, string> = {
  detonate: '起爆',
  fortify: '強化',
  defuse: '解除',
  redraw: '手札交換',
};

export const TACTICS_DESC: Record<TacticsId, string> = {
  detonate: '自分のボム石を爆発させ、周りの相手石を裏返す',
  fortify: '自分の石をロック石(HP2)にする',
  defuse: '相手の特殊石を通常石に戻す',
  redraw: '手札3枚を引き直す',
};

/** 対象選択中に表示するヒント。 */
export const TACTICS_HINT: Record<TacticsId, string> = {
  detonate: '起爆する自分のボム石をクリック',
  fortify: 'ロック石にする自分の石をクリック',
  defuse: '通常石に戻す相手の特殊石をクリック',
  redraw: '手札を引き直しますか？',
};

/** 石の CSS クラス（盤面・手札プレビュー共通）。 */
export function stoneClass(cell: Pick<Cell, 'owner' | 'stoneType' | 'hp'>): string {
  if (!cell.owner) return 'stone empty';
  const cracked = cell.stoneType === 'lock' && cell.hp <= 1 ? ' cracked' : '';
  return `stone ${cell.owner} type-${cell.stoneType}${cracked}`;
}

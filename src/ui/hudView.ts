/**
 * ステータス（スコアボード・手番・タイマー）と操作パネル（手札・タクティクス）の描画。
 * 枠で囲わず、余白・文字の大小・1 色のアクセントで情報の強弱をつける。
 * クリックは data-action 属性によるイベント委譲で App に通知する。
 */
import { MAX_MP, RULESETS, TACTICS_COST } from '../config/constants';
import { countStones } from '../core/board';
import { TACTICS_IDS, canUseTactics, isTargetedTactics } from '../core/tactics';
import type { GameState, Player, TacticsId } from '../core/types';
import { formatTime } from '../storage/storage';
import { PLAYER_LABEL, STONE_DESC, STONE_LABEL, TACTICS_DESC, TACTICS_HINT, TACTICS_LABEL, stoneClass } from './labels';

export interface HudModel {
  readonly state: GameState;
  /** 手札・タクティクスを表示し操作できるプレイヤー（CPU 対戦では人間、二人対戦では手番側）。 */
  readonly viewer: Player;
  /** スコアボードの表示順。 */
  readonly order: readonly [Player, Player];
  /** スコアボードの表示名。 */
  readonly names: Readonly<Record<Player, string>>;
  /** CPU が担当する色（二人対戦では null）。 */
  readonly cpuPlayer: Player | null;
  readonly selectedCard: number | null;
  readonly tacticsMode: TacticsId | null;
  /** アニメーション再生中・CPU 手番など、人間が操作できない状態。 */
  readonly locked: boolean;
  readonly cpuThinking: boolean;
  readonly message: string;
  readonly playableCards: ReadonlySet<number>;
  readonly muted: boolean;
  /** RTA の経過時間（RTA モード以外は null）。 */
  readonly rtaMs: number | null;
}

export type HudAction =
  | { readonly type: 'card'; readonly index: number }
  | { readonly type: 'tactics'; readonly id: TacticsId }
  | { readonly type: 'cancel' }
  | { readonly type: 'confirm' }
  | { readonly type: 'sound' }
  | { readonly type: 'title' };

export function modeLabel(s: GameState): string {
  if (s.mode.kind === 'rta') return 'RTA';
  const rule = s.ruleset === 'dx' ? 'DX' : '通常ルール';
  if (s.mode.kind === 'local') return `二人対戦 · ${rule}`;
  const level = { easy: 'Easy', normal: 'Normal', hard: 'Hard' }[s.mode.difficulty];
  return `CPU ${level} · ${rule}`;
}

export class HudView {
  readonly status: HTMLElement;
  readonly controls: HTMLElement;

  constructor(onAction: (a: HudAction) => void) {
    this.status = document.createElement('section');
    this.status.className = 'hud-status';
    this.controls = document.createElement('section');
    this.controls.className = 'hud-controls';

    const handler = (e: Event) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!el || (el as HTMLButtonElement).disabled) return;
      const action = el.dataset.action;
      if (action === 'card') onAction({ type: 'card', index: Number(el.dataset.index) });
      else if (action === 'tactics') onAction({ type: 'tactics', id: el.dataset.id as TacticsId });
      else if (action === 'cancel' || action === 'confirm' || action === 'sound' || action === 'title') onAction({ type: action });
    };
    this.status.addEventListener('click', handler);
    this.controls.addEventListener('click', handler);
  }

  render(m: HudModel): void {
    this.status.innerHTML = this.statusHtml(m);
    this.controls.innerHTML = this.controlsHtml(m);
  }

  /** RTA タイマーだけを更新（全体を描き直さないため）。 */
  setTimer(ms: number): void {
    const el = this.status.querySelector<HTMLElement>('[data-rta]');
    if (el) el.textContent = formatTime(ms);
  }

  private scoreRow(m: HudModel, p: Player, count: number): string {
    const s = m.state;
    const active = s.status === 'playing' && s.currentPlayer === p;
    const who = m.names[p];
    const showMp = RULESETS[s.ruleset].tacticsEnabled;
    const thinking = active && p === m.cpuPlayer && m.cpuThinking ? '<span class="thinking">考え中</span>' : '';
    return `
      <div class="score-row${active ? ' active' : ''}">
        <span class="stone ${p} type-normal dot" aria-hidden="true"></span>
        <span class="who">${who}${who === PLAYER_LABEL[p] ? "" : `<span class="side">${PLAYER_LABEL[p]}</span>`}${thinking}</span>
        ${showMp ? `<span class="mp" title="MP（タクティクス用・増えない）">MP ${s.players[p].mp}<span class="mp-max">/${MAX_MP}</span></span>` : ''}
        <span class="count">${count}</span>
      </div>`;
  }

  private statusHtml(m: HudModel): string {
    const s = m.state;
    const counts = countStones(s.board);
    const meta = m.rtaMs !== null
      ? `<span class="rta-time" data-rta>${formatTime(m.rtaMs)}</span><span class="meta-sub">RTA · DX · CPU Easy</span>`
      : `<span class="meta-sub">${modeLabel(s)} · ターン ${s.turnNumber}</span>`;
    return `
      <p class="hud-logo" aria-hidden="true">リバーシ<span>DX</span></p>
      <div class="scoreboard">
        ${this.scoreRow(m, m.order[0], counts[m.order[0]])}
        ${this.scoreRow(m, m.order[1], counts[m.order[1]])}
      </div>
      <div class="meta">${meta}</div>
      <p class="message" aria-live="polite">${m.message}</p>`;
  }

  private controlsHtml(m: HudModel): string {
    const s = m.state;
    const myTurn = s.status === 'playing' && s.currentPlayer === m.viewer && !m.locked;
    const footer = `
      <div class="footer-links">
        <button type="button" class="btn btn-sm" data-action="sound">サウンド：${m.muted ? 'オフ' : 'オン'}</button>
        <button type="button" class="btn btn-sm" data-action="title">← タイトルへ</button>
      </div>`;

    // 通常ルール: 手札は常に通常石なので、手札・タクティクスを出さない
    if (!RULESETS[s.ruleset].tacticsEnabled) {
      return `<p class="hint-quiet">置けるマスに印が出ます。クリックで置きます。</p>${footer}`;
    }

    const hand = s.players[m.viewer].hand
      .map((card, i) => {
        const playable = m.playableCards.has(i);
        const selected = m.selectedCard === i && m.tacticsMode === null;
        const disabled = !myTurn || !playable || m.tacticsMode !== null;
        return `
          <button type="button" class="tile${selected ? ' selected' : ''}" data-action="card" data-index="${i}"
            ${disabled ? 'disabled' : ''} title="${STONE_DESC[card.stoneType]}" aria-pressed="${selected}">
            <span class="${stoneClass({ owner: m.viewer, stoneType: card.stoneType, hp: card.stoneType === 'lock' ? 2 : 1 })} preview"></span>
            <span class="tile-name">${STONE_LABEL[card.stoneType]}</span>
            <span class="tile-desc">${playable ? STONE_DESC[card.stoneType] : '置ける場所なし'}</span>
          </button>`;
      })
      .join('');

    const tactics = TACTICS_IDS.map((id) => {
      const usable = myTurn && canUseTactics(s, id);
      const active = m.tacticsMode === id;
      const enabled = usable && (m.tacticsMode === null || active);
      return `
        <button type="button" class="tactic${active ? ' active' : ''}" data-action="tactics" data-id="${id}" ${enabled ? '' : 'disabled'}>
          <span class="tactic-name">${TACTICS_LABEL[id]}</span>
          <span class="tactic-desc">${TACTICS_DESC[id]}</span>
          <span class="tactic-cost">${TACTICS_COST[id]}</span>
        </button>`;
    }).join('');

    let bar = '';
    if (m.tacticsMode) {
      bar = `
        <div class="tactics-bar">
          <span>${TACTICS_HINT[m.tacticsMode]}</span>
          ${isTargetedTactics(m.tacticsMode) ? '' : '<button type="button" class="btn primary" data-action="confirm">発動</button>'}
          <button type="button" class="btn" data-action="cancel">やめる</button>
        </div>`;
    }
    const note = s.tacticsUsedThisTurn ? '<span class="label-note">このターンは使用済み</span>' : '';

    return `
      <div class="block">
        <h2 class="label">手札${m.cpuPlayer === null ? `（${PLAYER_LABEL[m.viewer]}）` : ''}</h2>
        <div class="hand">${hand}</div>
      </div>
      <div class="block">
        <h2 class="label">タクティクス ${note}</h2>
        <div class="tactics">${tactics}</div>
        ${bar}
      </div>
      ${footer}`;
  }
}

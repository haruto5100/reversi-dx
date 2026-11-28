/**
 * ステータス（石数・MP・手番）と操作パネル（手札・タクティクス）の描画。
 * クリックは data-action 属性によるイベント委譲で App に通知する。
 */
import { MAX_MP, TACTICS_COST } from '../config/constants';
import { countStones, opponentOf } from '../core/board';
import { computeScore } from '../core/game';
import { TACTICS_IDS, canUseTactics, isTargetedTactics, remainingTacticsUses } from '../core/tactics';
import type { GameState, Player, TacticsId } from '../core/types';
import { PLAYER_LABEL, STONE_DESC, STONE_LABEL, TACTICS_DESC, TACTICS_HINT, TACTICS_LABEL, stoneClass } from './labels';

export interface HudModel {
  readonly state: GameState;
  readonly human: Player;
  readonly selectedCard: number | null;
  readonly tacticsMode: TacticsId | null;
  /** アニメーション再生中・CPU 手番など、人間が操作できない状態。 */
  readonly locked: boolean;
  readonly cpuThinking: boolean;
  readonly message: string;
  readonly playableCards: ReadonlySet<number>;
  readonly muted: boolean;
}

export type HudAction =
  | { readonly type: 'card'; readonly index: number }
  | { readonly type: 'tactics'; readonly id: TacticsId }
  | { readonly type: 'cancel' }
  | { readonly type: 'confirm' }
  | { readonly type: 'sound' }
  | { readonly type: 'title' };


function mpPips(mp: number): string {
  let s = '';
  for (let i = 0; i < MAX_MP; i++) s += `<span class="pip${i < mp ? ' on' : ''}"></span>`;
  return s;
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

  private playerPanel(m: HudModel, p: Player, counts: Record<Player, number>): string {
    const s = m.state;
    const active = s.status === 'playing' && s.currentPlayer === p;
    const who = p === m.human ? 'あなた' : 'CPU';
    const mp = s.players[p].mp;
    return `
      <div class="player-panel ${p}${active ? ' active' : ''}">
        <div class="pp-head">
          <span class="stone ${p} type-normal mini"></span>
          <span class="pp-name">${who}<small>（${PLAYER_LABEL[p]}）</small></span>
          <span class="pp-count">${counts[p]}</span>
        </div>
        <div class="mp" aria-label="MP ${mp}/${MAX_MP}"><span class="mp-label">MP ${mp}</span><span class="pips">${mpPips(mp)}</span></div>
        ${this.tacticsBadge(s, p)}
        ${active && p !== m.human && m.cpuThinking ? '<div class="thinking">思考中…</div>' : ''}
      </div>`;
  }

  /** 各プレイヤーのタクティクス残り回数バッジ（無制限なら非表示）。 */
  private tacticsBadge(s: GameState, p: Player): string {
    const r = remainingTacticsUses(s, p);
    if (r === null) return '';
    return `<div class="pp-tactics${r === 0 ? ' spent' : ''}">タクティクス ${r > 0 ? `残り${r}回` : '使用済み'}</div>`;
  }

  private statusHtml(m: HudModel): string {
    const s = m.state;
    const counts = countStones(s.board);
    let info: string;
    if (s.mode.kind === 'score_attack') {
      const left = Math.max(0, s.mode.turnLimit - s.players[s.mode.humanPlayer].placements);
      info = `<span class="badge">スコアアタック</span> 残り <b>${left}</b> 手 ／ スコア <b>${computeScore(s, s.mode.humanPlayer).toLocaleString()}</b>`;
    } else {
      info = `<span class="badge">VS CPU ${s.mode.difficulty === 'easy' ? 'Easy' : 'Normal'}</span> ターン ${s.turnNumber}`;
    }
    info += ` ／ 最大コンボ <b>${s.players[m.human].maxCombo}</b>`;
    return `
      <div class="players">
        ${this.playerPanel(m, m.human, counts)}
        ${this.playerPanel(m, opponentOf(m.human), counts)}
      </div>
      <div class="info">${info}</div>
      <div class="message" aria-live="polite">${m.message}</div>`;
  }

  private controlsHtml(m: HudModel): string {
    const s = m.state;
    const myTurn = s.status === 'playing' && s.currentPlayer === m.human && !m.locked;
    const hand = s.players[m.human].hand
      .map((card, i) => {
        const playable = m.playableCards.has(i);
        const selected = m.selectedCard === i && m.tacticsMode === null;
        const disabled = !myTurn || !playable || m.tacticsMode !== null;
        return `
          <button type="button" class="card${selected ? ' selected' : ''}${playable ? '' : ' unplayable'}"
            data-action="card" data-index="${i}" ${disabled ? 'disabled' : ''} title="${STONE_DESC[card.stoneType]}">
            <span class="${stoneClass({ owner: m.human, stoneType: card.stoneType, hp: card.stoneType === 'lock' ? 2 : 1 })} preview"></span>
            <span class="card-name"><kbd>${i + 1}</kbd>${STONE_LABEL[card.stoneType]}</span>
            <span class="card-desc">${playable ? STONE_DESC[card.stoneType] : '置ける場所なし'}</span>
          </button>`;
      })
      .join('');

    const tactics = TACTICS_IDS.map((id) => {
      const usable = myTurn && canUseTactics(s, id);
      const active = m.tacticsMode === id;
      return `
        <button type="button" class="tactic${active ? ' active' : ''}" data-action="tactics" data-id="${id}"
          ${usable && (m.tacticsMode === null || active) ? '' : 'disabled'} title="${TACTICS_DESC[id]}">
          <span class="tactic-name">${TACTICS_LABEL[id]}</span>
          <span class="tactic-cost">MP ${TACTICS_COST[id]}</span>
          <span class="tactic-desc">${TACTICS_DESC[id]}</span>
        </button>`;
    }).join('');

    let tacticsBar = '';
    if (m.tacticsMode) {
      tacticsBar = `
        <div class="tactics-bar">
          <span>${TACTICS_HINT[m.tacticsMode]}</span>
          ${isTargetedTactics(m.tacticsMode) ? '' : '<button type="button" class="btn primary" data-action="confirm">発動</button>'}
          <button type="button" class="btn" data-action="cancel">キャンセル <kbd>Esc</kbd></button>
        </div>`;
    }

    const remaining = remainingTacticsUses(s, m.human);
    const used =
      remaining === 0 ? '<small class="used">このゲームは使用済み</small>' :
      s.tacticsUsedThisTurn ? '<small class="used">このターンは使用済み</small>' :
      remaining !== null ? `<small class="remain">残り ${remaining} 回</small>` : '';
    return `
      <div class="panel">
        <h2>手札</h2>
        <div class="hand">${hand}</div>
      </div>
      <div class="panel">
        <h2>タクティクス ${used}</h2>
        <div class="tactics">${tactics}</div>
        ${tacticsBar}
      </div>
      <div class="footer-buttons">
        <button type="button" class="btn" data-action="sound">${m.muted ? '🔇 サウンドOFF' : '🔊 サウンドON'}</button>
        <button type="button" class="btn" data-action="title">タイトルへ</button>
      </div>`;
  }
}

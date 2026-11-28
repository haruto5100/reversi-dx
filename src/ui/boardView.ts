/**
 * 盤面描画（CSS Grid）と TurnEvent のアニメーション再生。
 */
import { BOARD_SIZE, CHAIN_FLIP_DELAY_MS } from '../config/constants';
import { posKey } from '../core/board';
import type { Board, Cell, Position, TurnEvent } from '../core/types';
import type { SoundManager } from '../audio/sound';
import { stoneClass } from './labels';

export interface BoardOverlay {
  /** 配置可能マス（ドットマーカー）。 */
  readonly placeable: ReadonlySet<number>;
  /** タクティクスの対象候補マス。 */
  readonly targets: ReadonlySet<number>;
  /** 直前に置かれたマス。 */
  readonly lastPlaced: number | null;
  /** 入力受付中か（false のときはホバー効果も無効）。 */
  readonly interactive: boolean;
}

export const EMPTY_OVERLAY: BoardOverlay = {
  placeable: new Set(),
  targets: new Set(),
  lastPlaced: null,
  interactive: false,
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class BoardView {
  readonly root: HTMLElement;
  private readonly cells: HTMLButtonElement[] = [];
  private readonly stones: HTMLElement[] = [];

  constructor(private readonly onCellClick: (pos: Position) => void) {
    this.root = document.createElement('div');
    this.root.className = 'board';
    this.root.setAttribute('role', 'grid');
    for (let row = 0; row < BOARD_SIZE; row++) {
      for (let col = 0; col < BOARD_SIZE; col++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        cell.setAttribute('aria-label', `${row + 1}行${col + 1}列`);
        const stone = document.createElement('div');
        stone.className = 'stone empty';
        cell.appendChild(stone);
        this.cells.push(cell);
        this.stones.push(stone);
        this.root.appendChild(cell);
      }
    }
    this.root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('.cell');
      if (!target) return;
      this.onCellClick({ row: Number(target.dataset.row), col: Number(target.dataset.col) });
    });
  }

  /** 盤面と補助表示をまとめて描画（アニメーションなし）。 */
  render(board: Board, overlay: BoardOverlay): void {
    this.root.classList.toggle('interactive', overlay.interactive);
    for (let row = 0; row < BOARD_SIZE; row++) {
      for (let col = 0; col < BOARD_SIZE; col++) {
        const k = row * BOARD_SIZE + col;
        const cell = board[row]![col]!;
        this.setStone(k, cell);
        const el = this.cells[k]!;
        el.classList.toggle('placeable', overlay.placeable.has(k));
        el.classList.toggle('target', overlay.targets.has(k));
        el.classList.toggle('last', overlay.lastPlaced === k);
      }
    }
  }

  private setStone(k: number, cell: Cell): void {
    const el = this.stones[k]!;
    const cls = stoneClass(cell);
    if (el.dataset.cls !== cls) {
      el.className = cls;
      el.dataset.cls = cls;
    }
  }

  private animate(el: HTMLElement, name: string, ms: number): void {
    el.classList.remove(name);
    void el.offsetWidth; // reflow でアニメーションを再始動
    el.classList.add(name);
    setTimeout(() => el.classList.remove(name), ms);
  }

  private blast(k: number): void {
    const b = document.createElement('div');
    b.className = 'blast';
    this.cells[k]!.appendChild(b);
    setTimeout(() => b.remove(), 600);
    this.animate(this.root, 'shake', 400);
  }

  /**
   * 盤面に関わるイベントを 1 つ再生し、次のイベントを再生してよいタイミングで resolve する。
   * 盤面に関係しないイベントは即 resolve。
   */
  playEvent(ev: TurnEvent, sound: SoundManager): Promise<void> {
    switch (ev.type) {
      case 'stone_placed': {
        const k = posKey(ev.pos);
        this.cells.forEach((c) => c.classList.remove('placeable', 'target', 'last'));
        this.setStone(k, ev.cell);
        this.cells[k]!.classList.add('last');
        this.animate(this.stones[k]!, 'anim-place', 300);
        sound.place();
        return sleep(160);
      }
      case 'lock_cracked': {
        const k = posKey(ev.pos);
        this.setStone(k, { owner: ev.owner, stoneType: 'lock', hp: ev.hpAfter });
        this.animate(this.stones[k]!, 'anim-crack', 300);
        sound.crack();
        return sleep(CHAIN_FLIP_DELAY_MS * 2);
      }
      case 'stone_flipped': {
        const k = posKey(ev.pos);
        const el = this.stones[k]!;
        this.animate(el, 'anim-flip', 260);
        setTimeout(() => this.setStone(k, { owner: ev.to, stoneType: ev.stoneType, hp: 1 }), 120);
        sound.flip(ev.combo);
        return sleep(CHAIN_FLIP_DELAY_MS);
      }
      case 'bomb_exploded': {
        this.blast(posKey(ev.pos));
        sound.explode();
        return sleep(CHAIN_FLIP_DELAY_MS * 3);
      }
      case 'stone_converted': {
        const k = posKey(ev.pos);
        this.setStone(k, ev.after);
        this.animate(this.stones[k]!, ev.reason === 'fortify' ? 'anim-fortify' : 'anim-convert', 450);
        if (ev.reason === 'fortify') sound.fortify();
        else if (ev.reason === 'defuse') sound.defuse();
        return sleep(ev.reason === 'detonate' ? 120 : 420);
      }
      default:
        return Promise.resolve();
    }
  }
}

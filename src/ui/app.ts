/**
 * 画面制御（タイトル ⇄ ゲーム ⇄ リザルト）と入力・CPU 手番・イベント再生の進行管理。
 * ゲームの状態遷移はすべて core の純粋関数に委ね、ここでは「どの順で呼び、どう見せるか」だけを扱う。
 */
import { chooseTactics, choosePlacement, cpuDifficultyOf, isCpuPlayer } from '../ai/ai';
import type { SoundManager } from '../audio/sound';
import { CPU_THINK_DELAY_MS, MAX_MP, SCORE_ATTACK_TURN_LIMIT, TACTICS_USES_PER_GAME } from '../config/constants';
import { countStones, opponentOf, posKey } from '../core/board';
import { activateTactics, computeScore, createGame, getCurrentLegalMoves, playStone } from '../core/game';
import { getTacticsTargets, isTargetedTactics } from '../core/tactics';
import type { ActionResult, CpuDifficulty, GameMode, GameState, Player, Position, TacticsId, TurnEvent } from '../core/types';
import type { GameStorage, HighScoreEntry } from '../storage/storage';
import { BoardView, type BoardOverlay } from './boardView';
import { HudView, type HudAction } from './hudView';
import { PLAYER_LABEL, TACTICS_LABEL } from './labels';

const HUMAN: Player = 'black';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type ModeChoice = { kind: 'vs_cpu'; difficulty: CpuDifficulty } | { kind: 'score_attack' };

export class App {
  private state: GameState | null = null;
  private lastMode: ModeChoice | null = null;
  private selectedCard: number | null = null;
  private tacticsMode: TacticsId | null = null;
  private lastPlaced: number | null = null;
  private locked = false;
  private cpuThinking = false;
  private message = '';
  /** タイトルに戻ったら進行中の非同期処理（CPU 手番・再生）を打ち切るための世代番号。 */
  private generation = 0;

  private readonly board: BoardView;
  private readonly hud: HudView;
  private readonly gameEl: HTMLElement;
  private readonly overlayEl: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly sound: SoundManager,
    private readonly storage: GameStorage,
  ) {
    this.board = new BoardView((pos) => this.onCellClick(pos));
    this.hud = new HudView((a) => this.onHudAction(a));

    this.gameEl = document.createElement('main');
    this.gameEl.className = 'game';
    const boardWrap = document.createElement('div');
    boardWrap.className = 'board-wrap';
    boardWrap.appendChild(this.board.root);
    this.gameEl.append(this.hud.status, boardWrap, this.hud.controls);

    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'overlay hidden';
    this.overlayEl.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (el?.dataset.action === 'retry' && this.lastMode) this.startGame(this.lastMode);
      if (el?.dataset.action === 'title') this.showTitle();
    });

    // 最初のユーザー操作で AudioContext を有効化
    const unlock = () => this.sound.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  // -------------------------------------------------------------------------
  // タイトル
  // -------------------------------------------------------------------------

  showTitle(): void {
    this.generation++;
    this.state = null;
    const scores = this.storage.loadHighScores();
    const rows = scores.length
      ? scores.map((s, i) => `<li><span class="rank">${i + 1}</span><b>${s.score.toLocaleString()}</b><small>石${s.stones} / 最大コンボ${s.maxCombo} / ${s.date.slice(0, 10)}</small></li>`).join('')
      : '<li class="none">まだ記録がありません</li>';
    this.root.innerHTML = `
      <div class="title-screen">
        <h1 class="logo">リバーシ<span>DX</span></h1>
        <p class="tagline">特殊石の連鎖 × MPタクティクスで盤面をひっくり返せ</p>
        <div class="mode-buttons">
          <button type="button" class="btn big" data-mode="easy">VS CPU <small>Easy</small></button>
          <button type="button" class="btn big" data-mode="normal">VS CPU <small>Normal</small></button>
          <button type="button" class="btn big primary" data-mode="score">スコアアタック <small>${SCORE_ATTACK_TURN_LIMIT}手</small></button>
        </div>
        <section class="highscores">
          <h2>スコアアタック ハイスコア</h2>
          <ol>${rows}</ol>
        </section>
        <details class="rules">
          <summary>あそびかた</summary>
          <ul>
            <li>手札（3枚）から石を選んで置きます。基本はオセロと同じ挟み込みです。</li>
            <li><b>ボム石</b>：ひっくり返ると周囲8マスの相手石を誘爆します。</li>
            <li><b>ロック石</b>：1回目はヒビが入るだけ。2回目で反転します。</li>
            <li><b>クロス石</b>：置いたとき上下左右の相手石も反転させます。</li>
            <li>MP は最初に ${MAX_MP} あり、ゲーム中は増えません。石を置く前に MP を使ってタクティクスを発動できます（1ターン1回${TACTICS_USES_PER_GAME === null ? '' : `、1ゲーム${TACTICS_USES_PER_GAME}回まで`}）。</li>
            <li>タクティクス：<b>起爆</b>（自分のボムを爆発）／<b>強化</b>（自分の石をロック石に）／<b>解除</b>（相手の特殊石を通常石に）／<b>手札交換</b>。</li>
          </ul>
        </details>
        <button type="button" class="btn small" data-action="sound">${this.sound.isMuted() ? '🔇 サウンドOFF' : '🔊 サウンドON'}</button>
      </div>`;
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        const m = b.dataset.mode;
        this.sound.select();
        this.startGame(m === 'score' ? { kind: 'score_attack' } : { kind: 'vs_cpu', difficulty: m === 'normal' ? 'normal' : 'easy' });
      }),
    );
    this.root.querySelector('[data-action="sound"]')?.addEventListener('click', () => {
      this.toggleSound();
      this.showTitle();
    });
  }

  // -------------------------------------------------------------------------
  // ゲーム開始・描画
  // -------------------------------------------------------------------------

  startGame(choice: ModeChoice): void {
    this.generation++;
    this.lastMode = choice;
    const mode: GameMode =
      choice.kind === 'vs_cpu'
        ? { kind: 'vs_cpu', difficulty: choice.difficulty, cpuPlayer: opponentOf(HUMAN) }
        : { kind: 'score_attack', turnLimit: SCORE_ATTACK_TURN_LIMIT, humanPlayer: HUMAN };
    this.state = createGame({ mode, seed: (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0 });
    this.selectedCard = null;
    this.tacticsMode = null;
    this.lastPlaced = null;
    this.locked = false;
    this.cpuThinking = false;
    this.message = 'あなたの番です（黒）';
    this.overlayEl.className = 'overlay hidden';
    this.root.innerHTML = '';
    this.root.append(this.gameEl, this.overlayEl);
    this.autoSelectCard();
    this.render();
  }

  private humanCanAct(): boolean {
    return !!this.state && this.state.status === 'playing' && this.state.currentPlayer === HUMAN && !this.locked;
  }

  private playableCards(): Set<number> {
    if (!this.state) return new Set();
    const moves = getCurrentLegalMoves(this.state);
    return new Set(this.state.currentPlayer === HUMAN ? moves.filter((o) => o.moves.length > 0).map((o) => o.handIndex) : []);
  }

  /** 選択中カードが使えなければ、置ける最初のカードを自動選択。 */
  private autoSelectCard(): void {
    const playable = this.playableCards();
    if (this.selectedCard === null || !playable.has(this.selectedCard)) {
      this.selectedCard = [...playable].sort((a, b) => a - b)[0] ?? null;
    }
  }

  private overlay(): BoardOverlay {
    const s = this.state!;
    const interactive = this.humanCanAct();
    let placeable = new Set<number>();
    let targets = new Set<number>();
    if (interactive && this.tacticsMode === null && this.selectedCard !== null) {
      const opt = getCurrentLegalMoves(s)[this.selectedCard];
      placeable = new Set(opt?.moves.map(posKey) ?? []);
    }
    if (interactive && this.tacticsMode !== null && isTargetedTactics(this.tacticsMode)) {
      targets = new Set(getTacticsTargets(s, this.tacticsMode).map(posKey));
    }
    return {
      placeable,
      targets,
      lastPlaced: this.lastPlaced,
      interactive,
    };
  }

  private render(): void {
    const s = this.state;
    if (!s) return;
    this.board.render(s.board, this.overlay());
    this.renderHud();
  }

  private renderHud(): void {
    const s = this.state;
    if (!s) return;
    this.hud.render({
      state: s,
      human: HUMAN,
      selectedCard: this.selectedCard,
      tacticsMode: this.tacticsMode,
      locked: this.locked || s.currentPlayer !== HUMAN,
      cpuThinking: this.cpuThinking,
      message: this.message,
      playableCards: this.playableCards(),
      muted: this.sound.isMuted(),
    });
  }

  // -------------------------------------------------------------------------
  // 入力
  // -------------------------------------------------------------------------

  private onHudAction(a: HudAction): void {
    switch (a.type) {
      case 'sound':
        this.toggleSound();
        this.renderHud();
        return;
      case 'title':
        this.showTitle();
        return;
      case 'cancel':
        this.cancelTactics();
        return;
      case 'card':
        if (!this.humanCanAct()) return;
        this.selectedCard = a.index;
        this.sound.select();
        this.render();
        return;
      case 'tactics':
        if (!this.humanCanAct()) return;
        if (this.tacticsMode === a.id) {
          this.cancelTactics();
          return;
        }
        this.tacticsMode = a.id;
            this.sound.select();
        this.render();
        return;
      case 'confirm':
        if (this.humanCanAct() && this.tacticsMode === 'redraw') void this.humanAction(activateTactics(this.state!, { id: 'redraw' }));
        return;
    }
  }

  private cancelTactics(): void {
    if (this.tacticsMode === null) return;
    this.tacticsMode = null;
    this.render();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.state || e.repeat) return;
    if (e.key === 'Escape') this.cancelTactics();
    if (['1', '2', '3'].includes(e.key) && this.tacticsMode === null) this.onHudAction({ type: 'card', index: Number(e.key) - 1 });
  }

  private onCellClick(pos: Position): void {
    const s = this.state;
    if (!s || !this.humanCanAct()) return;
    if (this.tacticsMode !== null) {
      if (!isTargetedTactics(this.tacticsMode)) return;
      const r = activateTactics(s, { id: this.tacticsMode, target: pos });
      if (!r.ok) {
        this.flash(r.error.message);
        return;
      }
      void this.humanAction(r);
      return;
    }
    if (this.selectedCard === null) {
      this.flash('手札を選んでください');
      return;
    }
    const r = playStone(s, this.selectedCard, pos);
    if (!r.ok) {
      this.flash('そこには置けません');
      return;
    }
    void this.humanAction(r);
  }

  private flash(text: string): void {
    this.sound.error();
    this.message = text;
    this.renderHud();
  }

  private toggleSound(): void {
    this.sound.setMuted(!this.sound.isMuted());
    this.storage.saveSettings({ muted: this.sound.isMuted() });
  }

  // -------------------------------------------------------------------------
  // 進行
  // -------------------------------------------------------------------------

  private async humanAction(r: ActionResult): Promise<void> {
    if (!r.ok) {
      this.flash(r.error.message);
      return;
    }
    this.tacticsMode = null;
    const gen = this.generation;
    await this.applyResult(r.state, r.events, gen);
    if (gen !== this.generation) return;
    await this.runCpuTurns(gen);
    if (gen !== this.generation) return;
    this.finishOrPrompt();
  }

  /** イベント列を順に再生してから state を確定させる。 */
  private async applyResult(next: GameState, events: ReadonlyArray<TurnEvent>, gen: number): Promise<void> {
    this.locked = true;
    this.renderHud();
    for (const ev of events) {
      if (gen !== this.generation) return;
      await this.playEvent(ev, this.state!);
    }
    if (gen !== this.generation) return;
    this.state = next;
    this.locked = false;
    this.render();
  }

  private async playEvent(ev: TurnEvent, before: GameState): Promise<void> {
    switch (ev.type) {
      case 'stone_placed':
        this.lastPlaced = posKey(ev.pos);
        this.message = `${this.nameOf(ev.player)}が置きました`;
        this.renderHud();
        return this.board.playEvent(ev, this.sound);
      case 'tactics_activated': {
        const name = TACTICS_LABEL[ev.action.id];
        this.message = `${this.nameOf(ev.player)}のタクティクス「${name}」！`;
        this.renderHud();
        if (ev.action.id === 'redraw') this.sound.redraw();
        else this.sound.tactics();
        return sleep(450);
      }
      case 'mp_changed':
        // 表示用に MP だけ先行反映（最終 state は applyResult の最後で確定させる）
        this.state = { ...before, players: { ...before.players, [ev.player]: { ...before.players[ev.player], mp: ev.after } } };
        this.renderHud();
        return sleep(120);
      case 'turn_passed':
        this.message = `${this.nameOf(ev.player)}は置ける場所がないためパス`;
        this.renderHud();
        this.sound.pass();
        return sleep(900);
      case 'game_over':
      case 'turn_changed':
      case 'card_drawn':
        return;
      default:
        return this.board.playEvent(ev, this.sound);
    }
  }

  private nameOf(p: Player): string {
    return p === HUMAN ? 'あなた' : `CPU（${PLAYER_LABEL[p]}）`;
  }

  private async runCpuTurns(gen: number): Promise<void> {
    while (this.state && gen === this.generation && this.state.status === 'playing' && isCpuPlayer(this.state, this.state.currentPlayer)) {
      this.cpuThinking = true;
      this.locked = true;
      this.message = 'CPU の番です';
      this.render();
      await sleep(CPU_THINK_DELAY_MS);
      if (gen !== this.generation) return;

      const difficulty = cpuDifficultyOf(this.state);
      const tactic = chooseTactics(this.state, difficulty);
      if (tactic) {
        const t = activateTactics(this.state, tactic);
        if (t.ok) {
          await this.applyResult(t.state, t.events, gen);
          if (gen !== this.generation) return;
          if (this.state.status !== 'playing' || !isCpuPlayer(this.state, this.state.currentPlayer)) continue;
          await sleep(300);
        }
      }
      const choice = choosePlacement(this.state, difficulty);
      this.cpuThinking = false;
      if (!choice) break; // 理論上起こらない（自動パス済み）
      const r = playStone(this.state, choice.handIndex, choice.pos);
      if (!r.ok) throw new Error(`CPU chose an illegal move: ${r.error.message}`);
      await this.applyResult(r.state, r.events, gen);
    }
    this.cpuThinking = false;
    this.locked = false;
  }

  private finishOrPrompt(): void {
    const s = this.state;
    if (!s) return;
    if (s.status === 'finished') {
      this.showResult(s);
      return;
    }
    this.autoSelectCard();
    if (!this.message.includes('パス')) this.message = 'あなたの番です（黒）';
    else this.message += ' ― あなたの番です';
    this.render();
  }

  private showResult(s: GameState): void {
    const result = s.result!;
    const counts = countStones(s.board);
    const win = result.winner === HUMAN;
    let title = result.winner === 'draw' ? '引き分け' : win ? 'あなたの勝ち！' : 'あなたの負け…';
    const reason = { no_moves: '両者とも置ける場所がなくなりました', board_full: '盤面が埋まりました', turn_limit: `${SCORE_ATTACK_TURN_LIMIT}手に到達しました` }[result.reason];
    let extra = '';
    if (s.mode.kind === 'score_attack') {
      const score = computeScore(s, HUMAN);
      const entry: HighScoreEntry = { score, stones: counts[HUMAN], maxCombo: s.players[HUMAN].maxCombo, date: new Date().toISOString() };
      const { rank } = this.storage.addHighScore(entry);
      title = 'スコアアタック終了';
      extra = `
        <div class="score-big">${score.toLocaleString()}<small>点</small></div>
        <div class="score-detail">石 ${counts[HUMAN]} × 100 ＋ 最大コンボ ${s.players[HUMAN].maxCombo} × 300</div>
        ${rank ? `<div class="rank-in">🏆 ハイスコア ${rank} 位にランクイン！</div>` : ''}`;
    }
    this.sound.gameOver(s.mode.kind === 'score_attack' ? true : win);
    this.overlayEl.innerHTML = `
      <div class="result-card">
        <h2>${title}</h2>
        <p class="reason">${reason}</p>
        <div class="final-count"><span class="stone black type-normal mini"></span>${counts.black} － ${counts.white}<span class="stone white type-normal mini"></span></div>
        ${extra}
        <div class="result-buttons">
          <button type="button" class="btn primary" data-action="retry">もう一度</button>
          <button type="button" class="btn" data-action="title">タイトルへ</button>
        </div>
      </div>`;
    this.overlayEl.className = 'overlay';
    this.message = 'ゲーム終了';
    this.render();
  }
}

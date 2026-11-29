/**
 * 画面制御（タイトル ⇄ ゲーム ⇄ リザルト）と入力・CPU 手番・イベント再生の進行管理。
 * ゲームの状態遷移はすべて core の純粋関数に委ね、ここでは「どの順で呼び、どう見せるか」だけを扱う。
 */
import { chooseTactics, choosePlacement, cpuDifficultyOf, isCpuPlayer } from '../ai/ai';
import type { SoundManager } from '../audio/sound';
import { CPU_THINK_DELAY_MS, RTA_RULESET, RULESETS } from '../config/constants';
import { countStones, opponentOf, posKey } from '../core/board';
import { activateTactics, createGame, getCurrentLegalMoves, playStone } from '../core/game';
import { getTacticsTargets, isTargetedTactics } from '../core/tactics';
import type { ActionResult, GameMode, GameState, Player, Position, TacticsId, TurnEvent } from '../core/types';
import { formatTime, type GameStorage, type RtaRecord } from '../storage/storage';
import { BoardView, type BoardOverlay } from './boardView';
import { HudView, modeLabel, type HudAction } from './hudView';
import { PLAYER_LABEL, TACTICS_LABEL } from './labels';
import { TitleView, sceneBgHtml, type ModeChoice } from './titleView';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class App {
  private state: GameState | null = null;
  /** このゲームで人間が持つ色（開始時にランダムで決定）。 */
  private human: Player = 'black';
  private lastMode: ModeChoice | null = null;
  private selectedCard: number | null = null;
  private tacticsMode: TacticsId | null = null;
  private lastPlaced: number | null = null;
  private locked = false;
  private cpuThinking = false;
  private message = '';
  /** タイトルに戻ったら進行中の非同期処理（CPU 手番・再生）を打ち切るための世代番号。 */
  private generation = 0;
  /** RTA 計測（開始時刻と終了時の確定タイム）。 */
  private rtaStart: number | null = null;
  private rtaFinal: number | null = null;
  private rtaTimer: number | null = null;

  private readonly board: BoardView;
  private readonly hud: HudView;
  private readonly title: TitleView;
  private readonly gameEl: HTMLElement;
  private readonly overlayEl: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly sound: SoundManager,
    private readonly storage: GameStorage,
  ) {
    this.board = new BoardView((pos) => this.onCellClick(pos));
    this.hud = new HudView((a) => this.onHudAction(a));
    this.title = new TitleView(root, storage, sound, (c) => this.startGame(c), () => this.toggleSound());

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
    this.stopRtaTimer();
    this.state = null;
    this.title.show('menu');
  }

  // -------------------------------------------------------------------------
  // ゲーム開始・描画
  // -------------------------------------------------------------------------

  startGame(choice: ModeChoice): void {
    this.generation++;
    this.lastMode = choice;
    // CPU 対戦は先手・後手をランダムに。二人対戦は黒（先手）から
    this.human = choice.kind === 'local' || Math.random() < 0.5 ? 'black' : 'white';
    const cpuPlayer = opponentOf(this.human);
    const mode: GameMode =
      choice.kind === 'vs_cpu' ? { kind: 'vs_cpu', difficulty: choice.difficulty, cpuPlayer }
      : choice.kind === 'rta' ? { kind: 'rta', cpuPlayer }
      : { kind: 'local' };
    const ruleset = choice.kind === 'rta' ? RTA_RULESET : choice.ruleset;
    this.state = createGame({ mode, ruleset, seed: (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0 });
    this.selectedCard = null;
    this.tacticsMode = null;
    this.lastPlaced = null;
    this.locked = false;
    this.cpuThinking = false;
    this.message =
      choice.kind === 'local' ? '黒（先手）の番です'
      : this.human === 'black' ? 'あなたは黒（先手）です'
      : 'あなたは白（後手）です。CPU から始めます';
    this.overlayEl.className = 'overlay hidden';
    // タイトルと同じ背景を暗く敷き、画面が切り替わっても同じ世界観にする
    this.root.innerHTML = sceneBgHtml('game');
    this.root.append(this.gameEl, this.overlayEl);
    this.gameEl.dataset.ruleset = ruleset;

    this.stopRtaTimer();
    this.rtaStart = null;
    this.rtaFinal = null;
    if (choice.kind === 'rta') {
      this.rtaStart = performance.now();
      this.rtaTimer = window.setInterval(() => this.hud.setTimer(this.rtaElapsed() ?? 0), 50);
    }

    this.autoSelectCard();
    this.render();

    // CPU が先手なら CPU から
    if (isCpuPlayer(this.state, this.state.currentPlayer)) {
      const gen = this.generation;
      void (async () => {
        await this.runCpuTurns(gen);
        if (gen === this.generation) this.finishOrPrompt();
      })();
    }
  }

  private rtaElapsed(): number | null {
    if (this.rtaFinal !== null) return this.rtaFinal;
    return this.rtaStart === null ? null : performance.now() - this.rtaStart;
  }

  private stopRtaTimer(): void {
    if (this.rtaTimer !== null) window.clearInterval(this.rtaTimer);
    this.rtaTimer = null;
  }

  private isLocal(): boolean {
    return this.state?.mode.kind === 'local';
  }

  /** 手札を見せて操作させるプレイヤー（二人対戦では手番側）。 */
  private viewer(): Player {
    return this.isLocal() && this.state ? this.state.currentPlayer : this.human;
  }

  private humanCanAct(): boolean {
    return !!this.state && this.state.status === 'playing' && this.state.currentPlayer === this.viewer() && !this.locked;
  }

  private playableCards(): Set<number> {
    if (!this.state || this.state.currentPlayer !== this.viewer()) return new Set();
    return new Set(getCurrentLegalMoves(this.state).filter((o) => o.moves.length > 0).map((o) => o.handIndex));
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
    return { placeable, targets, lastPlaced: this.lastPlaced, interactive };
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
    const local = this.isLocal();
    this.hud.render({
      state: s,
      viewer: this.viewer(),
      order: local ? ['black', 'white'] : [this.human, opponentOf(this.human)],
      names: local ? { black: '黒', white: '白' } : ({ [this.human]: 'あなた', [opponentOf(this.human)]: 'CPU' } as Record<Player, string>),
      cpuPlayer: local ? null : opponentOf(this.human),
      selectedCard: this.selectedCard,
      tacticsMode: this.tacticsMode,
      locked: this.locked || s.currentPlayer !== this.viewer(),
      cpuThinking: this.cpuThinking,
      message: this.message,
      playableCards: this.playableCards(),
      muted: this.sound.isMuted(),
      rtaMs: this.rtaElapsed(),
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
    if (RULESETS[this.state.ruleset].tacticsEnabled && ['1', '2', '3'].includes(e.key) && this.tacticsMode === null) {
      this.onHudAction({ type: 'card', index: Number(e.key) - 1 });
    }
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
    this.storage.saveSettings({ ...this.storage.loadSettings(), muted: this.sound.isMuted() });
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
        this.message = `${this.nameOf(ev.player)}：${TACTICS_LABEL[ev.action.id]}`;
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
        // RTA はここで計測を止める（結果画面の表示待ちを含めない）
        if (this.rtaStart !== null && this.rtaFinal === null) {
          this.rtaFinal = performance.now() - this.rtaStart;
          this.stopRtaTimer();
        }
        return;
      case 'turn_changed':
      case 'card_drawn':
        return;
      default:
        return this.board.playEvent(ev, this.sound);
    }
  }

  private nameOf(p: Player): string {
    if (this.isLocal()) return PLAYER_LABEL[p];
    return p === this.human ? 'あなた' : `CPU（${PLAYER_LABEL[p]}）`;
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
    if (this.isLocal()) this.selectedCard = null; // 手札が入れ替わるので選択をリセット
    this.autoSelectCard();
    const you = this.isLocal() ? `${PLAYER_LABEL[s.currentPlayer]}の番です` : `あなたの番です（${PLAYER_LABEL[this.human]}）`;
    this.message = this.message.includes('パス') ? `${this.message}。${you}` : you;
    this.render();
  }

  private showResult(s: GameState): void {
    const result = s.result!;
    const counts = countStones(s.board);
    const me = this.human;
    const opp = opponentOf(me);
    const local = s.mode.kind === 'local';
    const outcome: RtaRecord['result'] = result.winner === 'draw' ? 'draw' : result.winner === me ? 'win' : 'lose';
    const title = local
      ? result.winner === 'draw' ? '引き分け' : `${PLAYER_LABEL[result.winner]}の勝ち`
      : { win: '勝ち', lose: '負け', draw: '引き分け' }[outcome];
    const label = (p: Player) => (local ? PLAYER_LABEL[p] : p === me ? `あなた（${PLAYER_LABEL[p]}）` : `CPU（${PLAYER_LABEL[p]}）`);
    const [first, second] = local ? (['black', 'white'] as const) : ([me, opp] as const);
    const reason = { no_moves: '両者とも置ける場所がなくなりました', board_full: '盤面が埋まりました' }[result.reason];

    let rta = '';
    if (s.mode.kind === 'rta') {
      const timeMs = this.rtaElapsed() ?? 0;
      const { rank } = this.storage.addRtaRecord({
        timeMs,
        result: outcome,
        stones: counts[me],
        opponentStones: counts[opp],
        date: new Date().toISOString(),
      });
      rta = `
        <div class="result-time">${formatTime(timeMs)}</div>
        <p class="result-rank">${rank ? `自己ベスト ${rank} 位` : '記録の上位 5 件には入りませんでした'}</p>`;
    }
    this.sound.gameOver(local || outcome !== 'lose');
    this.overlayEl.innerHTML = `
      <div class="result" role="dialog" aria-label="結果">
        <p class="result-mode">${modeLabel(s)}</p>
        <h2 class="result-title">${title}</h2>
        ${rta}
        <p class="result-count">
          <span>${label(first)}<b>${counts[first]}</b></span>
          <span>${label(second)}<b>${counts[second]}</b></span>
        </p>
        <p class="result-reason">${reason}</p>
        <div class="result-actions">
          <button type="button" class="btn primary" data-action="retry">もう一度</button>
          <button type="button" class="btn" data-action="title">タイトルへ</button>
        </div>
      </div>`;
    this.overlayEl.className = 'overlay';
    this.message = 'ゲーム終了';
    this.render();
  }
}

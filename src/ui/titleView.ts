/**
 * タイトル画面と、そこから入るサブ画面（CPU 対戦・二人対戦・遊び方・設定）。
 * 背景は public/title-bg-landscape.jpg（横長画面）と public/title-bg-portrait.jpg（縦長画面）を画面の向きで切り替える。
 * 画像が無ければ暗いグラデーションで代用する。
 */
import { MAX_MP } from '../config/constants';
import type { CpuDifficulty, Ruleset } from '../core/types';
import { formatTime, type GameStorage } from '../storage/storage';
import type { SoundManager } from '../audio/sound';


export type ModeChoice =
  | { readonly kind: 'vs_cpu'; readonly difficulty: CpuDifficulty; readonly ruleset: Ruleset }
  | { readonly kind: 'rta' }
  | { readonly kind: 'local'; readonly ruleset: Ruleset };

export type TitleScreen = 'menu' | 'cpu' | 'pvp' | 'howto' | 'settings';

/**
 * 背景画像（Vite の public/ に置く）。
 * CSS カスタムプロパティ内の相対 URL は参照するスタイルシート基準で解決されてしまうため、
 * BASE_URL（base: './' のサブパス配信にも対応）から絶対 URL にしてから渡す。
 */
const bgUrl = (file: string) => new URL(`${import.meta.env.BASE_URL}${file}`, document.baseURI).href;
const BG_LANDSCAPE = bgUrl('title-bg-landscape.jpg');
const BG_PORTRAIT = bgUrl('title-bg-portrait.jpg');

/** タイトルと対局画面で共通の背景（画面の向きで画像を切り替える）。 */
export function sceneBgHtml(variant: 'title' | 'game'): string {
  return `<div class="scene-bg scene-bg--${variant}" aria-hidden="true" style="--bg-landscape: url('${BG_LANDSCAPE}'); --bg-portrait: url('${BG_PORTRAIT}')"></div>`;
}

export class TitleView {
  private screen: TitleScreen = 'menu';

  constructor(
    private readonly root: HTMLElement,
    private readonly storage: GameStorage,
    private readonly sound: SoundManager,
    private readonly onStart: (choice: ModeChoice) => void,
    private readonly onToggleSound: () => void,
  ) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isShown() && this.screen !== 'menu') this.show('menu');
    });
  }

  private isShown(): boolean {
    return !!this.root.querySelector('.title-screen');
  }

  show(screen: TitleScreen = 'menu'): void {
    this.screen = screen;
    const body = screen === 'menu' ? this.menuHtml() : this.subHtml(screen);
    this.root.innerHTML = `
      <div class="title-screen" data-screen="${screen}">
        ${sceneBgHtml('title')}
        ${body}
        <footer class="title-ver">ver ${__APP_VERSION__}</footer>
      </div>`;
    this.bind();
    // 画面切り替え時は最初の操作対象にフォーカス（キーボード操作のため）
    this.root.querySelector<HTMLElement>('[data-go], [data-start], [data-back]')?.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------------

  private menuHtml(): string {
    const item = (go: TitleScreen, label: string) => `<button type="button" class="menu-item" data-go="${go}">${label}</button>`;
    return `
      <main class="title-main">
        <h1 class="title-logo">リバーシ<span>DX</span></h1>
        <nav class="title-menu" aria-label="メインメニュー">
          ${item('cpu', 'CPU対戦')}
          ${item('pvp', '二人対戦')}
          ${item('howto', '遊び方')}
          ${item('settings', '設定')}
        </nav>
      </main>`;
  }

  private subHtml(screen: Exclude<TitleScreen, 'menu'>): string {
    const heading = { cpu: 'CPU対戦', pvp: '二人対戦', howto: '遊び方', settings: '設定' }[screen];
    const content = { cpu: () => this.cpuHtml(), pvp: () => this.pvpHtml(), howto: () => this.howtoHtml(), settings: () => this.settingsHtml() }[screen]();
    return `
      <main class="title-sub">
        <p class="sub-logo">リバーシ<span>DX</span></p>
        <section class="sub-panel" aria-labelledby="sub-heading">
          <div class="sub-head">
            <h1 id="sub-heading" class="sub-heading">${heading}</h1>
            <button type="button" class="btn back" data-back>← 戻る</button>
          </div>
          ${content}
        </section>
      </main>`;
  }

  private rulesetPicker(): string {
    const current = this.storage.loadSettings().ruleset;
    const btn = (id: Ruleset, name: string, desc: string) => `
      <button type="button" role="radio" aria-checked="${current === id}" class="seg${current === id ? ' on' : ''}" data-ruleset="${id}">
        <span class="seg-name">${name}</span><span class="seg-desc">${desc}</span>
      </button>`;
    return `
      <h2 class="label">ルール</h2>
      <div class="segmented" role="radiogroup" aria-label="ルール">
        ${btn('dx', 'DX', '特殊石とタクティクスあり')}
        ${btn('classic', '通常', '標準のリバーシ')}
      </div>`;
  }

  private modeBtn(start: string, name: string, desc: string, primary = false): string {
    return `
      <button type="button" class="mode${primary ? ' primary' : ''}" data-start="${start}">
        <span class="mode-name">${name}</span><span class="mode-desc">${desc}</span><span class="mode-go" aria-hidden="true">はじめる →</span>
      </button>`;
  }

  private cpuHtml(): string {
    const records = this.storage.loadRtaRecords();
    const rows = records.length
      ? records
          .map(
            (r, i) => `
              <tr><td class="rank">${i + 1}</td><td class="time">${formatTime(r.timeMs)}</td>
              <td>${{ win: '勝ち', lose: '負け', draw: '引分' }[r.result]} ${r.stones}–${r.opponentStones}</td>
              <td class="date">${r.date.slice(0, 10)}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="4" class="none">まだ記録がありません</td></tr>';
    return `
      <div class="sub-sec">${this.rulesetPicker()}</div>
      <div class="sub-sec">
        <h2 class="label">相手</h2>
        <div class="modes">
          ${this.modeBtn('easy', 'Easy', 'ランダムに打つ相手')}
          ${this.modeBtn('normal', 'Normal', '角と連鎖を読む相手')}
          ${this.modeBtn('hard', 'Hard', '数手先まで読み、タクティクスも使いこなす相手')}
        </div>
        <p class="note">先手（黒）・後手（白）は開始時にランダムで決まります。</p>
      </div>
      <div class="sub-sec">
        <h2 class="label">RTA</h2>
        <div class="modes">
          ${this.modeBtn('rta', 'RTA', '開始から終局までのタイムを競う（勝敗は問わない）', true)}
        </div>
        <p class="note">条件は DX ルール・CPU Easy で固定です。</p>
        <table class="records">
          <thead><tr><th>#</th><th>タイム</th><th>結果</th><th>日付</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  private pvpHtml(): string {
    return `
      <div class="sub-sec">${this.rulesetPicker()}</div>
      <div class="sub-sec">
        <div class="modes">${this.modeBtn('local', '対局開始', '1 台の端末で交互に操作します', true)}</div>
        <p class="note">黒が先手です。手札とタクティクスは手番のプレイヤーのものが表示されます。</p>
      </div>`;
  }

  private howtoHtml(): string {
    return `
      <div class="sub-sec">
        <h2 class="label">基本（共通）</h2>
        <dl class="rules-list">
          <dt>置き方</dt><dd>相手の石を自分の石で挟める場所に置き、挟んだ石を裏返します。</dd>
          <dt>パス</dt><dd>置ける場所がないときは自動でパスします。両者とも置けなくなるか、盤面が埋まると終局です。</dd>
          <dt>勝敗</dt><dd>終局時に石の多い方の勝ちです。</dd>
        </dl>
      </div>
      <div class="sub-sec">
        <h2 class="label">DX ルール</h2>
        <dl class="rules-list">
          <dt>手札</dt><dd>3 枚の手札から石を選んで置きます。使った石は補充されます。</dd>
          <dt>ボム石</dt><dd>
            裏返ると爆発し、周囲 8 マスにある<b>相手の石</b>を裏返します。
            巻き込まれた石がボム石なら、それもさらに爆発します（連鎖）。巻き込まれた石がロック石の場合は、裏返らずにヒビが入ります（ロック石の説明を参照）。
            爆発した側の石は影響を受けません。<b>自分のボム石を相手に裏返されると、周りの自分の石がまとめて取られる</b>ので注意しましょう。
          </dd>
          <dt>ロック石</dt><dd>
            1 回目に相手の石に挟まれたり爆発に巻き込まれたりしたときは、裏返らずにヒビが入るだけで済みます。ただし、ヒビが入った状態でもう一度挟まれたり爆発に巻き込まれた場合は裏返ります。
            裏返った後はヒビが入った状態のまま（通常石と同じ）です。
          </dd>
          <dt>クロス石</dt><dd>置いたとき、上下左右に接する相手の石も裏返します。</dd>
          <dt>MP</dt><dd>開始時に ${MAX_MP}。ゲーム中は増えません。石を置く前に 1 ターン 1 回、タクティクスに使えます。</dd>
          <dt>起爆</dt><dd>自分のボム石を自分の手で爆発させ、周囲 8 マスの相手の石を裏返します。ロック石はヒビが入り、相手のボム石は連鎖して爆発します。爆発したボム石は通常の石になります（MP 5）。</dd>
          <dt>強化</dt><dd>自分の石をロック石にする。ヒビの修復にも利用できます（MP 3）。</dd>
          <dt>解除</dt><dd>相手の特殊石を通常の石に戻します（MP 3）。</dd>
          <dt>手札交換</dt><dd>手札 3 枚を引き直します（MP 2）。</dd>
        </dl>
      </div>`;
  }

  private settingsHtml(): string {
    const muted = this.sound.isMuted();
    const btn = (on: boolean, name: string) => `
      <button type="button" role="radio" aria-checked="${muted !== on}" class="seg${muted !== on ? ' on' : ''}" data-sound="${on ? 'on' : 'off'}">
        <span class="seg-name">${name}</span>
      </button>`;
    return `
      <div class="sub-sec">
        <h2 class="label">サウンド</h2>
        <div class="segmented" role="radiogroup" aria-label="サウンド">${btn(true, 'オン')}${btn(false, 'オフ')}</div>
      </div>`;
  }

  // -------------------------------------------------------------------------

  private bind(): void {
    const on = (sel: string, fn: (el: HTMLElement) => void) =>
      this.root.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => fn(el)));

    on('[data-go]', (el) => {
      this.sound.select();
      this.show(el.dataset.go as TitleScreen);
    });
    on('[data-back]', () => {
      this.sound.select();
      this.show('menu');
    });
    on('[data-ruleset]', (el) => {
      this.storage.saveSettings({ ...this.storage.loadSettings(), ruleset: el.dataset.ruleset === 'classic' ? 'classic' : 'dx' });
      this.sound.select();
      this.show(this.screen);
    });
    on('[data-sound]', (el) => {
      const wantOn = el.dataset.sound === 'on';
      if (wantOn === this.sound.isMuted()) this.onToggleSound();
      this.sound.select();
      this.show(this.screen);
    });
    on('[data-start]', (el) => {
      const key = el.dataset.start;
      const ruleset = this.storage.loadSettings().ruleset;
      this.sound.select();
      if (key === 'rta') this.onStart({ kind: 'rta' });
      else if (key === 'local') this.onStart({ kind: 'local', ruleset });
      else this.onStart({ kind: 'vs_cpu', difficulty: key === 'hard' ? 'hard' : key === 'normal' ? 'normal' : 'easy', ruleset });
    });
  }
}

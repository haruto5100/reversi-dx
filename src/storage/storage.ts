/**
 * 永続化の抽象化。将来のファイル保存・Steam Cloud 移行時は StorageAdapter の実装を差し替えるだけで済む。
 */

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** メモリ上のみ（テスト用、localStorage が使えない環境のフォールバック）。 */
export class MemoryStorageAdapter implements StorageAdapter {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

/** 最小限の Web Storage 互換インターフェース（DOM 型に依存しないため自前定義）。 */
interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage 実装。プライベートモード等で例外が出ても落ちない。 */
export class LocalStorageAdapter implements StorageAdapter {
  constructor(private readonly storage: WebStorageLike) {}
  getItem(key: string): string | null {
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }
  setItem(key: string, value: string): void {
    try {
      this.storage.setItem(key, value);
    } catch {
      /* 容量超過・アクセス拒否は無視（ゲーム進行を止めない） */
    }
  }
  removeItem(key: string): void {
    try {
      this.storage.removeItem(key);
    } catch {
      /* noop */
    }
  }
}

/** 利用可能なら localStorage、無理ならメモリ。 */
export function createDefaultStorage(): StorageAdapter {
  try {
    const ls = (globalThis as { localStorage?: WebStorageLike }).localStorage;
    if (ls) {
      const probe = '__reversi_dx_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return new LocalStorageAdapter(ls);
    }
  } catch {
    /* fallthrough */
  }
  return new MemoryStorageAdapter();
}

// ---------------------------------------------------------------------------
// ゲーム固有の保存データ
// ---------------------------------------------------------------------------

const KEY_PREFIX = 'reversi-dx:v1:';
const HIGH_SCORE_KEY = `${KEY_PREFIX}highscores`;
const SETTINGS_KEY = `${KEY_PREFIX}settings`;
export const HIGH_SCORE_LIMIT = 5;

export interface HighScoreEntry {
  readonly score: number;
  readonly stones: number;
  readonly maxCombo: number;
  /** ISO 8601 */
  readonly date: string;
}

export interface Settings {
  readonly muted: boolean;
}

const DEFAULT_SETTINGS: Settings = { muted: false };

function isHighScoreEntry(v: unknown): v is HighScoreEntry {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.score === 'number' && typeof o.stones === 'number' && typeof o.maxCombo === 'number' && typeof o.date === 'string';
}

function readJson(storage: StorageAdapter, key: string): unknown {
  const raw = storage.getItem(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export class GameStorage {
  constructor(private readonly storage: StorageAdapter) {}

  loadHighScores(): HighScoreEntry[] {
    const data = readJson(this.storage, HIGH_SCORE_KEY);
    if (!Array.isArray(data)) return [];
    return data.filter(isHighScoreEntry).sort((a, b) => b.score - a.score).slice(0, HIGH_SCORE_LIMIT);
  }

  /** 記録を追加し、ランクイン順位（1 始まり。圏外なら null）を返す。 */
  addHighScore(entry: HighScoreEntry): { rank: number | null; list: HighScoreEntry[] } {
    const merged = [...this.loadHighScores(), entry].sort((a, b) => b.score - a.score);
    const list = merged.slice(0, HIGH_SCORE_LIMIT);
    const idx = list.indexOf(entry);
    this.storage.setItem(HIGH_SCORE_KEY, JSON.stringify(list));
    return { rank: idx >= 0 ? idx + 1 : null, list };
  }

  loadSettings(): Settings {
    const data = readJson(this.storage, SETTINGS_KEY);
    if (data && typeof data === 'object' && typeof (data as { muted?: unknown }).muted === 'boolean') {
      return { ...DEFAULT_SETTINGS, muted: (data as { muted: boolean }).muted };
    }
    return DEFAULT_SETTINGS;
  }

  saveSettings(settings: Settings): void {
    this.storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }
}

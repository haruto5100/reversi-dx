import { RTA_RECORD_LIMIT } from '../config/constants';
import type { Ruleset } from '../core/types';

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
const RTA_KEY = `${KEY_PREFIX}rta`;
const SETTINGS_KEY = `${KEY_PREFIX}settings`;

export interface RtaRecord {
  /** 開始から終局までの経過時間（ミリ秒）。 */
  readonly timeMs: number;
  /** プレイヤーから見た結果。 */
  readonly result: 'win' | 'lose' | 'draw';
  /** 終局時の石数（自分 / 相手）。 */
  readonly stones: number;
  readonly opponentStones: number;
  /** ISO 8601 */
  readonly date: string;
}

export interface Settings {
  readonly muted: boolean;
  /** タイトルで最後に選んだルール。 */
  readonly ruleset: Ruleset;
}

const DEFAULT_SETTINGS: Settings = { muted: false, ruleset: 'dx' };

function isRtaRecord(v: unknown): v is RtaRecord {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.timeMs === 'number' && Number.isFinite(o.timeMs) &&
    (o.result === 'win' || o.result === 'lose' || o.result === 'draw') &&
    typeof o.stones === 'number' && typeof o.opponentStones === 'number' && typeof o.date === 'string'
  );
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

  /** RTA の記録（速い順、上位 RTA_RECORD_LIMIT 件）。 */
  loadRtaRecords(): RtaRecord[] {
    const data = readJson(this.storage, RTA_KEY);
    if (!Array.isArray(data)) return [];
    return data.filter(isRtaRecord).sort((a, b) => a.timeMs - b.timeMs).slice(0, RTA_RECORD_LIMIT);
  }

  /** 記録を追加し、順位（1 始まり。圏外なら null）を返す。 */
  addRtaRecord(record: RtaRecord): { rank: number | null; list: RtaRecord[] } {
    const list = [...this.loadRtaRecords(), record].sort((a, b) => a.timeMs - b.timeMs).slice(0, RTA_RECORD_LIMIT);
    const idx = list.indexOf(record);
    this.storage.setItem(RTA_KEY, JSON.stringify(list));
    return { rank: idx >= 0 ? idx + 1 : null, list };
  }

  loadSettings(): Settings {
    const data = readJson(this.storage, SETTINGS_KEY);
    if (!data || typeof data !== 'object') return DEFAULT_SETTINGS;
    const o = data as Record<string, unknown>;
    return {
      muted: typeof o.muted === 'boolean' ? o.muted : DEFAULT_SETTINGS.muted,
      ruleset: o.ruleset === 'dx' || o.ruleset === 'classic' ? o.ruleset : DEFAULT_SETTINGS.ruleset,
    };
  }

  saveSettings(settings: Settings): void {
    this.storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }
}

/** ミリ秒を「m:ss.cc」形式にする（RTA 表示用）。 */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 10));
  const cs = total % 100;
  const sec = Math.floor(total / 100) % 60;
  const min = Math.floor(total / 6000);
  return `${min}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

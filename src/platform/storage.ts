import { createSaveFile, parseAndValidateSave } from '../engine/save';
import type { GameState, SaveFile } from '../engine/types';

export interface AudioSettings {
  muteAll: boolean;
  music: boolean;
  sfx: boolean;
  vibration: boolean;
}

export interface SaveSlotMeta {
  slotId: string;
  year: number;
  season: number;
  elapsed: number;
  civilians: number;
  civGrain: number;
  savedAt: string;
  save: SaveFile;
}

const DB_NAME = 'yuan-1351-saves';
const DB_VERSION = 1;
const STORE_NAME = 'autosaves';
const MAX_SLOTS = 3;
const AUDIO_SETTINGS_KEY = 'yuan-1351-audio-settings';
const FALLBACK_SAVE_KEY = 'yuan-1351-autosaves-fallback';

let persistedRequested = false;

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  muteAll: false,
  music: true,
  sfx: true,
  vibration: true,
};

export function loadAudioSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(AUDIO_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muteAll: Boolean(parsed.muteAll),
      music: parsed.music !== false,
      sfx: parsed.sfx !== false,
      vibration: parsed.vibration !== false,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(settings: AudioSettings): void {
  try {
    window.localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slotId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function makeSlotMeta(save: SaveFile): SaveSlotMeta {
  return {
    slotId: `s-${save.state.elapsed}-${save.savedAt}`,
    year: save.state.year,
    season: save.state.season,
    elapsed: save.state.elapsed,
    civilians: save.state.civilians,
    civGrain: Math.round(save.state.stock.civ_grain),
    savedAt: save.savedAt,
    save,
  };
}

export async function saveAutoSlot(state: GameState): Promise<SaveSlotMeta[]> {
  const save = createSaveFile(state, new Date().toISOString());
  const meta = makeSlotMeta(save);

  try {
    const db = await openDb();
    const existing = await new Promise<SaveSlotMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SaveSlotMeta[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    const sorted = [meta, ...existing.filter((x) => x.elapsed !== meta.elapsed || x.savedAt !== meta.savedAt)]
      .sort((a, b) => (b.savedAt > a.savedAt ? 1 : b.savedAt < a.savedAt ? -1 : b.elapsed - a.elapsed))
      .slice(0, MAX_SLOTS);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const item of sorted) store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();

    if (!persistedRequested && navigator.storage && typeof navigator.storage.persist === 'function') {
      persistedRequested = true;
      navigator.storage.persist().catch(() => {});
    }
    return sorted;
  } catch {
    // Fallback to localStorage if IndexedDB blocked (e.g. private mode)
    const prev = loadFallbackSlots();
    const next = [meta, ...prev].slice(0, MAX_SLOTS);
    try {
      window.localStorage.setItem(FALLBACK_SAVE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    return next;
  }
}

function loadFallbackSlots(): SaveSlotMeta[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_SAVE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SaveSlotMeta[];
  } catch {
    return [];
  }
}

export async function listAutoSlots(): Promise<SaveSlotMeta[]> {
  try {
    const db = await openDb();
    const items = await new Promise<SaveSlotMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SaveSlotMeta[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items
      .sort((a, b) => (b.savedAt > a.savedAt ? 1 : b.savedAt < a.savedAt ? -1 : b.elapsed - a.elapsed))
      .slice(0, MAX_SLOTS);
  } catch {
    return loadFallbackSlots();
  }
}

export function exportSaveToFile(state: GameState): void {
  const save = createSaveFile(state, new Date().toISOString());
  const blob = new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `yuan-save-${state.year}-s${state.season + 1}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importSaveFromFile(file: File): Promise<{ ok: true; state: GameState; dataHashMismatch: boolean } | { ok: false; error: string }> {
  const text = await file.text();
  const parsed = parseAndValidateSave(text);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return { ok: true, state: parsed.save.state, dataHashMismatch: parsed.dataHashMismatch };
}

import type {
  AudioClip,
  AudioEffects,
  AudioSourceType,
  LyricLine,
} from "@/types/audio";

export interface SavedProjectSnapshot {
  sourceType: Exclude<AudioSourceType, null>;
  audioBlob: Blob;
  audioExt: string;
  title: string;
  duration: number;
  startTime: number;
  endTime: number;
  lockedDuration: number | null;
  clips: AudioClip[];
  audioEffects: AudioEffects;
  includeLyrics: boolean;
  autoAdjustToTrim: boolean;
  excludeOutsideTrim: boolean;
  includeWordTimings: boolean;
  rawLyricsText: string;
  lyrics: LyricLine[];
  savedAt: number;
}

const DB_NAME = "wavecut-project-db";
const DB_VERSION = 1;
const STORE_NAME = "projects";
const KEY = "latest";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveProjectSnapshot(snapshot: SavedProjectSnapshot): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(snapshot, KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadProjectSnapshot(): Promise<SavedProjectSnapshot | null> {
  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(KEY);
      req.onsuccess = () => {
        db.close();
        const result = req.result as SavedProjectSnapshot | undefined;
        if (!result || !(result.audioBlob instanceof Blob)) {
          resolve(null);
          return;
        }
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearProjectSnapshot(): Promise<void> {
  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

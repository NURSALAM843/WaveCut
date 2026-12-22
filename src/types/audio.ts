export type AudioSourceType = "local" | "youtube" | null;

export type AudioExportFormat = "mp3" | "wav";

export type LyricExportFormat = "lrc" | "srt" | "vtt" | "ass" | "json";

export interface LyricWord {
  word: string;
  start: number;
  end: number;
}

export interface LyricLine {
  id: string;
  text: string;
  time: number | null;
  words?: LyricWord[];
}

export interface SyncedLyricItem {
  time: number;
  endTime?: number;
  text: string;
  words?: LyricWord[];
}

export interface SeekRequest {
  time: number;
  nonce: number;
}

export interface AudioEffects {
  fadeInSec: number;
  fadeOutSec: number;
  normalizeLoudness: boolean;
  gainDb: number;
  playbackSpeed: number;
  pitchSemitones: number;
}

export interface AudioClip {
  id: string;
  name: string;
  startTime: number;
  endTime: number;
}

export type CanvasAspectRatio = "9:16" | "1:1" | "16:9";

export type CanvasThemeId = "studio-dark" | "copper-warm" | "paper-light";

export const DEFAULT_AUDIO_EFFECTS: AudioEffects = {
  fadeInSec: 0,
  fadeOutSec: 0,
  normalizeLoudness: false,
  gainDb: 0,
  playbackSpeed: 1,
  pitchSemitones: 0,
};

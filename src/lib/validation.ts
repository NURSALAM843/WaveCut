export const ALLOWED_AUDIO_EXTENSIONS = [".mp3", ".wav", ".m4a", ".ogg"] as const;

export const ALLOWED_AUDIO_MIMES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/ogg",
  "application/ogg",
] as const;

export const MAX_LOCAL_FILE_SIZE_BYTES = 50 * 1024 * 1024;
export const MAX_YOUTUBE_DURATION_SECONDS = 15 * 60;
export const MIN_TRIM_DURATION_SECONDS = 0.2;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

export type FileValidationResult =
  | { valid: true; ext: string }
  | { valid: false; error: string };

export function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot === -1) return "";
  return filename.slice(dot).toLowerCase();
}

export function validateLocalAudioFile(file: File): FileValidationResult {
  const ext = getFileExtension(file.name);
  const extAllowed = (ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
  const mimeAllowed =
    !file.type || (ALLOWED_AUDIO_MIMES as readonly string[]).includes(file.type.toLowerCase());

  if (!extAllowed || !mimeAllowed) {
    return {
      valid: false,
      error: `Format file tidak didukung (${ext || file.type || "tidak dikenal"}). Gunakan .mp3, .wav, .m4a, atau .ogg.`,
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: "File audio kosong dan tidak dapat diputar.",
    };
  }

  if (file.size > MAX_LOCAL_FILE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Ukuran file ${sizeMb} MB melebihi batas maksimum 50 MB.`,
    };
  }

  return { valid: true, ext: ext.replace(".", "") };
}

export type YouTubeValidationResult =
  | { valid: true; normalizedUrl: string; videoId: string }
  | { valid: false; error: string };

export function validateYouTubeUrl(rawUrl: string): YouTubeValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: "Masukkan URL YouTube terlebih dahulu.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: "Format URL tidak valid. Contoh: https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      valid: false,
      error: "URL harus menggunakan protokol http atau https.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      error: "URL harus berasal dari youtube.com, music.youtube.com, atau youtu.be.",
    };
  }

  let videoId = "";
  if (host === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
  } else if (parsed.pathname === "/watch") {
    videoId = parsed.searchParams.get("v") ?? "";
  } else if (parsed.pathname.startsWith("/shorts/")) {
    videoId = parsed.pathname.split("/")[2] ?? "";
  } else if (parsed.pathname.startsWith("/embed/")) {
    videoId = parsed.pathname.split("/")[2] ?? "";
  }

  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return {
      valid: false,
      error: "ID video YouTube tidak valid (harus 11 karakter).",
    };
  }

  return {
    valid: true,
    normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
    videoId,
  };
}

export function sanitizeFilename(name: string): string {
  const base = name
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);

  return base || "wavecut-clip";
}

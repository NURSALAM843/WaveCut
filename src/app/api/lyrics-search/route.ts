import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

interface LrclibRawResult {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface LyricsSearchResult {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  hasSynced: boolean;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const durationRaw = Number(request.nextUrl.searchParams.get("duration") ?? 0);
  const targetDuration = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0;

  if (!q) {
    return NextResponse.json(
      { error: "Masukkan judul lagu atau nama artis untuk mencari lirik." },
      { status: 400 }
    );
  }

  if (q.length > 160) {
    return NextResponse.json(
      { error: "Kata kunci pencarian terlalu panjang (maksimum 160 karakter)." },
      { status: 400 }
    );
  }

  const endpoint = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;

  try {
    const response = await fetch(endpoint, {
      headers: {
        "User-Agent": "WaveCut/1.0 (https://github.com/wavecut-local)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Layanan LRCLIB mengembalikan status ${response.status}. Coba lagi nanti.` },
        { status: 502 }
      );
    }

    const raw = (await response.json()) as LrclibRawResult[];
    if (!Array.isArray(raw)) {
      return NextResponse.json({ results: [] });
    }

    const mapped: LyricsSearchResult[] = raw
      .map((item) => {
        const synced = item.syncedLyrics?.trim() || null;
        const plain = item.plainLyrics?.trim() || null;
        return {
          id: item.id,
          trackName: item.trackName?.trim() || "Tanpa Judul",
          artistName: item.artistName?.trim() || "Artis Tidak Diketahui",
          albumName: item.albumName?.trim() || "",
          duration: Number.isFinite(item.duration) ? Number(item.duration) : 0,
          syncedLyrics: synced,
          plainLyrics: plain,
          hasSynced: Boolean(synced),
        };
      })
      .filter((item) => item.syncedLyrics || item.plainLyrics);

    mapped.sort((a, b) => {
      if (a.hasSynced !== b.hasSynced) {
        return a.hasSynced ? -1 : 1;
      }
      if (targetDuration > 0 && a.duration > 0 && b.duration > 0) {
        return Math.abs(a.duration - targetDuration) - Math.abs(b.duration - targetDuration);
      }
      return 0;
    });

    return NextResponse.json({ results: mapped.slice(0, 8) });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return NextResponse.json(
        { error: "Waktu tunggu koneksi ke LRCLIB habis. Periksa koneksi internet lalu coba lagi." },
        { status: 504 }
      );
    }
    const reason = error instanceof Error ? error.message : "Koneksi gagal.";
    return NextResponse.json(
      { error: `Tidak dapat menghubungi database lirik LRCLIB: ${reason}` },
      { status: 502 }
    );
  }
}

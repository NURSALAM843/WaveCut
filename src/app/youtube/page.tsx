import type { Metadata } from "next";
import { StudioFooter } from "@/components/StudioFooter";
import { StudioHeader } from "@/components/StudioHeader";
import { YouTubeDownloader } from "@/components/YouTubeDownloader";

export const metadata: Metadata = {
  title: "Download Audio YouTube | WaveCut",
  description:
    "Ekstrak dan unduh audio dari URL YouTube dalam format MP3 (192/320 kbps) atau WAV (16-bit PCM), lalu kirim langsung ke meja potong WaveCut.",
};

export default function YouTubePage() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <StudioHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <section className="max-w-2xl space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl leading-tight">
            Download Audio dari YouTube
          </h1>
          <p className="text-sm text-muted-foreground sm:text-base leading-relaxed">
            Periksa detail video, pilih format MP3 atau WAV, putar pratinjau hasil ekstraksi, lalu unduh atau lanjutkan langsung ke menu Potong Lagu.
          </p>
        </section>

        <YouTubeDownloader />
      </main>

      <StudioFooter />
    </div>
  );
}

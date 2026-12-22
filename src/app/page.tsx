import { AudioInputPanel } from "@/components/AudioInputPanel";
import { AudioTrimmer } from "@/components/AudioTrimmer";
import { ExportPanel } from "@/components/ExportPanel";
import { LyricSyncer } from "@/components/LyricSyncer";
import { ProjectPersistence } from "@/components/ProjectPersistence";
import { StudioFooter } from "@/components/StudioFooter";
import { StudioHeader } from "@/components/StudioHeader";
import { WorkflowStatusBar } from "@/components/WorkflowStatusBar";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <ProjectPersistence />
      <StudioHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {/* Asymmetric Masthead: Identity & Status + Compact Input */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-5 space-y-3">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl leading-tight">
              Potong Audio &amp; Sinkronkan Lirik
            </h1>
            <p className="text-sm text-muted-foreground sm:text-base leading-relaxed">
              Pilih durasi cepat 10, 20, atau 30 detik, geser jendela di atas waveform, lalu ekspor audio dan lirik bertimestamp dari browser.
            </p>
            <WorkflowStatusBar />
          </div>

          <div className="lg:col-span-7">
            <AudioInputPanel />
          </div>
        </section>

        {/* Centerpiece Full-Width Waveform Console */}
        <AudioTrimmer />

        {/* Asymmetric Workstation: Lyric Syncer (7) + Sticky Export Bay (5) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7">
            <LyricSyncer />
          </div>
          <div className="lg:col-span-5">
            <ExportPanel />
          </div>
        </div>
      </main>

      <StudioFooter />
    </div>
  );
}

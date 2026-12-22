import { BrandLogo } from "@/components/BrandLogo";

export function StudioFooter() {
  return (
    <footer className="border-t border-border bg-card mt-10">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-2.5 px-4 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <BrandLogo size="sm" showWordmark />
          <span aria-hidden="true" className="hidden sm:inline h-4 w-px bg-border" />
          <span>Berkas audio lokal diproses di sisi klien dengan FFmpeg WebAssembly.</span>
        </div>
        <span>Format JSON lirik siap digunakan untuk proyek Remotion.</span>
      </div>
    </footer>
  );
}

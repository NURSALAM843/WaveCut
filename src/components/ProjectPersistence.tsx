"use client";

import * as React from "react";
import { useAudioStore } from "@/store/useAudioStore";
import { loadProjectSnapshot, saveProjectSnapshot } from "@/lib/projectStorage";

export function ProjectPersistence() {
  const sourceType = useAudioStore((s) => s.sourceType);
  const audioFile = useAudioStore((s) => s.audioFile);
  const audioExt = useAudioStore((s) => s.audioExt);
  const title = useAudioStore((s) => s.title);
  const duration = useAudioStore((s) => s.duration);
  const startTime = useAudioStore((s) => s.startTime);
  const endTime = useAudioStore((s) => s.endTime);
  const lockedDuration = useAudioStore((s) => s.lockedDuration);
  const clips = useAudioStore((s) => s.clips);
  const audioEffects = useAudioStore((s) => s.audioEffects);
  const includeLyrics = useAudioStore((s) => s.includeLyrics);
  const autoAdjustToTrim = useAudioStore((s) => s.autoAdjustToTrim);
  const excludeOutsideTrim = useAudioStore((s) => s.excludeOutsideTrim);
  const includeWordTimings = useAudioStore((s) => s.includeWordTimings);
  const rawLyricsText = useAudioStore((s) => s.rawLyricsText);
  const lyrics = useAudioStore((s) => s.lyrics);
  const hasHydratedProject = useAudioStore((s) => s.hasHydratedProject);

  const hydrateFromProject = useAudioStore((s) => s.hydrateFromProject);
  const setHasHydratedProject = useAudioStore((s) => s.setHasHydratedProject);
  const setLastSavedAt = useAudioStore((s) => s.setLastSavedAt);

  // Restore last saved project once on initial mount (only if user hasn't loaded a file yet)
  React.useEffect(() => {
    if (hasHydratedProject) return;
    let cancelled = false;

    const hydrate = async () => {
      const snapshot = await loadProjectSnapshot();
      if (cancelled) return;
      const current = useAudioStore.getState();
      if (snapshot && !current.audioFile) {
        hydrateFromProject(snapshot);
      } else {
        setHasHydratedProject(true);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [hasHydratedProject, hydrateFromProject, setHasHydratedProject]);

  // Debounced auto-save to IndexedDB whenever project state changes
  React.useEffect(() => {
    if (!hasHydratedProject || !audioFile || !sourceType) return;

    const timer = window.setTimeout(() => {
      const savedAt = Date.now();
      void saveProjectSnapshot({
        sourceType,
        audioBlob: audioFile,
        audioExt,
        title,
        duration,
        startTime,
        endTime,
        lockedDuration,
        clips,
        audioEffects,
        includeLyrics,
        autoAdjustToTrim,
        excludeOutsideTrim,
        includeWordTimings,
        rawLyricsText,
        lyrics,
        savedAt,
      }).then((ok) => {
        if (ok) {
          setLastSavedAt(savedAt);
        }
      });
    }, 800);

    return () => window.clearTimeout(timer);
  }, [
    hasHydratedProject,
    sourceType,
    audioFile,
    audioExt,
    title,
    duration,
    startTime,
    endTime,
    lockedDuration,
    clips,
    audioEffects,
    includeLyrics,
    autoAdjustToTrim,
    excludeOutsideTrim,
    includeWordTimings,
    rawLyricsText,
    lyrics,
    setLastSavedAt,
  ]);

  return null;
}

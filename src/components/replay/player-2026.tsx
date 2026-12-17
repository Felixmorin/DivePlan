"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Replay2026 } from "@/lib/replay/edition-2026";
import { createReplayCanvas } from "./canvas-2026";
import styles from "./canvas-2026.module.css";

export function Replay2026Player({ snapshot, initial = 0, onPosition, immersive = false, motion = "system", closeHref }: {
  snapshot: Replay2026;
  initial?: number;
  onPosition?: (position: number) => void;
  immersive?: boolean;
  motion?: "system" | "full";
  closeHref?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Awaited<ReturnType<typeof createReplayCanvas>> | null>(null);
  const controls = useRef({ index: 0, start: 0, pausedAt: null as number | null });
  const [scene, setScene] = useState({ index: 0, count: 0, label: "" });
  const [paused, setPaused] = useState(false);
  const [finalReady, setFinalReady] = useState(false);
  const [message, setMessage] = useState("");
  const [sharing, setSharing] = useState(false);
  const report = useRef(onPosition);

  useEffect(() => { report.current = onPosition; }, [onPosition]);

  useEffect(() => {
    const target = canvas.current!;
    const reduce = motion === "system" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let disposed = false;
    let announcedIndex = -1;
    let announcedFinal = false;
    let paintedAt = -1;
    function tick(now: number) {
      const player = engine.current;
      if (!player || disposed) return;
      const clock = controls.current;
      const finalIndex = player.slides.length - 1;
      let elapsed = Math.max(0, ((clock.pausedAt ?? now) - clock.start) / 1000);
      const duration = player.slides[clock.index].duration;
      if (duration !== undefined && elapsed >= duration && clock.index < finalIndex) {
        clock.index++;
        clock.start += duration * 1000;
        elapsed -= duration;
      }
      if (clock.index !== announcedIndex) {
        announcedIndex = clock.index;
        paintedAt = -1;
        setScene({ index: clock.index, count: player.slides.length, label: player.slides[clock.index].label });
        report.current?.(clock.index);
      }
      const settled = Math.min(elapsed, clock.index === finalIndex ? 9.4 : Infinity);
      try {
        if (settled !== paintedAt) player.render(clock.index, settled);
      } catch {
        setMessage("Cette story ne peut pas être affichée.");
        setScene({ index: 0, count: 0, label: "" });
        return;
      }
      paintedAt = settled;
      const ready = clock.index === finalIndex && (reduce || elapsed >= 8.65);
      if (ready !== announcedFinal) {
        announcedFinal = ready;
        setFinalReady(ready);
      }
      frame = requestAnimationFrame(tick);
    }
    void createReplayCanvas(target, snapshot, reduce).then(player => {
      if (disposed) return;
      engine.current = player;
      controls.current = { index: Math.max(0, Math.min(initial, player.slides.length - 1)), start: performance.now(), pausedAt: null };
      frame = requestAnimationFrame(tick);
    }).catch(() => { if (!disposed) setMessage("Le lecteur n’a pas pu charger le Replay."); });
    return () => {
      disposed = true;
      engine.current = null;
      cancelAnimationFrame(frame);
    };
  }, [snapshot, initial, motion]);

  const move = (index: number) => {
    const clock = controls.current;
    const count = engine.current?.slides.length ?? 0;
    if (index < 0 || index >= count || index === clock.index) return;
    clock.index = index;
    clock.start = performance.now();
    clock.pausedAt = clock.pausedAt === null || index === count - 1 ? null : clock.start;
    setPaused(clock.pausedAt !== null);
  };

  const togglePause = () => {
    const clock = controls.current;
    const now = performance.now();
    if (clock.pausedAt === null) {
      clock.pausedAt = now;
      setPaused(true);
    } else {
      clock.start += now - clock.pausedAt;
      clock.pausedAt = null;
      setPaused(false);
    }
  };

  const share = async () => {
    if (!engine.current || sharing || !snapshot.settings.exportEnabled) return;
    setSharing(true);
    try {
      const output = engine.current.makeShareCard();
      const blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Image indisponible");
      const file = new File([blob], "DivePlan-Replay-2026.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      const href = URL.createObjectURL(file);
      const download = document.createElement("a");
      download.href = href;
      download.download = file.name;
      download.click();
      setTimeout(() => URL.revokeObjectURL(href), 1500);
    } catch {
      setMessage("Impossible de préparer la carte. Réessaie.");
    } finally {
      setSharing(false);
    }
  };

  const isFinal = scene.count > 0 && scene.index === scene.count - 1;
  return <div className={`${styles.stage}${immersive ? ` ${styles.immersive}` : ""}`} role="group" aria-label="Lecteur Replay 2026" tabIndex={0}
    onKeyDown={event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        move(scene.index + (event.key === "ArrowLeft" ? -1 : 1));
      }
    }}>
    <canvas ref={canvas} width={1000} height={2000} role="img" aria-label={scene.label || "DivePlan Replay 2026"}/>
    {closeHref && <Link href={closeHref} className={styles.close} aria-label="Quitter le Replay"><X aria-hidden="true"/></Link>}
    {scene.count > 0 && <>
      <button type="button" className={styles.previous} aria-label="Story précédente" disabled={scene.index === 0} onClick={() => move(scene.index - 1)}/>
      {!isFinal && <button type="button" className={styles.next} aria-label="Story suivante" onClick={() => move(scene.index + 1)}/>}
      {scene.index === 0 && <button type="button" className={styles.begin} aria-label="Démarrer" onClick={() => move(1)}/>}
      {!isFinal && <button type="button" className={styles.pause} aria-label={paused ? "Reprendre la lecture" : "Mettre en pause"} aria-pressed={paused} onClick={togglePause}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{paused ? <path d="M7 4 L21 12 L7 20 Z"/> : <><rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/></>}</svg>
      </button>}
      {isFinal && finalReady && <div className={styles.actions}>
        {snapshot.settings.exportEnabled && <button type="button" disabled={sharing} onClick={() => void share()}>{sharing ? "Préparation…" : "Partager mon Replay"}</button>}
        <button type="button" onClick={() => move(0)}>Revoir mon année</button>
      </div>}
    </>}
    <span className={styles.status} role="status">{scene.label}</span>
    {message && <p className={styles.error} role="alert">{message}</p>}
  </div>;
}

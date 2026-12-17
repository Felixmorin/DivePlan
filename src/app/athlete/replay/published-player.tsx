"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Replay2026 } from "@/lib/replay/edition-2026";
import { Replay2026Player } from "@/components/replay/player-2026";
import { recordReplayView } from "./actions";
import styles from "./published-player.module.css";

export function PublishedPlayer({ id, snapshot }: {
  id: string;
  snapshot: Replay2026;
}) {
  const mounted = useRef(false);
  const save = useCallback((position: number) => { void recordReplayView(id, position).catch(() => {}); }, [id]);
  useEffect(() => {
    mounted.current = true;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      mounted.current = false;
      document.body.style.overflow = overflow;
      // Strict Mode replays effects; only leave fullscreen after a real unmount.
      queueMicrotask(() => {
        if (!mounted.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      });
    };
  }, []);

  return <main className={styles.screen} aria-label="Mon Replay">
    <Replay2026Player key={id} snapshot={snapshot} immersive motion="full" onPosition={save}/>
    <nav className={styles.navigation} aria-label="Navigation Replay">
      <Link href="/athlete" className={styles.close} aria-label="Quitter le Replay"><X size={20}/></Link>
      <Link href="/athlete/replay?history=1" className={styles.history}>Mes Replay</Link>
    </nav>
  </main>;
}

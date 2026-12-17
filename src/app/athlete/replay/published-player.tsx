"use client";

import { useCallback, useState } from "react";
import type { Replay2026 } from "@/lib/replay/edition-2026";
import { Replay2026Player } from "@/components/replay/player-2026";
import { recordReplayView } from "./actions";

export function PublishedPlayer({ id, snapshot, initial }: {
  id: string;
  snapshot: Replay2026;
  initial: number;
}) {
  const [playback, setPlayback] = useState(0);
  const save = useCallback((position: number) => { void recordReplayView(id, position).catch(() => {}); }, [id]);
  const startAt = playback === 0 ? initial : 0;
  return <div>
    <button onClick={() => setPlayback(value => value + 1)}>Revoir depuis le début</button>
    <Replay2026Player key={playback} snapshot={snapshot} initial={startAt} onPosition={save}/>
  </div>;
}

"use client";

import { useCallback, useState } from "react";
import type { Story } from "@/lib/replay/model";
import type { Replay2026 } from "@/lib/replay/edition-2026";
import { ReplayPlayer } from "@/components/replay/player";
import { Replay2026Player } from "@/components/replay/player-2026";
import { recordReplayView } from "@/app/coach/replay/actions";

export function PublishedPlayer({ id, content, initial }: {
  id: string;
  content: { stories: Story[] } | { edition: Replay2026 };
  initial: number;
}) {
  const [playback, setPlayback] = useState(0);
  const save = useCallback((position: number) => { void recordReplayView(id, position).catch(() => {}); }, [id]);
  const startAt = playback === 0 ? initial : 0;
  return <div>
    <button onClick={() => setPlayback(value => value + 1)}>Revoir depuis le début</button>
    {"edition" in content
      ? <Replay2026Player key={playback} snapshot={content.edition} initial={startAt} onPosition={save}/>
      : <ReplayPlayer key={playback} allowExport stories={content.stories} initial={startAt} onPosition={save}/>}
  </div>;
}

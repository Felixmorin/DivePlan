"use client";
import { useCallback, useState } from "react";
import type { Story } from "@/lib/replay/model";
import { ReplayPlayer } from "@/components/replay/player";
import { recordReplayView } from "@/app/coach/replay/actions";
export function PublishedPlayer({ id, stories, initial }: {
    id: string;
    stories: Story[];
    initial: number;
}) {
    const [open, setOpen] = useState(false);const [position,setPosition]=useState(initial);const [playback,setPlayback]=useState(0);
    const save = useCallback((n: number) => { setPosition(n);void recordReplayView(id, n).catch(() => { }); }, [id]);
    return open ? <div><button onClick={() => setOpen(false)}>Fermer ce Replay</button><button onClick={()=>{setPosition(0);setPlayback(p=>p+1);}}>Revoir depuis le début</button><ReplayPlayer key={playback} allowExport stories={stories} initial={position} onPosition={save}/></div> : <button onClick={() => setOpen(true)} style={{ padding: 16, margin: '16px 0', background: '#D9FF43', color: '#131B19', borderRadius: 12, fontWeight: 800 }}>Découvrir mon Replay →</button>;
}

"use client";
import { useEffect, useRef, useState } from "react";
import {prepareStories} from "@/lib/replay/model";
import type { Story } from "@/lib/replay/model";
import { exportFinalCard } from "./story-renderers";
import {storyRegistry} from "./registry";
import styles from "./replay.module.css";
export function StoryCard({ story }: {
    story: Story;
}) { const Renderer=storyRegistry[story.type].Render; return <article className={styles.story} style={{ background: story.color, color: story.color === "#1817BF" || story.color === "#131B19" ? "#fff" : "#131B19" }} data-type={story.type} data-variant={story.config.variant} data-motion={story.config.animationStyle} data-animate={story.animation && story.config.animationStyle !== "none"}><span className={styles.brand}>DIVEPLAN / REPLAY</span><svg className={styles.wave} viewBox="0 0 300 500" aria-hidden="true"><path d="M-50 300 Q250 -100 240 160 T-20 480 M-30 320 Q270 -80 260 180 T0 500 M-10 340 Q290 -60 280 200 T20 520" fill="none" stroke="currentColor" strokeWidth="2"/></svg><Renderer story={story}/><span className={styles.footer}>CHAQUE PLONGEON COMPTE.</span></article>; }
export function ReplayPlayer({ stories, onPosition, initial = 0, allowExport = false }: {
    stories: Story[];
    onPosition?: (n: number) => void;
    initial?: number;
    allowExport?: boolean;
}) {
    const [noMotion,setNoMotion]=useState(false);const visible = prepareStories(stories).map(s=>noMotion?{...s,animation:false}:s).filter(s => s.visible);
    const [index, setIndex] = useState(Math.min(initial, Math.max(0, visible.length - 1)));
    const [error, setError] = useState('');
    const [replay, setReplay] = useState(0);
    const [auto, setAuto] = useState(false);
    const [paused, setPaused] = useState(false);
    const start = useRef(0);const heldAt=useRef(0);
    const container = useRef<HTMLDivElement>(null);
    const move = (n: number) => setIndex(i => Math.max(0, Math.min(visible.length - 1, i + n)));
    useEffect(() => { onPosition?.(index); }, [index, onPosition]);
    const duration = visible[index]?.type === 'direction' ? 11600 : 6500;
    useEffect(() => { if (!auto || paused)
        return; const timer = setTimeout(() => setIndex(i => Math.min(visible.length - 1, i + 1)), duration); return () => clearTimeout(timer); }, [index, auto, paused, visible.length, duration]);
    return <div ref={container} className={styles.player} data-paused={paused} onKeyDown={e => { if (e.key === 'ArrowRight')
        move(1); if (e.key === 'ArrowLeft')
        move(-1); if (e.key === 'Escape' && document.fullscreenElement)
        void document.exitFullscreen(); }} tabIndex={0}><div className={styles.bars}>{visible.map((s, i) => <span key={s.id} style={{ opacity: i <= index ? 1 : .25 }}/>)}</div><div style={{touchAction:'pan-y'}} onPointerDown={e=>{if((e.target as HTMLElement).closest('video,button'))return;start.current=e.clientX;heldAt.current=performance.now();e.currentTarget.setPointerCapture(e.pointerId);setPaused(true);}} onPointerUp={e=>{if((e.target as HTMLElement).closest('video,button'))return;const dx=e.clientX-start.current;if(Math.abs(dx)>40)move(dx<0?1:-1);else if(performance.now()-heldAt.current<250){const bounds=e.currentTarget.getBoundingClientRect();move(e.clientX<bounds.left+bounds.width/2?-1:1);}setPaused(false);}} onPointerCancel={()=>setPaused(false)} onLostPointerCapture={()=>setPaused(false)}>{visible[index] ? <StoryCard key={`${visible[index].id}-${replay}`} story={visible[index]}/> : <p>Aucune story visible.</p>}</div><div className={styles.controls}><button onClick={() => move(-1)} aria-label="Story précédente">←</button><span>{visible.length ? index + 1 : 0} / {visible.length}</span><button onClick={() => move(1)} aria-label="Story suivante">→</button><button onClick={() => setAuto(!auto)}>{auto ? 'Pause' : 'Lecture'}</button><button onClick={() => setReplay(n => n + 1)}>Rejouer</button><button aria-pressed={noMotion} onClick={()=>setNoMotion(v=>!v)}>{noMotion?"Activer les animations":"Sans animation"}</button><button onClick={() => container.current?.requestFullscreen().catch(() => setError('Plein écran indisponible'))}>Plein écran</button>{allowExport && visible[index]?.type === 'final' && visible[index].config.exportEnabled && <button onClick={() => { void exportFinalCard(visible[index]).catch(e => setError(String(e))); }}>Exporter ma carte (PNG)</button>}{error && <p role="alert">{error}</p>}</div></div>;
}

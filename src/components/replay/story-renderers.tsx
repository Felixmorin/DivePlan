/* Private media must bypass the shared image optimizer and retain authenticated no-store responses. */
/* eslint-disable @next/next/no-img-element */
"use client";
import { useEffect, useState } from 'react';
import type { Story } from '@/lib/replay/model';
import { directionIntro, getDirection } from '@/lib/replay/direction';
import styles from './replay.module.css';
function Counter({ value, animate }: {
    value: string;
    animate: boolean;
}) { const [main,...detail]=value.split(' · ');const [number, setNumber] = useState<string | null>(null); useEffect(() => { if (!animate || !/^\d[\d\s]*$/.test(main) || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return; let frame = 0; const start = performance.now(), target = Number(main.replace(/\s/g, '')); const tick = (time: number) => { const p = Math.min(1, (time - start) / 1000); setNumber(Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString('fr-CA')); if (p < 1)
    frame = requestAnimationFrame(tick); }; frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame); }, [value,main, animate]); return <><strong>{number ?? main}</strong>{detail.length>0&&<p className={styles.secondary}>{detail.join(" · ")}</p>}</>; }
function Chart({ story }: {
    story: Story;
}) { const autoMatch=story.type==='progress'?story.value?.match(/([0-9]+[.,][0-9]+) → ([0-9]+[.,][0-9]+)/):null;
 const points=story.config.chart.length?story.config.chart:autoMatch?[{label:'Début (simulation)',value:Number(autoMatch[1].replace(',','.'))},{label:'Fin (simulation)',value:Number(autoMatch[2].replace(',','.'))}]:[];
 const values = points.filter(p => story.type !== 'physical' || !story.config.dimensions.length || story.config.dimensions.includes(p.label as typeof story.config.dimensions[number])); if (!values.length)
    return null; const max = Math.max(1, ...values.map(p => Math.abs(p.value))); return <figure className={styles.chart}><svg viewBox="0 0 280 160" role="img" aria-label="Évolution des valeurs"><polyline fill="none" stroke="currentColor" strokeWidth="4" pathLength="1" points={values.map((p, i) => `${10 + i * 260 / Math.max(1, values.length - 1)},${145 - p.value / max * 120}`).join(' ')}/>{values.map((p, i) => <circle key={i} cx={10 + i * 260 / Math.max(1, values.length - 1)} cy={145 - p.value / max * 120} r="5" fill="currentColor"/>)}</svg><figcaption>{values.map(p => `${p.label} : ${p.value}`).join(' · ')}</figcaption></figure>; }
function Media({ story }: {
    story: Story;
}) { return story.config.mediaId ? (story.config.mediaKind === 'video' ? <video className={styles.storyMedia} src={`/api/replay/media/${story.config.mediaId}`} controls playsInline preload="metadata"/> : <img className={styles.storyMedia} src={`/api/replay/media/${story.config.mediaId}`} alt={story.config.subtitle || story.title}/>) : null; }
export function StoryContents({ story }: {
    story: Story;
}) {
    const c = story.config;
    if (story.type === 'direction') {
        const d = getDirection(story.automatic, c.directionFamily, c.directionJoke);
        if (!d) return <p>Aucun plongeon admissible sur cette période.</p>;
        return <div className={styles.direction} data-family={d.index+1}>
            <div className={styles.bridge}>{directionIntro}</div>
            <div className={styles.directionTitle}>Ta direction préférée</div>
            <div className={styles.family}>{d.family}</div>
            <div className={styles.amount}>{d.count}<div>{d.n > 1 ? 'plongeons' : 'plongeon'}</div></div>
            <div className={styles.share}>
                <div><i style={{width:d.share*100+'%'}}/></div>
                {d.percent} des {d.total.toLocaleString('fr-CA')} plongeons admissibles
            </div>
            <div className={styles.punchline}>{d.joke}</div>
        </div>;
    }
    const narrative = ['intro', 'moment', 'coach', 'goals', 'profile', 'custom'].includes(story.type);
    return <>
 {story.type === 'golden' && <div className={styles.goldDust} aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ left: `${i * 6}%`, animationDelay: `${i * .08}s` }}/>)}</div>}
 {story.type === 'intro' && <div className={styles.introMark} aria-hidden="true">↗</div>}
 <div className={styles.storyContent}><h2>{story.title}</h2>{c.subtitle && <p>{c.subtitle}</p>}
 {story.type === 'top' ? <ol className={styles.ranking}>{(story.value ?? '').split('\n').filter(Boolean).slice(0, c.topCount).map((line, i) => <li key={i} style={{ animationDelay: `${i * 160}ms` }}><span>{String(i + 1).padStart(2, '0')}</span>{line.replace(/^\d+\.\s*/, '')}</li>)}</ol> : story.type === 'profile' ? <strong className={styles.profile}>{c.profile || story.value}</strong> : story.value !== null ? <Counter value={story.value} animate={story.animation && c.animationStyle !== 'none'}/> : null}
 {story.type === 'top' && story.value && <p className={styles.hearts}>Visiblement, tu avais plusieurs coups de cœur.</p>}
 {story.type === 'new' && <ul className={styles.achievements}>{c.achievements.filter(a => a.validated).map((a, i) => <li key={i}><b>{a.code} · {a.height}</b><span>{a.status === 'mastered' ? 'Maîtrisé' : a.status === 'learned' ? 'Appris' : 'Essayé'} {a.date}</span></li>)}</ul>}
 {['progress', 'physical', 'competitions'].includes(story.type) && <Chart story={story}/>}
 {story.text && <p className={narrative ? styles.narrative : undefined}>{story.text}</p>}{c.secondary && <p className={styles.secondary}>{c.secondary}</p>}
 {story.type === 'goals' && <ol className={styles.goals}>{c.goals.filter(Boolean).map((g, i) => <li key={i}>{g}</li>)}</ol>}
 {story.type === 'coach' && <p className={styles.signature}>{c.coachName}{c.signatureId && <img src={`/api/replay/media/${c.signatureId}`} alt="Signature du coach"/>}</p>}
 {story.type === 'final' && <><p>{c.displayName} · {c.season}</p><dl className={styles.summary}>{c.summary.map((s, i) => <div key={i}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>{c.logoId && <img className={styles.logo} src={`/api/replay/media/${c.logoId}`} alt="Logo du club"/>}</>}
 </div><Media story={story}/></>;
}
export async function exportFinalCard(story: Story) { if (story.type !== 'final' || !story.config.exportEnabled)
    throw new Error('Export désactivé'); const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1920; const ctx = canvas.getContext('2d'); if (!ctx)
    throw new Error('Export indisponible'); ctx.fillStyle = story.color; ctx.fillRect(0, 0, 1080, 1920); ctx.fillStyle = ['#1817BF', '#131B19'].includes(story.color) ? '#ffffff' : '#131B19'; ctx.font = 'bold 28px sans-serif'; ctx.fillText('DIVEPLAN / REPLAY', 70, 110); const draw = (text: string, y: number, size: number) => { ctx.font = `bold ${size}px sans-serif`; let line = ''; for (const word of text.split(/\s+/)) {
    if (ctx.measureText(`${line} ${word}`).width > 940) {
        ctx.fillText(line, 70, y);
        y += size * 1.25;
        line = word;
    }
    else
        line += `${line ? ' ' : ''}${word}`;
} ctx.fillText(line, 70, y); return y + size * 1.4; }; let y = draw(story.title, 360, 96); if (story.config.displayName)
    y = draw(story.config.displayName, y + 50, 60); if (story.value)
    y = draw(story.value, y + 100, 100); for (const stat of story.config.summary) {
    y = draw(`${stat.label} : ${stat.value}`, y + 45, 38);
} if (story.config.season)
    y = draw(story.config.season, y + 30, 36); if (story.text)
    draw(story.text, y + 50, 32); ctx.font = 'bold 28px sans-serif'; ctx.fillText('CHAQUE PLONGEON COMPTE.', 70, 1820); const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Export impossible')), 'image/png')); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'diveplan-replay.png'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }

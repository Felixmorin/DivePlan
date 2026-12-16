"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { parseMontrealDateTimeInput, toMontrealDateTimeInputValue } from "@/lib/timezone";
import {demoRoutesEnabled} from "@/lib/demo-routes";
import { useRouter } from "next/navigation";
import { kinds, labels, makeStories, type Campaign, type ReplayRow, type Roster, type Story, publicationWarnings, registry } from "@/lib/replay/model";
import { createReplay, saveReplay, publishReplay, withdrawReplay, regenerateReplay, saveReplayTemplate, duplicateReplayCampaign, applyReplayTemplate, recalculateStory, bulkReplay, replayAvailability } from "./actions";
import { StorySettings } from "@/components/replay/story-settings";
import { StoryCard, ReplayPlayer } from "@/components/replay/player";
import styles from "@/components/replay/replay.module.css";
export function ReplayStudio({ campaigns, roster, replays, templates }: {
    campaigns: Campaign[];
    roster: Roster[];
    replays: ReplayRow[];
    templates: {
        id: string;
        name: string;
    }[];
}) {
    const router = useRouter();
    const [campaign, setCampaign] = useState(campaigns[0]?.id ?? '');
    const [template, setTemplate] = useState('');
    const [apply, setApply] = useState(false);
    const [search, setSearch] = useState('');
    const [group, setGroup] = useState('');
    const [status, setStatus] = useState('');
    const [wizard, setWizard] = useState(0);
    const [language, setLanguage] = useState<'fr-CA' | 'en-CA'>('fr-CA');
    const [plannedAt, setPlannedAt] = useState('');
    const [availability, setAvailability] = useState<{
        id: string;
        repetitions: number;
        sessions: number;
    }[]>([]);
    const [batch, setBatch] = useState<'theme' | 'add' | null>(null);
    const [batchColor, setBatchColor] = useState<Story['color']>('#1817BF');
    const [batchStory, setBatchStory] = useState(makeStories('', '', {}, ['custom'])[0]);
    const [selected, setSelected] = useState<string[]>([]);
    const typeDrag=useRef<Story['type']|null>(null);const [types, setTypes] = useState<Story['type'][]>(['intro', 'dives', 'consistency', 'top', 'direction', 'golden', 'coach', 'goals', 'final']);
    const [name, setName] = useState('Replay 2026');
    const [season, setSeason] = useState('2026');
    const [start, setStart] = useState('2026-01-01');
    const [end, setEnd] = useState('2026-12-31');
    const [editing, setEditing] = useState<ReplayRow | null>(null);
    const [preview, setPreview] = useState<Story[] | null>(null);
    const [error, setError] = useState('');
    const [pending, transition] = useTransition();
    const [publish, setPublish] = useState<ReplayRow[] | null>(null);
    const [schedule, setSchedule] = useState('');
    const run = (fn: () => Promise<unknown>) => transition(async () => { setError(''); try {
        await fn();
        router.refresh();
    }
    catch (e) {
        setError(e instanceof Error ? e.message : 'Une erreur est survenue.');
    } });
    const current = replays.filter(r => r.campaignId === campaign);
    const rows = current.filter(r => r.name.toLowerCase().includes(search.toLowerCase()) && (!group || r.groupName === group) && (!status || (status === 'published' ? r.published : status === 'ready' ? r.ready : !r.ready)));
    if (editing)
        return <ReplayEditor key={editing.id} replay={editing} close={() => { setEditing(null); router.refresh(); }}/>;
    return <main className={styles.studio}><header className={styles.header}><div><h1>DivePlan Replay</h1><p>Chaque athlète a une histoire à raconter.</p></div><button onClick={() => setWizard(1)}>Créer un Replay ↗</button>{demoRoutesEnabled()&&<a href="/coach/replay/demo">Démonstration</a>}</header>{error && <p role="alert">{error}</p>}<select aria-label="Campagne" value={campaign} onChange={e => setCampaign(e.target.value)}><option value="">Choisir une campagne</option>{campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select><button disabled={!campaign || pending} onClick={() => run(async () => setCampaign(await duplicateReplayCampaign(campaign)))}>Dupliquer la campagne</button><section className={styles.hero}><span>LEURS EFFORTS. LEUR HISTOIRE.</span><h2>Dans l’eau.<br />Dans l’histoire.</h2><div className={styles.year}>{campaigns.find(c => c.id === campaign)?.season ?? 'REPLAY'}</div><button onClick={() => current[0] ? setEditing(current[0]) : setWizard(1)}>Continuer la préparation →</button></section><div className={styles.metrics}>{[['Athlètes', current.length], ['Générés', current.length], ['À personnaliser', current.filter(r => !r.ready).length], ['Prêts', current.filter(r => r.ready).length], ['Publiés / planifiés', current.filter(r => r.published).length], ['Consultés', current.filter(r => r.viewed).length]].map(([label, n]) => <div key={label}><strong>{n}</strong><span>{label}</span></div>)}</div><div className={styles.toolbar}><input placeholder="Rechercher un athlète" aria-label="Rechercher" value={search} onChange={e => setSearch(e.target.value)}/><select aria-label="Groupe" value={group} onChange={e => setGroup(e.target.value)}><option value="">Tous les groupes</option>{Array.from(new Set(roster.map(a => a.groupName))).map(g => <option key={g} value={g ?? ''}>{g}</option>)}</select><select aria-label="Statut" value={status} onChange={e => setStatus(e.target.value)}><option value="">Tous les statuts</option><option value="draft">Brouillon</option><option value="ready">Prêt</option><option value="published">Publié / planifié</option></select><button disabled={pending || !rows.some(r => r.ready)} onClick={() => { setPublish(rows.filter(r => r.ready)); const at = campaigns.find(c => c.id === campaign)?.plannedAt; setSchedule(at ? toMontrealDateTimeInputValue(at) : ''); }}>Publier les bilans prêts</button></div><div className={styles.toolbar}><select aria-label="Modèle réutilisable" value={template} onChange={e => setTemplate(e.target.value)}><option value="">Choisir un modèle</option>{templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select><button disabled={!template || !rows.length} onClick={() => setApply(true)}>Appliquer aux bilans filtrés</button></div>{apply && <div className={styles.overlay}><section role="dialog" aria-modal="true" aria-label="Configuration Replay" className={styles.dialog}><h2>Appliquer le modèle</h2><p>{rows.length} bilans : {rows.map(r => r.name).join(", ")}</p><p>L’ordre, les couleurs et les animations du modèle seront appliqués. Les textes et valeurs existants seront conservés. Les stories supplémentaires seront conservées à la fin. Les bilans repasseront en brouillon.</p><button onClick={() => setApply(false)}>Annuler</button><button disabled={pending} onClick={() => run(async () => { await applyReplayTemplate(template, rows.map(r => r.id)); setApply(false); })}>Confirmer</button>{error && <p role="alert">{error}</p>}</section></div>}<div className={styles.toolbar}><button disabled={!rows.length} onClick={() => setBatch('theme')}>Thème commun</button><button disabled={!rows.length} onClick={() => setBatch('add')}>Ajouter une story commune</button><button disabled={!rows.length || pending} onClick={() => run(async () => { for (const r of rows)
        await regenerateReplay(r.id); })}>Régénérer les statistiques filtrées</button></div>{batch && <div className={styles.overlay}><section role="dialog" aria-modal="true" aria-label="Configuration Replay" className={styles.dialog}><h2>{batch === 'theme' ? 'Modifier le thème' : 'Story commune'}</h2><p>{rows.length} bilans concernés : {rows.map(r => r.name).join(', ')}</p>{batch === 'theme' ? <select value={batchColor} onChange={e => setBatchColor(e.target.value as Story['color'])}>{['#D9FF43', '#1817BF', '#FF714C', '#E9DCFF', '#131B19'].map(c => <option key={c}>{c}</option>)}</select> : <><label>Titre<input value={batchStory.title} onChange={e => setBatchStory({ ...batchStory, title: e.target.value, visible: true })}/></label><label>Texte<textarea value={batchStory.text} onChange={e => setBatchStory({ ...batchStory, text: e.target.value, visible: true })}/></label></>}<p>Les bilans repasseront en brouillon. Le thème remplace les couleurs individuelles ; les autres textes et chiffres sont conservés.</p><button onClick={() => setBatch(null)}>Annuler</button><button disabled={pending} onClick={() => run(async () => { await bulkReplay(rows.map(r => r.id), batch === 'theme' ? { action: 'theme', color: batchColor } : { action: 'add', story: batchStory }); setBatch(null); })}>Confirmer ces modifications</button>{error && <p role="alert">{error}</p>}</section></div>}<div className={styles.roster}>{rows.map(r => <article key={r.id}><div className={styles.avatar}>{r.name.slice(0, 1)}</div><div><b>{r.name}</b><small>{r.groupName} · {r.stories.filter(s => s.visible).length} stories</small></div><div><b>{r.ready ? 'Prêt à publier' : r.stories.some(s => s.visible && s.source === 'unavailable' && !s.text) ? 'À vérifier' : 'Brouillon'}</b><small>{r.stories.filter(s => s.visible && s.source === 'unavailable').length} données à vérifier</small></div><span>{r.viewed ? 'Consulté' : r.scheduled ? 'Publication planifiée' : r.published ? 'Publié' : 'Non publié'}</span><button onClick={() => setEditing(r)}>Personnaliser</button><button onClick={() => setPreview(r.stories)}>Prévisualiser</button><details><summary>Actions</summary><button onClick={() => run(() => saveReplayTemplate(r.id, `Modèle · ${r.name}`))}>Enregistrer comme modèle</button><button onClick={() => setPublish([r])} disabled={!r.ready}>Publier</button><button onClick={() => run(() => withdrawReplay(r.id))}>Retirer</button><button onClick={() => run(() => regenerateReplay(r.id))}>Actualiser les statistiques</button></details></article>)}{!rows.length && <p>Aucun bilan. Créez une campagne et sélectionnez vos athlètes pour commencer.</p>}</div>
    {!!wizard && <div className={styles.overlay}><section role="dialog" aria-modal="true" aria-label="Configuration Replay" className={styles.dialog}><button onClick={() => setWizard(0)}>Fermer</button><h2>Créer un Replay · {wizard}/4</h2>{wizard === 1 ? <><label>Nom<input value={name} onChange={e => setName(e.target.value)}/></label><label>Année ou saison<input value={season} onChange={e => setSeason(e.target.value)}/></label><label>Début<input type="date" value={start} onChange={e => setStart(e.target.value)}/></label><label>Fin<input type="date" value={end} onChange={e => setEnd(e.target.value)}/></label><label>Langue<select value={language} onChange={e => setLanguage(e.target.value as 'fr-CA' | 'en-CA')}><option value="fr-CA">Français canadien</option><option value="en-CA">English (Canada)</option></select></label><label>Date de publication envisagée (Toronto)<input type="datetime-local" value={plannedAt} onChange={e => setPlannedAt(e.target.value)}/></label><p>La date sera proposée lors de la publication ; aucun brouillon n’est publié automatiquement.</p></> : wizard === 2 ? <><button onClick={() => setSelected(roster.map(a => a.id))}>Tous les athlètes</button>{Array.from(new Set(roster.map(a => a.groupName))).map(g => <button key={g} onClick={() => setSelected(s => [...new Set([...s, ...roster.filter(a => a.groupName === g).map(a => a.id)])])}>{g}</button>)}{roster.map(a => <label key={a.id}><input type="checkbox" checked={selected.includes(a.id)} onChange={e => setSelected(s => e.target.checked ? [...s, a.id] : s.filter(id => id !== a.id))}/>{a.name} · {a.groupName} · {availability.find(v => v.id === a.id)?.repetitions ?? '—'} journaux · {availability.find(v => v.id === a.id)?.sessions ?? '—'} séances</label>)}<p>Les données sont vérifiées lors de la génération.</p></> : wizard === 3 ? <>{[...types,...kinds.filter(t=>!types.includes(t))].map(type => <label key={type} draggable={types.includes(type)} onDragStart={()=>{typeDrag.current=type;}} onDragOver={e=>e.preventDefault()} onDrop={()=>{const from=typeDrag.current;if(!from||!types.includes(type))return;setTypes(old=>{const next=old.filter(t=>t!==from);next.splice(old.indexOf(type),0,from);return next;});}}><div className={styles.thumbnail}><StoryCard story={makeStories('',season,{},[type])[0]}/></div><input type="checkbox" checked={types.includes(type)} onChange={e => setTypes(s => e.target.checked ? [...s, type] : s.filter(t => t !== type))}/>{labels[type]}<small>{registry[type].description} · {(["intro","coach","profile","moment","goals","custom","new","competitions","physical"].includes(type))?"Contenu à personnaliser":"Calcul selon les données individuelles"}</small>{types.includes(type) && <><button aria-label="Monter" onClick={() => setTypes(old => { const next = [...old]; const i = next.indexOf(type); if (i > 0)
        [next[i - 1], next[i]] = [next[i], next[i - 1]]; return next; })}>↑</button><button aria-label="Descendre" onClick={() => setTypes(old => { const next = [...old]; const i = next.indexOf(type); if (i < next.length - 1)
        [next[i + 1], next[i]] = [next[i], next[i + 1]]; return next; })}>↓</button></>}</label>)}</> : <><p>{selected.length} brouillons indépendants · {types.length} stories · {start} → {end}</p><p>Aucune publication automatique. Les données absentes seront masquées.</p></>}{wizard > 1 && <button onClick={() => setWizard(w => w - 1)}>Retour</button>}{wizard < 4 ? <button disabled={!name || !season || end < start || (wizard === 2 && !selected.length) || (wizard === 3 && !types.length)} onClick={() => { if (wizard === 1)
        run(async () => { setAvailability(await replayAvailability(start, end)); setWizard(2); });
    else
        setWizard(w => w + 1); }}>Continuer</button> : <button disabled={pending} onClick={() => run(async () => { const id = await createReplay({ name, season, start, end, athletes: selected, types, language, plannedAt: plannedAt ? parseMontrealDateTimeInput(plannedAt).toISOString() : null }); setCampaign(id); setWizard(0); })}>{pending ? 'Génération…' : 'Générer les brouillons'}</button>}{error && <p role="alert">{error}</p>}</section></div>}
    {preview && <div className={styles.overlay}><div><button onClick={() => setPreview(null)}>Quitter l’aperçu</button><ReplayPlayer stories={preview}/></div></div>}{publish && <div className={styles.overlay}><section role="dialog" aria-modal="true" aria-label="Configuration Replay" className={styles.dialog}><h2>Vérifier avant publication</h2>{publish.map(r => <p key={r.id}>{r.name} · {r.stories.filter(s => s.visible).length} stories · {r.stories.filter(s => s.visible && s.source === 'unavailable').length} données absentes · {r.stories.filter(s => s.source === 'manual').length} valeurs manuelles<br />Mot du coach : {r.stories.find(s => s.type === 'coach')?.text || 'Non renseigné'}<br />{publicationWarnings(r.stories).join(' · ')}</p>)}<label>Publication différée (facultative)<input type="datetime-local" value={schedule} onChange={e => setSchedule(e.target.value)}/></label><p>Une version figée sera créée. Accès privé réservé à chaque athlète.</p><button onClick={() => setPublish(null)}>Annuler</button><button disabled={pending} onClick={() => run(async () => { await publishReplay(publish.map(r => r.id), schedule ? parseMontrealDateTimeInput(schedule).toISOString() : null); setPublish(null); })}>Confirmer la publication</button>{error && <p role="alert">{error}</p>}</section></div>}</main>;
}
export function ReplayEditor({ replay, close,demo=false,onDraftChange }: {
    replay: ReplayRow;
    close: () => void;demo?:boolean;onDraftChange?:(stories:Story[])=>void;
}) {
    const [stories, setStories] = useState(replay.stories);
    const [index, setIndex] = useState(0);
    const [revision, setRevision] = useState(replay.revision);
    const [status, setStatus] = useState('Enregistré');
    const [retry, setRetry] = useState(0);
    const [ready, setReady] = useState(replay.ready);
    const [preview, setPreview] = useState(false);
    const [tab, setTab] = useState('preview');
    const [calculationError, setCalculationError] = useState('');
    const dirty = useRef(false);
    const saving = useRef(false);
    const version = useRef(0);
    const dragged = useRef(0);
    const story = stories[index];const canvas=useRef<HTMLDivElement>(null);const [animationKey,setAnimationKey]=useState(0);
    function update(next: Story[]) { version.current++; dirty.current = true; setStatus('Modifications non enregistrées'); setStories(next);setReady(false); }
    useEffect(() => { const guard = (e: BeforeUnloadEvent) => { if (dirty.current) {
        e.preventDefault();
    } }; window.addEventListener('beforeunload', guard);
 const navigation=(e:MouseEvent)=>{if(dirty.current&&(e.target as HTMLElement).closest('a[href]')&&!window.confirm('Des modifications ne sont pas enregistrées. Quitter et les abandonner ?')){e.preventDefault();e.stopPropagation();}};
 document.addEventListener('click',navigation,true);
 return () => {window.removeEventListener('beforeunload', guard);document.removeEventListener('click',navigation,true);}; }, []);
    useEffect(() => { if (!dirty.current)
        return; const timer = setTimeout(async () => { if (saving.current)
        return; saving.current = true; const v = version.current; setStatus('Enregistrement…'); try {
        const rev = (demo?revision+1:await saveReplay(replay.id, revision, stories, ready));
        setRevision(rev);
        if (v === version.current) {
            dirty.current = false;
            setStatus('Enregistré');
        }
    }
    catch (e) {
        setStatus(e instanceof Error ? e.message : 'Échec de sauvegarde');
    }
    finally {
        saving.current = false;
    } }, 900); return () => clearTimeout(timer); }, [stories, ready, revision, replay.id, retry,demo]);
    useEffect(()=>{if(demo)onDraftChange?.(stories);},[demo,onDraftChange,stories]);
 const patch = (p: Partial<Story>) => {version.current++;dirty.current=true;setStatus('Modifications non enregistrées');setReady(false);setStories(current=>current.map(s=>s.id===story.id?{...s,...p}:s));};
    const move = (from: number, to: number) => { const next = [...stories]; const [s] = next.splice(from, 1); next.splice(to, 0, s); update(next); setIndex(to); };
    return <main className={styles.studio}><header className={styles.header}><button disabled={status !== 'Enregistré'} onClick={close}>← Studio</button><h1>{replay.name}{demo?" · DÉMO, aucune donnée réelle modifiée":""}</h1><span role="status">{status}</span><button onClick={() => setRetry(n => n + 1)}>Réessayer la sauvegarde</button><button onClick={() => setPreview(!preview)}>Prévisualiser</button><label><input type="checkbox" checked={ready} onChange={e => { update([...stories]); setReady(e.target.checked); }}/>Prêt à publier</label></header><nav className={styles.mobileTabs} aria-label="Panneaux de l’éditeur">{[['stories', 'Stories'], ['preview', 'Aperçu'], ['settings', 'Paramètres']].map(([id, label]) => <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</nav>{preview ? <ReplayPlayer stories={stories}/> : <div className={styles.editor} data-tab={tab}><aside className={styles.storyList}>{stories.map((s, i) => <div key={s.id} draggable onDragStart={() => { dragged.current = i; }} onDragOver={e => e.preventDefault()} onDrop={() => move(dragged.current, i)}><div className={styles.thumbnail}><StoryCard story={s}/></div><button aria-pressed={i === index} onClick={() => setIndex(i)}>{i + 1}. {s.title} {!s.visible ? '— masquée' : s.source === 'unavailable' ? '· à configurer' : ''}</button><button disabled={!i} onClick={() => move(i, i - 1)} aria-label="Monter la story">↑</button><button disabled={i === stories.length - 1} onClick={() => move(i, i + 1)} aria-label="Descendre la story">↓</button></div>)}<select aria-label="Ajouter une story" value="" onChange={e => { 
    const type = e.target.value as Story['type'];
    const next = [...stories];
    const top = stories.findIndex(s => s.type === 'top');
    const position = type === 'direction' && top >= 0 ? top + 1 : stories.length;
    next.splice(position, 0, { ...makeStories('', '', {}, [type])[0], id: crypto.randomUUID(), visible: true });
    update(next);
    setIndex(position);
    if (type === 'direction') {
        const added = next[position];
        setCalculationError('');
        void (demo ? Promise.resolve('1808,2874,1454,1872') : recalculateStory(replay.id, added))
            .then(automatic => {
                if (!automatic) return;
                version.current++;
                dirty.current = true;
                setReady(false);
                setStatus('Modifications non enregistrées');
                setStories(current => current.map(s => s.id === added.id && s.automatic === null
                    ? { ...s, automatic, value: automatic, source: 'automatic' } : s));
            }).catch(e => setCalculationError(String(e)));
    }
 }}><option value="">+ Ajouter une story</option>{kinds.map(k => <option key={k} value={k}>{labels[k]}</option>)}</select></aside><div ref={canvas} className={styles.canvas}><StoryCard key={`${story.id}-${story.config.directionFamily}-${animationKey}`} story={story}/><div className={styles.controls}><button disabled={!index} onClick={()=>setIndex(index-1)}>←</button><button onClick={()=>setAnimationKey(k=>k+1)}>Rejouer</button><button disabled={index===stories.length-1} onClick={()=>setIndex(index+1)}>→</button><button onClick={()=>{void canvas.current?.requestFullscreen();}}>Plein écran</button></div></div><aside className={styles.config}><h2>Configurer la story</h2><StorySettings key={story.id} story={story} replayId={replay.id} onChange={config => patch({ config,...(JSON.stringify(config.chart)!==JSON.stringify(story.config.chart)||JSON.stringify(config.achievements)!==JSON.stringify(story.config.achievements)?{source:'manual' as const}:{}) })} onCalculate={() => { const requestedVersion=version.current;setCalculationError(''); void (demo?Promise.resolve(story.automatic):recalculateStory(replay.id, story)).then(automatic => {if(version.current!==requestedVersion){setCalculationError('La story a changé pendant le calcul. Relancez le calcul.');return;}patch({ automatic, ...(story.source === 'manual' ? {} : { value: automatic, source: automatic === null ? 'unavailable' : 'automatic' }) });}).catch(e => setCalculationError(String(e))); }}/>{calculationError && <p role="alert">{calculationError}</p>} {story.type !== 'direction' && <><label>Titre<input value={story.title} onChange={e => patch({ title: e.target.value })}/></label><label>Texte<textarea rows={5} value={story.text} onChange={e => patch({ text: e.target.value })}/></label><label>Valeur principale<textarea value={story.value ?? ''} onChange={e => patch({ value: e.target.value || null, source: 'manual' })}/></label><p>Source : {story.source === 'manual' ? 'Valeur manuelle' : story.source === 'automatic' ? 'Calcul automatique' : 'Indisponible'}</p>{story.source === 'manual' && <label>Justification<textarea value={story.justification} onChange={e => patch({ justification: e.target.value })}/></label>}<button onClick={() => patch({ value: story.automatic, source: story.automatic === null ? 'unavailable' : 'automatic' })}>Restaurer la valeur automatique</button><label>Couleur<select value={story.color} onChange={e => patch({ color: e.target.value as Story['color'] })}>{['#D9FF43', '#1817BF', '#FF714C', '#E9DCFF', '#131B19'].map(c => <option key={c}>{c}</option>)}</select></label></>}<label><input type="checkbox" checked={story.visible} onChange={e => patch({ visible: e.target.checked })}/>Visible</label><label><input type="checkbox" checked={story.animation} onChange={e => patch({ animation: e.target.checked })}/>Animation</label><button disabled={stories.length === 1} onClick={() => { update(stories.filter((_, i) => i !== index)); setIndex(Math.max(0, index - 1)); }}>Supprimer la story</button></aside></div>}</main>;
}

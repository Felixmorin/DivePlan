"use client";
import { families, getDirection, jokes } from '@/lib/replay/direction';
import type { Story, StoryConfig } from '@/lib/replay/model';
import { registry } from '@/lib/replay/model';
import { useState,useRef,useEffect } from 'react';
export function StorySettings({ story, replayId, onChange, onCalculate }: {
    story: Story;
    replayId: string;
    onChange: (config: StoryConfig) => void;
    onCalculate: () => void;
}) {
    const [error, setError] = useState('');
    const [uploading, setUploading] = useState(false);
    const c = story.config;const latest=useRef(c);useEffect(()=>{latest.current=c;},[c]);
    const patch = (p: Partial<StoryConfig>) => onChange({ ...c, ...p });
    async function upload(file: File, field: 'mediaId' | 'signatureId' | 'logoId') { setUploading(true); setError(''); try {
        const response = await fetch(`/api/replay/media/${replayId}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
        if (!response.ok)
            throw new Error(await response.text());
        const media = await response.json();
        onChange({ ...latest.current,...{ [field]: media.id }, ...(field === 'mediaId' ? { mediaKind: media.kind } : {}) });
    }
    catch (e) {
        setError(e instanceof Error ? e.message : 'Échec du téléversement');
    }
    finally {
        setUploading(false);
    } }
    if (story.type === 'direction') {
        const d = getDirection(story.automatic, c.directionFamily, c.directionJoke);
        return <>
            <h3>Direction préférée</h3>
            <label>Famille de plongeons
                <select value={c.directionFamily} onChange={e => patch({directionFamily:e.target.value as StoryConfig['directionFamily']})}>
                    <option value="auto">Automatique</option>
                    {families.map((name,i) => <option key={name} value={i+1}>{name} {d && '· '+d.counts[i]}</option>)}
                </select>
            </label>
            <p>{d ? d.family+' · '+d.count+' / '+d.total.toLocaleString('fr-CA')+' · '+d.percent : 'Aucun résultat. Recalculez la story pour vérifier les répétitions de la période.'}</p>
            <label>Blague personnalisée
                <textarea rows={4} maxLength={150} value={c.directionJoke} placeholder={d ? jokes[d.index] : ''} onChange={e=>patch({directionJoke:e.target.value})}/>
            </label>
            <small>Insérez {'{nombre}'} pour afficher le total. Laissez vide pour la blague par défaut.</small>
            <button onClick={onCalculate}>Recalculer cette story</button>
        </>;
    }
    return <><p>{registry[story.type].description}</p><label>Sous-titre<input value={c.subtitle} onChange={e => patch({ subtitle: e.target.value })}/></label><label>Statistique secondaire<textarea value={c.secondary} onChange={e => patch({ secondary: e.target.value })}/></label><label>Source<select value={c.dataSource} onChange={e => patch({ dataSource: e.target.value as StoryConfig['dataSource'] })}><option value="recorded">Répétitions et séances enregistrées</option><option value="simulation">Notes de simulation (progression)</option><option value="coach">Validation du coach</option><option value="manual">Données manuelles</option></select></label><label>Code du plongeon<input value={c.diveCode} onChange={e => patch({ diveCode: e.target.value })}/></label><label>Hauteur<select value={c.height} onChange={e => patch({ height: e.target.value })}><option value="">Toutes</option>{['ONE_METER', 'THREE_METER', 'PLATFORM', 'CUSTOM'].map(h => <option key={h}>{h}</option>)}</select></label><label>Début de l’analyse<input type="date" value={c.start} onChange={e => patch({ start: e.target.value })}/></label><label>Fin de l’analyse<input type="date" value={c.end} onChange={e => patch({ end: e.target.value })}/></label>{story.type === 'top' && <label>Classement<select value={c.topCount} onChange={e => patch({ topCount: Number(e.target.value) as 3 | 5 })}><option value={3}>Top 3</option><option value={5}>Top 5</option></select></label>}{story.type === 'progress' && <label>Comparaison<select value={c.comparison} onChange={e => patch({ comparison: e.target.value as StoryConfig['comparison'] })}><option value="halves">Deux moitiés, minimum 3 notes chacune</option><option value="first-last">3 premières / 3 dernières notes</option></select></label>}<button onClick={onCalculate}>Recalculer cette story</button><label>Mise en page<select value={c.variant} onChange={e => patch({ variant: e.target.value as StoryConfig['variant'] })}>{['editorial', 'poster', 'minimal'].map(v => <option key={v}>{v}</option>)}</select></label><label>Animation<select value={c.animationStyle} onChange={e => patch({ animationStyle: e.target.value as StoryConfig['animationStyle'] })}>{['reveal', 'count', 'trajectory', 'none'].map(v => <option key={v}>{v}</option>)}</select></label>
 {story.type === 'profile' && <><label>Profil sportif<input list="profiles" value={c.profile} onChange={e => patch({ profile: e.target.value })}/></label><datalist id="profiles">{['L’Infatigable', 'Le Technicien', 'L’Explosif', 'L’Aventurier', 'Le Stratège', 'Le Compétiteur', 'L’Artiste', 'Le Persévérant'].map(p => <option key={p}>{p}</option>)}</datalist><p>Un profil ludique, sans portée diagnostique.</p></>}
 {story.type === 'goals' && <label>Objectifs secondaires (un par ligne, maximum 3)<textarea value={c.goals.join('\n')} onChange={e => patch({ goals: e.target.value.split('\n').slice(0, 3) })}/></label>}
 {story.type === 'new' && <div><h3>Acquisitions validées</h3>{c.achievements.map((a, i) => <fieldset key={i}><input aria-label="Code" placeholder="Code" value={a.code} onChange={e => patch({ achievements: c.achievements.map((v, j) => i === j ? { ...v, code: e.target.value } : v) })}/><input aria-label="Hauteur" placeholder="Hauteur" value={a.height} onChange={e => patch({ achievements: c.achievements.map((v, j) => i === j ? { ...v, height: e.target.value } : v) })}/><select aria-label="Acquisition" value={a.status} onChange={e => patch({ achievements: c.achievements.map((v, j) => i === j ? { ...v, status: e.target.value as typeof a.status } : v) })}><option value="tried">Essayé</option><option value="learned">Appris</option><option value="mastered">Maîtrisé</option></select><input aria-label="Date" type="date" value={a.date} onChange={e => patch({ achievements: c.achievements.map((v, j) => i === j ? { ...v, date: e.target.value } : v) })}/><label><input type="checkbox" checked={a.validated} onChange={e => patch({ achievements: c.achievements.map((v, j) => i === j ? { ...v, validated: e.target.checked } : v) })}/>Validé par le coach</label><button onClick={() => patch({ achievements: c.achievements.filter((_, j) => j !== i) })}>Retirer</button></fieldset>)}<button onClick={() => patch({ achievements: [...c.achievements, { code: '', height: '', date: '', status: 'tried', validated: false }] })}>Ajouter une acquisition</button></div>}
 {story.type === 'physical' && <>{(['Puissance', 'Force', 'Réactivité', 'Contrôle', 'Mobilité'] as const).map(d => <label key={d}><input type="checkbox" checked={c.dimensions.includes(d)} onChange={e => patch({ dimensions: e.target.checked ? [...c.dimensions, d] : c.dimensions.filter(v => v !== d) })}/>{d}</label>)}</>}
 {['physical', 'progress', 'competitions'].includes(story.type) && <label>Données du graphique : libellé ; valeur (une ligne par point)<textarea key={story.id} defaultValue={c.chart.map(p => `${p.label};${p.value}`).join('\n')} onBlur={e => { const points = e.target.value.split('\n').filter(Boolean).map(line => { const [label, value] = line.split(';'); return { label, value: Number(value?.replace(',', '.')) }; }); if (points.every(p => Number.isFinite(p.value))) {
        patch({ chart: points });
        setError('');
    }
    else
        setError('Graphique invalide : utiliser libellé ; nombre.'); }}/></label>}
 {story.type === 'coach' && <label>Nom du coach<input value={c.coachName} onChange={e => patch({ coachName: e.target.value })}/></label>}
 {(['mediaId', ...(story.type === 'coach' ? ['signatureId'] : []), ...(story.type === 'final' ? ['logoId'] : [])] as ('mediaId' | 'signatureId' | 'logoId')[]).map(field => <label key={field}>{field === 'mediaId' ? 'Photo ou vidéo' : field === 'signatureId' ? 'Signature' : 'Logo du club'}<input disabled={uploading||replayId==='demo'} type="file" accept={field === 'mediaId' ? 'image/jpeg,image/png,image/webp,video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'} onChange={e => { if (e.target.files?.[0])
        void upload(e.target.files[0], field); }}/>{c[field] && <button onClick={() => patch({ [field]: null })}>Retirer le média</button>}</label>)}{uploading && <p role="status">Téléversement…</p>}{error && <p role="alert">{error}</p>}
 {story.type === 'final' && <><h3>Statistiques de la carte</h3>{(['dives', 'time', 'consistency', 'golden', 'competitions', 'new'] as const).map(type => <label key={type}><input type="checkbox" checked={c.summaryTypes.includes(type)} onChange={e => patch({ summaryTypes: e.target.checked ? [...c.summaryTypes, type] : c.summaryTypes.filter(t => t !== type) })}/>{registry[type].label}</label>)}<label>Année ou saison<input value={c.season} onChange={e => patch({ season: e.target.value })}/></label><label>Nom visible sur la carte exportée<input value={c.displayName} onChange={e => patch({ displayName: e.target.value })}/></label><label><input type="checkbox" checked={c.exportEnabled} onChange={e => patch({ exportEnabled: e.target.checked })}/>Autoriser l’export volontaire de cette carte</label><label><input type="checkbox" checked={c.guardianConsent} onChange={e => patch({ guardianConsent: e.target.checked })}/>Consentement du représentant légal obtenu si nécessaire</label><p>Pour un mineur, l’export reste désactivé sans cette validation.</p></>}
 </>;
}

import { z } from "zod";
export const kinds = ["intro", "dives", "time", "consistency", "top", "direction", "signature", "progress", "golden", "new", "competitions", "physical", "profile", "moment", "coach", "goals", "final", "custom"] as const;
export const labels: Record<typeof kinds[number], string> = { intro: "Ton histoire", dives: "Plongeons réalisés", time: "Temps d’entraînement", consistency: "Régularité", direction: "Direction préférée", top: "Tes plongeons favoris", signature: "Plongeon signature", progress: "Ta progression", golden: "Golden Reps", new: "Nouveaux plongeons", competitions: "Compétitions", physical: "Progression physique", profile: "Ton profil sportif", moment: "Moment marquant", coach: "Le mot du coach", goals: "La suite t’appartient", final: "C’était ton Replay", custom: "Story libre" };
export const configSchema = z.object({
    season: z.string().max(60).default(''), locale: z.enum(['fr-CA', 'en-CA']).default('fr-CA'), summaryTypes: z.array(z.enum(['dives', 'time', 'consistency', 'golden', 'competitions', 'new'])).max(6).default(['dives', 'golden']), summary: z.array(z.object({ label: z.string().max(200), value: z.string().max(1000) })).max(6).default([]), subtitle: z.string().max(300).default(''), secondary: z.string().max(1000).default(''),
    diveCode: z.string().max(20).default(''), height: z.string().max(40).default(''),
    start: z.union([z.iso.date(), z.literal('')]).default(''), end: z.union([z.iso.date(), z.literal('')]).default(''),
    dataSource: z.enum(['recorded', 'simulation', 'coach', 'manual']).default('recorded'),
    directionFamily: z.enum(['auto','1','2','3','4']).default('auto'),
    directionJoke: z.string().max(150).default(''),
    comparison: z.enum(['halves', 'first-last']).default('halves'), topCount: z.union([z.literal(3), z.literal(5)]).default(5),
    variant: z.enum(['editorial', 'poster', 'minimal']).default('editorial'),
    animationStyle: z.enum(['reveal', 'count', 'trajectory', 'none']).default('reveal'),
    mediaId: z.string().uuid().nullable().default(null), mediaKind: z.enum(['image', 'video']).default('image'),
    signatureId: z.string().uuid().nullable().default(null), logoId: z.string().uuid().nullable().default(null),
    profile: z.string().max(100).default(''), goals: z.array(z.string().max(300)).max(3).default([]),
    dimensions: z.array(z.enum(['Puissance', 'Force', 'Réactivité', 'Contrôle', 'Mobilité'])).max(5).default([]),
    achievements: z.array(z.object({ code: z.string().max(20), height: z.string().max(40), status: z.enum(['tried', 'learned', 'mastered']), date: z.union([z.iso.date(), z.literal('')]), validated: z.boolean() })).max(30).default([]),
    chart: z.array(z.object({ label: z.string().max(100), value: z.number().finite() })).max(100).default([]),
    exportEnabled: z.boolean().default(false), guardianConsent: z.boolean().default(false), displayName: z.string().max(100).default(''),
    coachName: z.string().max(100).default('')
});
export type StoryConfig = z.infer<typeof configSchema>;
export const storySchema = z.object({ config: configSchema.default(() => configSchema.parse({})), id: z.string().min(1), version: z.literal(1), type: z.enum(kinds), title: z.string().max(200), text: z.string().max(4000), value: z.string().max(1000).nullable(), automatic: z.string().max(1000).nullable(), source: z.enum(["automatic", "manual", "unavailable"]), justification: z.string().max(1000), color: z.enum(["#D9FF43", "#1817BF", "#FF714C", "#E9DCFF", "#131B19"]), visible: z.boolean(), animation: z.boolean() });
export const storiesSchema = z.array(storySchema).min(1).max(60);
export type Story = z.infer<typeof storySchema>;
export type ReplayRow = {
    id: string;
    campaignId: string;
    athleteId: string;
    name: string;
    groupName: string | null;
    stories: Story[];
    revision: number;
    ready: boolean;
    published: boolean;
    scheduled?: boolean;
    viewed: boolean;
};
export type Campaign = {
    id: string;
    name: string;
    season: string;
    start: string;
    end: string;
    language?: string;
    plannedAt?: string | null;
};
export type Roster = {
    id: string;
    name: string;
    groupName: string | null;
};
export function makeStories(name: string, season: string, values: Partial<Record<Story["type"], string | null>>, types: readonly Story["type"][] = kinds): Story[] { return types.map((type, i) => ({ config: configSchema.parse({ season }), id: `${type}-${i}`, version: 1, type, title: labels[type], text: type === "intro" ? `${name} · ${season}` : type === "coach" ? "" : type === "goals" ? "À écrire ensemble." : "", value: values[type] ?? null, automatic: values[type] ?? null, source: values[type] != null ? "automatic" : "unavailable", justification: "", color: type === "golden" ? "#D9FF43" : (["#1817BF", "#D9FF43", "#FF714C", "#E9DCFF"] as const)[i % 4], visible: values[type] != null || ["intro", "coach", "goals", "final"].includes(type), animation: true })); }
export function regenerate(stories: Story[], values: Partial<Record<Story["type"], string | null>>): Story[] { return stories.map(s => { const automatic = values[s.type] ?? null; return { ...s, automatic, ...(s.source === "manual" ? {} : { value: automatic, source: automatic === null ? "unavailable" as const : "automatic" as const }) }; }); }
export const registry = Object.fromEntries(kinds.map(type => [type, { type, label: labels[type], version: 1, schema: storySchema.refine(s => s.type === type), description: ({ direction: 'Famille la plus travaillée parmi les plongeons avant, arrière, renversés et retournés.', time: 'Durées observées entre démarrage et fin, sans estimation.', progress: 'Comparaisons au sein d’une source, minimum 3 observations par fenêtre.', new: 'Validation manuelle des acquisitions, distincte des essais.', competitions: 'Résultats validés manuellement : aucune simulation assimilée à une compétition.' } as Partial<Record<Story['type'], string>>)[type] ?? 'Données enregistrées ou contenu personnalisé par le coach.' }])) as unknown as Record<Story['type'], {
    type: Story['type'];
    label: string;
    version: number;
    schema: z.ZodType<Story>;
    description: string;
}>;
export function publicationWarnings(stories: Story[]): string[] { return stories.filter(s => s.visible).flatMap(s => [...(s.source === 'unavailable' && !s.text && !s.config?.achievements.length ? [`${s.title} : données indisponibles`] : []), ...(s.source === 'manual' && !s.justification ? [`${s.title} : valeur manuelle sans justification`] : []), ...(s.type === 'new' && s.config.achievements.some(a => !a.validated) ? ['Acquisitions non validées par le coach'] : [])]); }

export function prepareStories(stories:Story[]):Story[]{return stories.map(story=>({...story,config:{...story.config,...(story.type==='new'?{achievements:story.config.achievements.filter(a=>a.validated)}:{}),...(story.type==='final'?{summary:story.config.summaryTypes.flatMap(type=>{const source=stories.find(s=>s.type===type&&s.visible&&s.value!==null);return source?[{label:source.title,value:source.value!}]:[];})}:{})}}));}

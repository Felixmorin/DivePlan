import Link from "next/link";
import { requireAthlete } from "@/lib/current-user";
import { query } from "@/lib/db";
import { storiesSchema } from "@/lib/replay/model";
import type { Story } from "@/lib/replay/model";
import { PublishedPlayer } from "./published-player";
export default async function AthleteReplayPage() { const { athlete } = await requireAthlete(); const rows = (await query<{
    id: string;
    snapshot: Story[];
    name: string;
    position: number | null;
}>(`SELECT p.id,p.snapshot,c.name,v.position FROM "ReplayPublication" p JOIN "AthleteReplay" r ON r.id=p."replayId" JOIN "ReplayCampaign" c ON c.id=r."campaignId" LEFT JOIN "ReplayView" v ON v."publicationId"=p.id WHERE r."athleteId"=$1 AND p."withdrawnAt" IS NULL AND p."availableAt"<=now() ORDER BY p."createdAt" DESC`, [athlete.id])).rows; return <main style={{ minHeight: '100dvh', background: '#131B19', color: 'white', padding: 24 }}><Link href="/athlete">← Quitter</Link><h1 style={{ fontSize: 32, fontWeight: 900, margin: '24px 0' }}>Tes histoires méritent d’être célébrées.</h1>{rows.map(r => <section key={r.id}><h2>{r.name}</h2><PublishedPlayer id={r.id} stories={storiesSchema.parse(r.snapshot)} initial={r.position ?? 0}/></section>)}{!rows.length && <p>Ton coach prépare les prochains Replay.</p>}</main>; }

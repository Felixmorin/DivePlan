import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAthlete } from "@/lib/current-user";
import { getPublishedReplays } from "@/lib/replay/access";
import { storiesSchema } from "@/lib/replay/model";
import { replay2026Schema } from "@/lib/replay/edition-2026";
import { PublishedPlayer } from "./published-player";

export default async function AthleteReplayPage({ searchParams }: {
  searchParams: Promise<{ publication?: string | string[] }>;
}) {
  const { athlete } = await requireAthlete();
  const { publication } = await searchParams;
  if (publication !== undefined && (typeof publication !== "string" || !publication)) notFound();
  const rows = await getPublishedReplays(athlete.id, publication ?? null);
  if (publication && !rows.length) notFound();

  return <main style={{ minHeight: "100dvh", background: "#131B19", color: "white", padding: 24 }}>
    <Link href={publication ? "/athlete/replay" : "/athlete"}>← Quitter</Link>
    <h1 style={{ fontSize: 32, fontWeight: 900, margin: "24px 0" }}>Tes histoires méritent d’être célébrées.</h1>
    {rows.map(row => <section key={row.id}>
      <h2>{row.name}</h2>
      {publication
        ? <PublishedPlayer id={row.id} initial={row.position ?? 0}
          content={Array.isArray(row.snapshot)
            ? { stories: storiesSchema.parse(row.snapshot) }
            : { edition: replay2026Schema.parse(row.snapshot) }}/>
        : <Link prefetch={false} href={{ pathname: "/athlete/replay", query: { publication: row.id } }}
          style={{ display: "inline-block", padding: 16, margin: "16px 0", background: "#D9FF43", color: "#131B19", borderRadius: 12, fontWeight: 800 }}>Découvrir mon Replay →</Link>}
    </section>)}
    {!rows.length && <p>Ton coach prépare les prochains Replay.</p>}
  </main>;
}

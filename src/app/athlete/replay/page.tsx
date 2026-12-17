import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAthlete } from "@/lib/current-user";
import { getPublishedReplays } from "@/lib/replay/access";
import { replay2026Schema } from "@/lib/replay/edition-2026";
import { PublishedPlayer } from "./published-player";
import { ReplayLaunchBanner } from "@/components/replay/launch-banner";

export default async function AthleteReplayPage({ searchParams }: {
  searchParams: Promise<{ publication?: string | string[]; history?: string | string[] }>;
}) {
  const { athlete } = await requireAthlete();
  const { publication, history } = await searchParams;
  if (publication !== undefined && (typeof publication !== "string" || !publication)) notFound();
  const rows = await getPublishedReplays(athlete.id, publication ?? null);
  if (publication && !rows.length) notFound();

  // Opening a Replay always starts with its animated welcome scene.
  const selected = publication || history !== "1" ? rows[0] : null;
  if (selected) return <PublishedPlayer id={selected.id} snapshot={replay2026Schema.parse(selected.snapshot)}/>;

  return <main style={{ minHeight: "100dvh", background: "#131B19", color: "white", padding: 24 }}>
    <Link href="/athlete">← Quitter</Link>
    <h1 style={{ fontSize: 32, fontWeight: 900, margin: "24px 0" }}>Tes histoires méritent d’être célébrées.</h1>
    {rows.map(row => <section key={row.id}>
      <h2>{row.name}</h2>
      <ReplayLaunchBanner href={{ pathname: "/athlete/replay", query: { publication: row.id } }} className="my-4" />
    </section>)}
    {!rows.length && <p>Ton coach prépare les prochains Replay.</p>}
  </main>;
}

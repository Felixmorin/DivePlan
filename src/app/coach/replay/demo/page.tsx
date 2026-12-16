import { notFound } from "next/navigation";
import { requireCoach } from "@/lib/current-user";
import { demoRoutesEnabled } from "@/lib/demo-routes";
import { makeStories } from "@/lib/replay/model";
import { DemoReplay } from "./demo";
export default async function DemoPage() { await requireCoach(); if (!demoRoutesEnabled())
    notFound(); return <DemoReplay stories={makeStories('Émile', '2026', { dives: '8 426', time: '184 h', consistency: '142', golden: '137', new: '7', competitions: '5', top: '405C · 748\n203C · 632\n303C · 571\n105B · 493\n5331D · 418', direction: '1808,2874,1454,1872', progress: '405C · 3 m\n4,5 → 6,5', profile: 'L’Infatigable' })}/>; }

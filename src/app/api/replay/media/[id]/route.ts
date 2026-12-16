import { randomUUID } from 'node:crypto';
import { getCurrentUser } from '@/lib/current-user';
import { query } from '@/lib/db';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
export async function GET(_request: Request, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    const user = await getCurrentUser();
    if (!user)
        return new Response(null, { status: 401 });
    const { id } = await params;
    const result = await query<{
        mime: string;
        data: Buffer;
    }>(`SELECT m.mime,m.data FROM "ReplayMedia" m JOIN "AthleteReplay" r ON r.id=m."replayId" JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" LEFT JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE m.id=$1 AND ((c."clubId"=$2 AND c."coachId"=$3 AND g."coachId"=$3) OR (a."userId"=$4 AND EXISTS(SELECT 1 FROM "ReplayPublication" p CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p.snapshot)='array' THEN p.snapshot ELSE '[]'::jsonb END) s WHERE p."replayId"=r.id AND p."availableAt"<=now() AND p."withdrawnAt" IS NULL AND (s->'config'->>'mediaId'=m.id OR s->'config'->>'signatureId'=m.id OR s->'config'->>'logoId'=m.id))))`, [id, user.clubId, user.role === 'COACH' ? user.coach?.id : null, user.role === 'ATHLETE' ? user.id : null]);
    const media = result.rows[0];
    return media ? new Response(new Uint8Array(media.data), { headers: { ...headers, 'Content-Type': media.mime } }) : new Response(null, { status: 404, headers });
}
export async function POST(request: Request, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    const user = await getCurrentUser();
    if (!user || user.role !== 'COACH' || !user.coach)
        return new Response(null, { status: 403 });
    if (request.headers.get('origin') !== new URL(request.url).origin)
        return new Response(null, { status: 403 });
    const { id } = await params;
    const allowed = await query(`SELECT r.id FROM "AthleteReplay" r JOIN "ReplayCampaign" c ON c.id=r."campaignId" JOIN "Athlete" a ON a.id=r."athleteId" JOIN "TrainingGroup" g ON g.id=a."groupId" WHERE r.id=$1 AND c."clubId"=$2 AND c."coachId"=$3 AND g."coachId"=$3`, [id, user.clubId, user.coach.id]);
    if (!allowed.rowCount)
        return new Response(null, { status: 404 });
    const mime = request.headers.get('content-type') ?? '';
    if (!['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'].includes(mime))
        return new Response('Format non pris en charge', { status: 415 });
    const reader = request.body?.getReader();
    if (!reader)
        return new Response(null, { status: 400 });
    const parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
        const { value, done } = await reader.read();
        if (done)
            break;
        size += value.length;
        if (size > 20 * 1024 * 1024) {
            await reader.cancel();
            return new Response('Maximum 20 Mo', { status: 413 });
        }
        parts.push(value);
    }
    const bytes = Buffer.concat(parts);
    const valid = mime === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : mime === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : mime === 'image/webp' ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' : mime === 'video/mp4' ? bytes.toString('ascii', 4, 8) === 'ftyp' : bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
    if (!valid)
        return new Response('Contenu invalide', { status: 415 });
    const mediaId = randomUUID();
    await query(`INSERT INTO "ReplayMedia" (id,"replayId",mime,data) VALUES ($1,$2,$3,$4)`, [mediaId, id, mime, bytes]);
    return Response.json({ id: mediaId, kind: mime.startsWith('video/') ? 'video' : 'image' }, { headers });
}

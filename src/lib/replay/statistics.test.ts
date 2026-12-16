import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
test('Replay: période Toronto, répétitions effectuées, aucun transfert entre athlètes', async () => {
    const db = new PGlite();
    try {
        await db.exec(`CREATE TABLE "AthleteDiveRepetition"("athleteId" text,"diveCode" text,height text,"repetitionsCompleted" integer,timestamp timestamp);
 INSERT INTO "AthleteDiveRepetition" VALUES ('a','203C','THREE_METER',4,'2026-01-01 04:59:00'),('a','203C','THREE_METER',6,'2026-01-01 05:00:00'),('a','203C','THREE_METER',3,'2027-01-01 04:59:00'),('a','203C','THREE_METER',100,'2027-01-01 05:00:00'),('b','203C','THREE_METER',1000,'2026-05-01 12:00:00');`);
        const sql = readFileSync('src/lib/replay/statistics.ts', 'utf8').match(/`(SELECT r\."diveCode"[\s\S]*?)`/)![1];
        const result = await db.query<{
            total: string;
        }>(sql, ['a', '2026-01-01', '2026-12-31']);
        assert.equal(Number(result.rows[0].total), 9);
        const missing = await db.query(sql, ['missing', '2026-01-01', '2026-12-31']);
        assert.equal(missing.rows.length, 0);
    }
    finally {
        await db.close();
    }
});

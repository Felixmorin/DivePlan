import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { competitionProgress } from "./competition-progress";
import { defaultReplaySettings, type Replay2026, type ReplaySettings } from "./edition-2026";

const result = (date: string, height: number, points?: number) => ({ date, height, points, personalRecord: false });
const start = "2026-01-01", end = "2026-12-31";

test("Les scores officiels restent chronologiques et séparés par hauteur et période", () => {
  const series = competitionProgress([
    result("2026-10-12", 3, 298.4), result("2026-02-01", 1, 200),
    result("2026-02-01", 3, 246.8), result("2026-06-01", 3, 240),
    result("2026-10-12", 1, 228.4), result("2026-07-01", 5),
    result("2025-12-30", 3, 100), result("2027-01-01", 3, 500),
  ], start, end);
  assert.deepEqual(series.map(s => s.height), [1, 3]);
  assert.deepEqual(series[1].points.map(p => p.points), [246.8, 240, 298.4]);
  assert.ok(Math.abs(series[0].change! - .142) < .0001);
  assert.ok(Math.abs(series[1].change! - .209076) < .0001);
});

test("Les données insuffisantes, zéros, baisses et égalités ne créent pas de fausse progression", () => {
  assert.deepEqual(competitionProgress([], start, end), []);
  assert.equal(competitionProgress([result(start, 1, 200)], start, end)[0].change, null);
  assert.equal(competitionProgress([result(start, 1, 200), result(start, 1, 240)], start, end)[0].change, null);
  const series = competitionProgress([
    result(start, 1, 0), result(end, 1, 200),
    result(start, 3, 200), result(end, 3, 150),
    result(start, 5, 200), result(end, 5, 200),
  ], start, end);
  assert.deepEqual(series.map(s => s.change), [null, -.25, 0]);
});

// Exercise the real scene with a recording canvas, including reduced motion.
async function player(results: ReplaySettings["results"], reduce = false) {
  const labels: string[] = [];
  const context = new Proxy({ globalAlpha: 1 }, {
    get(target, key) {
      if (key in target) return target[key as keyof typeof target];
      if (key === "fillText") return (text: unknown) => labels.push(String(text));
      if (key === "measureText") return () => ({ width: 100, actualBoundingBoxAscent: 70 });
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop() {} });
      return () => {};
    },
  });
  const canvas = { getContext: () => context };
  const exports = {} as { createReplayCanvas: (canvas: unknown, snapshot: Replay2026, reduce: boolean) => Promise<{
    slides: { label: string; duration?: number }[]; render(index: number, time: number): void;
  }> };
  runInNewContext(ts.transpileModule(readFileSync("src/components/replay/canvas-2026.js", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports,
    require: () => ({ competitionProgress }),
    Image: class { decode() { return Promise.resolve(); } },
    document: { fonts: { load: async () => [] }, createElement: () => canvas },
  });
  const engine = await exports.createReplayCanvas(canvas, {
    edition: "canvas-2026", start, end, firstName: "Alice", clubName: "Club",
    trainingMinutes: null, completedSessions: 0, attendanceDates: [], groupDives: 0,
    repetitions: [], progress: null, settings: { ...defaultReplaySettings, results },
  }, reduce);
  const index = engine.slides.findIndex(s => s.label.startsWith("Évolution des scores en compétition"));
  assert.ok(index > 0);
  return { engine, index, labels };
}

test("La page compétition existe pour tous les athlètes et rend chaque hauteur, même sans simulation", async () => {
  for (const reduce of [false, true]) {
    const { engine, index, labels } = await player([
      result(start, 1, 200), result(end, 1, 228.4),
      result(start, 3, 246.8), result("2026-06-01", 3, 230), result(end, 3, 298.4),
    ], reduce);
    const duration = engine.slides[index].duration!;
    for (let t = 0; t < duration; t += .1) engine.render(index, t);
    assert.ok(labels.includes("ÉVOLUTION · 1 MÈTRE"));
    assert.ok(labels.includes("ÉVOLUTION · 3 MÈTRES"));
    assert.ok(labels.includes("+14,2 %"));
    assert.ok(labels.includes("+20,9 %"));
  }
  for (const results of [[], [result(start, 1, 0)], [result(start, 3, 200), result(end, 3, 150)]]) {
    const { engine, index, labels } = await player(results);
    for (let t = 0; t < 10.4; t += .1) engine.render(index, t);
    assert.equal(labels.includes("TU N’ES PLUS AU MÊME"), false);
    if (!results.length) assert.ok(labels.includes("Aucun score officiel renseigné"));
  }
});

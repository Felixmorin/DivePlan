import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import { defaultReplaySettings, replay2026Schema } from "./edition-2026";

function load<T>(file: string, dependencies: Record<string, unknown>, globals = {}): T {
  const exports = {};
  const source = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(source, {
    exports, ...globals,
    require(name: string) {
      if (name === "react/jsx-runtime") return jsx;
      assert.ok(name in dependencies, name);
      return dependencies[name];
    },
  });
  return exports as T;
}

type Element = { type: unknown; props: Record<string, unknown> };
const snapshot = replay2026Schema.parse({
  edition: "canvas-2026", start: "2026-01-01", end: "2026-12-31", firstName: "Alice", clubName: "Club",
  trainingMinutes: 60, completedSessions: 1, attendanceDates: ["2026-01-10"], groupDives: 0,
  repetitions: [], progress: null, settings: defaultReplaySettings,
});

test("la découverte ouvre directement le dernier Replay, même si une position est enregistrée", async () => {
  const rows = [{ id: "latest", name: "2026", snapshot, position: 8 }, { id: "older", name: "Ancien", snapshot, position: 3 }];
  const { default: page } = load<{
    default: (props: { searchParams: Promise<{ publication?: string; history?: string }> }) => Promise<Element>;
  }>("src/app/athlete/replay/page.tsx", {
    "next/link": { default: "link" },
    "next/navigation": { notFound: () => { throw new Error("404"); } },
    "@/lib/current-user": { requireAthlete: async () => ({ athlete: { id: "alice" } }) },
    "@/lib/replay/access": { getPublishedReplays: async (athlete: string, id: string | null) => {
      assert.equal(athlete, "alice");
      return id ? rows.filter(row => row.id === id) : rows;
    } },
    "@/lib/replay/edition-2026": { replay2026Schema },
    "./published-player": { PublishedPlayer: "player" },
    "@/components/replay/launch-banner": { ReplayLaunchBanner: "launch" },
  });

  const opened = await page({ searchParams: Promise.resolve({}) });
  assert.equal(opened.type, "player");
  assert.equal(opened.props.id, "latest");
  assert.equal(opened.props.initial, undefined);
  assert.equal((await page({ searchParams: Promise.resolve({ history: "1" }) })).type, "main");
  assert.equal((await page({ searchParams: Promise.resolve({ publication: "older" }) })).props.id, "older");
  await assert.rejects(page({ searchParams: Promise.resolve({ publication: "unauthorized" }) }), /404/);
});

test("le clic demande le plein écran immédiatement et tolère son refus", async () => {
  let requests = 0;
  const document = {
    fullscreenElement: null as object | null,
    fullscreenEnabled: true,
    documentElement: { requestFullscreen: () => { requests++; return Promise.reject(new Error("Refus du navigateur")); } },
  };
  const { ReplayLaunchLink } = load<{ ReplayLaunchLink: (props: { href: string }) => Element }>(
    "src/components/replay/launch-link.tsx", { "next/link": { default: "link" } }, { document },
  );
  const link = ReplayLaunchLink({ href: "/athlete/replay" });
  const click = link.props.onClick as (event: { button: number; ctrlKey?: boolean }) => void;
  click({ button: 0 });
  assert.equal(requests, 1);
  assert.equal(link.props.href, "/athlete/replay");
  click({ button: 0, ctrlKey: true });
  click({ button: 1 });
  document.fullscreenEnabled = false;
  click({ button: 0 });
  document.fullscreenEnabled = true;
  document.fullscreenElement = {};
  click({ button: 0 });
  assert.equal(requests, 1);
  await Promise.resolve();
});

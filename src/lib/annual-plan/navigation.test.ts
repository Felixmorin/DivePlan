import assert from "node:assert/strict";
import { test } from "node:test";
import { navigation, planHref, planTabHref, selectPlan, type PlanOption } from "./navigation";

const start = "2026-12-30";
const end = "2027-01-12";
const structure = {
  name: "Hiver", start, end, weekStartsOn: 1 as const,
  blocks: [
    { id: "a", name: "Base", start, end: "2027-01-05", phases: [] },
    { id: "b", name: "Suite", start: "2027-01-06", end: "2027-01-10", phases: [] },
  ],
};
const group: PlanOption = { planId: "s1", groupId: "g", athleteId: null, label: "G", name: "Hiver", start, end };
const athlete = { ...group, planId: "s2", athleteId: "a", label: "A" };

test("a link selects only a matching authorized owner and season", () => {
  const plans = [{ ...athlete, planId: "old", end: "2026-12-31" }, athlete, group];
  const choose = (params: Parameters<typeof selectPlan>[1]) => selectPlan(plans, params, "2027-01-01");
  assert.equal(choose({ athlete: "a" }), athlete);
  assert.equal(choose({ season: "s1" }), group);
  for (const input of [{ group: "g", athlete: "a" }, { athlete: "x" }, { group: "g", season: "s2" },
    { group: ["g", "g"] }, { athlete: "a", season: "bad" }, { athlete: "" }]) {
    assert.equal(choose(input), undefined);
  }
  assert.equal(selectPlan([], {}, start), undefined);
});

test("the week tab requests the current week without inheriting a previous block or week", () => {
  for (const plan of [group, athlete]) {
    for (const tab of ["season", "block", "competitions"]) {
      const state = navigation(structure, start, { tab, week: "2", block: "b" });
      assert.equal(planTabHref(plan, "week", state), planHref(plan, "week"));
      assert.equal(planTabHref(plan, "block", state), planHref(plan, "block", 2, "b"));
    }
    const selected = navigation(structure, start, { tab: "week", week: "2", block: "b" });
    assert.equal(planTabHref(plan, "week", selected), planHref(plan, "week", 2, "b"));
  }
});

test("season and block open the exact week across New Year for both contexts", () => {
  for (const plan of [group, athlete]) {
    const url = new URL(planHref(plan, "week", 2, "b"), "https://example.test");
    const params = Object.fromEntries(url.searchParams);
    assert.equal(selectPlan([group, athlete], params, start), plan);
    assert.equal(params.season, plan.planId);
    assert.equal(params.athlete, plan.athleteId ?? undefined);
    assert.equal(params.group, plan.athleteId ? undefined : plan.groupId);
    const state = navigation(structure, start, params);
    assert.equal(state.tab, "week");
    assert.equal(state.block?.id, "b");
    assert.deepEqual(state.week, { number: 2, start: "2027-01-04", end: "2027-01-10" });
    assert.equal(state.blockFor(3), undefined);
    assert.equal(navigation(structure, start, { block: "b" }).week.number, 2);
    assert.equal(navigation(structure, start, { block: "b", week: "1" }).block?.id, "a");
  }
});

test("invalid query values and partial weeks respect the athlete's first available week", () => {
  const from = "2027-01-06";
  for (const week of ["0", "-1", "1", "4", "2.5", "3e0", "3x", ["2", "3"]]) {
    const state = navigation(structure, from, { week, block: "a", tab: "__proto__" });
    assert.equal(state.tab, "season");
    assert.equal(state.week.number, 2);
    assert.equal(state.block?.id, "b");
  }
  const last = navigation(structure, from, { week: "3" });
  assert.equal(last.week.end, end);
  assert.equal(last.block, undefined);
  assert.equal(navigation({ ...structure, blocks: [], end: start }, start, {}).weeks.length, 1);
});

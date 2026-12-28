import { z } from "zod";
import { configuration, sections, type Configuration } from "@/lib/annual-plan/contracts";
import type { PlanOption } from "@/lib/annual-plan/navigation";
import type { configurationRoster } from "@/lib/annual-plan/service";

export type Props = Awaited<ReturnType<typeof configurationRoster>> & { options: PlanOption[]; today: string; season?: string;
  replacement?: { id: string; groupId: string; athleteId?: string; start: string; end: string; weekStartsOn: 0 | 1 } };
export type Member = Configuration["participants"][number];
const date = z.union([z.iso.date().refine(d => d >= "0100-01-01"), z.literal("")]);
const periodFields = {
  name: z.string().max(200), start: date, end: date
};
const block = sections.shape.structure.shape.blocks.element;
const phase = block.shape.phases.element.extend(periodFields);
const unfinishedGoals = z.array(sections.shape.commonGoals.element.safeExtend({
  title: z.string().max(200), unit: z.string().max(200)
})).max(250);
const draftSchema = configuration.extend({
  objectives: unfinishedGoals.optional(),
  structure: sections.shape.structure.extend({
    name: z.string().max(200), start: date, end: date,
    blocks: z.array(block.extend({ ...periodFields, phases: z.array(phase).max(200) })).max(500)
  }),
  participants: z.array(configuration.shape.participants.element.extend({ effectiveFrom: date, objectives: unfinishedGoals.optional() })).max(250)
});
const session = z.object({
  version: z.union([z.literal(2), z.literal(3)]).default(2), draft: draftSchema, step: z.int().min(0).max(5),
  imports: z.object({ blocks: z.boolean(), goals: z.boolean(), facilities: z.boolean(), schedule: z.boolean() }).optional(),
  manual: z.boolean().default(true), expanded: z.string().default(""),
  edit: z.object({ blockId: z.string(), phase }).optional()
});
export type Session = z.output<typeof session>;

export function participant(athleteId: string, effectiveFrom: string): Member {
  return { athleteId, effectiveFrom, planId: crypto.randomUUID(), custom: [] };
}

export function initial(groupId: string, athleteId?: string | null): Session {
  return { version: 3, step: 0, expanded: "", manual: !!athleteId, draft: {
    groupId, group: !athleteId, source: "blank", origin: null, participants: athleteId ? [participant(athleteId, "")] : [],
    structure: { name: "", start: "", end: "", weekStartsOn: 1, blocks: [] },
    requestId: crypto.randomUUID(), planId: crypto.randomUUID()
  } };
}

export function newSession(context: Props, active?: PlanOption) {
  const replacement = context.replacement;
  if (!replacement) return initial(active?.groupId ?? context.roster[0].groupId, active?.athleteId);
  const value = initial(replacement.groupId, replacement.athleteId);
  const { start, end, weekStartsOn } = replacement;
  value.draft.structure = { ...value.draft.structure, start, end, weekStartsOn };
  for (const member of value.draft.participants) member.effectiveFrom = start;
  return value;
}

export function restore(raw: string, { roster, options }: Props) {
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { return; }
  const result = session.safeParse(decoded);
  if (!result.success) return;
  const data = result.data;
  if (data.version === 2) {
    if (data.step > 3) return;
    data.step = [0, 4, 1, 5][data.step];
    data.version = 3;
  }
  const { groupId, participants, origin, structure } = data.draft;
  const group = roster.filter(r => r.groupId === groupId);
  if (!group.length || participants.some(p => !group.some(r => r.athleteId === p.athleteId)) ||
    (origin && !options.some(o => o.planId === origin.planId && o.groupId === groupId)) ||
    new Set(participants.map(p => p.athleteId)).size !== participants.length ||
    (data.edit && !structure.blocks.some(b => b.id === data.edit?.blockId))) return;
  if (data.step && (!structure.start || !structure.end || structure.start > structure.end ||
    !structure.name.trim() || Date.parse(structure.end) - Date.parse(structure.start) > 6998 * 86400000)) data.step = 0;
  return data;
}

export function matchingPlans(plans: PlanOption[], draft: Configuration, athleteId: string | null) {
  const { start, end } = draft.structure;
  return plans.filter(p => p.athleteId === athleteId &&
    ((p.start <= end && p.end >= start) || (!!p.templateId && p.templateId === draft.origin?.planId)));
}

export function conflict(plans: PlanOption[], draft: Configuration, athleteId: string) {
  const matches = matchingPlans(plans, draft, athleteId);
  if (matches.some(p => p.templateId)) return "Déjà rattaché à une saison de groupe.";
  if (matches.length && (draft.source !== "link" || matches.length > 1)) return "Plan existant sur cette période.";
  return "";
}

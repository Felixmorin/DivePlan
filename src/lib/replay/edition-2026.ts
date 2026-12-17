import { z } from "zod";

export const replayEdition = "canvas-2026";
export const replayStart = "2026-01-01";
export const replayEnd = "2026-12-31";

export const dnaProfiles = {
  infatigable: "L’Infatigable",
  explorateur: "L’Explorateur",
  batisseur: "Le Bâtisseur",
  cascadeur: "Le Cascadeur",
  perfectionniste: "Le Perfectionniste",
  technicien: "Le Technicien",
};

export const periodSchema = z.object({
  start: z.iso.date(),
  end: z.iso.date(),
}).refine(p => p.start >= replayStart && p.end <= replayEnd && p.start <= p.end, "Choisis une période valide en 2026.");

const resultSchema = z.object({
  date: z.iso.date(),
  height: z.number().positive().max(30),
  points: z.number().nonnegative().max(10000).optional(),
  personalRecord: z.boolean(),
  bestDive: z.object({ code: z.string().trim().min(1).max(12), mark: z.number().min(0).max(10) }).optional(),
});

export const replaySettingsSchema = z.object({
  dnaSettings: z.object({
    profile: z.enum(Object.keys(dnaProfiles) as [keyof typeof dnaProfiles, ...(keyof typeof dnaProfiles)[]]),
    phrase: z.string().trim().max(100),
    traits: z.array(z.string().trim().max(24)).length(3),
  }).nullable(),
  directionSettings: z.object({
    family: z.enum(["auto", "1", "2", "3", "4"]),
    joke: z.string().trim().max(150),
  }),
  results: z.array(resultSchema).max(100),
  exportEnabled: z.boolean(),
  guardianConsent: z.boolean(),
});

export const defaultReplaySettings = replaySettingsSchema.parse({
  dnaSettings: null,
  directionSettings: { family: "auto", joke: "" },
  results: [],
  exportEnabled: false,
  guardianConsent: false,
});

export const replay2026Schema = z.object({
  edition: z.literal(replayEdition),
  start: z.iso.date(),
  end: z.iso.date(),
  firstName: z.string(),
  clubName: z.string(),
  trainingMinutes: z.number().int().nonnegative().nullable(),
  trainingTimeBasis: z.literal("planned").optional(),
  attendanceBasis: z.literal("group-and-individual").optional(),
  completedSessions: z.number().int().nonnegative(),
  attendanceDates: z.array(z.iso.date()),
  groupDives: z.number().int().nonnegative(),
  repetitions: z.array(z.object({
    code: z.string(),
    height: z.number().positive().nullable(),
    total: z.number().int().positive(),
    family: z.number().int().min(1).max(4).nullable(),
  })),
  progress: z.object({
    height: z.number().positive(),
    code: z.string(),
    dates: z.array(z.iso.date()).length(2),
    scores: z.array(z.number().nonnegative()).length(2),
  }).nullable(),
  settings: replaySettingsSchema,
});

export type Replay2026 = z.infer<typeof replay2026Schema>;
export type ReplaySettings = z.infer<typeof replaySettingsSchema>;
export type Replay2026Row = {
  id: string;
  athleteId: string;
  start: string;
  end: string;
  revision: number;
  status: "draft" | "scheduled" | "published";
  publicationId: string | null;
  availableAt: string | null;
  settings: ReplaySettings;
};

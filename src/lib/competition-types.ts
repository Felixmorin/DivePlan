export const competitionTypes = {
  SIMULATION: { label:"Simulation", short:"SIM.", color:"#64748B" },
  REGIONAL: { label:"Régionale", short:"RÉG.", color:"#0D9488" },
  ESPOIR: { label:"Espoir", short:"ESP.", color:"#2563EB" },
  PROVINCIAL: { label:"Provinciale", short:"PROV.", color:"#7C3AED" },
  NATIONAL: { label:"Nationale", short:"NAT.", color:"#B45309" },
  INTERNATIONAL: { label:"Internationale", short:"INT.", color:"#BE185D" }
};

export type CompetitionType = keyof typeof competitionTypes;
export const genericCompetition = { label:"Compétition", short:"COMP.", color:"var(--muted,#51647b)" };

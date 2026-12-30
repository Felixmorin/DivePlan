import { competitionTypes, genericCompetition, type CompetitionType } from "@/lib/competition-types";

export function CompetitionTypeSelect({ value, disabled }: { value?: CompetitionType | null; disabled?: boolean }) {
  return (
    <label className="block text-xs font-black text-[var(--color-ink)]">
      <span className="mb-1.5 block">Type de compétition</span>
      <select name="competitionType" defaultValue={value ?? ""} disabled={disabled}
        className="h-11 w-full rounded-xl border border-[var(--color-border)] bg-white px-3 text-sm font-semibold">
        <option value="">{genericCompetition.label}</option>
        {Object.entries(competitionTypes).map(([key, type]) =>
          <option key={key} value={key}>{type.label}</option>
        )}
      </select>
    </label>
  );
}

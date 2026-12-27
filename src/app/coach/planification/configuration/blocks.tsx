import { Button } from "@/components/ui/button";
import type { Sections } from "@/lib/annual-plan/contracts";

type Block = Sections["structure"]["blocks"][number];
type Phase = Block["phases"][number];

function period() {
  return { id: crypto.randomUUID(), name: "", start: "", end: "" };
}

function PeriodFields({ title, value, update, remove }: {
  title: string; value: Phase; update: (next: Phase) => void; remove: () => void;
}) {
  return <div className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_10rem_auto]">
    <label>{title}<input required maxLength={200} value={value.name}
      onChange={e => update({ ...value, name: e.target.value })} /></label>
    <label>Début<input required type="date" value={value.start}
      onChange={e => update({ ...value, start: e.target.value })} /></label>
    <label>Fin<input required type="date" value={value.end}
      onChange={e => update({ ...value, end: e.target.value })} /></label>
    <Button type="button" variant="ghost" onClick={remove} aria-label={"Retirer " + title}>Retirer</Button>
  </div>;
}

export function Blocks({ blocks, change }: { blocks: Block[]; change: (next: Block[]) => void }) {
  return <>
    {blocks.map((block, index) => {
      function set(patch: Partial<Block>) {
        change(blocks.map(b => b.id === block.id ? { ...b, ...patch } : b));
      }
      return <fieldset key={block.id} className="min-w-0 space-y-3 rounded-xl border p-3">
        <PeriodFields title={"Bloc " + (index + 1)} value={block} update={set}
          remove={() => change(blocks.filter(b => b.id !== block.id))} />
        {block.phases.map((phase, i) => <PeriodFields key={phase.id} title={"Phase " + (i + 1)} value={phase}
          update={next => set({ phases: block.phases.map(p => p.id === phase.id ? next : p) })}
          remove={() => set({ phases: block.phases.filter(p => p.id !== phase.id) })} />)}
        <Button type="button" variant="outline" onClick={() => set({ phases: [...block.phases, period()] })}>Ajouter une phase</Button>
      </fieldset>;
    })}
    <Button type="button" variant="outline" onClick={() => change([...blocks, { ...period(), phases: [] }])}>Ajouter un bloc</Button>
  </>;
}

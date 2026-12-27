"use client";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function PlanError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="p-4">
      <EmptyState title="Impossible de charger le plan annuel"
        description="Vérifiez votre connexion puis réessayez."
        action={<Button onClick={retry}>Réessayer</Button>} />
    </div>
  );
}

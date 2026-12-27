import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div role="status" className="space-y-4 p-5">
      <span className="sr-only">Chargement du plan annuel…</span>
      <Skeleton className="h-10 w-48 motion-reduce:animate-none" />
      <Skeleton className="h-32 motion-reduce:animate-none" />
      <Skeleton className="h-56 motion-reduce:animate-none" />
    </div>
  );
}

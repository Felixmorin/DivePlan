import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div role="status" className="min-w-0 space-y-3 px-4 py-2 lg:px-6">
      <span className="sr-only">Chargement du plan annuel…</span>
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-10 w-full sm:w-60"/>
        <Skeleton className="h-10 w-full sm:w-80"/>
        <Skeleton className="h-10 w-52 sm:ml-auto"/>
      </div>
      <Skeleton className="h-10 max-w-md"/>
      <Skeleton className="h-20 w-full rounded-lg"/>
      <Skeleton className="h-10 max-w-3xl"/>
      <Skeleton className="h-72 w-full rounded-lg"/>
      <Skeleton className="h-36 w-full rounded-lg"/>
      <Skeleton className="h-20 w-full rounded-lg"/>
    </div>
  );
}

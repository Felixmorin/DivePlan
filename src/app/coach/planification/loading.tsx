import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div role="status" className="min-w-0 space-y-5 px-2 py-1 sm:px-4 lg:px-6">
      <span className="sr-only">Chargement du plan annuel…</span>
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton className="h-10 w-full sm:w-60"/>
        <Skeleton className="h-10 w-full sm:w-80"/>
        <Skeleton className="h-10 w-52 sm:ml-auto"/>
      </div>
      <Skeleton className="h-8 max-w-md"/>
      <Skeleton className="h-14 w-full"/>
      <Skeleton className="h-7 w-44"/>
      <div className="space-y-2">
        {[32,40,32].map((height,i) => <Skeleton key={i} style={{ height }} className="w-full"/>)}
      </div>
      <Skeleton className="h-7 w-60"/>
      <Skeleton className="h-48 w-full"/>
      <Skeleton className="h-11 w-full"/>
    </div>
  );
}

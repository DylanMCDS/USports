import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <AppShell alwaysNav>
      <PageLayout className="pt-4 md:pt-8">
        <div role="status" className="grid items-center gap-6 lg:grid-cols-2 lg:gap-10">
          <Skeleton shape="tile" className="mx-auto aspect-square !h-auto max-h-[40svh] max-w-[520px] lg:max-h-[60svh]" />
          <div className="flex flex-col gap-4">
            <p className="font-bold text-text-2">Preparando tu resumen…</p>
            <Skeleton className="!h-12 !w-3/4" />
            <Skeleton className="max-w-[420px]" />
            <Skeleton className="!h-14" />
          </div>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-3 border-t border-line pt-5 md:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} shape="tile" />)}
        </div>
      </PageLayout>
    </AppShell>
  );
}

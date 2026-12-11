import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <AppShell alwaysNav>
      <PageLayout className="flex flex-col gap-6 pt-6">
        <Skeleton shape="tile" className="aspect-square h-auto max-w-[520px]" />
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-5 w-full max-w-[420px]" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton shape="tile" /><Skeleton shape="tile" />
        </div>
      </PageLayout>
    </AppShell>
  );
}

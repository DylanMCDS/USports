import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { Hero } from "@/components/landing/Hero";

export default function Home() {
  return (
    <AppShell>
      <PageLayout>
        <Hero />
      </PageLayout>
    </AppShell>
  );
}

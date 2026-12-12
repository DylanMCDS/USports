import { AppShell, PageLayout } from "@/components/ui/AppShell";
import { FinalCta } from "@/components/landing/FinalCta";
import { Hero } from "@/components/landing/Hero";
import { Steps } from "@/components/landing/Steps";
import { WowStrip } from "@/components/landing/WowStrip";
import { loadExample } from "@/components/landing/fixtures";

export default async function Home() {
  const example = await loadExample();
  return (
    <AppShell>
      <PageLayout>
        <Hero example={example} />
        <WowStrip example={example} />
        <Steps />
        <FinalCta />
      </PageLayout>
    </AppShell>
  );
}

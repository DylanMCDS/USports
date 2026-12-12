export function CoachTip({ tip }: { tip: string }) {
  return (
    <section data-testid="summary-coach-tip">
      <h2 className="num mb-4 text-title font-extrabold uppercase">Consejo del coach</h2>
      <p className="max-w-[44ch] text-lead">{tip}</p>
    </section>
  );
}

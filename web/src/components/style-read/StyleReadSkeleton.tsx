/** Forma de la lectura de estilo mientras responde /api/avatar: frase + 5 piezas. */
export function StyleReadSkeleton() {
  return (
    <div data-testid="style-read-skeleton" aria-hidden className="flex w-full max-w-[358px] flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="skeleton h-9 w-full rounded-control" />
        <div className="skeleton h-9 w-2/3 rounded-control" />
      </div>
      <div className="flex flex-col divide-y divide-line border-y border-line">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4 py-3">
            <div className="skeleton h-5 w-20 rounded-control" />
            <div className="skeleton h-6 flex-1 rounded-control" />
            <div className="skeleton h-6 w-6 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type Format = "story" | "square";

/** Share = Web Share API with the PNG file + link; falls back to download + copy link. */
export function ShareActions({ id, title, fixture }: { id: string; title: string; fixture?: boolean }) {
  const toast = useToast();
  const [format, setFormat] = useState<Format>("story");
  const [busy, setBusy] = useState(false);
  const imgUrl = (f: Format) => `/api/share/${id}?format=${f}${fixture ? "&fixture=1" : ""}`;
  const link = () => `${location.origin}/s/${id}${fixture ? "?fixture=1" : ""}`;

  async function png(): Promise<File> {
    const res = await fetch(imgUrl(format));
    if (!res.ok) throw new Error("png");
    return new File([await res.blob()], `usports-${format}.png`, { type: "image/png" });
  }

  function download(file: File) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link());
      toast({ message: "Enlace copiado", tone: "ok" });
    } catch {
      toast({ message: "No pudimos copiar el enlace", tone: "bad" });
    }
  }

  async function share() {
    setBusy(true);
    try {
      const file = await png();
      const data: ShareData = { title, text: `${title} · mi sesión en USports`, url: link(), files: [file] };
      if (navigator.canShare?.(data)) {
        await navigator.share(data);
      } else {
        download(file);
        await navigator.clipboard?.writeText(link()).catch(() => {});
        toast({ message: "Imagen descargada y enlace copiado", tone: "ok" });
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast({ message: "No pudimos preparar la imagen. Intenta de nuevo.", tone: "bad" });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      download(await png());
    } catch {
      toast({ message: "No pudimos preparar la imagen. Intenta de nuevo.", tone: "bad" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="summary-share">
      <div role="radiogroup" aria-label="Formato de la imagen" className="inline-flex self-start rounded-control border border-line-strong p-1">
        {([["story", "Historia"], ["square", "Cuadrada"]] as const).map(([f, label]) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={format === f}
            onClick={() => setFormat(f)}
            className={`min-h-11 rounded-control px-4 text-body font-bold transition-colors duration-[160ms] ${format === f ? "bg-text text-bg" : "text-text-2"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <Button size="lg" full loading={busy} onClick={share}>Compartir mi resumen</Button>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="ghost" onClick={save} disabled={busy}>Descargar</Button>
        <Button variant="ghost" onClick={copy}>Copiar enlace</Button>
      </div>
    </div>
  );
}

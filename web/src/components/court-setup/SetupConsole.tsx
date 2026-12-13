"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { AppShell } from "@/components/ui/AppShell";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Corners } from "@/components/demo/calibration";
import SetupEditor from "./SetupEditor";
import TabletPanel from "./TabletPanel";
import { cameraHint, type CameraStatus, type SetupData, type SetupState } from "./types";

type Save = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "failed" };

function CameraPanel({ camera }: { camera: CameraStatus | null }) {
  if (!camera) {
    return (
      <section aria-labelledby="cam-h">
        <h2 id="cam-h" className="num text-title font-bold">Cámara fija</h2>
        <p data-testid="camera-empty" className="mt-2 text-body text-text-2">
          Esta cancha todavía no tiene cámara fija. Configura la fuente en el equipo de la cancha; mientras tanto puedes usar la estación de respaldo.
        </p>
      </section>
    );
  }
  return (
    <section aria-labelledby="cam-h">
      <h2 id="cam-h" className="num text-title font-bold">Cámara fija</h2>
      <div data-testid="camera-status" className="mt-2 flex flex-wrap items-center gap-3">
        <Badge tone={camera.connected ? "ok" : "bad"}>{camera.connected ? "Conectada" : "Sin señal"}</Badge>
        <span className="num text-body text-text-2">{camera.fps.toFixed(1)} fps</span>
        {camera.latency_ms !== null && <span className="num text-body text-text-2">{camera.latency_ms} ms</span>}
      </div>
      {camera.error && (
        <div data-testid="camera-error" role="status" className="mt-3 text-body">
          <p>{camera.error}</p>
          <p className="mt-1 text-text-2">
            <strong className="text-text">Qué hacer:</strong> {cameraHint(camera.error)}
          </p>
        </div>
      )}
    </section>
  );
}

function Editor({ data }: { data: SetupData }) {
  const [corners, setCorners] = useState<Corners>(data.corners);
  const [saved, setSaved] = useState<Corners>(data.corners);
  const [save, setSave] = useState<Save>({ kind: "idle" });
  const dirty = JSON.stringify(corners) !== JSON.stringify(saved);

  const submit = async () => {
    setSave({ kind: "saving" });
    try {
      const r = await fetch(`/api/court/${encodeURIComponent(data.courtId)}/calibration`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ corners, width_m: data.widthM, length_m: data.lengthM }),
      });
      if (!r.ok) throw new Error(String(r.status));
      setSaved(corners);
      setSave({ kind: "saved" });
    } catch {
      setSave({ kind: "failed" });
    }
  };

  return (
    <div>
      <SetupEditor
        thumbUrl={data.thumbUrl}
        corners={corners}
        onChange={(c) => {
          setCorners(c);
          setSave({ kind: "idle" });
        }}
      />
      {!data.thumbUrl && <p data-testid="camera-no-thumb-note" className="mt-2 text-body text-text-2">Aún no hay una vista de la cámara. Ubica la cancha igual y ajusta cuando llegue la imagen.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Button variant="primary" disabled={!dirty} loading={save.kind === "saving"} onClick={submit}>Guardar encuadre</Button>
        <p data-testid="save-state" role="status" className="text-body text-text-2">
          {save.kind === "saved" && "Encuadre guardado."}
          {save.kind === "failed" && <span className="text-bad">No pudimos guardar el encuadre. Inténtalo de nuevo.</span>}
          {save.kind === "idle" && "Arrastra las 4 esquinas hasta que el polígono cubra la cancha."}
        </p>
      </div>
    </div>
  );
}

function Title() {
  return (
    <div className="px-4 pb-4 pt-6 md:px-8">
      <h1 className="num text-h1 font-extrabold uppercase">Ajustes de la cancha</h1>
      <p className="mt-1 text-body text-text-2">Encuadre de la cámara fija y tablet de la cancha.</p>
    </div>
  );
}

export function SetupConsole({ state }: { state: SetupState }) {
  if (state.kind === "loading") {
    return (
      <AppShell alwaysNav aside={<div className="grid gap-4"><Skeleton shape="tile" /><Skeleton shape="tile" /></div>}>
        <Title />
        <div data-testid="setup-loading" aria-busy="true" className="px-4 md:px-8">
          <Skeleton shape="tile" className="aspect-video h-auto" />
        </div>
      </AppShell>
    );
  }
  if (state.kind === "error") {
    return (
      <AppShell alwaysNav>
        <Title />
        <p role="alert" data-testid="setup-error" className="mx-4 max-w-[52ch] rounded-control bg-surface p-5 text-body text-text md:mx-8">{state.message}</p>
      </AppShell>
    );
  }
  const { data } = state;
  return (
    <AppShell
      alwaysNav
      aside={
        <div className="grid content-start gap-8">
          <CameraPanel camera={data.camera} />
          <TabletPanel courtId={data.courtId} />
        </div>
      }
    >
      <Title />
      <div className="px-4 pb-8 md:px-8">
        <Editor data={data} />
      </div>
    </AppShell>
  );
}

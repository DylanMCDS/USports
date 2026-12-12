"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Corners } from "@/components/demo/calibration";
import SetupEditor from "./SetupEditor";
import TabletPanel from "./TabletPanel";
import { cameraHint, type CameraStatus, type SetupData, type SetupState } from "./types";

type Save = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "failed" };

function CameraPanel({ camera }: { camera: CameraStatus | null }) {
  if (!camera) {
    return (
      <section aria-labelledby="cam-h" className="rounded-tile border border-line bg-surface p-4">
        <h2 id="cam-h" className="font-display text-lead font-bold">Cámara fija</h2>
        <p data-testid="camera-empty" className="mt-2 text-body text-text-2">
          Esta cancha todavía no tiene cámara fija. Configura la fuente en el equipo de la cancha; mientras tanto puedes usar la estación de respaldo.
        </p>
      </section>
    );
  }
  return (
    <section aria-labelledby="cam-h" className="rounded-tile border border-line bg-surface p-4">
      <h2 id="cam-h" className="font-display text-lead font-bold">Cámara fija</h2>
      <div data-testid="camera-status" className="mt-2 flex flex-wrap items-center gap-3">
        <Badge tone={camera.connected ? "ok" : "bad"}>{camera.connected ? "Conectada" : "Sin señal"}</Badge>
        <span className="num text-body text-text-2">{camera.fps.toFixed(1)} fps</span>
        {camera.latency_ms !== null && <span className="num text-body text-text-2">{camera.latency_ms} ms</span>}
      </div>
      {camera.error && (
        <div data-testid="camera-error" role="status" className="mt-3 rounded-control border border-line-strong p-3 text-body">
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

export function SetupConsole({ state }: { state: SetupState }) {
  if (state.kind === "loading") {
    return (
      <div data-testid="setup-loading" aria-busy="true" className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <Skeleton shape="tile" className="aspect-video h-auto" />
        <div className="grid gap-4"><Skeleton shape="tile" /><Skeleton shape="tile" /></div>
      </div>
    );
  }
  if (state.kind === "error") {
    return <p role="alert" data-testid="setup-error" className="rounded-tile border border-bad p-4 text-body">{state.message}</p>;
  }
  const { data } = state;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
      <Editor data={data} />
      <div className="grid content-start gap-4">
        <CameraPanel camera={data.camera} />
        <TabletPanel courtId={data.courtId} />
      </div>
    </div>
  );
}

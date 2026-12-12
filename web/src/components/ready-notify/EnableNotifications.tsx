"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { notificationPermission, requestNotificationPermission, type NotifyPermission } from "./notifyReady";

/** Botón para activar el aviso. El permiso se pide solo con el toque, nunca al cargar. */
export default function EnableNotifications() {
  // Solo se monta tras el check-in (en el cliente), así que leer el permiso al iniciar es seguro.
  const [permission, setPermission] = useState<NotifyPermission>(notificationPermission);

  if (permission === "default") {
    return (
      <Button variant="ghost" onClick={() => void requestNotificationPermission().then(setPermission)}>
        Avisarme cuando esté listo
      </Button>
    );
  }
  if (permission === "granted") return <p className="text-body text-text-2">Te avisaremos cuando tu resumen esté listo.</p>;
  return null;
}

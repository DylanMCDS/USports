/** Aviso de «resumen listo»: notificación (solo con permiso), vibración y título de la pestaña. */

export type NotifyPermission = "granted" | "default" | "denied" | "unsupported";

export const READY_TITLE = "Tu resumen está listo";
const READY_BODY = "Toca para ver tus números y tu avatar.";
export const VIBRATION_PATTERN = [200, 100, 200, 100, 400];

export function notificationPermission(): NotifyPermission {
  if (typeof window === "undefined" || typeof window.Notification === "undefined") return "unsupported";
  return window.Notification.permission;
}

/** Pide el permiso. Solo debe llamarse desde un toque del usuario, nunca al cargar. */
export async function requestNotificationPermission(): Promise<NotifyPermission> {
  if (notificationPermission() === "unsupported") return "unsupported";
  try {
    return await window.Notification.requestPermission();
  } catch {
    return notificationPermission();
  }
}

/** Avisa que el resumen está listo. Cada canal falla en silencio: ninguno es imprescindible. */
export function notifyReady(opts: { onOpen?: () => void } = {}): void {
  if (typeof document !== "undefined") document.title = READY_TITLE;
  try {
    navigator.vibrate?.(VIBRATION_PATTERN);
  } catch {
    /* sin vibración */
  }
  if (notificationPermission() !== "granted") return;
  try {
    const n = new window.Notification(READY_TITLE, { body: READY_BODY, tag: "usports-resumen-listo" });
    n.onclick = () => {
      window.focus();
      opts.onOpen?.();
      n.close();
    };
  } catch {
    /* algunos móviles exigen service worker: queda la vibración y el título */
  }
}

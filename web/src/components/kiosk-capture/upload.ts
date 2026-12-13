/** Sube la foto del jugador en turno con el token de la tablet. Devuelve el status HTTP (0 si no hubo red). */
export type UploadPhoto = (r: { courtId: string; token: string; playerCode: string; photo: Blob }) => Promise<number>;

export const uploadTabletPhoto: UploadPhoto = async ({ courtId, token, playerCode, photo }) => {
  const form = new FormData();
  form.set("player_code", playerCode);
  form.set("photo", photo, "foto.jpg");
  const res = await fetch(`/api/kiosk/${encodeURIComponent(courtId)}/photo`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    cache: "no-store",
  });
  return res.status;
};

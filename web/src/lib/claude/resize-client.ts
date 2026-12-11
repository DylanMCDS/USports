/**
 * Solo navegador. Redimensiona una imagen para que su lado largo sea <= maxEdge (px) y la devuelve como JPEG.
 * Los clientes (CS-006/CS-013) deben llamarla antes de subir: el servidor no redimensiona.
 */
export async function resizeImage(file: Blob, maxEdge = 1568, quality = 0.85): Promise<Blob> {
  if (typeof document === "undefined") throw new Error("resizeImage solo funciona en el navegador.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo preparar la imagen.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo comprimir la imagen."))), "image/jpeg", quality),
  );
}

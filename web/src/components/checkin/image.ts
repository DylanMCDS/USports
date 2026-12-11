/** Recorta/reduce una imagen a un JPEG de máximo `maxEdge` px (las fotos de celular pesan > 10 MB). */
export async function toJpeg(source: Blob | HTMLVideoElement, opts: { maxEdge?: number; aspect?: number; mirror?: boolean } = {}): Promise<Blob> {
  const { maxEdge = 1600, aspect, mirror = false } = opts;
  let sw: number;
  let sh: number;
  let draw: CanvasImageSource;
  let close: (() => void) | undefined;
  if (source instanceof HTMLVideoElement) {
    sw = source.videoWidth;
    sh = source.videoHeight;
    draw = source;
  } else {
    const bmp = await createImageBitmap(source, { imageOrientation: "from-image" });
    sw = bmp.width;
    sh = bmp.height;
    draw = bmp;
    close = () => bmp.close();
  }
  // recorte centrado a la proporción pedida (lo que el jugador vio dentro del marco)
  let cx = 0;
  let cy = 0;
  let cw = sw;
  let ch = sh;
  if (aspect) {
    if (sw / sh > aspect) {
      cw = Math.round(sh * aspect);
      cx = Math.round((sw - cw) / 2);
    } else {
      ch = Math.round(sw / aspect);
      cy = Math.round((sh - ch) / 2);
    }
  }
  const k = Math.min(1, maxEdge / Math.max(cw, ch));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(cw * k));
  canvas.height = Math.max(1, Math.round(ch * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas no disponible");
  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(draw, cx, cy, cw, ch, 0, 0, canvas.width, canvas.height);
  close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob devolvió null"))), "image/jpeg", 0.88));
}

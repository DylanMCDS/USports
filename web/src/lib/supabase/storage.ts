/**
 * Subidas directas navegador -> Supabase Storage (Vercel limita el body de una request a 4.5 MB).
 * Flujo: el servidor crea una URL firmada con `createSignedUpload` (admin o usuario) y el navegador
 * sube el archivo con `uploadToSignedUrl`. Ambas funciones reciben un cliente inyectable.
 */

export type Bucket = "selfies" | "videos" | "avatars" | "highlights" | "share";

export type SignedUpload = { bucket: Bucket; path: string; token: string; signedUrl: string };

type SignedUploadApi = {
  storage: {
    from(bucket: string): {
      createSignedUploadUrl(
        path: string,
        options?: { upsert: boolean },
      ): Promise<{ data: { signedUrl: string; token: string; path: string } | null; error: { message: string } | null }>;
      uploadToSignedUrl(
        path: string,
        token: string,
        file: Blob | ArrayBuffer | File,
        options?: { contentType?: string },
      ): Promise<{ data: unknown; error: { message: string } | null }>;
    };
  };
};

/** Crea una URL de subida firmada. Convención de rutas: `{player_id}/{archivo}` (la RLS lo exige). */
export async function createSignedUpload(client: SignedUploadApi, bucket: Bucket, path: string): Promise<SignedUpload> {
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error(`No se pudo crear la URL de subida: ${error?.message ?? "sin datos"}`);
  return { bucket, path: data.path, token: data.token, signedUrl: data.signedUrl };
}

/** Sube el archivo desde el navegador con el token de `createSignedUpload`. */
export async function uploadToSignedUrl(
  client: SignedUploadApi,
  upload: Pick<SignedUpload, "bucket" | "path" | "token">,
  file: Blob | ArrayBuffer | File,
  contentType?: string,
): Promise<string> {
  const { error } = await client.storage
    .from(upload.bucket)
    .uploadToSignedUrl(upload.path, upload.token, file, contentType ? { contentType } : undefined);
  if (error) throw new Error(`Falló la subida: ${error.message}`);
  return upload.path;
}

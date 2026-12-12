# Licencias

Revisado el 2026-12-12 contra `web/package-lock.json` y `worker/uv.lock`. No es asesoría legal.

## Modelo de visión y sus pesos

| Componente | Versión | Licencia | Evidencia |
|---|---|---|---|
| `ultralytics` | 8.4.233 | AGPL-3.0 | `METADATA` del wheel publicado en PyPI: `License: AGPL-3.0` y el clasificador `GNU Affero General Public License v3 or later (AGPLv3+)` |
| `ultralytics-thop` | 2.2.5 | AGPL-3.0 | Metadatos de PyPI |
| Pesos `yolo11n-pose.pt` y `yolo11n.pt` | YOLO11 | AGPL-3.0 o Enterprise de Ultralytics | La descripción del paquete ofrece esas dos licencias para su software y sus modelos ([detalle](https://www.ultralytics.com/license)). No se revisó un archivo de licencia propio de los pesos |

Los pesos no están en el repo: se descargan al construir la imagen del worker o en su primer uso.

**Pendiente de decisión del equipo:** el worker ofrece Ultralytics como servicio de red y la AGPL-3.0 (sección 13) pide ofrecer el código fuente a quien lo usa. El repo todavía no declara una licencia (no hay `LICENSE` en la raíz). Hay que elegir: publicar bajo AGPL-3.0, comprar la licencia Enterprise o cambiar de modelo.

## Dependencias directas

### Worker (Python)

| Paquete | Licencia (metadatos de PyPI) |
|---|---|
| fastapi, pydantic, pydantic-settings, supabase | MIT |
| uvicorn, httpx, scipy | BSD-3-Clause / BSD |
| lap | BSD-2-Clause |
| numpy | BSD-3-Clause, 0BSD, MIT, Zlib y CC0-1.0 |
| anthropic, opencv-python-headless | Apache-2.0 |
| torch (vía ultralytics) | Apache-2.0, BSD, MIT y otras permisivas |
| torchvision (vía ultralytics) | BSD |

La imagen del worker instala además `ffmpeg` desde Debian; su licencia (LGPL o GPL según la compilación) no se verificó.

### Web (npm)

| Paquete | Licencia |
|---|---|
| next, react, react-dom, three, @react-three/fiber, @react-three/drei, @supabase/ssr, @supabase/supabase-js, framer-motion, zod, clsx, qrcode, tailwindcss | MIT |
| @anthropic-ai/sdk, sharp | Apache-2.0 |
| satori, @resvg/resvg-js | MPL-2.0 (se usan sin modificar) |

Transitivas que piden atención:

- `@img/sharp-libvips-*` (binarios de libvips que trae `sharp`): LGPL-3.0-or-later.
- `lightningcss` y `axe-core`: MPL-2.0.
- `caniuse-lite`: CC-BY-4.0, datos de [caniuse.com](https://caniuse.com).
- `webgl-constants`: sin campo de licencia en el lockfile (sin verificar).

## Fuentes

| Fuente | Licencia | Atribución (tabla `name` del archivo) |
|---|---|---|
| Manrope | SIL Open Font License 1.1 | Copyright 2019 The Manrope Project Authors (https://github.com/googlefonts/manrope) |
| Big Shoulders Display | SIL Open Font License 1.1 | Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders) |

Copias en `web/public/fonts/` (woff2) y `worker/usports/assets/` (ttf).

## Modelo 3D

El avatar y la cancha se construyen en código con primitivas de three.js. Es trabajo propio: el repo no contiene modelos 3D externos (`.glb`, `.gltf`, `.obj`, `.fbx`).

## Video y foto de ejemplo

### `worker/example/` (CS-032)

Material sintético generado por `worker/example/make_synthetic.py` con figuras dibujadas. No aparece ninguna persona real, así que no requiere permiso de imagen. Detalle en `worker/example/LICENSE.md` y `manifest.json`. Ese archivo remite a la licencia del repositorio, que aún no está declarada.

### `web/public/demo/fixture-court.mp4` y `.webm`

Es el video que usan el modo ejemplo de `/demo` y la vista en vivo de prueba. Son archivos de relleno de unos 5 KB que entraron en el commit `c6844b7`. **Origen sin confirmar:** probablemente sintético (`fixture-calibration.json` repite las esquinas y medidas de `make_synthetic.py` y está marcado `placeholder: true`), pero el commit no lo documenta y el repo no trae su generador.

## Servicios externos

La Claude API (Anthropic), Supabase y Render se usan como servicios, bajo sus propios términos.

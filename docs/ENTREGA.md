# Entrega del evento · Utopia

Estado al 2026-12-12. **La demo en persona todavía no tiene comprobante** y las reglas **no se han contrastado con una fuente oficial**: el repo no registra ninguna.

## Reglas registradas

Fuente: el equipo (`.uak/PROJECT.md`). Ninguna fila está verificada contra un documento oficial de Utopia.

| Tema | Regla |
|---|---|
| Formato | Demo presencial; sin URL ni plataforma de entrega |
| Fecha límite | 2026-12-12 23:59 (America/Mexico_City) |
| Evaluación | Sin rúbrica oficial: se juzga la demo en persona |
| Uso de IA y código previo | Permitido; el código previo del repo es del equipo |
| Datos | Fotos y video propios; nunca rasgos sensibles ni identidad de invitados |
| Video | Sin límite oficial para el video de respaldo |

## Entregas por plataforma

Según `.uak/PROJECT.md` no hay plataforma donde subir nada. Lo que se presenta:

| Entrega | Dónde | Comprobante |
|---|---|---|
| Repositorio | https://github.com/DylanMCDS/USports | El enlace |
| Web desplegada | https://usports-martinezcastillodylan06-9713.vercel.app (según `docs/DEPLOY.md`) | `GET /api/health` el 2026-12-12 12:11 CST: `ok: true`, `env: production`, `commit: 77c7977`. **`WORKER_URL: false`** (sin definir) |
| Demo en persona | Stand del evento | **Pendiente:** foto o captura |

## Pendiente (tareas de una persona)

- [ ] Conseguir las reglas oficiales (enlace, correo o foto de la convocatoria) y contrastar la tabla de arriba.
- [ ] Confirmar con la organización que no hace falta entregar nada en una plataforma.
- [ ] Definir `WORKER_URL` en la web de producción (hoy falta; sin ella la web no llega al worker) y volver a revisar `/api/health`.
- [ ] Añadir la foto o captura de la demo presentada.
- [ ] Decidir la licencia del repo (ver `docs/LICENSES.md`).

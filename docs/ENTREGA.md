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
| Web desplegada | https://usports-m0gs.onrender.com (Render; Vercel ya no se usa) | `GET /api/health` el 2026-12-12 16:29 CST: `ok: true`, `platform: render`, `env: production`, `commit: d670a46`, todos los `checks` en `true`. No prueba que el worker responda |
| Demo en persona | Stand del evento | **Pendiente:** foto o captura |

## Pendiente (tareas de una persona)

- [ ] Conseguir las reglas oficiales (enlace, correo o foto de la convocatoria) y contrastar la tabla de arriba.
- [ ] Confirmar con la organización que no hace falta entregar nada en una plataforma.
- [x] `WORKER_URL` definida en Render (`/api/health` el 2026-12-12: todos los `checks` en true). Actualizarla cada vez que cambie la URL del túnel.
- [ ] Añadir la foto o captura de la demo presentada.
- [ ] Decidir la licencia del repo (ver `docs/LICENSES.md`).

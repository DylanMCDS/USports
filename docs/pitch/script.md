# Guion del pitch · USports (3 min)

Utopia no publica un límite oficial (`.uak/PROJECT.md`): el guion está pensado para **3 minutos** y se corta a 2 si el jurado tiene prisa. Presentan en persona todos; una voz guía y otra opera el celular.

## Recorrido (qué se ve · qué se dice)

| t | En pantalla | Se dice |
|---|---|---|
| 0:00 | TV con el QR de la cancha (`/court/demo-court/qr`) | **El problema.** «Jugar en una cancha de barrio no deja rastro: nadie sabe cuánto corrió, cuántos tiros hizo ni cómo se vio su mejor jugada. Las cámaras deportivas cuestan miles y son solo para ligas grandes.» |
| 0:25 | Celular escanea el QR → check-in → foto de cuerpo entero | «Escaneas el QR de la cancha, recibes tu ID de jugador y te tomas una foto. Nada de cuentas ni contraseñas.» |
| 0:45 | **Wow 1 · el revelado del avatar**: la foto se vuelve un avatar 3D con los colores de su ropa | «En segundos aparece tu avatar, con tu ropa. Es tuyo y es el que te va a representar en la cancha.» |
| 1:10 | **Wow 2 · la cancha virtual en la TV** (`/court/demo-court/tv`): el avatar corre cuadro a cuadro | «Esta TV reproduce el partido como una cancha virtual: cada jugador es un avatar en su posición real. Es una cámara fija y visión por computadora; no hay sensores ni chips.» Señalar el letrero «En vivo · ~3 s» o «Repetición». |
| 1:50 | **Wow 3 · el resumen con su reel** (`/s/<id>`) | «Al terminar, cada jugador recibe su resumen: distancia, velocidad, zonas donde jugó y un reel con sus mejores momentos, listo para compartir.» |
| 2:25 | Mano en las métricas, nota «estimado por visión» | **Honestidad.** «Todas las cifras son estimadas por visión, no medidas con sensores. Lo decimos en pantalla, con un decimal como máximo: preferimos una cifra honesta a una precisión falsa.» |
| 2:40 | Aviso de privacidad de la TV | **Privacidad.** «En modo vivo no se guarda video: los cuadros viven ~3 s en memoria. Solo se publican posiciones y poses aproximadas. Fotos y videos son de quien dio su permiso; no inferimos rasgos sensibles ni identidad.» |
| 2:55 | Cierre | «Entras con un QR, juegas, y sales con tu avatar y tu resumen. Eso sentirías hoy: te ves en la TV y quieres volver a jugar.» |

## Lo que siente el usuario

- Cero fricción: un QR y una foto.
- Sorpresa en el revelado del avatar y al verse moverse en la TV.
- Orgullo al recibir el reel y poder compartirlo.

## Reglas de la demo

- Nunca prometer precisión: siempre «estimado por visión».
- Nunca decir «en vivo» si la TV muestra «Repetición».
- Foto de demo: solo de una persona del equipo con permiso (`/api/avatar` rechaza figuras sintéticas).
- Si algo falla, pasar al plan B de `montaje.md` sin disculparse: «y por si no hay red, este es el recorrido grabado».

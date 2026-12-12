"""Umbrales afinados (CS-034) en un solo lugar. El orquestador cablea metrics/identify/highlights para leerlos de aquí.

Valores medidos sobre `worker/example/` (ver tests/test_example_pipeline.py); no se tocan sin volver a correr ese test.
"""

SPRINT_KMH = 18.0  # sprint = más de esto durante SPRINT_MIN_S
SPRINT_MIN_S = 1.0
HIGHLIGHT_MIN_SPRINT_KMH = 12.0  # pico mínimo para llamarlo «sprint más rápido»
JUMP_MIN_CM = 12.0
MATCH_MIN = 0.5  # confianza mínima de identificación (por debajo no se adivina)
POS_SIGMA_S = 0.3  # suavizado gaussiano de la posición (s)

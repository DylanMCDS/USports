# Amended tasks (uak plan --amend)

Append-only; the last section of an ID replaces its section in the backlog. Why: Paths can grow before review.


## CS-042 · Resumen público con «Descubre USports»

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-055
- **Depends on:** None (ya en main: CS-014)
- **Paths:** web/src/components/summary/public/, web/tests/summary-public.spec.ts, web/src/app/s/[id]/page.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: dashboard · Hero: el avatar celebrando con los números, Quien abre el enlace sin ser el dueño ve solo las secciones públicas: avatar, números, mapa de calor, highlights e insignias. Nunca ve la foto ni el video original., Al final hay un CTA «Descubre USports y juega» que lleva a `/`., CS-038 decide si es el dueño y lo monta.
- **Tests:** public_view_hides_private_sections, shows_discover_usports_call_to_action
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-public.spec.ts"`
- **Next step:** `public/DiscoverCta.tsx`


## CS-042 · Resumen público con «Descubre USports»

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-055
- **Depends on:** None (ya en main: CS-014)
- **Paths:** web/src/components/summary/public/, web/tests/summary-public.spec.ts, web/src/app/s/[id]/page.tsx, web/src/components/summary/SummaryView.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: dashboard · Hero: el avatar celebrando con los números, Quien abre el enlace sin ser el dueño ve solo las secciones públicas: avatar, números, mapa de calor, highlights e insignias. Nunca ve la foto ni el video original., Al final hay un CTA «Descubre USports y juega» que lleva a `/`., CS-038 decide si es el dueño y lo monta.
- **Tests:** public_view_hides_private_sections, shows_discover_usports_call_to_action
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-public.spec.ts"`
- **Next step:** `public/DiscoverCta.tsx`


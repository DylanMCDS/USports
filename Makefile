.PHONY: setup dev test smoke

setup:
	cd worker && uv sync
	cd web && npm install && npx playwright install chromium

dev:
	cd worker && uv run uvicorn usports.api:app --reload --port 8000 & \
	cd web && npm run dev -- --port 3000; wait

test:
	cd worker && uv run pytest -q
	cd web && npx vitest run --passWithNoTests && npx playwright test

smoke:
	bash scripts/smoke.sh

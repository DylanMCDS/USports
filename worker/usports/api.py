from fastapi import FastAPI

from usports.routes import router

# Sin /docs ni /openapi.json: todo excepto /health exige token. Sin CORS: la web llama al worker desde su servidor.
app = FastAPI(title="USports worker", docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(router)


@app.get("/health")
def health() -> dict[str, object]:
    return {"ok": True, "service": "worker"}

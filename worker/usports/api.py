from fastapi import FastAPI

from usports.routes import router

app = FastAPI(title="USports worker")
app.include_router(router)


@app.get("/health")
def health() -> dict[str, object]:
    return {"ok": True, "service": "worker"}

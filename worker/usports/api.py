from fastapi import FastAPI

app = FastAPI(title="USports worker")


@app.get("/health")
def health() -> dict[str, object]:
    return {"ok": True, "service": "worker"}

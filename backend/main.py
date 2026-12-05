import logging
import os
import sys
from pathlib import Path

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.app.api.presets_router import router as presets_router
from backend.app.api.inspect_router import router as inspect_router
from backend.app.api.autofix_router import router as autofix_router
from backend.app.api.export_router import router as export_router
from backend.app.api.citation_verification_router import router as citation_router

FRONTEND_DIR = REPO_ROOT / "frontend"

app = FastAPI(
    title="Academic Document Format & Citation Inspector API",
    description="Automated system for inspecting and normalizing thesis/report formatting and citations.",
    version="1.1.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

# allow configured origins (or wildcard) without credentials for desktop and mobile CORS
raw_origins = os.getenv("ALLOWED_ORIGINS", "*").strip()
allowed_origins = (
    [o.strip() for o in raw_origins.split(",") if o.strip()]
    if raw_origins and raw_origins != "*"
    else ["*"]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

app.include_router(presets_router, prefix="/api/v1")
app.include_router(inspect_router, prefix="/api/v1")
app.include_router(autofix_router, prefix="/api/v1")
app.include_router(export_router, prefix="/api/v1")
app.include_router(citation_router, prefix="/api/v1")

@app.get("/api/v1/health", tags=["Health"])
def health_check():
    return {
        "status": "online",
        "service": "Academic Document Format & Citation Inspector API",
        "version": "1.1.0",
        "docs": "/docs"
    }

@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    icon_path = FRONTEND_DIR / "assets" / "ctu_logo.png"
    if icon_path.exists():
        return FileResponse(str(icon_path), media_type="image/png")
    return Response(status_code=204)

# serve static frontend
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
else:
    @app.get("/", tags=["Health"])
    def root_fallback():
        return {
            "status": "online",
            "service": "Academic Document Format & Citation Inspector API",
            "version": "1.1.0",
            "docs": "/docs"
        }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=True)

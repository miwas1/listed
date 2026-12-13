"""Public read-only API and static site on one origin. API routes first; unknown API paths are JSON 404."""
import re
import uuid
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from . import card, service, study
from .config import ROOT, VERSION, settings
from .db import connect, init

UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
FILTER_KEYS = tuple(study.DEFAULT_FILTERS)
DIST = ROOT / "web" / "dist"
HTML_ROUTES = re.compile(r"^/($|study/[^/]+(/event/[^/]+)?$|guess(/[^/]+)?$|method$)")

app = FastAPI(title="Listed", version=VERSION, docs_url="/api/v1/docs", openapi_url="/api/v1/openapi.json", redoc_url=None)


@app.on_event("startup")
def _startup():
    s = settings()
    if s.app_mode not in ("fixture", "live"):
        raise RuntimeError("APP_MODE must be fixture or live")   # the read-only web path needs no provider key
    db = connect()
    init(db)
    db.close()
    service.reset()


def err(status, code, message, rid, **extra):
    return JSONResponse({"error": {"code": code, "message": message, "request_id": rid, **extra}}, status_code=status)


@app.middleware("http")
async def guard(request: Request, call_next):
    rid = str(uuid.uuid4())
    request.state.rid = rid
    try:
        resp = await call_next(request)
    except service.NotFound:
        resp = err(404, "not_found", "Unknown study, event or challenge.", rid)
    except service.Gone as g:
        resp = err(410, "expired", "This study has expired. Its data is no longer served; open the current study instead.",
                   rid, alternative=g.alternative)
    except service.Unavailable:
        resp = err(503, "no_publication", "No eligible study is published yet. Please retry shortly.", rid)
    except ValueError as e:
        resp = err(422, "invalid_request", f"Invalid parameter: {str(e)[:80]}", rid)
    resp.headers["X-Request-Id"] = rid
    if request.url.path.startswith("/api/"):
        resp.headers.setdefault("Cache-Control", "no-store")
    return resp


def filters_of(request: Request):
    unknown = [k for k in request.query_params if k not in FILTER_KEYS + ("q", "cursor", "limit", "tab", "skip", "hour", "week")]
    if unknown:
        raise ValueError(f"unknown parameter {unknown[0][:30]}")
    return {k: request.query_params[k] for k in FILTER_KEYS if k in request.query_params}


def pid_of(study_id):
    if not UUID_RE.fullmatch(study_id):
        raise service.NotFound()
    return study_id


@app.get("/api/v1/health")
def health():
    return service.health()


@app.get("/api/v1/ready")
def ready():
    if not service.latest_id():
        raise service.Unavailable()
    return {"status": "ready", "mode": settings().app_mode, "publication_id": service.latest_id()}


@app.get("/api/v1/studies/latest")
def latest():
    pid = service.latest_id()
    if not pid:
        raise service.Unavailable()
    got = service.load(pid)
    s = service.study_view(pid)
    return dict(service.envelope(got), coverage=s["summary"]["coverage"], default_filters=study.normalize_filters(),
                filter_options=s["filter_options"], availability={"n": s["summary"]["n"], "tier": s["summary"]["tier"],
                                                                  "weekly": s["weekly"]})


@app.get("/api/v1/studies/{study_id}")
def get_study(study_id: str, request: Request):
    if request.query_params.get("week") == "1":
        got = service.load(pid_of(study_id))
        w = study.weekly(got["frame"])
        return service.study_view(study_id, {"from_day": w["from_day"], "until_day": w["until_day"]})
    return service.study_view(pid_of(study_id), filters_of(request))


@app.get("/api/v1/studies/{study_id}/events")
def get_events(study_id: str, request: Request, q: str = "", cursor: str | None = None, limit: int = 50, tab: str = "all"):
    if tab not in ("all", "eligible", "excluded"):
        raise ValueError("tab")
    return service.events_view(pid_of(study_id), filters_of(request), q[:80], cursor, limit, tab)


@app.get("/api/v1/studies/{study_id}/events/{event_id}")
def get_event(study_id: str, event_id: str):
    if not UUID_RE.fullmatch(event_id):
        raise service.NotFound()
    return service.event_view(pid_of(study_id), event_id)


@app.get("/api/v1/studies/{study_id}/guess")
def get_guess(study_id: str, skip: int = 0):
    return service.guess_view(pid_of(study_id), max(0, min(skip, 10_000)))


@app.get("/api/v1/studies/{study_id}/guess/{challenge_id}/reveal")
def get_reveal(study_id: str, challenge_id: str, hour: int):
    if not re.fullmatch(r"[0-9a-f]{16}", challenge_id):
        raise service.NotFound()
    return service.reveal_view(pid_of(study_id), challenge_id, hour)


@app.get("/api/v1/studies/{study_id}/summary.csv")
def get_csv(study_id: str, request: Request):
    body = service.csv_export(pid_of(study_id), filters_of(request))
    return PlainTextResponse(body, media_type="text/csv; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="listed-{study_id[:8]}.csv"'})


@app.get("/api/v1/studies/{study_id}/card.png")
def get_card(study_id: str, request: Request):
    got, f, s = service.summary(pid_of(study_id), filters_of(request))
    fields = card.card_fields(service.envelope(got), s, settings().public_origin.rstrip("/"))
    return Response(card.render_png(fields), media_type="image/png")


@app.get("/api/v1/studies/{study_id}/card.json")
def get_card_fields(study_id: str, request: Request):
    got, f, s = service.summary(pid_of(study_id), filters_of(request))
    return card.card_fields(service.envelope(got), s, settings().public_origin.rstrip("/"))


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
def api_404(rest: str, request: Request):
    return err(404, "not_found", "Unknown API path.", request.state.rid)


if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/{path:path}")
def spa(path: str, request: Request):
    full = "/" + path
    index = DIST / "index.html"
    f = (DIST / path).resolve() if path else None
    if f and f.is_file() and DIST.resolve() in f.parents:
        return FileResponse(f)
    if HTML_ROUTES.match(full) and index.is_file():
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return err(404, "not_found", "Page not found.", request.state.rid)

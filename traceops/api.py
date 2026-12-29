import json
import os
import sqlite3
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.types import Command
from pydantic import BaseModel, ConfigDict, Field

from .agent import CASES, build_graph
from .library import MODEL_ID, ROOT, Encoder, Library

load_dotenv(ROOT / ".env")


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    question: str = Field(min_length=2, max_length=600)
    sample: str = Field(default="", max_length=20)
    logs: str = Field(default="", max_length=12000)
    priority: Literal["P1", "P2", "P3"] = "P2"
    doc: str = Field(default="", max_length=32)
    parent: str = Field(default="", max_length=32)


class Decision(BaseModel):
    approve: bool = Field(strict=True)


class Change(BaseModel):
    status: Literal["open", "resolved"]


def create_app(directory=None, encoder=None, seed=True):
    data = Path(directory or os.getenv("TRACEOPS_DATA", ROOT / "data"))
    review_lock = threading.Lock()

    @asynccontextmanager
    async def lifespan(app):
        nonlocal lib, graph
        data.mkdir(parents=True, exist_ok=True)
        lib = Library(data / "workspace.db", encoder or Encoder())
        if seed:
            lib.seed()
        conn = sqlite3.connect(data / "checkpoints.db", check_same_thread=False, timeout=20)
        try:
            graph = build_graph(lib, SqliteSaver(conn))
            yield
        finally:
            conn.close()

    lib = graph = None
    app = FastAPI(title="TraceOps API", version="1.0.0", lifespan=lifespan)

    @app.middleware("http")
    async def local_writes(request: Request, call_next):
        origin = request.headers.get("origin")
        if (
            request.method not in ("GET", "HEAD")
            and origin
            and origin != str(request.base_url).rstrip("/")
        ):
            return JSONResponse({"detail": "仅支持同源请求"}, status_code=403)
        return await call_next(request)

    @app.get("/api/health")
    def health():
        return {
            "status": "ok",
            "encoder": MODEL_ID,
            "generator": os.getenv("LLM_MODEL", "qwen-local")
            if os.getenv("LLM_BASE_URL")
            else "extractive",
        }

    @app.get("/api/cases")
    def cases():
        return list(CASES.values())

    @app.get("/api/documents")
    def documents():
        return lib.documents()

    @app.post("/api/documents")
    def upload(file: UploadFile):
        body = file.file.read(5 * 1024 * 1024 + 1)
        if len(body) > 5 * 1024 * 1024:
            raise HTTPException(413, "文件上限为 5 MB")
        try:
            return lib.add(Path((file.filename or "").replace("\\", "/")).name[-160:], body)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error

    @app.get("/api/documents/{uid}")
    def detail(uid: str):
        with lib.db() as db:
            items = [
                dict(r)
                for r in db.execute(
                    "SELECT id,section,body FROM chunks WHERE doc=? ORDER BY id", (uid,)
                )
            ]
        if not items:
            raise HTTPException(404, "文档不存在")
        return items

    @app.delete("/api/documents/{uid}")
    def remove(uid: str):
        if not lib.remove(uid):
            raise HTTPException(404, "文档不存在或为内置样例")
        return {"deleted": True}

    @app.get("/api/search")
    def search(
        q: str = Query(min_length=1, max_length=600),
        mode: Literal["bm25", "dense", "hybrid"] = "hybrid",
        k: int = Query(5, ge=1, le=20),
        doc: str | None = None,
    ):
        return lib.search(q, k, mode, doc)

    def save(state):
        result = {key: val for key, val in state.items() if key not in {"__interrupt__", "logs"}}
        with lib.db() as db:
            db.execute(
                """INSERT INTO runs(id,question,state,result) VALUES(?,?,?,?)
                       ON CONFLICT(id) DO UPDATE SET state=excluded.state,result=excluded.result""",
                (
                    state["id"],
                    state["question"],
                    state["status"],
                    json.dumps(result, ensure_ascii=False),
                ),
            )
        return result

    def config(uid):
        return {"configurable": {"thread_id": uid}}

    @app.get("/api/runs/{uid}")
    def load(uid: str):
        with lib.db() as db:
            row = db.execute("SELECT result FROM runs WHERE id=?", (uid,)).fetchone()
        if not row:
            raise HTTPException(404, "记录不存在")
        return json.loads(row["result"])

    @app.post("/api/runs")
    def run(body: Question):
        state = body.model_dump(exclude={"parent"})
        if body.sample:
            case = CASES.get(body.sample)
            if not case or body.logs:
                raise HTTPException(422, "请选择有效示例，或单独输入日志")
            state.update(logs=case["logs"], priority=case["priority"])
        if body.doc and not any(d["id"] == body.doc for d in lib.documents()):
            raise HTTPException(404, "指定的文档不存在")
        if body.parent:
            state["previous"] = load(body.parent)["question"]
        state["id"] = uuid4().hex
        return save(graph.invoke(state, config(state["id"])))

    @app.get("/api/runs")
    def history(limit: int = Query(100, ge=1, le=500)):
        with lib.db() as db:
            return [
                dict(r)
                for r in db.execute(
                    "SELECT id,question,state,created FROM runs ORDER BY rowid DESC LIMIT ?", (limit,)
                )
            ]

    @app.post("/api/runs/{uid}/review")
    def review(uid: str, body: Decision):
        with review_lock:
            last = load(uid)
            if last["status"] in ("created", "dismissed") and last["decision"] == body.approve:
                return last
            if last["status"] != "pending":
                raise HTTPException(409, "当前记录不能再次审批")
            state = graph.get_state(config(uid))
            if not state.next:
                if state.values.get("status") in ("created", "dismissed"):
                    return save(state.values)
                raise HTTPException(409, "检查点不可用，请重新分析")
            command = Command(resume=body.approve) if state.interrupts else None
            return save(graph.invoke(command, config(uid)))

    @app.get("/api/tickets")
    def tickets():
        with lib.db() as db:
            return [dict(r) for r in db.execute("SELECT * FROM tickets ORDER BY number DESC")]

    @app.patch("/api/tickets/{number}")
    def change(number: int, body: Change):
        with lib.db() as db:
            if not db.execute(
                "UPDATE tickets SET status=? WHERE number=?", (body.status, number)
            ).rowcount:
                raise HTTPException(404, "工单不存在")
        return body

    if (ROOT / "web" / "dist").is_dir():
        app.mount("/", StaticFiles(directory=ROOT / "web" / "dist", html=True), name="web")
    return app


app = create_app()

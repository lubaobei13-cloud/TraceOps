from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

import httpx
import pytest
from fastapi.testclient import TestClient
from reportlab.pdfgen.canvas import Canvas

from traceops.agent import CASES, draft
from traceops.api import create_app
from traceops.library import Encoder, parse, split_text, words


@pytest.fixture(scope="session")
def encoder():
    return Encoder()


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.delenv("LLM_BASE_URL", raising=False)


@pytest.fixture()
def sandbox():
    with TemporaryDirectory(prefix="traceops-") as directory:
        yield Path(directory)


@pytest.fixture(scope="session")
def seeded(encoder):
    with TemporaryDirectory(prefix="traceops-seed-") as directory:
        with TestClient(create_app(directory, encoder)):
            pass
        yield Path(directory) / "workspace.db"


@pytest.fixture()
def client(sandbox, encoder, seeded):
    copyfile(seeded, sandbox / "workspace.db")
    with TestClient(create_app(sandbox, encoder, seed=False)) as c:
        yield c


def test_unicode_terms_and_overlap():
    assert words("支付卡顿 POOL_TIMEOUT 504") == ["支付", "付卡", "卡顿", "pool", "timeout", "504"]
    items = list(split_text("# 事务\n" + "甲" * 460 + "\n## 新章节\n恢复。"))
    assert [i[0] for i in items] == ["事务", "事务", "新章节"]
    assert len(items[0][1]) + len(items[1][1]) == 508


def test_text_pdf_locations():
    stream = BytesIO()
    pdf = Canvas(stream)
    for text in ("alpha", "beta"):
        pdf.drawString(40, 40, text)
        pdf.showPage()
    pdf.save()
    assert parse("notes.pdf", stream.getvalue()) == [("第 1 页", "alpha"), ("第 2 页", "beta")]


@pytest.mark.parametrize(
    "name,content", [("x.bin", b"x"), ("x.txt", b"\xff"), ("x.md", b"  "), ("x.pdf", b"bad")]
)
def test_bad_upload(client, name, content):
    assert client.post("/api/documents", files={"file": (name, content)}).status_code == 422


def test_too_large(client):
    assert (
        client.post("/api/documents", files={"file": ("big.txt", b"x" * (5242881))}).status_code == 413
    )


def test_document_transaction(client):
    def put():
        return client.post(
            "/api/documents",
            files={"file": ("notes.md", "# 发布\n控制码 MOSS_FERN 表示已审批。".encode())},
        ).json()

    with ThreadPoolExecutor(2) as workers:
        results = list(workers.map(lambda _: put(), range(2)))
    assert sum(x["duplicate"] for x in results) == 1
    uid = results[0]["id"]
    assert results[1]["id"] == uid
    params = {"q": "MOSS_FERN", "doc": uid}
    for mode in ("bm25", "dense", "hybrid"):
        hits = client.get("/api/search", params={**params, "mode": mode}).json()
        assert len(hits) == 1 and hits[0]["section"] == "发布"
    assert client.delete("/api/documents/" + uid).status_code == 200
    assert not client.get("/api/search", params={"q": "MOSS_FERN", "mode": "bm25"}).json()
    assert client.get("/api/documents/" + uid).status_code == 404
    assert client.post("/api/runs", json={"question": "怎么发布", "doc": uid}).status_code == 404


@pytest.mark.parametrize(
    "case,expected", [("payment", "连接池"), ("queue", "Kafka"), ("cache", "Redis")]
)
def test_examples(client, case, expected):
    run = client.post("/api/runs", json={"sample": case, "question": CASES[case]["query"]}).json()
    assert expected in run["hits"][0]["section"]
    assert run["status"] == "pending" and run["observations"]
    assert run["trace"][-2]["name"] == "按错误码复查"
    assert "logs" not in run
    assert client.get("/api/tickets").json() == []


def test_resume_after_restart(sandbox, encoder):
    tmp_path = sandbox
    with TestClient(create_app(tmp_path, encoder)) as c:
        run = c.post("/api/runs", json={"question": "支付接口超时", "sample": "payment"}).json()
    url = f"/api/runs/{run['id']}/review"
    with TestClient(create_app(tmp_path, encoder)) as c:

        def confirm(_):
            return c.post(url, json={"approve": True}).json()["ticket"]

        with ThreadPoolExecutor(3) as pool:
            assert list(pool.map(confirm, range(3))) == [1, 1, 1]
        assert len(c.get("/api/tickets").json()) == 1
        assert c.post(url, json={"approve": False}).status_code == 409
        assert c.patch("/api/tickets/1", json={"status": "resolved"}).is_success
        assert c.get("/api/tickets").json()[0]["status"] == "resolved"


def test_cancel(client):
    run = client.post("/api/runs", json={"question": "消费者积压", "logs": "ERROR CONSUMER_LAG"}).json()
    url = f"/api/runs/{run['id']}/review"
    for _ in range(2):
        assert client.post(url, json={"approve": False}).json()["status"] == "dismissed"
    assert client.post(url, json={"approve": True}).status_code == 409
    assert client.get("/api/tickets").json() == []


@pytest.mark.parametrize(
    "q,status",
    [
        ("明天上海天气怎么样", "insufficient"),
        ("POOL_TIMEOUT", "answered"),
        ("支付回调重复", "answered"),
    ],
)
def test_ask(client, q, status):
    result = client.post("/api/runs", json={"question": q}).json()
    assert result["status"] == status
    if status == "answered":
        assert "[1]" in result["answer"] and result["hits"][0]["name"].startswith("01-")
    else:
        assert result["hits"] == []
    assert client.post(f"/api/runs/{result['id']}/review", json={"approve": True}).status_code == 409


@pytest.mark.parametrize(
    "answer,mode",
    [("参考 [1]", "llm"), ("无引用", "fallback"), ("无效 [2]", "fallback"), ("引用 [0]", "fallback")],
)
def test_llm_references(monkeypatch, answer, mode):
    def respond(*args, **kwargs):
        assert "secret_log" not in str(kwargs["json"])
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": answer}}]},
            request=httpx.Request("POST", "https://model.invalid"),
        )

    monkeypatch.setenv("LLM_BASE_URL", "https://model.invalid")
    monkeypatch.setattr(httpx, "post", respond)
    result = draft(
        {"question": "怎么检查", "logs": "secret_log"}, [{"section": "标题", "body": "正文"}]
    )
    assert result[1] == mode


def test_llm_timeout(monkeypatch):
    def fail(*args, **kwargs):
        raise httpx.ReadTimeout("timeout")

    monkeypatch.setenv("LLM_BASE_URL", "https://model.invalid")
    monkeypatch.setattr(httpx, "post", fail)
    assert draft({"question": "问题"}, [{"section": "标题", "body": "正文"}]) == (
        "正文 [1]",
        "fallback",
    )


def test_reject_cross_site_writes(client):
    assert (
        client.post(
            "/api/runs", json={"question": "支付失败"}, headers={"Origin": "https://unrelated.invalid"}
        ).status_code
        == 403
    )


def test_bad_input(client):
    for body in [
        {"question": " "},
        {"question": "支付", "sample": "unknown"},
        {"question": "错误", "logs": "x", "sample": "cache"},
    ]:
        assert client.post("/api/runs", json=body).status_code == 422

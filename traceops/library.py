"""Document ingestion and hybrid retrieval. All indexes commit together."""

import hashlib
import io
import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import numpy as np
import onnxruntime as ort
from pypdf import PdfReader
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
MODEL_ID = "bge-small-zh-v1.5 / int8"
WORD = re.compile(r"[a-z0-9]+|[\u3400-\u9fff]+")
SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS documents(
 id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT UNIQUE, sample INTEGER,
 created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS chunks(
 id INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT REFERENCES documents(id) ON DELETE CASCADE,
 section TEXT, body TEXT, vector BLOB NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(title,body,tokenize='unicode61');
CREATE TRIGGER IF NOT EXISTS remove_terms AFTER DELETE ON chunks
 BEGIN DELETE FROM terms WHERE rowid=OLD.id; END;
CREATE TABLE IF NOT EXISTS runs(
 id TEXT PRIMARY KEY, question TEXT, state TEXT, result TEXT,
 created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tickets(
 number INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT UNIQUE REFERENCES runs(id),
 title TEXT, priority TEXT, status TEXT DEFAULT 'open', created TEXT DEFAULT CURRENT_TIMESTAMP);
"""


def words(text: str) -> list[str]:
    result = []
    for part in WORD.findall(text.lower()):
        if part[0].isascii():
            result.append(part)
        elif len(part) > 1:
            result.extend(part[i : i + 2] for i in range(len(part) - 1))
        else:
            result.append(part)
    return result


def split_text(text: str, location: str = ""):
    heading = ""
    paragraph = []

    def emit():
        body = "\n".join(paragraph).strip()
        pos = 0
        while pos < len(body):
            end = min(pos + 360, len(body))
            if end < len(body):
                last = max(body.rfind(sep, pos + 230, end) for sep in "。！？\n.")
                if last >= 0:
                    end = last + 1
            piece = body[pos:end].strip()
            if piece:
                yield (" · ".join(filter(None, [location, heading])) or "正文", piece)
            if end == len(body):
                break
            pos = end - 48

    for line in text.replace("\x00", "").splitlines():
        match = re.match(r"^#{1,6}\s+(.+)", line.strip())
        if match:
            yield from emit()
            paragraph.clear()
            heading = match.group(1)[:90]
        elif line.strip():
            paragraph.append(line.strip())
    yield from emit()


def parse(name: str, content: bytes):
    extension = Path(name).suffix.lower()
    if extension in {".txt", ".md"}:
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise ValueError("请将文本保存为 UTF-8 后上传") from error
        parts = list(split_text(text))
    elif extension == ".pdf":
        try:
            pdf = PdfReader(io.BytesIO(content))
            if pdf.is_encrypted or len(pdf.pages) > 100:
                raise ValueError
            parts = []
            for n, page in enumerate(pdf.pages, 1):
                parts.extend(split_text(page.extract_text() or "", f"第 {n} 页"))
                if len(parts) > 350:
                    raise ValueError
        except Exception as error:
            raise ValueError("PDF 无法读取，需未加密、100 页以内的文本 PDF") from error
    else:
        raise ValueError("支持 UTF-8 Markdown、TXT 和文本 PDF")
    if not parts:
        raise ValueError("未提取到正文，请检查文件内容。扫描件需先做 OCR")
    if len(parts) > 350:
        raise ValueError("文档过长，请分批上传（每份最多 350 个片段）")
    return parts


class Encoder:
    def __init__(self):
        directory = ROOT / "models"
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.enable_padding()
        self.tokenizer.enable_truncation(max_length=512)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = min(4, os.cpu_count() or 1)
        self.engine = ort.InferenceSession(
            str(directory / "model_quantized.onnx"), opts, providers=["CPUExecutionProvider"]
        )

    def encode(self, texts):
        vectors = []
        for start in range(0, len(texts), 8):
            tokens = self.tokenizer.encode_batch(texts[start : start + 8])
            ids = np.array([t.ids for t in tokens], dtype=np.int64)
            mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
            tensors = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
            feed = {x.name: tensors[x.name] for x in self.engine.get_inputs()}
            cls = self.engine.run(None, feed)[0][:, 0, :]
            vectors.extend(cls / np.maximum(np.linalg.norm(cls, axis=1, keepdims=True), 1e-8))
        return np.asarray(vectors, dtype=np.float32)


class Library:
    def __init__(self, path: Path, encoder: Encoder):
        self.path = path
        self.encoder = encoder
        with self.db() as db:
            db.executescript(SCHEMA)

    @contextmanager
    def db(self):
        connection = sqlite3.connect(self.path, timeout=20)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def seed(self):
        for path in sorted((ROOT / "examples" / "manuals").glob("*.md")):
            self.add(path.name, path.read_bytes(), sample=True)

    def add(self, name, content, sample=False):
        digest = hashlib.sha256(content).hexdigest()
        with self.db() as db:
            if row := db.execute("SELECT id FROM documents WHERE hash=?", (digest,)).fetchone():
                return {"id": row["id"], "duplicate": True}
        parts = parse(name, content)
        vectors = self.encoder.encode([section + "\n" + body for section, body in parts])
        uid = uuid4().hex
        with self.db() as db:
            added = db.execute(
                "INSERT OR IGNORE INTO documents(id,name,hash,sample) VALUES (?,?,?,?)",
                (uid, name, digest, int(sample)),
            )
            if not added.rowcount:
                return {
                    "id": db.execute("SELECT id FROM documents WHERE hash=?", (digest,)).fetchone()[0],
                    "duplicate": True,
                }
            for (section, body), vec in zip(parts, vectors, strict=True):
                key = db.execute(
                    "INSERT INTO chunks(doc,section,body,vector) VALUES (?,?,?,?)",
                    (uid, section, body, vec.tobytes()),
                ).lastrowid
                db.execute(
                    "INSERT INTO terms(rowid,title,body) VALUES (?,?,?)",
                    (key, " ".join(words(section)), " ".join(words(body))),
                )
        return {"id": uid, "duplicate": False, "count": len(parts)}

    def documents(self):
        with self.db() as db:
            return [
                dict(r)
                for r in db.execute("""SELECT d.id,d.name,d.created,d.sample,count(*) AS count
                FROM documents d JOIN chunks c ON d.id=c.doc GROUP BY d.id ORDER BY d.rowid DESC""")
            ]

    def remove(self, uid):
        with self.db() as db:
            return bool(db.execute("DELETE FROM documents WHERE id=? AND sample=0", (uid,)).rowcount)

    def search(self, query: str, k: int = 4, mode="hybrid", doc=None):
        tokens = list(dict.fromkeys(words(query)))[:80]
        if not tokens:
            return []
        expression = " OR ".join(f'"{t}"' for t in tokens)
        with self.db() as db:
            db.execute("BEGIN")
            chunks = db.execute(
                """SELECT c.id,c.doc,d.name,c.section,c.body,c.vector
                FROM chunks c JOIN documents d ON d.id=c.doc WHERE (? IS NULL OR c.doc=?)
                ORDER BY c.id""",
                (doc, doc),
            ).fetchall()
            sparse = db.execute(
                """SELECT terms.rowid FROM terms JOIN chunks c ON c.id=terms.rowid
                WHERE terms MATCH ? AND (? IS NULL OR c.doc=?)
                ORDER BY bm25(terms,2.5,1.0),terms.rowid LIMIT 30""",
                (expression, doc, doc),
            ).fetchall()
        if not chunks:
            return []
        lexical = {r[0]: i for i, r in enumerate(sparse, 1)}
        vector = self.encoder.encode(["为这个句子生成表示以用于检索相关文章：" + query])[0]
        matrix = np.stack([np.frombuffer(r["vector"], np.float32) for r in chunks])
        similarities = matrix @ vector
        dense = {
            chunks[idx]["id"]: i
            for i, idx in enumerate(np.argsort(-similarities, kind="stable")[:30], 1)
        }
        hits = []
        for row, cosine in zip(chunks, similarities, strict=True):
            key = row["id"]
            left, right = lexical.get(key), dense.get(key)
            ranks = {"hybrid": [left, right], "bm25": [left], "dense": [right]}[mode]
            score = sum(1 / (20 + rank) for rank in ranks if rank)
            if not score:
                continue
            match = set(tokens).intersection(words(row["section"] + " " + row["body"]))
            hits.append(
                {
                    **{key: row[key] for key in ("id", "doc", "name", "section", "body")},
                    "score": round(score, 7),
                    "cosine": round(float(cosine), 4),
                    "lexical": left,
                    "dense": right,
                    "matches": sorted(match),
                }
            )
        return sorted(hits, key=lambda h: (-h["score"], h["id"]))[:k]

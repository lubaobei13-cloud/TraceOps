"""Pin and verify both tokenizer and ONNX model before installing them."""

import hashlib
import os
from pathlib import Path

from downloads import fetch_asset

REV = "75c43b069aac4d136ba6bc1122f995fedcfd2781"
CHECKSUMS = {
    "tokenizer.json": "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26",
    "onnx/model_quantized.onnx": "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc",
}


def fetch():
    directory = Path(__file__).resolve().parents[1] / "models"
    directory.mkdir(exist_ok=True)
    host = os.getenv("HF_ENDPOINT", "https://huggingface.co").rstrip("/")
    for name, expected in CHECKSUMS.items():
        target = directory / Path(name).name
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == expected:
            continue
        url = f"{host}/Xenova/bge-small-zh-v1.5/resolve/{REV}/{name}"
        print("Downloading", name, flush=True)
        data = fetch_asset(url, 439125 if name == "tokenizer.json" else 24010842, expected)
        temp = target.with_suffix(".part")
        temp.write_bytes(data)
        temp.replace(target)
    print("BGE encoder verified.")


if __name__ == "__main__":
    fetch()

"""Optional, pinned Windows x64 CPU inference server for the demo."""

import hashlib
import subprocess
import sys
import urllib.request
from pathlib import Path
from zipfile import ZipFile

from downloads import fetch_asset

BASE = Path(__file__).resolve().parents[1] / "models" / "chat"
NAME = "qwen2.5-1.5b-instruct-q4_k_m.gguf"


def download(name, urls, digest):
    path = BASE / name
    if path.exists() and checksum(path) == digest:
        return path
    temp = path.with_suffix(".part")
    for url in urls:
        try:
            print("Downloading", name, flush=True)
            if name == "llama.zip":
                temp.write_bytes(fetch_asset(url, 27821196, digest))
                temp.replace(path)
                return path
            with urllib.request.urlopen(url, timeout=90) as response, temp.open("wb") as output:
                while block := response.read(1024 * 1024):
                    output.write(block)
            if checksum(temp) != digest:
                raise ValueError(f"Invalid checksum for {name}")
            temp.replace(path)
            return path
        except (OSError, ValueError) as error:
            print(str(error), flush=True)
    raise RuntimeError("Download failed for " + name)


def checksum(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def prepare():
    from concurrent.futures import ThreadPoolExecutor

    BASE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(2) as pool:
        binary = pool.submit(
            download,
            "llama.zip",
            [
                "https://github.com/ggml-org/llama.cpp/releases/download/b13802/llama-b13802-bin-win-cpu-x64.zip"
            ],
            "55e3a2d2c357e6b5d44a55c1490e60f8792fc4b31145e370f10ee487d3410a41",
        )
        model = pool.submit(
            download,
            NAME,
            [
                f"https://www.modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/{NAME}",
                f"https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/{NAME}",
            ],
            "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
        )
        with ZipFile(binary.result()) as archive:
            archive.extractall(BASE / "bin")
        model.result()
    print("Verified llama.cpp and Qwen2.5", flush=True)


if __name__ == "__main__":
    prepare()
    if "--download-only" not in sys.argv:
        server = next((BASE / "bin").rglob("llama-server.exe"))
        subprocess.run(
            [
                str(server),
                "-m",
                str(BASE / NAME),
                "--alias",
                "qwen-local",
                "--host",
                "127.0.0.1",
                "--port",
                "18081",
                "-c",
                "4096",
                "-t",
                "6",
                "-np",
                "1",
            ],
            check=True,
        )

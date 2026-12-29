"""Use bounded parallel byte ranges for small model assets on unreliable links."""

import hashlib
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException


def fetch_asset(url, size, expected):
    def block(start):
        end = min(start + 1024 * 1024, size) - 1
        for attempt in range(3):
            try:
                request = urllib.request.Request(url, headers={"Range": f"bytes={start}-{end}"})
                with urllib.request.urlopen(request, timeout=35) as response:
                    if response.status != 206:
                        raise ValueError("Server did not accept byte ranges")
                    data = response.read()
                    if len(data) != end - start + 1:
                        raise OSError("Incomplete response")
                    return data
            except (OSError, HTTPException):
                if attempt == 2:
                    raise
                time.sleep(attempt + 1)

    try:
        with ThreadPoolExecutor(max_workers=4) as workers:
            data = b"".join(workers.map(block, range(0, size, 1024 * 1024)))
    except ValueError:
        with urllib.request.urlopen(url, timeout=120) as response:
            data = response.read(size + 1)
    if len(data) != size or hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Download failed checksum verification")
    return data

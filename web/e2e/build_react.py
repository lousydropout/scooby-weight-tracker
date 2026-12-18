"""Rebuild the last React release for the local upgrade test, outside the Solid install."""
import io
import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

WEB = Path(__file__).resolve().parents[1]
RELEASE = "c451233eb1c1d54f10f69aac86feaadbaf3d70ff"
archive = subprocess.check_output(
    ["git", "archive", "--format=zip", f"{RELEASE}:web"], cwd=WEB.parent
)
with tempfile.TemporaryDirectory(prefix="scooby-react-") as folder:
    with ZipFile(io.BytesIO(archive)) as source:
        source.extractall(folder)
    subprocess.run(["bun", "install", "--frozen-lockfile", "--ignore-scripts"], cwd=folder, check=True)
    subprocess.run(["bun", "run", "build:e2e"], cwd=folder, check=True)
    target = WEB / ".e2e-react"
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(Path(folder) / ".e2e-dist", target)

"""Package only the extension runtime files. No GitHub or AI login is needed."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "extension"
DIST = ROOT / "dist"
VERSION = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))["version"]
if VERSION != json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]:
    raise SystemExit("Version mismatch between package.json and manifest.json")
FILES = (ROOT / "scripts" / "runtime-files.txt").read_text(encoding="utf-8").splitlines()


def payload():
    files = {}
    for rel in FILES:
        src = SRC / rel
        if any(s.startswith(".") for s in Path(rel).parts) or src.is_symlink() or SRC not in src.resolve().parents:
            raise ValueError(f"Unsafe path: {rel}")
        files[rel] = src.read_bytes()
    return files


def verify(path, files):
    with ZipFile(path) as source:
        if sorted(source.namelist()) != sorted(files):
            raise SystemExit("Unexpected or missing archive members")
        for name, data in files.items():
            if source.read(name) != data:
                raise SystemExit(f"File differs: {name}")
    print(f"{path.name}: {len(files)} matching files")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", type=Path, help="Compare an existing ZIP to the extension source")
    args = parser.parse_args()
    files = payload()
    if args.verify:
        verify(args.verify, files)
        return
    DIST.mkdir(exist_ok=True)
    archive = DIST / f"BOSS-AI-Screening-{VERSION}.zip"
    with ZipFile(archive, "w", ZIP_DEFLATED, compresslevel=9) as output:
        for name, data in sorted(files.items()):
            info = ZipInfo(name, (2026, 12, 25, 12, 0, 0))
            info.external_attr = 0o100644 << 16
            info.compress_type = ZIP_DEFLATED
            output.writestr(info, data)
    verify(archive, files)
    checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
    (DIST / "SHA256SUMS.txt").write_text(f"{checksum}  {archive.name}\n", encoding="utf-8")
    print(checksum)


if __name__ == "__main__":
    main()

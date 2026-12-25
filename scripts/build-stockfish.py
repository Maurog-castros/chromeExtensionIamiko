"""Build Stockfish on Windows with the installed MSVC toolchain.

Usage: python scripts/build-stockfish.py [C:/DEV/Stockfish]
Writes src/stockfish.exe, which the Stockfish .gitignore already excludes. The network file named
in evaluate.h must be next to it: this script reports it when missing and never downloads it.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import re
import shutil
import subprocess
import sys

VSWHERE = Path(r"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe")
FLAGS = ("/nologo /std:c++20 /O2 /EHsc /MP6 /MT /DNDEBUG /DIS_64BIT /DUSE_POPCNT /DUSE_SSE2 /DUSE_SSSE3 "
         "/DUSE_SSE41 /DUSE_AVX2 /DUSE_PEXT /DNNUE_EMBEDDING_OFF /DNOMINMAX /arch:AVX2")
# MSVC 14.44 rejects this range-for over a 2D constexpr array (C2131). The check itself is kept.
LOOP = re.compile(r"for \(auto& row : psq\)\s+for \(Key e : row\)\s+any \|= \(e & 1ULL\);")
INDEXED = "for (int p = 0; p < PIECE_NB; ++p) for (int s = 0; s < SQUARE_NB; ++s) any |= (psq[p][s] & 1ULL);"


def network(src):
    name = re.search(r'EvalFileDefaultName "(nn-([0-9a-f]{12})\.nnue)"', (src / "evaluate.h").read_text("utf8"))
    file = src / name[1]
    valid = file.exists() and hashlib.sha256(file.read_bytes()).hexdigest().startswith(name[2])
    return file, valid


def build(src):
    found = subprocess.run([VSWHERE, "-all", "-products", "*", "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"],
        capture_output=True, text=True).stdout.split("\n")
    vcvars = next((p for line in found if line.strip()
        and (p := Path(line.strip()) / "VC/Auxiliary/Build/vcvars64.bat").exists()), None)
    if not vcvars:
        sys.exit("No se encontró MSVC con herramientas de C++.")
    with TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        copy = Path(tmp) / "src"
        shutil.copytree(src, copy, ignore=shutil.ignore_patterns("*.nnue", "*.exe"))
        position = copy / "position.cpp"
        position.write_text(LOOP.sub(INDEXED, position.read_text("utf8")), "utf8")
        (copy / "obj").mkdir()
        script = copy / "build.bat"
        script.write_text(f'@call "{vcvars}" >nul\n@cd /d "{copy}"\n@cl {FLAGS} /Foobj\\ *.cpp nnue\\*.cpp '
            "nnue\\features\\*.cpp syzygy\\*.cpp /Fe:stockfish.exe /link advapi32.lib shell32.lib\n")
        log = subprocess.run(["cmd", "/c", str(script)], capture_output=True, text=True, errors="replace")
        if log.returncode:
            sys.exit("\n".join(line for line in log.stdout.splitlines() if "error" in line) or log.stdout)
        shutil.copy2(copy / "stockfish.exe", src / "stockfish.exe")


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "Stockfish")
    build(root / "src")
    print("Motor:", root / "src/stockfish.exe")
    file, valid = network(root / "src")
    if not valid:
        sys.exit(f"Falta la red {file.name}. Descárgala de https://tests.stockfishchess.org/api/nn/{file.name} en {file.parent}")
    print("Red verificada:", file.name)

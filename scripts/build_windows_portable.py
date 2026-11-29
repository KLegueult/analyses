"""Assembler le ZIP portable d’Analyses pour Windows x64."""

import argparse
import hashlib
from io import BytesIO
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
RUNTIME = (
    "https://www.python.org/ftp/python/3.14.10/python-3.14.10-embed-amd64.zip",
    "90905e64a840557d8c1bc4f5b74db3d7ee85e3ffb217611cac1c7813acea4159",
)
TZDATA = (
    "https://files.pythonhosted.org/packages/0a/66/9a06c2227fedfd4919f0eaaa8b94377d9730882a7e4f95823c9a331ab5e1/tzdata-2026.6-py2.py3-none-any.whl",
    "0a10eec6e13ef16b627fabed9a5f2ba61a62b1c67f327305f4e7e412a70b4aec",
)
PATH_FILE = "python314._pth"
LAUNCHER = r"""@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || goto dossier_inaccessible
".\python\python.exe" -B serve.py --ouvrir-navigateur %*
set "resultat=%errorlevel%"
popd
if not "%resultat%"=="0" echo Le serveur Analyses s'est termine avec une erreur.
if not "%resultat%"=="0" if "%~1"=="" pause
exit /b %resultat%

:dossier_inaccessible
echo Impossible d'ouvrir le dossier Analyses.
if "%~1"=="" pause
exit /b 1
"""
START = """Analyses pour Windows 10 et 11, version x64

1. Extraire tout le ZIP dans un dossier local, par exemple Documents.
2. Ouvrir le dossier Analyses extrait et double-cliquer sur Lancer-Analyses.cmd.
3. Garder la fenêtre du lanceur ouverte pendant l’utilisation.

L’atelier s’ouvre dans le navigateur. On peut aussi l’ouvrir à
http://127.0.0.1:4183/ si le navigateur ne se lance pas automatiquement.
Ctrl+C dans la fenêtre du lanceur arrête le serveur.

Les brouillons sont conservés dans donnees/analyses.sqlite3, dans le
dossier Analyses extrait. Pour une analyse rattachée à Protocoles,
placer le dossier Protocoles fourni séparément à côté d’Analyses.

Composants inclus

Python 3.14.10 (Python Software Foundation) et tzdata 2026.6.
Licences d’origine dans python/LICENSE.txt et python/tzdata-2026.6.dist-info/.
Le fichier python/python314._pth a été adapté pour charger les modules d’Analyses.
"""


def download(url, expected_sha256):
    with urlopen(url, timeout=45) as response:
        content = response.read(20 * 1024 * 1024 + 1)
    if hashlib.sha256(content).hexdigest() != expected_sha256:
        raise ValueError(f"Empreinte SHA-256 inattendue pour {url}.")
    return BytesIO(content)


def application_files():
    names = check_output(
        [
            "git", "ls-files", "-z", "--", "serve.py", ":(top,glob)serveur/*.py",
            ":(top,glob)web/*.js", ":(top,glob)web/*.css", "web/index.html",
        ],
        cwd=ROOT,
    ).decode("utf-8").split("\0")
    files = [name for name in names if name]
    if not {"serve.py", "serveur/serve.py", "web/index.html"} <= set(files):
        raise ValueError("Il manque des fichiers applicatifs suivis par Git.")
    for name in files:
        source = ROOT / name
        if not source.is_file() or source.is_symlink():
            raise ValueError(f"Fichier applicatif attendu : {name}.")
    return files


def build(destination):
    files = application_files()
    with ZipFile(download(*RUNTIME)) as python, ZipFile(download(*TZDATA)) as tzdata:
        if not {"python.exe", "python314.zip", PATH_FILE, "LICENSE.txt"} <= set(python.namelist()):
            raise ValueError("Archive Python embarquée incomplète.")
        tzdata_files = {
            "tzdata/__init__.py", "tzdata/zoneinfo/Europe/Paris",
            "tzdata-2026.6.dist-info/licenses/LICENSE",
            "tzdata-2026.6.dist-info/licenses/licenses/LICENSE_APACHE",
        }
        if not tzdata_files <= set(tzdata.namelist()):
            raise ValueError("Archive tzdata incomplète.")

        with TemporaryDirectory(dir=destination.parent) as work:
            temporary = Path(work) / destination.name
            with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as output:
                for name in files:
                    output.write(ROOT / name, f"Analyses/{name}")
                output.writestr("Analyses/Lancer-Analyses.cmd", LAUNCHER.replace("\n", "\r\n").encode("ascii"))
                output.writestr("Analyses/DEMARRER.txt", START.replace("\n", "\r\n").encode("utf-8-sig"))
                for entry in python.infolist():
                    if not entry.is_dir() and entry.filename != PATH_FILE:
                        output.writestr(f"Analyses/python/{entry.filename}", python.read(entry))
                output.writestr(f"Analyses/python/{PATH_FILE}", b"python314.zip\r\n.\r\n..\r\n")
                for entry in tzdata.infolist():
                    if not entry.is_dir():
                        output.writestr(f"Analyses/python/{entry.filename}", tzdata.read(entry))
            with ZipFile(temporary) as output:
                invalid = output.testzip()
                if invalid:
                    raise ValueError(f"Entrée invalide dans le ZIP portable : {invalid}.")
            temporary.replace(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Chemin du ZIP portable à créer.")
    args = parser.parse_args()
    destination = args.output.resolve()
    build(destination)
    print(f"ZIP portable créé : {destination}")


if __name__ == "__main__":
    main()

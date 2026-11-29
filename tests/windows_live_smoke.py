"""Tester le vrai lanceur et les échanges HTTP sur des données fictives."""

import argparse
import base64
from contextlib import contextmanager
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from urllib.parse import urlencode

from test_published_editing import PublishedEditingTests
from test_analysis_outputs import ANALYSIS_ID, PNG, PROJECT_ID, write_output_fixture


ROOT = Path(__file__).resolve().parents[1]
TEXT_REVISION = "Texte fictif révisé."
FIGURE_ID = "a001/e002/f001"


def request(port, route, body=None, method=None):
    connection = HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        connection.request(
            method or ("GET" if body is None else "PUT"),
            route,
            None if body is None else json.dumps(body).encode("utf-8"),
            {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}"},
        )
        response = connection.getresponse()
        payload = response.read()
        assert response.status == (201 if method == "POST" else 200), (route, response.status, payload[:500])
        if response.headers.get_content_type() == "application/json":
            return json.loads(payload)
        return payload
    finally:
        connection.close()


def wait_for_server(process, port):
    deadline = monotonic() + 30
    while monotonic() < deadline and process.poll() is None:
        try:
            health = request(port, "/api/health")
        except OSError:
            sleep(0.2)
        else:
            assert health == {"app": "atelier-analyses-local-v1"}, health
            return
    raise AssertionError(f"Le serveur n’a pas démarré. Code de sortie : {process.poll()}")


def stop_server(process):
    if process.poll() is not None:
        return
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                capture_output=True, check=True, timeout=10,
            )
        except (OSError, subprocess.SubprocessError):
            if process.poll() is None:
                process.kill()
            raise
    else:
        process.terminate()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=10)
        raise


@contextmanager
def server(temporary, sources, database, application=ROOT, environment=None):
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        port = reservation.getsockname()[1]
    args = ["--port", str(port), "--protocoles", str(sources), "--database", str(database)]
    if os.name == "nt":
        # cmd.exe /s enlève les guillemets extérieurs et conserve ceux des chemins.
        command = (f'cmd.exe /d /s /c ""{application / "Lancer-Analyses.cmd"}" '
                   f'--port {port} --protocoles "{sources}" --database "{database}""')
    elif sys.platform == "darwin":
        command = [str(ROOT / "Lancer-Analyses.command"), *args]
    else:
        command = [sys.executable, "-B", str(ROOT / "serve.py"), *args]
    log = temporary / "serveur.log"
    try:
        with log.open("wb") as output:
            process = subprocess.Popen(command, cwd=temporary, env=environment,
                                       stdout=output, stderr=subprocess.STDOUT)
            try:
                wait_for_server(process, port)
                yield port
            finally:
                stop_server(process)
    except Exception:
        print(log.read_text(encoding="utf-8", errors="replace"), file=sys.stderr)
        raise


def check_home(port, database, project_ids, application=ROOT):
    html = request(port, "/")
    assert b"<main" in html and b'id="workspace"' in html and b'src="/app.js"' in html
    assert request(port, "/app.js") == (application / "web" / "app.js").read_bytes()
    workspace = request(port, "/api/workspace")
    assert workspace["catalogAvailable"] and {row["id"] for row in workspace["catalog"]} == project_ids
    assert database.is_file(), database


def revise_publication(port, query):
    route = "/api/published-report?" + urlencode(query)
    original = request(port, route)
    assert original["localRevision"] == 0 and original["sourceVersion"] == "1.0"
    table = original["sections"][-1]["tables"][0]
    assert table["rows"] == [["Participants", "17"]]
    saved = request(port, route, {
        "revision": original["revision"],
        "changes": [{"id": "/sections/0/blocks/0/text", "value": TEXT_REVISION}],
    })
    assert saved["localRevision"] == 1 and saved["sections"][-1]["tables"][0] == table
    assert b"Texte initial." in request(port, original["previewUrl"])
    return route


def import_figure(port):
    query = {"projectId": PROJECT_ID, "analysisId": f"source-{ANALYSIS_ID}"}
    route = "/api/analysis-outputs?"
    execution, = request(port, route + urlencode(query))["executions"]
    assert execution["id"] == "e002" and any(item["id"] == FIGURE_ID for item in execution["items"])
    figure = request(port, route + urlencode({**query, "executionId": "e002", "objectId": FIGURE_ID}))
    assert figure["kind"] == "figures"
    piece = figure["piece"]
    assert piece["analysisOutput"]["id"] == FIGURE_ID
    assert piece["analysisOutput"]["producerExportPack"] == "pack-suivi-actuel"
    assert piece["data"] == "data:image/png;base64," + base64.b64encode(PNG).decode("ascii")
    report_route = "/api/report?" + urlencode(query)
    report = request(port, report_route)
    assert report["revision"] == 0 and report["figures"] == []
    saved = request(port, report_route, {**report, "figures": [piece]})
    assert saved["revision"] == 1 and saved["figures"] == [piece]
    return report_route, piece


def source_snapshot(root):
    return {path.relative_to(root): path.read_bytes() for path in root.rglob("*") if path.is_file()}


def check_portable(application):
    assert sys.platform == "win32", "La recette portable exige Windows."
    runtime = application / "python" / "python.exe"
    with TemporaryDirectory(prefix="recette Analyses ") as folder:
        temporary = Path(folder)
        sources = temporary / "Protocoles fictifs"
        database = temporary / "Base fictive" / "analyses.sqlite3"
        write_output_fixture(sources)
        subprocess.run([str(runtime), "-B", "-c",
                        "import sys, sqlite3, lzma, ctypes; from zoneinfo import ZoneInfo; "
                        "assert sys.flags.isolated and ZoneInfo('Europe/Paris').key == 'Europe/Paris'"],
                       cwd=temporary, check=True, timeout=10)
        browser = temporary / "navigateur.py"
        marker = browser.with_suffix(".url")
        browser.write_text(
            "from pathlib import Path\n"
            "import sys\n"
            "from urllib.request import urlopen\n"
            "with urlopen(sys.argv[1], timeout=10) as response:\n"
            "    assert b'<main' in response.read()\n"
            "pending = Path(__file__).with_suffix('.tmp')\n"
            "pending.write_text(sys.argv[1], encoding='ascii')\n"
            "pending.replace(Path(__file__).with_suffix('.url'))\n",
            encoding="utf-8",
        )
        environment = {**os.environ, "BROWSER": f'"{runtime.as_posix()}" -B "{browser.as_posix()}" %s'}
        with server(temporary, sources, database, application, environment) as port:
            check_home(port, database, {PROJECT_ID}, application)
            deadline = monotonic() + 15
            while not marker.is_file() and monotonic() < deadline:
                sleep(0.1)
            assert marker.read_text(encoding="ascii") == f"http://127.0.0.1:{port}/"
            project = request(port, "/api/projects", {"title": "Projet portable fictif"}, "POST")
            analysis = request(port, "/api/analyses",
                               {"projectId": project["id"], "title": "Analyse portable fictive"}, "POST")
            route = "/api/report?" + urlencode({"projectId": project["id"], "analysisId": analysis["id"]})
            report = request(port, route)
            report["sections"]["objectif"] = "Vérifier la sauvegarde du brouillon portable."
            assert request(port, route, report)["revision"] == 1
        with server(temporary, sources, database, application, environment) as port:
            assert request(port, route)["sections"]["objectif"] == report["sections"]["objectif"]
    print("Portable Windows : Python embarqué, accueil ouvert et brouillon retrouvé après redémarrage.")


def run(startup_only):
    with TemporaryDirectory(prefix="recette Analyses ") as folder:
        temporary = Path(folder)
        sources = temporary / "Protocoles fictifs"
        database = temporary / "Base de test" / "Analyses recette.sqlite3"
        write_output_fixture(sources)
        publication = PublishedEditingTests()
        publication.source = sources / "protocoles" / "publication"
        publication.query = {"projectId": "project-1", "analysisId": "source-a001", "reportId": "rapport-initial"}
        publication.relative = "analyses/a001-resultats/executions/e001/rapport"
        publication.write_source()
        before = source_snapshot(sources)
        with server(temporary, sources, database) as port:
            check_home(port, database, {PROJECT_ID, publication.query["projectId"]})
            print(f"Démarrage réel et accueil HTTP vérifiés ({sys.platform}).", flush=True)
            if startup_only:
                return
            publication_route = revise_publication(port, publication.query)
            report_route, piece = import_figure(port)
        with server(temporary, sources, database) as port:
            revised = request(port, publication_route)
            assert revised["localRevision"] == 1
            preview = request(port, revised["previewUrl"]).decode("utf-8")
            assert TEXT_REVISION in preview and "Participants" in preview and ">17<" in preview
            print("Révision publiée et tableau source retrouvés après redémarrage.")
            report = request(port, report_route)
            assert report["revision"] == 1 and report["figures"] == [piece]
            print("PNG original et provenance du graphique retrouvés après redémarrage.")
        assert source_snapshot(sources) == before
        print("Sources fictives de Protocoles intactes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--startup-only", action="store_true")
    parser.add_argument("--portable", type=Path)
    arguments = parser.parse_args()
    if arguments.portable:
        check_portable(arguments.portable.resolve())
    else:
        run(arguments.startup_only)

"""Sélection et conservation des sorties de Protocoles avec des données fictives."""

import base64
import io
import json
import tempfile
import unittest
from http.client import HTTPResponse
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlencode

from serveur.serve import Application, Handler


PROJECT_ID = "project-outputs"
PROTOCOL_ID = "ETUDE-SORTIES"
ANALYSIS_ID = "a001"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAABQAAAAUCAIAAAAC64paAAAAGklEQVR4nGMway0lGzGMah7VPKp5VPPAagYAupnbELKhYFcAAAAASUVORK5CYII="
)


def write_output_fixture(root, current_execution="e002"):
    """Crée un protocole, deux analyses exécutées et une fiche en préparation."""
    folder = Path(root) / "protocoles" / "etude"
    protocol = {"projectId": PROJECT_ID, "slug": "etude", "id": PROTOCOL_ID}

    def write(relative, value):
        path = folder / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(value, bytes):
            path.write_bytes(value)
        else:
            path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

    write("etude.protocole.json", {"schemaVersion": 1, "id": PROJECT_ID, "createdAt": "2026-11-24", "updatedAt": "2026-11-27",
        "answers": {"title": "Étude fictive sur le suivi", "protocolId": PROTOCOL_ID, "version": "1.0"},
        "overrides": {}, "excluded": []})

    analyses = []
    for analysis_id, title, current in (
        (ANALYSIS_ID, "Résultats du suivi", current_execution),
        ("a002", "Calculs communs", "e002"),
        ("a003", "Analyse en préparation", ""),
    ):
        directory = f"analyses/{analysis_id}-test"
        descriptor_path = f"{directory}/analyse.json"
        entry = {"id": analysis_id, "title": title, "directory": directory, "descriptor": descriptor_path}
        descriptor = {"schemaVersion": 1, "id": analysis_id, "title": title, "kind": "analysis",
                      "protocolProjectId": PROJECT_ID, "protocolId": PROTOCOL_ID, "reportIds": []}
        if current:
            entry["currentExecution"] = f"{directory}/executions/{current}/execution.json"
            descriptor["currentExecution"] = current
        analyses.append(entry)
        write(descriptor_path, descriptor)
    write("analyses/index.json", {"schemaVersion": 1, "protocol": protocol, "analyses": analyses})

    for analysis_id, execution_id, effectif, pack, date in (
        (ANALYSIS_ID, "e001", "17", "pack-suivi-initial", "2026-11-25"),
        (ANALYSIS_ID, "e002", "23", "pack-suivi-actuel", "2026-11-27"),
        ("a002", "e001", "31", "pack-commun-initial", "2026-11-24"),
        ("a002", "e002", "37", "pack-commun-actuel", "2026-11-26"),
    ):
        run = f"analyses/{analysis_id}-test/executions/{execution_id}"
        prefix = f"{analysis_id}/{execution_id}"
        table_path = f"{run}/objets/tableaux/effectifs.json"
        report_path = f"{run}/rapport/contenu.json"
        table_id = f"{prefix}/t001"
        write(table_path, {"schemaVersion": 1, "id": table_id, "type": "table-presentation",
            "analysisId": analysis_id, "executionId": execution_id, "protocolProjectId": PROJECT_ID,
            "title": "Effectifs du suivi" if analysis_id == ANALYSIS_ID else "Effectifs communs",
            "source": {"path": report_path, "pointer": "/sections/0/blocks/0"}})
        write(report_path, {"sections": [{"blocks": [{"type": "table", "headers": ["Groupe", "n"],
                                                       "rows": [["Total", effectif]], "numeric_columns": [1]}]}]})
        objects = [{"id": table_id, "path": table_path}]
        placements = [{"type": "table", "number": 1, "objectId": table_id}]
        dependencies = []
        if analysis_id == ANALYSIS_ID:
            figure_path = f"{run}/objets/figures/suivi.png"
            figure_id = f"{prefix}/f001"
            write(figure_path, PNG)
            objects.append({"id": figure_id, "analysisId": analysis_id, "executionId": execution_id,
                            "type": "figure", "title": "Graphique du suivi", "files": [figure_path]})
            placements.append({"type": "figure", "number": 1, "objectId": figure_id})
            dependencies.append({"analysisId": "a002", "executionId": "e001"})
            placements.append({"type": "table", "number": 2, "objectId": "a002/e001/t001"})
        write(f"{run}/execution.json", {"schemaVersion": 1, "id": execution_id, "analysisId": analysis_id,
            "protocol": protocol, "exportPack": pack, "reportVersion": "1.0", "reportDate": date,
            "paths": {"rapport": f"{run}/rapport"}, "objects": objects, "placements": placements,
            "reports": [], "dependencies": dependencies})


class MemorySocket:
    def __init__(self, payload):
        self.input = io.BytesIO(payload)
        self.output = io.BytesIO()

    def makefile(self, *_args, **_kwargs):
        return self.input

    def sendall(self, payload):
        self.output.write(payload)


class AnalysisOutputsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        write_output_fixture(self.root)
        self.app = Application(self.root / "analyses.sqlite3", self.root)
        self.query = {"projectId": PROJECT_ID, "analysisId": f"source-{ANALYSIS_ID}"}

    def outputs(self, *, status=200, **query):
        route = "/api/analysis-outputs?" + urlencode({**self.query, **query})
        socket = MemorySocket((f"GET {route} HTTP/1.0\r\nHost: 127.0.0.1:4183\r\n\r\n").encode("ascii"))
        Handler(socket, ("127.0.0.1", 55888), SimpleNamespace(server_port=4183), application=self.app)
        response = HTTPResponse(MemorySocket(socket.output.getvalue()))
        response.begin()
        result = json.loads(response.read())
        self.assertEqual(response.status, status, result)
        return result

    def test_lists_source_outputs_and_preserves_pinned_producer(self):
        result = self.outputs()
        self.assertTrue(result["linked"])
        execution, = result["executions"]
        self.assertEqual(execution["id"], "e002")
        self.assertTrue(execution["current"])
        self.assertEqual(execution["date"], "2026-11-27")
        self.assertEqual(execution["exportPack"], "pack-suivi-actuel")
        self.assertEqual(execution["version"], "1.0")
        items = {item["id"]: item for item in execution["items"]}
        self.assertEqual({key: item["kind"] for key, item in items.items()}, {
            "a001/e002/t001": "tables", "a001/e002/f001": "figures", "a002/e001/t001": "tables",
        })
        shared = items["a002/e001/t001"]
        self.assertEqual(shared["producerAnalysisId"], "a002")
        self.assertEqual(shared["producerExecutionId"], "e001")
        self.assertEqual(shared["producerExportPack"], "pack-commun-initial")
        self.assertEqual(shared["producerDate"], "2026-11-24")

        response = self.outputs(executionId="e002", objectId=shared["id"])
        self.assertEqual(response["kind"], "tables")
        self.assertEqual(response["piece"]["rows"], [["Total", "31"]])
        provenance = response["piece"]["analysisOutput"]
        self.assertEqual(provenance["executionId"], "e002")
        self.assertEqual(provenance["exportPack"], "pack-suivi-actuel")
        self.assertEqual(provenance["producerExecutionId"], "e001")
        self.assertEqual(provenance["producerExportPack"], "pack-commun-initial")

    def test_imports_a_table_and_a_figure_without_changing_the_report(self):
        table = self.outputs(executionId="e002", objectId="a001/e002/t001")
        figure = self.outputs(executionId="e002", objectId="a001/e002/f001")
        self.assertEqual(table["kind"], "tables")
        self.assertEqual(table["piece"]["headers"], ["Groupe", "n"])
        self.assertEqual(table["piece"]["rows"], [["Total", "23"]])
        self.assertEqual(figure["kind"], "figures")
        self.assertEqual(figure["piece"]["data"], "data:image/png;base64," + base64.b64encode(PNG).decode("ascii"))
        for output_id, response in (("t001", table), ("f001", figure)):
            piece = response["piece"]
            self.assertTrue(piece["source"])
            self.assertTrue(piece["sourceLocator"])
            self.assertEqual(piece["analysisOutput"]["id"], f"a001/e002/{output_id}")
        self.assertEqual(self.app.report("GET", self.query)["revision"], 0)

    def test_limits_selection_to_the_requested_analysis_and_current_execution(self):
        for execution_id, object_id in (
            ("e002", "a002/e002/t001"),
            ("e001", "a001/e001/t001"),
            ("e002", "a001/e002/t999"),
        ):
            with self.subTest(execution=execution_id, object=object_id):
                self.outputs(status=404, executionId=execution_id, objectId=object_id)
        self.outputs(status=400, executionId="e002")
        self.outputs(status=404, projectId="project-absent")
        self.outputs(status=404, analysisId="source-a999")

    def test_empty_catalogue_distinguishes_local_analysis_and_pending_source(self):
        catalog, _ = self.app.catalog()
        local = self.app.store.analysis_create(PROJECT_ID, "Analyse locale", catalog)
        self.assertEqual(self.outputs(analysisId=local["id"]), {"linked": False, "executions": []})
        self.assertEqual(self.outputs(analysisId="source-a003"), {"linked": True, "executions": []})

    def test_saved_snapshot_survives_new_execution_and_keeps_citation(self):
        write_output_fixture(self.root, current_execution="e001")
        piece = self.outputs(executionId="e001", objectId="a001/e001/t001")["piece"]
        saved = self.app.report("GET", self.query)
        note = {"coverage": "present", "source": piece["source"], "sourceLocator": piece["sourceLocator"]}
        saved["sections"].update(objectif="Décrire le suivi.", methodes="Décompte des participants.")
        saved["writingFields"]["resultats"] = {"blockPlan": "[[1,0]]", "blockText1": "Effectifs\nn = 17.",
                                               "blockReperes1": json.dumps([note])}
        saved["tables"] = [{**piece, "citations": [{"start": 4, "row": 0, "column": 1}]}]
        frozen = self.app.report("PUT", self.query, saved)
        self.app.report_review(self.query, {"revision": frozen["revision"], "reviewer": "Relectrice fictive", "verified": True})

        write_output_fixture(self.root, current_execution="e002")
        fresh = self.outputs(executionId="e002", objectId="a001/e002/t001")["piece"]
        self.assertEqual(fresh["rows"], [["Total", "23"]])
        self.assertNotEqual(fresh["analysisOutput"], piece["analysisOutput"])
        historical = self.app.report("GET", {**self.query, "revision": str(frozen["revision"])})
        self.assertEqual(historical["reviewStatus"], "reviewed")
        self.assertEqual(historical["tables"], saved["tables"])
        self.assertEqual(historical["writingFields"]["resultats"]["blockText1"], "Effectifs\nn = 17.")

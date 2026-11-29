"""Les rapports publiés gardent leurs sources et leurs résultats après révision."""

import io
import json
import sys
import tempfile
import unittest
from http.client import HTTPResponse
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from serveur.serve import Application, Handler


class MemorySocket:
    def __init__(self, data):
        self.input = io.BytesIO(data)
        self.output = io.BytesIO()

    def makefile(self, *_args, **_kwargs):
        return self.input

    def sendall(self, data):
        self.output.write(data)


class PublishedEditingTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.source = root / "protocoles" / "etude"
        self.database = root / "atelier.sqlite3"
        self.app = Application(self.database, root)
        self.query = {"projectId": "project-1", "analysisId": "source-a001", "reportId": "rapport-initial"}
        self.route = "/api/published-report?" + urlencode(self.query)
        self.relative = "analyses/a001-resultats/executions/e001/rapport"
        self.write_source()

    def write(self, relative, data):
        path = self.source / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        content = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
        path.write_text(content, encoding="utf-8")

    def write_source(self):
        owner = {"projectId": "project-1", "slug": "etude", "id": "ETUDE-01"}
        title = "Rapport initial"
        publication = {
            "id": self.query["reportId"], "title": title, "version": "1.0", "date": "2026-10-25",
            "reference": "ETUDE-01-A001-R001",
            "analysisId": "a001", "executionId": "e001", "html": f"{self.relative}/rapport.html",
        }
        self.write("etude.protocole.json", {
            "schemaVersion": 1, "id": owner["projectId"], "answers": {
                "title": "Protocole de référence", "protocolId": owner["id"], "version": "2.0",
            },
        })
        directory = "analyses/a001-resultats"
        execution = f"{directory}/executions/e001/execution.json"
        self.write("analyses/index.json", {
            "schemaVersion": 1, "protocol": owner, "analyses": [
                {"id": "a001", "directory": directory, "descriptor": f"{directory}/analyse.json", "currentExecution": execution},
                {"id": "a002", "directory": "analyses/a002-temoin", "descriptor": "analyses/a002-temoin/analyse.json"},
            ],
        })
        self.write(f"{directory}/analyse.json", {
            "schemaVersion": 1, "id": "a001", "title": title, "protocolProjectId": owner["projectId"],
            "protocolId": owner["id"], "currentExecution": "e001", "reportIds": [publication["id"]],
        })
        self.write("analyses/a002-temoin/analyse.json", {
            "schemaVersion": 1, "id": "a002", "title": "Autre analyse",
            "protocolProjectId": owner["projectId"], "protocolId": owner["id"],
        })
        self.write(execution, {
            "schemaVersion": 1, "id": "e001", "analysisId": "a001",
            "protocol": {**owner, "version": "1.6", "scientificPlanVersion": "1.5"},
            "reportDocuments": {publication["id"]: {
                "html": publication["html"], "content": f"{self.relative}/contenu-rapport.json",
            }},
        })
        self.write("rapports.json", {"schemaVersion": 1, "reports": [publication]})
        self.write(f"{self.relative}/rapport.html", "<!doctype html><title>Rapport initial</title><p>Texte initial.</p>")
        self.write(f"{self.relative}/contenu-rapport.json", {
            "id": publication["id"], "title": title, "presentation": "factual-v1",
            "cover": {"analysis": title, "project": "Étude", "protocol_title": "Protocole avant amendement", "version": "1.0",
                      "status": "Validé pour diffusion", "distribution": "Diffusion autorisée"},
            "sections": [
                {"title": "Résultats", "role": "results", "blocks": [
                    {"type": "paragraph", "text": "Texte initial."},
                    {"type": "table", "number": 1, "title": "Effectifs", "headers": ["Population", "n"],
                     "rows": [["Participants", "17"]], "numeric_columns": [1]},
                ]},
                {"title": "Population", "role": "population", "blocks": []},
                {"title": "Objectif", "role": "question", "blocks": []},
                {"title": "Contexte", "role": "context", "blocks": []},
            ],
        })

    def request(self, method, route, body=None, status=200, origin="http://127.0.0.1:4183"):
        payload = b"" if body is None else json.dumps(body).encode("utf-8")
        headers = (f"{method} {route} HTTP/1.0\r\nHost: 127.0.0.1:4183\r\nOrigin: {origin}\r\n"
                   f"Content-Type: application/json\r\nContent-Length: {len(payload)}\r\n\r\n")
        socket = MemorySocket(headers.encode("ascii") + payload)
        Handler(socket, ("127.0.0.1", 55888), SimpleNamespace(server_port=4183), application=self.app)
        response = HTTPResponse(MemorySocket(socket.output.getvalue()))
        response.begin()
        data = response.read()
        self.assertEqual(response.status, status, data[:350])
        if "application/json" in response.getheader("Content-Type"):
            return json.loads(data)
        self.assertIn("sandbox", response.getheader("Content-Security-Policy"))
        return data.decode("utf-8")

    def test_workshop_review_compares_the_same_fact_and_is_revision_specific(self):
        analysis_route = "/api/report?" + urlencode({key: self.query[key] for key in ("projectId", "analysisId")})
        route = analysis_route.replace("/api/report?", "/api/report-review?")
        document = self.request("GET", analysis_route)
        self.assertIn("Texte initial.", self.request("GET", document["published"][0]["url"]))
        document["sections"].update(objectif="Décrire l’effectif.", methodes="Décompte des participants.")
        document["tables"] = [{"title": "Effectif", "headers": ["n"], "rows": [["17"]],
                               "source": "effectif.csv", "sourceLocator": "Ligne 2"}]
        note = {"coverage": "present", "source": "effectif.csv",
                "sourceLocator": "Ligne 2", "reportedCount": "99", "referenceCount": "17"}
        document["writingFields"]["resultats"] = {"blockPlan": "[[1,0]]", "blockText1": "Effectif\n99 participants.",
                                                   "blockReperes1": json.dumps([note])}
        issues = self.request("POST", "/api/report-verification", document)["issues"]
        self.assertTrue(any(issue["level"] == "error" and issue["block"] == 0 for issue in issues))
        first = self.request("PUT", analysis_route, document)
        self.assertEqual(first["reviewStatus"], "pending")
        self.assertEqual(first["tables"][0]["sourceLocator"], "Ligne 2")
        attestation = {"revision": first["revision"], "reviewer": "Relectrice du test", "verified": True}
        self.request("POST", route, attestation, status=400)

        note["reportedCount"] = "17"
        first["writingFields"]["resultats"].update(blockText1="Effectif\n17 participants.", blockReperes1=json.dumps([note]))
        second = self.request("PUT", analysis_route, first)
        self.assertEqual(self.request("POST", "/api/report-verification", second)["issues"], [])

        # Les champs d’anciens blocs restent conservés, sans alerte pour une ancienne copie de l’objectif.
        historical_copy = dict(note, objectiveRef="objective", question="Ancien objectif", outcome="Ancien critère")
        second["writingFields"]["objectif"] = {"question": "Objectif actuel", "criterion": "Critère actuel"}
        second["writingFields"]["resultats"]["blockReperes1"] = json.dumps([historical_copy])
        reviewed = self.request("POST", route, dict(attestation, revision=second["revision"]))
        self.assertEqual(reviewed["reviewStatus"], "reviewed")
        self.assertEqual(reviewed["review"]["reviewer"], attestation["reviewer"])
        third = self.request("PUT", analysis_route, dict(second, title="Nouvelle rédaction"))
        self.assertEqual(third["reviewStatus"], "pending")
        self.assertEqual(json.loads(third["writingFields"]["resultats"]["blockReperes1"]), [historical_copy])
        self.assertEqual(self.request("POST", "/api/report-verification", third)["issues"], [])
        history = self.request("GET", analysis_route + "&versions=1")
        self.assertEqual([row["reviewStatus"] for row in history["revisions"]], ["pending", "reviewed", "pending"])
        self.assertNotIn("tables", history)
        self.assertEqual(self.request("GET", analysis_route + "&revision=2")["review"], reviewed["review"])

    def files(self):
        return {path.relative_to(self.source): path.read_bytes() for path in self.source.rglob("*") if path.is_file()}

    def test_publication_text_is_versioned_with_read_only_results_and_source(self):
        source_before = self.files()
        analysis_url = "/api/report?" + urlencode({key: self.query[key] for key in ("projectId", "analysisId")})
        initial = self.request("GET", analysis_url)
        self.assertEqual(initial["published"][0]["editUrl"], self.route)
        report = self.request("GET", self.route)
        self.assertEqual(report["localRevision"], 0)
        self.assertEqual(report["sourceVersion"], "1.0")
        self.assertEqual(report["report"]["reference"], "ETUDE-01-A001-R001")
        self.assertEqual(report["protocolTitle"], "Protocole avant amendement")
        self.assertEqual(report["referenceProtocol"]["version"], "1.6")
        self.assertEqual(report["referenceProtocol"]["scientificPlanVersion"], "1.5")
        self.assertEqual([section["role"] for section in report["sections"]], ["context", "question", "population", "results"])
        table = report["sections"][-1]["tables"][0]
        self.assertEqual(table["rows"], [["Participants", "17"]])
        body = {"revision": report["revision"], "changes": [{"id": "/sections/0/blocks/0/text", "value": "Texte révisé."}]}
        self.request("PUT", self.route, body, status=403, origin="https://example.test")
        bad = {**body, "changes": [{"id": "/sections/0/blocks/1/rows/0/1", "value": "99"}]}
        self.request("PUT", self.route, bad, status=400)
        self.request("GET", "/api/published-report?" + urlencode({**self.query, "analysisId": "a002"}), status=404)

        saved = self.request("PUT", self.route, body)
        self.assertEqual(saved["localRevision"], 1)
        self.assertEqual(saved["sections"][-1]["tables"][0], table)
        preview = self.request("GET", saved["previewUrl"])
        self.assertIn("Texte révisé.", preview)
        self.assertIn("ETUDE-01-A001-R001", preview)
        self.assertIn("Participants", preview)
        self.assertIn(">17<", preview)
        self.request("PUT", self.route, body, status=409)
        next_body = {"revision": saved["revision"], "changes": [{"id": "/title", "value": "Rapport relu"}]}
        self.assertEqual(self.request("PUT", self.route, next_body)["localRevision"], 2)

        self.app = Application(self.database, self.source.parents[1])
        previous = self.request("GET", self.route + "&revision=1")
        self.assertEqual(previous["report"]["title"], report["report"]["title"])
        self.assertEqual(previous["localRevision"], 1)
        self.assertEqual(previous["latestLocalRevision"], 2)
        self.assertIn("Texte révisé.", self.request("GET", previous["previewUrl"]))
        original = self.request("GET", self.route + "&revision=0")
        self.assertIn("Texte initial.", self.request("GET", original["previewUrl"]))
        self.assertEqual(self.files(), source_before)

        self.source.rename(self.source.parents[1] / "source-indisponible")
        offline = self.request("GET", self.route)
        self.assertEqual(offline["localRevision"], 2)
        self.assertIn("Rapport relu", self.request("GET", offline["previewUrl"]))

    def test_local_review_is_recorded_for_only_the_verified_revision(self):
        review_route = "/api/published-review?" + urlencode(self.query)
        original = self.request("GET", self.route)
        self.assertEqual(original["reviewStatus"], "source")
        self.assertEqual(original["sourceStatus"], "Validé pour diffusion")
        change = {"id": "/sections/0/blocks/0/text", "value": "Au total, 99 participants ont été analysés."}
        draft = self.request("PUT", self.route, {"revision": original["revision"], "changes": [change]})
        self.assertEqual(draft["reviewStatus"], "pending")
        self.assertEqual(draft["verification"][0]["revisedNumbers"], ["99"])
        self.assertEqual(draft["verification"][0]["numbersToSource"], ["99"])
        self.assertEqual(draft["sourceExecutionId"], "e001")
        html = self.request("GET", draft["previewUrl"])
        for value in ("Révision locale à relire", "Version du rapport source", "e001", "1.6", "99 participants", ">17<"):
            self.assertIn(value, html)
        self.assertNotIn("Validé pour diffusion", html)
        self.assertNotIn("Diffusion autorisée", html)
        fixed = self.request("PUT", self.route, {"revision": draft["revision"], "changes": [
            {**change, "value": "Au total, 17 participants ont été analysés."},
        ]})
        self.assertEqual(fixed["verification"][0]["numbersToSource"], [])
        review = {"revision": fixed["revision"], "reviewer": "Nora Martin", "verified": True}
        self.request("POST", review_route, {**review, "verified": False}, status=400)
        reviewed = self.request("POST", review_route, review)
        self.assertEqual(reviewed["localRevision"], 2)
        self.assertEqual(reviewed["reviewStatus"], "reviewed")
        self.assertEqual(reviewed["review"]["reviewer"], "Nora Martin")
        self.assertIn("Nora Martin", self.request("GET", reviewed["downloadUrl"]))
        self.assertEqual(self.request("POST", review_route, review)["review"], reviewed["review"])
        new_draft = self.request("PUT", self.route, {"revision": reviewed["revision"], "changes": [
            {**change, "value": "Le tableau présente les 17 participants analysés."},
        ]})
        self.assertEqual(new_draft["reviewStatus"], "pending")
        self.assertIsNone(new_draft["review"])
        self.assertNotIn("Nora Martin", self.request("GET", new_draft["previewUrl"]))
        self.request("POST", review_route, review, status=409)
        self.assertEqual(self.request("GET", self.route + "&revision=2")["review"], reviewed["review"])

    def test_a_source_change_invalidates_an_open_initial_edit(self):
        report = self.request("GET", self.route)
        html = self.source / self.relative / "rapport.html"
        html.write_text(html.read_text(encoding="utf-8") + "<!-- Publication modifiée. -->", encoding="utf-8")
        body = {"revision": report["revision"], "changes": [{"id": "/title", "value": "Titre en attente"}]}
        self.request("PUT", self.route, body, status=409)
        self.assertEqual(self.request("GET", self.route)["localRevision"], 0)

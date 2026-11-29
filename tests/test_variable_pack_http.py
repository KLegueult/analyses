"""Import et restauration d’un dictionnaire REDCap via l’atelier local."""

import io
import json
import tempfile
import unittest
from http.client import HTTPResponse
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlencode
from zipfile import ZipFile

from serveur.serve import Application, Handler, MAX_VARIABLE_PACK_BYTES, VARIABLE_PACK_ROUTE
from tests.test_published_editing import MemorySocket


class VariablePackHTTPTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        (self.root / "protocoles").mkdir()
        self.database = self.root / "atelier.sqlite3"
        self.app = Application(self.database, self.root)
        self.files = {
            "manifest.json": json.dumps({
                "schema_version": "redcap-pack.v5", "export_type": "records", "pack_role": "export",
                "generated_at": "2026-11-26T12:00:00Z",
                "redcap_project": {"pid": "23", "redcap_title": "Projet fictif"},
            }),
            "dictionnaire.csv": "\ufeffformulaire,variable,label,type_analyse,type_redcap\netude,critere,Critère,factor,radio\n",
            "mapping_choix.csv": (
                "formulaire,variable,colonne_export,type_redcap,code,libelle,ordre_modalite\n"
                "etude,critere,critere,radio,1,Oui,1\n"
            ),
        }

    def request(self, method, route, payload=b"", *, status=200, content_type="application/json",
                origin="http://127.0.0.1:4183", length=None):
        content_length = len(payload) if length is None else length
        headers = (f"{method} {route} HTTP/1.0\r\nHost: 127.0.0.1:4183\r\nOrigin: {origin}\r\n"
                   f"Content-Type: {content_type}\r\nContent-Length: {content_length}\r\n\r\n")
        socket = MemorySocket(headers.encode("ascii") + payload)
        Handler(socket, ("127.0.0.1", 55888), SimpleNamespace(server_port=4183), application=self.app)
        response = HTTPResponse(MemorySocket(socket.output.getvalue()))
        response.begin()
        data = json.loads(response.read())
        self.assertEqual(response.status, status, data)
        return data

    def test_pack_is_deduplicated_and_restored_with_the_report(self):
        payload = json.dumps({"files": self.files}).encode("utf-8")
        pack = self.request("POST", VARIABLE_PACK_ROUTE, payload)
        self.assertEqual(pack["variables"][0]["choices"], [["1", "Oui"]])

        archive = io.BytesIO()
        with ZipFile(archive, mode="w") as contents:
            for name, data in self.files.items():
                contents.writestr(f"pack/{name}", data)
            contents.writestr("pack/enregistrements/etude.csv", "valeur-test-a-ignorer\n")
        self.assertEqual(self.request("POST", VARIABLE_PACK_ROUTE, archive.getvalue(),
                                      content_type="application/zip"), pack)

        project = self.app.store.project_create("Projet fictif", "", [])
        analysis = self.app.store.analysis_create(project["id"], "Analyse fictive", [])
        route = "/api/report?" + urlencode({"projectId": project["id"], "analysisId": analysis["id"]})
        report = self.request("GET", route)
        report["writingFields"]["variables"] = {"template": "1", "packId": pack["id"]}
        self.request("PUT", route, json.dumps(report).encode("utf-8"))

        self.app = Application(self.database, self.root)
        stored = self.request("GET", route)["writingFields"]["variables"]
        self.assertEqual(self.request("GET", VARIABLE_PACK_ROUTE + "?packId=" + stored["packId"]), pack)
        with self.app.store.connection() as db:
            documents = db.execute("SELECT document FROM variable_packs").fetchall()
        self.assertEqual(len(documents), 1)
        self.assertNotIn("valeur-test-a-ignorer", documents[0]["document"])

    def test_bad_imports_leave_the_store_empty(self):
        self.request("POST", VARIABLE_PACK_ROUTE, b"zip", content_type="application/zip",
                     status=403, origin="https://exemple.invalid")
        self.request("POST", "/api/projects", b"zip", content_type="application/zip", status=415)
        self.request("POST", VARIABLE_PACK_ROUTE, b"zip", content_type="application/zip",
                     status=413, length=MAX_VARIABLE_PACK_BYTES + 1)
        self.request("POST", VARIABLE_PACK_ROUTE, b"zip", content_type="application/zip", status=400)
        self.request("GET", VARIABLE_PACK_ROUTE + "?packId=" + "0" * 64, status=404)
        with self.app.store.connection() as db:
            self.assertIsNone(db.execute("SELECT 1 FROM sqlite_schema WHERE name='variable_packs'").fetchone())

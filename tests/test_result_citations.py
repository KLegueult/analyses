"""Liens de cellules, sauvegarde et relecture des résultats de l’atelier."""

import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from serveur.serve import Application


class ResultCitationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        (root / "protocoles").mkdir()
        self.app = Application(root / "atelier.sqlite3", root)
        project = self.app.store.project_create("Projet fictif", "", [])
        analysis = self.app.store.analysis_create(project["id"], "Analyse fictive", [])
        self.query = {"projectId": project["id"], "analysisId": analysis["id"]}

    def report(self, value="17", *, revision=0):
        prefix = "Groupe 🧪, n = "
        citation = {"start": len(prefix.encode("utf-16-le")) // 2, "row": 0, "column": 1}
        source = {"source": "effectifs.csv", "sourceLocator": "Ligne Total, colonne n"}
        return {
            "revision": revision,
            "title": "Analyse fictive",
            "sections": {"objectif": "Décrire l’effectif.", "methodes": "Décompte."},
            "writingFields": {"resultats": {
                "blockPlan": "[[1,0]]",
                "blockText1": "Effectif\n" + prefix + value + ".",
                "blockReperes1": json.dumps([{"coverage": "present", **source}]),
            }},
            "tables": [{
                "title": "Décompte",
                "headers": ["Groupe", "n"],
                "rows": [["Total", f" {value} "]],
                "importedFrom": {"name": "effectifs.csv", "importedAt": "2026-11-27T09:00:00.000Z"},
                "citations": [citation],
                **source,
            }],
            "figures": [],
        }

    def test_citation_and_import_version_follow_the_report_revision(self):
        first = self.report()
        saved = self.app.report("PUT", self.query, first)
        self.assertEqual(saved["tables"], first["tables"])
        self.assertEqual(saved["reviewStatus"], "pending")
        reviewed = self.app.report_review(self.query, {
            "revision": saved["revision"], "reviewer": "Relecture fictive", "verified": True,
        })
        self.assertEqual(reviewed["reviewStatus"], "reviewed")

        second = self.report("123", revision=saved["revision"])
        second["tables"][0]["importedFrom"]["importedAt"] = "2026-11-27T09:30:00.000Z"
        latest = self.app.report("PUT", self.query, second)
        self.assertEqual(latest["latestRevision"], saved["revision"] + 1)
        self.assertEqual(latest["reviewStatus"], "pending")
        self.assertEqual(self.app.report("GET", self.query)["tables"], second["tables"])

        historical = self.app.report("GET", {**self.query, "revision": str(saved["revision"])})
        self.assertEqual(historical["reviewStatus"], "reviewed")
        self.assertEqual(historical["tables"], first["tables"])
        self.assertIn("n = 17", historical["writingFields"]["resultats"]["blockText1"])

    def test_inconsistent_citations_cannot_be_saved(self):
        report = self.report()
        saved = self.app.report("PUT", self.query, report)
        report["revision"] = saved["revision"]

        wrong_position = deepcopy(report)
        wrong_position["tables"][0]["citations"][0]["start"] -= 1
        missing_row = deepcopy(report)
        missing_row["tables"][0]["citations"][0]["row"] = 1
        changed_cell = deepcopy(report)
        changed_cell["tables"][0]["rows"][0][1] = "18"
        overlap = deepcopy(report)
        overlap["tables"].append(deepcopy(overlap["tables"][0]))
        overlap["writingFields"]["resultats"]["blockPlan"] = "[[2,0]]"
        wrong_block = deepcopy(report)
        wrong_block["writingFields"]["resultats"]["blockPlan"] = "[[0,0],[1,0]]"
        for rejected in (wrong_position, missing_row, changed_cell, overlap, wrong_block):
            with self.subTest(table=rejected["tables"][0]):
                with self.assertRaises(ValueError):
                    self.app.report("PUT", self.query, rejected)

        current = self.app.report("GET", self.query)
        self.assertEqual(current["revision"], saved["revision"])
        self.assertEqual(current["tables"], saved["tables"])

    def test_citations_are_bounded_and_old_tables_need_no_import_metadata(self):
        old_report = self.report()
        del old_report["tables"][0]["importedFrom"]
        del old_report["tables"][0]["citations"]
        saved = self.app.report("PUT", self.query, old_report)
        self.assertEqual(saved["tables"], old_report["tables"])

        excessive = self.report(revision=saved["revision"])
        excessive["writingFields"]["resultats"]["blockText1"] = "Effectif\n" + "17 " * 101
        excessive["tables"][0]["citations"] = [{"start": 3 * index, "row": 0, "column": 1} for index in range(101)]
        with self.assertRaises(ValueError):
            self.app.report("PUT", self.query, excessive)

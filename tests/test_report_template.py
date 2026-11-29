"""Vérifie les identités et les versions de rapport sur un catalogue fictif."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from serveur.report_template import TemplateConflict
from serveur.store import ConflictError, Store


def protocol(name):
    updated = "2026-01-01T12:00:00Z"
    return {
        "id": name, "title": name, "protocolId": name.upper(), "updatedAt": updated,
        "protocolFields": {"version": "1.0", "investigator": "Dr Exemple"},
        "analyses": [{"id": "a001", "title": "Analyse principale", "updatedAt": updated}],
    }


class ReportTemplateTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "atelier.sqlite3"
        self.store = Store(self.path)
        self.catalog = [protocol("alpha"), protocol("beta")]

    def project(self, identifier):
        projects = self.store.snapshot(self.catalog)["projects"]
        return next(project for project in projects if project["id"] == identifier)

    def template(self, revision, software):
        return self.store.project_template("alpha", self.catalog, {
            "revision": revision, "selected": ["version", "software"],
            "values": {"software": software, "dataCut": "Valeur non sélectionnée"},
        })

    def test_short_codes_stay_unique_and_old_codes_resolve_after_link(self):
        alpha, beta = self.project("alpha"), self.project("beta")
        alpha_code = alpha["analyses"][0]["shortId"]
        beta_code = beta["analyses"][0]["shortId"]
        project = self.store.project_create("Projet autonome", "", self.catalog)
        local = self.store.analysis_create(project["id"], "Analyse locale", self.catalog)
        self.assertEqual(len({alpha["shortId"], beta["shortId"], project["shortId"]}), 3)
        self.assertEqual(len({alpha_code, beta_code, local["shortId"]}), 3)

        self.store.project_link(project["id"], "ALPHA", self.catalog)
        self.store.analysis_link(project["id"], local["id"], "a001", self.catalog)
        self.store = Store(self.path)
        linked = self.project(project["id"])
        analysis, = linked["analyses"]
        self.assertEqual(linked["shortId"], project["shortId"])
        self.assertIn(alpha["shortId"], linked["shortAliases"])
        self.assertEqual(analysis["shortId"], local["shortId"])
        self.assertIn(alpha_code, analysis["shortAliases"])
        old_address = self.store.report_get(alpha["shortId"], alpha_code, self.catalog)
        self.assertEqual(old_address["shortId"], local["shortId"])
        self.assertEqual(old_address["projectShortId"], project["shortId"])
        with self.assertRaises(KeyError):
            self.store.report_get(beta["shortId"], alpha_code, self.catalog)

    def test_shared_fields_change_for_two_analyses_but_saved_version_is_frozen(self):
        additional = self.store.analysis_create("alpha", "Analyse secondaire", self.catalog)
        self.template(0, "R 4.5")
        report = self.store.report_get("alpha", "a001", self.catalog)
        initial = report["reportContext"]
        self.assertEqual([(e["key"], e["value"]) for e in initial["protocol"]], [("version", "1.0")])
        self.assertEqual([(e["key"], e["value"]) for e in initial["project"]], [("software", "R 4.5")])
        report["sections"]["objectif"] = "Question propre à la première analyse"
        self.store.report_save("alpha", "a001", report, self.catalog)

        self.template(1, "R 4.6")
        current = self.store.report_get("alpha", "a001", self.catalog)
        secondary = self.store.report_get("alpha", additional["id"], self.catalog)
        self.assertEqual(current["reportContext"]["project"][0]["value"], "R 4.6")
        self.assertEqual(secondary["reportContext"], current["reportContext"])
        self.assertEqual(secondary["sections"]["objectif"], "")
        other_project = self.store.report_get("beta", "a001", self.catalog)
        self.assertEqual(other_project["reportContext"]["project"], [])
        self.assertTrue(current["contextChanged"])
        self.assertEqual(self.store.report_save("alpha", "a001", current, self.catalog)["revision"], 2)
        archived = Store(self.path).report_get("alpha", "a001", self.catalog, revision=1)
        self.assertEqual(archived["reportContext"], initial)
        self.assertEqual(archived["sections"]["objectif"], report["sections"]["objectif"])

    def test_outdated_template_and_report_cannot_overwrite_new_common_fields(self):
        self.template(0, "R 4.5")
        report = self.store.report_get("alpha", "a001", self.catalog)
        self.template(1, "R 4.6")
        with self.assertRaises(TemplateConflict):
            self.template(1, "Autre environnement")
        report["sections"]["resultats"] = "Rédaction simultanée"
        with self.assertRaises(ConflictError):
            self.store.report_save("alpha", "a001", report, self.catalog)
        current = self.store.report_get("alpha", "a001", self.catalog)
        self.assertEqual(current["revision"], 0)
        self.assertEqual(current["reportContext"]["project"][0]["value"], "R 4.6")

    def test_chapter_comments_survive_legacy_saves_and_are_deleted_per_chapter(self):
        rational_note = json.dumps({"text": "À relire", "reply": "", "status": "open"})
        result_note = json.dumps({"text": "Vérifier le tableau", "reply": "", "status": "inProgress"})
        report = self.store.report_get("alpha", "a001", self.catalog)
        report.pop("chapterComments")
        report["writingFields"]["contexte"] = {"template": "1", "commentBlock1": rational_note}
        report = self.store.report_save("alpha", "a001", report, self.catalog)
        self.assertEqual(report["writingFields"]["contexte"], {"template": "1"})
        self.assertEqual(report["chapterComments"], {"contexte": {"commentBlock1": rational_note}})

        report["chapterComments"]["resultats"] = {"commentBlock1": result_note}
        with_both = self.store.report_save("alpha", "a001", report, self.catalog)
        revision_with_both = with_both["revision"]
        legacy_save = {key: value for key, value in with_both.items() if key != "chapterComments"}
        legacy_save["sections"]["objectif"] = "Texte révisé"
        report = self.store.report_save("alpha", "a001", legacy_save, self.catalog)
        self.assertEqual(report["chapterComments"], with_both["chapterComments"])

        del report["chapterComments"]["contexte"]
        self.store.report_save("alpha", "a001", report, self.catalog)
        reopened = Store(self.path).report_get("alpha", "a001", self.catalog)
        self.assertEqual(reopened["chapterComments"], {"resultats": {"commentBlock1": result_note}})
        self.assertEqual(reopened["sections"]["objectif"], "Texte révisé")
        historical = Store(self.path).report_get("alpha", "a001", self.catalog, revision=revision_with_both)
        self.assertEqual(historical["chapterComments"], with_both["chapterComments"])

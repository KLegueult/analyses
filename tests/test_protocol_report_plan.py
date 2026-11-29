"""Le plan du protocole est associé à la version rédigée du rapport."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from serveur.catalogue import read_catalog
from serveur.store import ConflictError, Store


class ProtocolReportPlanTests(unittest.TestCase):
    def test_reference_guides_drafting_and_is_frozen_when_saved(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        folder = Path(temporary.name)
        protocol_path = folder / "protocoles" / "etude" / "etude.protocole.json"
        protocol_path.parent.mkdir(parents=True)
        answers = {
            "title": "Protocole de référence",
            "acronym": "ETUDE",
            "protocolId": "REF-01",
            "version": "1.0",
            "date": "2026-10-21",
            "2.1__knowledge": "Contexte préspécifié.",
            "3.1__mainObjective": "Comparer la durée du suivi.",
            "3.3__mainOutcome": "Critère initial du protocole.",
            "3.3__mainTimepoint": "À douze mois.",
        }
        document = {"schemaVersion": 1, "id": "project-1", "answers": answers, "excluded": []}
        protocol_path.write_text(json.dumps(document), encoding="utf-8")
        catalog = read_catalog(folder)
        store = Store(folder / "atelier.sqlite3")
        analysis = store.analysis_create("project-1", "Première analyse", catalog)
        address = ("project-1", analysis["id"])
        initial = store.report_get(*address, catalog)
        plan = initial["reportPlan"]
        self.assertEqual(plan["protocol"]["title"], answers["title"])
        self.assertEqual(plan["protocol"]["reference"], answers["protocolId"])
        keys = [section["key"] for section in plan["sections"]]
        self.assertEqual(keys[:13], [
            "contexte", "objectif", "design", "cadre", "population", "variables", "mesures",
            "biais", "tailleEtude", "variablesQuantitatives", "methodes", "resultats", "comparaisons",
        ])
        self.assertLess(keys.index("annexeResultats"), keys.index("annexes"))
        self.assertEqual(set(keys), set(initial["sections"]))
        initial_refs = self.objective_references(plan)
        self.assertEqual(initial_refs["mainObjective"], answers["3.1__mainObjective"])
        self.assertNotIn("mainOutcome", initial_refs)
        self.assertEqual(self.objective_references(plan, "design")["mainOutcome"], answers["3.3__mainOutcome"])
        self.assertFalse(initial["sections"]["objectif"])
        initial["sections"]["objectif"] = "Comparer les durées observées dans le jeu analysé."
        initial["sections"]["comparaisons"] = "Description de la comparaison complémentaire."
        saved = store.report_save(*address, initial, catalog)
        self.assertEqual(saved["revision"], 1)

        answers.update({"version": "1.1", "3.1__mainObjective": "Décrire la durée du suivi."})
        document["excluded"] = ["3.3"]
        protocol_path.write_text(json.dumps(document), encoding="utf-8")
        updated_catalog = read_catalog(folder)
        current = store.report_get(*address, updated_catalog)
        self.assertTrue(current["planChanged"])
        self.assertNotEqual(current["planToken"], saved["planToken"])
        current_refs = self.objective_references(current["reportPlan"])
        self.assertEqual(current_refs["mainObjective"], answers["3.1__mainObjective"])
        current_design_refs = self.objective_references(current["reportPlan"], "design")
        self.assertNotIn("mainOutcome", current_design_refs)
        self.assertNotIn("mainTimepoint", current_design_refs)
        with self.assertRaises(ConflictError):
            store.report_save(*address, saved, updated_catalog)
        second = store.report_save(*address, current, updated_catalog)
        self.assertEqual(second["revision"], 2)
        self.assertEqual(second["reportPlan"]["protocol"]["version"], "1.1")
        self.assertEqual(second["appliedReportPlan"]["protocol"]["version"], "1.0")
        self.assertEqual(next(row["value"] for row in second["appliedReportContext"]["protocol"] if row["key"] == "version"), "1.0")
        self.assertTrue(second["appliedPlanChanged"])
        self.assertEqual(store.report_save(*address, second, updated_catalog)["revision"], 2)
        third = store.report_save(*address, dict(second, applyReferencePlan=True), updated_catalog)
        self.assertEqual(third["revision"], 3)
        self.assertEqual(third["appliedReportPlan"]["protocol"]["version"], "1.1")
        self.assertFalse(third["appliedPlanChanged"])
        archived = Store(folder / "atelier.sqlite3").report_get(*address, updated_catalog, revision=1)
        self.assertEqual(archived["reportPlan"], plan)
        self.assertEqual(archived["sections"], initial["sections"])
        self.assertEqual([row["protocolVersion"] for row in store.report_get(*address, updated_catalog, versions=True)["revisions"]],
                         ["1.1", "1.0", "1.0"])

    def test_writing_fields_are_versioned_and_preserved_for_older_clients(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        store = Store(Path(temporary.name) / "atelier.sqlite3")
        catalog = []
        project_id = store.project_create("Étude de test", "", catalog)["id"]
        analysis_id = store.analysis_create(project_id, "Première analyse", catalog)["id"]
        address = (project_id, analysis_id)
        initial = store.report_get(*address, catalog)
        self.assertEqual(initial["writingFields"], {})

        legacy_fields = {"objectif": {"type": "descriptive", "criterion": ""}}
        first = store.report_save(*address, dict(initial, writingFields=legacy_fields), catalog)
        writing_fields = {"objectif": {"type": "descriptive"}, "design": {"criterion": ""}}
        self.assertEqual(first["revision"], 1)
        self.assertEqual(first["writingFields"], writing_fields)
        self.assertEqual(store.report_save(*address, first, catalog)["revision"], 1)

        legacy = dict(first, title="Titre rédigé avec une ancienne version")
        legacy.pop("writingFields")
        second = store.report_save(*address, legacy, catalog)
        self.assertEqual(second["revision"], 2)
        self.assertEqual(second["writingFields"], writing_fields)
        invalid_values = {"rubrique": {"unknown": {"type": "descriptive"}},
                          "type": {"objectif": {"type": []}},
                          "clé": {"objectif": {"__proto__": "x"}},
                          "taille": {"objectif": {"type": "x" * 16001}}}
        for label, invalid in invalid_values.items():
            with self.subTest(case=label), self.assertRaises(ValueError):
                store.report_save(*address, dict(second, writingFields=invalid), catalog)
        self.assertEqual(store.report_get(*address, catalog)["revision"], 2)

        third = store.report_save(*address, dict(second, writingFields={}), catalog)
        self.assertEqual(third["revision"], 3)
        self.assertEqual(store.report_get(*address, catalog)["writingFields"], {})
        self.assertEqual(store.report_get(*address, catalog, revision=1)["writingFields"], writing_fields)

    def test_strobe_moves_saved_fields_without_rewriting_old_revision(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        store = Store(Path(temporary.name) / "atelier.sqlite3")
        project = store.project_create("Étude de test", "", [])
        analysis = store.analysis_create(project["id"], "Première analyse", [])
        address = project["id"], analysis["id"]
        initial = store.report_get(*address, [])
        store.report_save(*address, dict(initial, title="Analyse rédigée"), [])
        legacy_fields = {
            "objectif": {"template": "1", "question": "Comparer", "analysisType": "comparative",
                         "category": "primary", "criterion": "Durée observée", "timepoint": "Douze mois",
                         "group": "Exposés", "comparator": "Non exposés"},
            "population": {"template": "1", "populationLayout": "2", "plannedPopulation": "Adultes",
                           "observedPeriod": "2023–2024", "dataSource": "Dossier clinique"},
        }
        legacy_plan = {"protocol": {"version": "1.0"}, "sections": [
            {"key": "objectif", "label": "Objectif, critère et statut de l’analyse", "hint": "Ancienne rubrique",
             "references": [{"key": "mainOutcome", "label": "Critère préspécifié", "value": "Durée prévue"}]},
        ]}
        with store.connection(write=True) as db:
            document = json.loads(db.execute("SELECT document FROM versions").fetchone()["document"])
            document.update(writingFields=legacy_fields, reportPlan=legacy_plan, appliedReportPlan=legacy_plan)
            db.execute("UPDATE versions SET document=?", (json.dumps(document),))

        current = store.report_get(*address, [])
        fields = current["writingFields"]
        self.assertEqual(fields["objectif"]["question"], "Comparer")
        self.assertEqual(fields["objectif"]["category"], "primary")
        self.assertNotIn("criterion", fields["objectif"])
        self.assertEqual(fields["design"], {"template": "1", "criterion": "Durée observée",
                                            "timepoint": "Douze mois", "group": "Exposés", "comparator": "Non exposés"})
        self.assertEqual(fields["population"]["plannedPopulation"], "Adultes")
        self.assertEqual(fields["cadre"], {"template": "1", "observedPeriod": "2023–2024"})
        self.assertEqual(fields["mesures"], {"template": "1", "dataSource": "Dossier clinique"})
        self.assertEqual(self.objective_references(current["appliedReportPlan"], "design")["mainOutcome"], "Durée prévue")
        fields["design"]["criterion"] = ""
        fields["objectif"]["criterion"] = "Durée observée"
        saved = store.report_save(*address, current, [])
        self.assertEqual(saved["writingFields"]["design"]["criterion"], "")
        self.assertNotIn("criterion", saved["writingFields"]["objectif"])

        archived = store.report_get(*address, [], revision=1)
        self.assertEqual(archived["reportPlan"], legacy_plan)
        self.assertEqual(archived["writingFields"], legacy_fields)

    @staticmethod
    def objective_references(plan, key="objectif"):
        section = next(section for section in plan["sections"] if section["key"] == key)
        return {reference["key"]: reference["value"] for reference in section["references"]}

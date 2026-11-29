"""Références du dictionnaire, compatibilité et révisions des rapports."""

import tempfile
import unittest
from pathlib import Path

from serveur.store import Store, checked_content


class VariableReferenceTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.store = Store(Path(temporary.name) / "analyses.sqlite3")
        self.catalog = []
        project = self.store.project_create("Projet fictif", "", self.catalog)
        analysis = self.store.analysis_create(project["id"], "Analyse fictive", self.catalog)
        self.address = project["id"], analysis["id"]

    def register_pack(self, name="Export initial", label="Score initial", date="2026-11-25T09:20:00Z"):
        return self.store.register_variable_pack({
            "name": name, "projectId": "27", "generatedAt": date,
            "variables": [
                {"form": "inclusion", "name": "score", "label": label, "type": "numeric", "choices": []},
                {"form": "suivi", "name": "score", "label": "Score de suivi", "type": "radio", "choices": []},
                {"form": "", "name": "patient", "label": "Identifiant technique", "type": "text", "choices": []},
            ],
        })

    def current(self, revision=None):
        return self.store.report_get(*self.address, self.catalog, revision=revision)

    def save(self, report):
        return self.store.report_save(*self.address, report, self.catalog)

    def test_canonical_snapshot_uses_the_pack_and_exact_form_and_name(self):
        pack = self.register_pack()
        incoming = {"packId": pack["id"], "form": "inclusion", "name": "score", "label": "Libellé fourni par le client",
                    "type": "text", "packName": "Autre nom", "projectId": "42", "generatedAt": "ancienne date"}
        report = self.current()
        self.assertEqual(report["variableReferences"], {})
        report["variableReferences"] = {
            "variables.outcomes": [incoming, {**incoming, "form": "suivi"}],
            "mesures.measurementLink24": [{"packId": pack["id"], "form": "", "name": "patient"}],
            "variablesQuantitatives.quantitativeUse24": [incoming],
            "methodes.statisticalUse16.inputs": [incoming],
            "methodes.statisticalUse16.adjustment": [incoming],
            "methodes.plannedCovariates": [incoming],
            "methodes.plannedUse8.criterion": [incoming],
            "design.feasibilityCriterion": [incoming],
        }
        canonical = {**incoming, "label": "Score initial", "type": "numeric", "packName": pack["name"],
                     "projectId": pack["projectId"], "generatedAt": pack["generatedAt"]}
        frozen = self.save(report)
        references = frozen["variableReferences"]
        self.assertEqual(references["variables.outcomes"], [canonical, {**canonical, "form": "suivi",
                                                                        "label": "Score de suivi", "type": "radio"}])
        self.assertEqual(references["mesures.measurementLink24"], [{**canonical, "form": "", "name": "patient",
                                                                  "label": "Identifiant technique", "type": "text"}])
        for target in report["variableReferences"].keys() - {"variables.outcomes", "mesures.measurementLink24"}:
            self.assertEqual(references[target], [canonical])
        self.assertEqual(self.current()["variableReferences"], references)
        self.assertEqual(self.save({**frozen, "variableReferences": report["variableReferences"]})["revision"], frozen["revision"])

    def test_reimport_keeps_prior_links_and_revision_snapshots(self):
        initial = self.register_pack()
        later = self.register_pack("Export suivant", "Score renommé", "2026-11-27T10:20:00Z")
        identity = {"packId": initial["id"], "form": "inclusion", "name": "score"}
        report = self.current()
        report["writingFields"]["variables"] = {"template": "1", "packId": initial["id"], "outcomes": "Texte du critère."}
        target = "study.variables.variable-1"
        report["studyStructure"] = {"variables": [{"_id": "variable-1", "name": "Score"}]}
        report["variableReferences"] = {"variables.outcomes": [identity], target: [identity]}
        first = self.save(report)

        next_document = self.current()
        next_document["writingFields"]["variables"]["packId"] = later["id"]
        second = self.save(next_document)
        self.assertEqual(second["variableReferences"], first["variableReferences"])
        self.assertEqual(second["writingFields"]["variables"]["outcomes"], "Texte du critère.")
        next_document = self.current()
        next_document["variableReferences"]["variables.outcomes"].append({**identity, "packId": later["id"]})
        next_document["variableReferences"][target] = [{**identity, "packId": later["id"]}]
        third = self.save(next_document)
        self.assertEqual([item["label"] for item in third["variableReferences"]["variables.outcomes"]],
                         ["Score initial", "Score renommé"])
        self.assertEqual(third["variableReferences"][target][0]["label"], "Score renommé")
        self.assertEqual(first["variableReferences"][target][0]["label"], "Score initial")
        self.assertEqual(self.current(revision=first["revision"])["variableReferences"], first["variableReferences"])

    def test_missing_pack_does_not_block_preserving_a_saved_reference(self):
        initial = self.register_pack()
        later = self.register_pack("Export suivant", "Score actualisé")
        identity = {"packId": initial["id"], "form": "inclusion", "name": "score"}
        report = self.current()
        report["variableReferences"] = {"variables.outcomes": [identity]}
        first = self.save(report)
        with self.store.connection(write=True) as db:
            db.execute("DELETE FROM variable_packs WHERE id=?", (initial["id"],))

        legacy_client = self.current()
        legacy_client.pop("variableReferences")
        legacy_client["title"] = "Nouveau titre"
        second = self.save(legacy_client)
        self.assertEqual(second["variableReferences"], first["variableReferences"])

        new_client = self.current()
        new_client["variableReferences"]["variables.outcomes"].append({**identity, "packId": later["id"]})
        third = self.save(new_client)
        self.assertEqual([item["label"] for item in third["variableReferences"]["variables.outcomes"]],
                         ["Score initial", "Score actualisé"])
        self.assertEqual(self.save({**third, "variableReferences": {}})["variableReferences"], {})
        self.assertEqual(self.current(revision=first["revision"])["variableReferences"], first["variableReferences"])

    def test_a_reference_requires_a_known_exact_variable_identity(self):
        report = self.current()
        unknown = {"packId": "0" * 64, "form": "inclusion", "name": "score"}
        with self.assertRaisesRegex(ValueError, "introuvable"):
            self.save({**report, "variableReferences": {"variables.outcomes": [unknown]}})
        pack = self.register_pack()
        item = {"packId": pack["id"], "form": "inclusion", "name": "score"}
        for invalid in (unknown, {**item, "name": "Score"},
                        {**item, "form": " inclusion"}, {**item, "form": "suivi", "name": "patient"}):
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, "introuvable"):
                self.save({**report, "variableReferences": {"variables.outcomes": [invalid]}})
        self.assertEqual(self.current()["revision"], 0)

    def test_refuses_invalid_targets_shape_duplicate_and_excess_references(self):
        pack = self.register_pack()
        item = {"packId": pack["id"], "form": "inclusion", "name": "score"}
        report = self.current()
        references = {
            "destination inconnue": {"resultats.outcomes": [item]},
            "ligne inconnue": {"methodes.statisticalUse17.inputs": [item]},
            "ligne en dehors de la limite": {"mesures.measurementLink25": [item]},
            "structure invalide": {"variables.outcomes": item},
            "identifiant invalide": {"variables.outcomes": [{**item, "packId": "un pack"}]},
            "champ manquant": {"variables.outcomes": [{"packId": pack["id"], "name": "score"}]},
            "métadonnée invalide": {"variables.outcomes": [{**item, "packName": []}]},
            "doublon": {"variables.outcomes": [item, {**item, "label": "Autre libellé"}]},
            "traitement quantitatif de deux variables": {"variablesQuantitatives.quantitativeUse1": [item, {**item, "form": "suivi"}]},
            "deux critères pour la même fiche prévue": {"methodes.plannedUse1.criterion": [item, {**item, "form": "suivi"}]},
            "deux variables de dictionnaire pour une fiche structurée": {"study.variables.variable-1": [item, {**item, "form": "suivi"}]},
            "fiche prévue inconnue": {"methodes.plannedUse9.criterion": [item]},
            "plus de 24 références": {"variables.outcomes": [{**item, "name": f"score{i}"} for i in range(25)]},
        }
        for case, invalid in references.items():
            with self.subTest(case=case), self.assertRaises(ValueError):
                checked_content({**report, "variableReferences": invalid})

    def test_historical_documents_without_the_field_expose_empty_references(self):
        report = self.current()
        report["title"] = "Version ancienne"
        first = self.save(report)
        with self.store.connection(write=True) as db:
            db.execute("UPDATE versions SET document=json_remove(document,'$.variableReferences')")
        self.assertEqual(self.current()["variableReferences"], {})
        self.assertEqual(self.current(revision=first["revision"])["variableReferences"], {})
        self.assertEqual(self.save(self.current())["revision"], first["revision"])

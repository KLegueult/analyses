"""Les repères méthodologiques suivent la version du protocole appliquée."""

import json
import tempfile
import unittest
from pathlib import Path

from serveur.catalogue import read_catalog
from serveur.store import Store


class MethodProtocolReferencesTests(unittest.TestCase):
    def test_linked_report_keeps_the_applied_methodology_when_sources_change(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            folder = root / "protocoles" / "etude"
            analysis = folder / "analyses" / "a001-suivi"
            analysis.mkdir(parents=True)
            protocol = folder / "etude.protocole.json"
            project_id = "projet-fictif"
            document = {"schemaVersion": 1, "id": project_id, "excluded": [], "answers": {
                "title": "Étude fictive", "protocolId": "DSP-FICTIF", "version": "1.0",
                "9.2__variables": [{"name": "Durée du suivi", "format": "Entier", "unit": "mois", "purpose": "Exposition"}],
                "9.2__narrative": "La durée sépare deux dates de référence.",
                "4.6__biases": [{"bias": "Attrition", "prevention": "Relance", "remaining": "Perdus de vue"}],
                "4.6__narrative": "Les motifs de sortie sont recensés.",
                "10.1__sampleSize": 300, "10.1__power": 80,
                "10.1__narrative": "Sensibilité à une différence de 10 points.",
            }}
            protocol.write_text(json.dumps(document), encoding="utf-8")
            (analysis / "analyse.json").write_text(json.dumps({
                "schemaVersion": 1, "id": "a001", "title": "Analyse liée",
                "protocolProjectId": project_id, "protocolId": "DSP-FICTIF",
            }), encoding="utf-8")
            (folder / "analyses" / "index.json").write_text(json.dumps({
                "schemaVersion": 1, "protocol": {"projectId": project_id, "slug": "etude", "id": "DSP-FICTIF"},
                "analyses": [{"id": "a001", "directory": "analyses/a001-suivi", "descriptor": "analyses/a001-suivi/analyse.json"}],
            }), encoding="utf-8")

            def references(plan):
                return {(section["key"], ref["key"]): ref["value"]
                        for section in plan["sections"] for ref in section["references"]}

            keys = [
                ("variables", "plannedVariableDefinitions"),
                ("biais", "plannedBiases"),
                ("tailleEtude", "plannedSampleSize"),
            ]
            catalog = read_catalog(root)
            store = Store(root / "atelier.sqlite3")
            address = project_id, "source-a001"
            draft = store.report_get(*address, catalog)
            self.assertEqual(draft["sourceId"], "a001")
            selected = references(draft["appliedReportPlan"])
            self.assertEqual(selected[keys[0]], (
                "Durée du suivi — Type ou codage · Entier — Unité · mois — Justification scientifique · Exposition"
                "\n\nLa durée sépare deux dates de référence."
            ))
            self.assertEqual(selected[keys[1]], (
                "Attrition — Prévention ou ajustement · Relance — Limite résiduelle · Perdus de vue"
                "\n\nLes motifs de sortie sont recensés."
            ))
            self.assertEqual(selected[keys[2]], (
                "Effectif prévu · 300\n\nPuissance visée · 80 %\n\nSensibilité à une différence de 10 points."
            ))
            draft["sections"]["objectif"] = "Décrire le suivi."
            initial = store.report_save(*address, draft, catalog)

            document["answers"]["version"] = "1.1"
            document["excluded"] = ["9.2", "4.6", "10.1"]
            protocol.write_text(json.dumps(document), encoding="utf-8")
            updated_catalog = read_catalog(root)
            current = store.report_get(*address, updated_catalog)
            self.assertEqual(current["appliedReportPlan"], initial["appliedReportPlan"])
            for key in keys:
                self.assertNotIn(key, references(current["reportPlan"]))

            applied = store.report_save(*address, dict(current, applyReferencePlan=True), updated_catalog)
            for key in keys:
                self.assertNotIn(key, references(applied["appliedReportPlan"]))
            archived = store.report_get(*address, updated_catalog, revision=initial["revision"])
            self.assertEqual(archived["appliedReportPlan"], initial["appliedReportPlan"])

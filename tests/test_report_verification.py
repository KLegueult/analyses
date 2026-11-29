"""Vérification des méthodes structurées et des écarts au plan."""

import json
import unittest

from serveur.report_verification import verify_report


class StatisticalMethodVerificationTests(unittest.TestCase):
    def method_issues(self, fields, text=""):
        document = {"sections": {"objectif": "Question", "methodes": text}, "writingFields": {"methodes": fields}}
        return [issue for issue in verify_report(document) if issue["section"] == "methodes"]

    def test_structured_method_counts_and_explicit_deviation_needs_reason(self):
        method = {"subject": "Analyse principale", "family": "model", "technique": "logistic", "decision": "changed"}
        issues = self.method_issues({"template": "1", "statisticalUse1": json.dumps(method)})
        self.assertEqual([issue["level"] for issue in issues], ["error"])
        self.assertIn("Analyse principale", issues[0]["message"])
        self.assertFalse(self.method_issues({"statisticalUse1": json.dumps({**method, "reason": "Motif documenté."})}))
        self.assertFalse(self.method_issues({"statisticalUse1": json.dumps({**method, "decision": "same"})}))

    def test_plan_only_and_incomplete_cards_leave_warning(self):
        issues = self.method_issues({"plannedMethod": "Méthode prévue.", "statisticalUse1": "not_json",
                                     "statisticalUse2": json.dumps({"family": "specific", "technique": "other"})})
        self.assertEqual([issue["level"] for issue in issues], ["warning"])
        self.assertFalse(self.method_issues({}, text="Méthode historique."))

    def test_structured_result_and_matching_scopes(self):
        structure = {
            "questions": [{"name": "Question structurée"}],
            "applied": [{"name": "Analyse", "method": "summary", "status": "changed", "reason": "Schéma adapté"}],
            "outputs": [{"_id": "output", "status": "present", "estimate": "50", "evidence": "Tableau 1",
                         "sourceUrl": "https://example.org/study"}],
            "resultCountChecks": [{"name": "Patients", "comparison": "same", "textCount": "12", "sourceCount": "12"},
                                  {"name": "Passages", "comparison": "different", "textCount": "20", "sourceCount": "12"}],
        }
        document = {"sections": {}, "studyStructure": structure}
        self.assertFalse(verify_report(document))
        structure["applied"][0]["reason"] = ["Valeur invalide pour un texte"]
        structure["resultCountChecks"][0]["sourceCount"] = "13"
        self.assertEqual([(issue["section"], issue["level"]) for issue in verify_report(document)],
                         [("methodes", "error"), ("resultats", "error")])

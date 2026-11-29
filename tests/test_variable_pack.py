"""Vérifie l’import des seules métadonnées d’un export pack fictif."""

import io
import json
import sys
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from serveur.variable_pack import DOCUMENT_NAMES, MAX_METADATA_BYTES, parse_archive, parse_documents


def documents(schema="redcap-pack.v5"):
    return {
        "manifest.json": json.dumps({
            "schema_version": schema,
            "generated_at": "2026-11-25T09:20:00Z",
            "redcap_project": {"pid": 27, "redcap_title": "Projet fictif", "endpoint": "interne"},
        }).encode(),
        "dictionnaire.csv": (
            'formulaire,variable,label,type_analyse,type_redcap,note\r\n'
            'inclusion,score,"Score à l’inclusion, total",numeric,text,Note exclue\r\n'
            'suivi,score,Score au suivi,,radio,Autre note\r\n'
        ).encode("utf-8-sig"),
        "mapping_choix.csv": (
            'formulaire,variable,colonne_export,code,libelle,ordre_modalite\r\n'
            'suivi,score,score,01,"Observé, confirmé",1\r\n'
        ).encode("utf-8-sig"),
    }


def archive(files):
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", compression=zipfile.ZIP_DEFLATED) as output:
        for name, data in files.items():
            output.writestr(name, data)
    return result


class VariablePackTests(unittest.TestCase):
    def test_metadata_only_and_choice_matching_by_form(self):
        self.assertEqual(parse_documents(documents()), {
            "name": "Projet fictif",
            "generatedAt": "2026-11-25T09:20:00Z",
            "projectId": "27",
            "variables": [
                {"name": "score", "form": "inclusion", "label": "Score à l’inclusion, total",
                 "type": "numeric", "redcapType": "text", "choices": []},
                {"name": "score", "form": "suivi", "label": "Score au suivi", "type": "radio",
                 "redcapType": "radio", "choices": [["01", "Observé, confirmé"]], "exportColumns": ["score"]},
            ],
        })

    def test_declared_columns_validation_and_origin(self):
        files = documents()
        manifest = json.loads(files["manifest.json"])
        manifest["structure"] = {"instruments": [{"form_name": "suivi", "label": "Suivi clinique"}]}
        manifest["projection"] = {
            "requested": [{"form": "suivi", "variable": "score", "origin": "raw"}],
            "delivered": [{"form": "suivi", "variable": "signes", "origin": "raw"},
                          {"form": "derives_patient", "variable": "score", "origin": "derived"}],
        }
        files["manifest.json"] = json.dumps(manifest).encode()
        files["dictionnaire.csv"] = (
            "formulaire,variable,label,type_analyse,type_redcap,validation,validation_min,validation_max,nature,formule\n"
            "suivi,signes,Signes cliniques,factor,checkbox,,,,Collectée,\n"
            "derives_patient,score,Score dérivé,integer,calc,integer,0,20,Dérivée,[score_initial]+1\n"
        ).encode()
        files["mapping_choix.csv"] = (
            "formulaire,variable,colonne_export,code,libelle,ordre_modalite\n"
            "suivi,signes,signes___01,01,Dyspnée,1\n"
            "suivi,signes,signes___02,02,Toux,2\n"
        ).encode()
        self.assertEqual(parse_archive(archive(files))["variables"], [
            {"form": "suivi", "name": "signes", "label": "Signes cliniques", "type": "factor",
             "choices": [["01", "Dyspnée"], ["02", "Toux"]], "redcapType": "checkbox",
             "nature": "Collectée", "formLabel": "Suivi clinique", "origin": "raw",
             "exportColumns": ["signes___01", "signes___02"]},
            {"form": "derives_patient", "name": "score", "label": "Score dérivé", "type": "integer",
             "choices": [], "redcapType": "calc", "validation": "integer", "validationMin": "0", "validationMax": "20",
             "nature": "Dérivée", "formula": "[score_initial]+1", "origin": "derived"},
        ])

    def test_zip_reads_only_whitelisted_members_at_root_or_in_one_folder(self):
        for prefix in ("", "export/"):
            with self.subTest(prefix=prefix):
                files = {prefix + name: data for name, data in documents().items()}
                files[prefix + "enregistrements/inclusion.csv"] = b"donnees-fictives"
                files[prefix + "survey_access/links.csv"] = b"liens-fictifs"
                packed = archive(files)
                with patch.object(zipfile.ZipFile, "open", autospec=True, side_effect=zipfile.ZipFile.open) as opened:
                    self.assertEqual(parse_archive(packed), parse_documents(documents()))
                self.assertEqual(
                    {call.args[1].filename for call in opened.call_args_list},
                    {prefix + name for name in DOCUMENT_NAMES},
                )

    def test_other_pack_schemas_and_legacy_name(self):
        for schema in ("redcap-dashboard.export-pack.v1", "redcap-pack.v2", "redcap-pack.v3", "redcap-pack.v4"):
            with self.subTest(schema=schema):
                files = documents(schema)
                files["manifest.json"] = json.dumps({"schema_version": schema, "dossier": {"title": "Archive fictive"}}).encode()
                self.assertEqual(parse_documents(files)["name"], "Archive fictive")

    def test_missing_oversized_and_ambiguous_metadata(self):
        files = documents()
        files.pop("mapping_choix.csv")
        with self.assertRaisesRegex(ValueError, "mapping_choix.csv"):
            parse_documents(files)
        files = documents()
        files["dictionnaire.csv"] = b"x" * (MAX_METADATA_BYTES + 1)
        with self.assertRaisesRegex(ValueError, "4 Mio"):
            parse_archive(archive(files))
        files = documents()
        files["copie/manifest.json"] = files["manifest.json"]
        with self.assertRaisesRegex(ValueError, "plusieurs manifestes"):
            parse_archive(archive(files))
        with self.assertRaisesRegex(ValueError, "illisible"):
            parse_archive(io.BytesIO(b"fichier quelconque"))

    def test_unknown_choice_and_malformed_csv(self):
        files = documents()
        files["mapping_choix.csv"] += b'autre,score,score,02,Non applicable,1\r\n'
        with self.assertRaisesRegex(ValueError, "variable absente"):
            parse_documents(files)
        files = documents()
        files["dictionnaire.csv"] += b'inclusion,score,"libelle non ferme'
        with self.assertRaisesRegex(ValueError, "CSV lisible"):
            parse_documents(files)

"""Rubriques héritées du protocole, communes au projet et propres à une analyse."""

import hashlib
import json

from .report_plan import BASE_SECTIONS


PROTOCOL = {
    "title": "Titre de l’étude", "acronym": "Acronyme", "protocolId": "Référence institutionnelle",
    "version": "Version du protocole", "date": "Date du protocole",
    "sponsor": "Promoteur", "investigator": "Investigateur principal", "centres": "Centres prévus",
    "background": "Contexte scientifique", "studyDesign": "Schéma de l’étude",
    "objectives": "Objectifs de l’étude", "outcomes": "Critères de jugement prévus",
    "population": "Population cible et source", "eligibility": "Critères d’éligibilité",
    "plannedFollowup": "Suivi prévu", "dataSources": "Sources de données prévues",
    "ethics": "Cadre éthique et information des participants",
}
PROJECT = {
    "dataCut": "Extraction commune, période couverte et version du jeu",
    "referenceCohort": "Cohorte de référence constituée et suivi observé",
    "dataRules": "Dictionnaire, unités, codages et dérivations communs",
    "analysisConventions": "Conventions statistiques communes appliquées",
    "software": "Logiciels et versions utilisés",
    "productionTeam": "Équipe de production et de relecture des analyses",
    "workingDocuments": "Documents de travail utilisés et versions",
}
ANALYSIS = {key: label for key, (label, _) in BASE_SECTIONS.items()}
DEFAULT_SELECTION = ("acronym", "version", "date", "studyDesign", *PROJECT)
EMPTY_CONTEXT = {"protocol": [], "project": []}


class TemplateConflict(Exception):
    pass


def initialize(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS project_templates (
            project_id TEXT PRIMARY KEY REFERENCES projects(id), revision INTEGER NOT NULL,
            selected TEXT NOT NULL, field_values TEXT NOT NULL
        )
    """)


def merge_projects(db, source, target):
    """Après rattachement, la configuration suit le projet. Un désaccord annule la transaction."""
    left = db.execute("SELECT * FROM project_templates WHERE project_id=?", (source,)).fetchone()
    if not left:
        return
    right = db.execute("SELECT * FROM project_templates WHERE project_id=?", (target,)).fetchone()
    if not right:
        db.execute("UPDATE project_templates SET project_id=? WHERE project_id=?", (target, source))
    elif left["selected"] == right["selected"] and left["field_values"] == right["field_values"]:
        db.execute("DELETE FROM project_templates WHERE project_id=?", (source,))
    else:
        raise TemplateConflict("Les deux projets ont des trames différentes. Harmonisez leurs rubriques et valeurs communes avant le rattachement.")


def schema(fields):
    return [{"key": key, "label": label} for key, label in fields.items()]


def get(db, project, catalog):
    row = db.execute("SELECT * FROM project_templates WHERE project_id=?", (project["id"],)).fetchone()
    source = next((p for p in catalog if p["id"] == project["protocolKey"]), {})
    return {
        "selected": json.loads(row["selected"]) if row else list(DEFAULT_SELECTION),
        "values": json.loads(row["field_values"]) if row else {},
        "revision": row["revision"] if row else 0,
        "protocolFields": source.get("protocolFields", {}),
        "protocolAvailable": bool(source),
        "protocolSchema": schema(PROTOCOL), "projectSchema": schema(PROJECT), "analysisSchema": schema(ANALYSIS),
    }


def save(db, project, catalog, payload):
    current = get(db, project, catalog)
    revision = payload.get("revision")
    if type(revision) is not int or revision < 0:
        raise ValueError("Numéro de version de la trame invalide.")
    if revision != current["revision"]:
        raise TemplateConflict("La trame a été modifiée depuis son ouverture. Rouvrez-la avant d’enregistrer.")
    selected = payload.get("selected")
    fields = [*PROTOCOL, *PROJECT]
    if (not isinstance(selected, list) or len(selected) > len(fields)
            or any(not isinstance(k, str) or k not in fields for k in selected)
            or len(set(selected)) != len(selected)):
        raise ValueError("Sélection de rubriques invalide.")
    values = payload.get("values")
    if (not isinstance(values, dict) or any(k not in PROJECT or not isinstance(v, str)
            or len(v) > 16000 or "\x00" in v for k, v in values.items())):
        raise ValueError("Une rubrique commune contient une valeur invalide ou dépasse 16 000 caractères.")
    selected = [k for k in fields if k in selected]
    values = {k: values[k].strip() for k in PROJECT if values.get(k, "").strip()}
    if current["selected"] != selected or current["values"] != values:
        db.execute("""
            INSERT INTO project_templates(project_id,revision,selected,field_values) VALUES(?,?,?,?)
            ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision,
                selected=excluded.selected, field_values=excluded.field_values
        """, (project["id"], revision + 1, json.dumps(selected), json.dumps(values, ensure_ascii=False)))
        current.update(revision=revision + 1, selected=selected, values=values)
    return current


def context(template, previous=None):
    selected = template["selected"]

    def entries(labels, source):
        return [{"key": key, "label": label, "value": source[key]} for key, label in labels.items()
                if key in selected and source.get(key)]

    protocol = template["protocolFields"]
    if not template["protocolAvailable"] and previous:
        protocol = {item["key"]: item["value"] for item in previous.get("protocol", [])}
    return {"protocol": entries(PROTOCOL, protocol), "project": entries(PROJECT, template["values"])}


def token(report_context):
    data = json.dumps(report_context, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(data.encode("utf-8")).hexdigest()

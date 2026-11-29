"""Catalogue en lecture seule des projets et analyses enregistrés dans Protocoles."""

from datetime import datetime, timezone
import json
from pathlib import Path
import re


SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
ANALYSIS_ID = re.compile(r"a[0-9]{3,}")
EXECUTION_ID = re.compile(r"e[0-9]{3,}")

_DESIGNS = {
    "cohort": "Cohorte", "casecontrol": "Cas-témoins", "crosssectional": "Étude transversale ou enquête",
    "trial": "Essai comparatif", "diagnostic": "Exactitude diagnostique",
    "prediction": "Prédiction ou intelligence artificielle", "qualitative": "Qualitatif ou méthodes mixtes",
    "review": "Revue systématique ou méta-analyse", "economic": "Évaluation médico-économique",
    "quality": "Qualité et implémentation", "registry": "Registre ou étude sur données de routine",
}
_QUALIFICATIONS = {
    "rniph": "Recherche n’impliquant pas la personne humaine (RNIPH)", "riph1": "RIPH de catégorie 1",
    "riph2": "RIPH de catégorie 2", "riph3": "RIPH de catégorie 3", "drug": "Essai clinique de médicament",
    "device": "Investigation de dispositif médical", "ivd": "Étude de performances de DMDIV", "other": "Autre cadre",
}
_INFORMATION = {
    "individual": "Information individuelle spécifique",
    "existing": "Information existante et dispositif de transparence à vérifier",
    "paper": "Remise papier", "electronic": "Remise électronique sécurisée",
    "public": "Information publique", "exemption": "Dérogation à justifier",
}
_PARTICIPATION = {
    "written": "Consentement écrit selon le régime", "oral": "Consentement oral selon le régime",
    "nonopposition": "Non-opposition selon le régime", "nointeraction": "Absence d’interaction de participation",
}


def _plain(value):
    if isinstance(value, str):
        value = value.strip()
        return "" if value == "undecided" else value
    return str(value) if type(value) in (int, float) else ""


def _labeled(label, text):
    return f"{label} · {text}" if text and label else text


def _rows(value, columns):
    if not isinstance(value, list):
        return _plain(value)
    lines = []
    for row in value:
        if not isinstance(row, dict):
            continue
        cells = [_labeled(label, _plain(row.get(key))) for key, label in columns]
        line = " — ".join(filter(None, cells))
        if line:
            lines.append(line)
    return "\n".join(lines)


def _protocol_fields(project, *, for_report=False):
    """Champs structurés du protocole, lisibles en texte brut, sans annotations de supervision."""
    answers = project["answers"]
    exclusions = project.get("excluded", [])
    if not isinstance(exclusions, list) or any(not isinstance(item, str) for item in exclusions):
        raise OSError("La liste des rubriques exclues du protocole est illisible.")
    excluded = set(exclusions)

    def value(key):
        section = key.split("__", 1)[0] if "__" in key else "0.1"
        if key in ("design", "qualification"):
            section = "project-settings"
        return None if section in excluded else answers.get(key)

    def field(key):
        return _plain(value(key))

    def choice(key, labels):
        selected = field(key)
        return labels.get(selected, selected)

    def rows(key, *columns):
        return _rows(value(key), columns)

    def paragraphs(*items):
        return "\n\n".join(filter(None, items))

    if for_report:
        confidence = field("10.3__confidence")
        if re.fullmatch(r"\d+(?:[.,]\d+)?", confidence):
            confidence += " %"
        power = field("10.1__power")
        if re.fullmatch(r"\d+(?:[.,]\d+)?", power):
            power += " %"
        return {
            "question": field("2.2__question"),
            "hypothesis": field("2.2__hypothesis"),
            "mainObjective": field("3.1__mainObjective"),
            "otherObjectives": rows("3.2__objectives", ("objective", ""), ("priority", "Priorité"), ("status", "Statut")),
            "mainOutcome": field("3.3__mainOutcome"),
            "mainTimepoint": field("3.3__mainTimepoint"),
            "otherOutcomes": rows("3.4__outcomes", ("outcome", ""), ("tool", "Instrument ou calcul"),
                                  ("timepoint", "Échéance"), ("unit", "Unité")),
            "estimand": field("3.5__estimand"),
            "unit": choice("4.2__unit", {"person": "Personne", "stay": "Séjour ou événement", "visit": "Visite",
                                         "site": "Centre ou grappe", "specimen": "Échantillon", "other": "Autre"}),
            "groups": rows("4.3__groups", ("group", "Groupe"), ("comparison", "Comparateur"), ("definition", "Définition")),
            "plannedBiases": paragraphs(
                rows("4.6__biases", ("bias", ""), ("prevention", "Prévention ou ajustement"), ("remaining", "Limite résiduelle")),
                field("4.6__narrative"),
            ),
            "sampling": field("5.4__sampling"),
            "plannedVariableDefinitions": paragraphs(
                rows("9.2__variables", ("name", ""), ("format", "Type ou codage"), ("unit", "Unité"),
                     ("purpose", "Justification scientifique")),
                field("9.2__narrative"),
            ),
            "caseDefinition": field("9.3__caseDefinition"),
            "plannedSampleSize": paragraphs(
                _labeled("Effectif prévu", field("10.1__sampleSize")), _labeled("Puissance visée", power),
                field("10.1__narrative"),
            ),
            "analysisSets": rows("10.2__analysisSets", ("set", ""), ("definition", "Définition"), ("exclusion", "Exclusions")),
            "mainAnalysis": field("10.3__mainAnalysis"),
            "confidence": confidence,
            "secondaryAnalyses": rows("10.4__secondaryAnalyses", ("question", ""), ("method", "Méthode"),
                                      ("multiplicity", "Stratégie de multiplicité")),
            "adjustments": rows("10.5__adjustment", ("variable", ""), ("reason", "Justification"), ("method", "Méthode")),
            "missingStrategy": choice("10.6__missingStrategy", {
                "complete": "Cas complets justifiés", "imputation": "Imputation", "weighting": "Pondération",
                "joint": "Modèle conjoint", "sensitivity": "Analyse de sensibilité", "other": "Autre ou à préciser",
            }),
            "sensitivity": rows("10.7__sensitivity", ("assumption", "Hypothèse"), ("alternative", "Analyse alternative"),
                                ("interpretation", "Conséquence pour l’interprétation")),
            "plannedSoftware": field("10.9__software"),
            "analysisPlanDate": field("10.9__planDate"),
        }

    information = value("12.5__information") or []
    if isinstance(information, str):
        information = [information]
    modalities = [_INFORMATION.get(_plain(code), _plain(code)) for code in information] if isinstance(information, list) else []
    duration = field("5.5__followup")
    if re.fullmatch(r"\d+(?:[.,]\d+)?", duration):
        duration += " mois"

    result = {key: field(key) for key in ("title", "acronym", "protocolId", "version", "date", "investigator", "sponsor")}
    result.update(
        centres=rows("1.1__centres", ("name", ""), ("country", "Pays"), ("role", "Rôle")),
        background=field("2.1__knowledge"),
        studyDesign=paragraphs(choice("design", _DESIGNS), _labeled("Chronologie", choice("4.2__temporality", {
            "prospective": "Prospective", "retrospective": "Rétrospective", "both": "Ambidirectionnelle",
        }))),
        objectives=paragraphs(_labeled("Objectif principal", field("3.1__mainObjective")),
                              _labeled("Objectifs secondaires et exploratoires", rows("3.2__objectives",
                                       ("objective", ""), ("priority", "Priorité"), ("status", "Statut")))),
        outcomes=paragraphs(_labeled("Critère principal", field("3.3__mainOutcome")),
                            _labeled("Échéance du critère principal", field("3.3__mainTimepoint")),
                            _labeled("Critères secondaires", rows("3.4__outcomes", ("outcome", ""),
                                     ("tool", "Instrument ou calcul"), ("timepoint", "Échéance"), ("unit", "Unité")))),
        population=field("5.1__population"),
        eligibility=rows("5.2__eligibility", ("category", ""), ("criterion", ""), ("reason", "Justification")),
        dataSources=rows("9.1__sources", ("source", ""), ("holder", "Détenteur"), ("period", "Période"), ("coverage", "Couverture")),
        plannedFollowup=paragraphs(_labeled("Suivi individuel", duration),
                                   _labeled("Calendrier des visites ou extractions", rows("7.1__schedule", ("stage", ""),
                                            ("window", "Fenêtre"), ("procedure", "Procédure"), ("objective", "Objectif associé")))),
        ethics=paragraphs(_labeled("Qualification envisagée", choice("qualification", _QUALIFICATIONS)),
                          field("11.1__qualificationReason"),
                          rows("11.2__approvals", ("authority", "Instance"), ("reference", "Référence ou demande"),
                               ("date", "Date"), ("decision", "État ou décision attestée")),
                          _labeled("Modalité de participation", choice("11.3__participation", _PARTICIPATION)),
                          _labeled("Information RGPD envisagée", ", ".join(filter(None, modalities)))),
    )
    return result


def _analysis_report_facts(analysis):
    """Données documentées de la fiche, hors notes et commentaires de supervision."""
    planning = analysis.get("planning")
    planning = planning if isinstance(planning, dict) else {}
    classification = analysis.get("classification")
    classification = classification if isinstance(classification, dict) else {}
    outputs = planning.get("expectedOutputs")
    tags = classification.get("tags")
    return {
        "objective": _plain(analysis.get("objective")) or _plain(analysis.get("question")),
        "category": _plain(classification.get("category")),
        "tags": [tag for tag in tags if isinstance(tag, str)] if isinstance(tags, list) else [],
        "progress": _plain(classification.get("progress")),
        "population": _plain(planning.get("population")),
        "method": _plain(planning.get("method")),
        "protocolVersion": _plain(planning.get("protocolVersion")),
        "sections": _plain(planning.get("sections")),
        "amendmentReference": _plain(planning.get("amendmentReference")),
        "expectedOutputs": "\n".join(filter(None, map(_plain, outputs))) if isinstance(outputs, list) else "",
    }


def _document(path, base):
    """Les manifestes sont les seuls documents lus, sans suivre de lien externe."""
    if path.resolve() != path or base not in path.parents or not path.is_file():
        raise OSError(f"Manifeste Protocoles inaccessible : {path.name}")
    with path.open("rb") as source:
        data = source.read(4 * 1024 * 1024 + 1)
    if len(data) > 4 * 1024 * 1024:
        raise OSError(f"Manifeste Protocoles trop volumineux : {path.name}")
    try:
        obj = json.loads(data.decode("utf-8-sig"))
    except (ValueError, UnicodeError, RecursionError) as error:
        raise OSError(f"Manifeste Protocoles illisible : {path.name}") from error
    if not isinstance(obj, dict) or obj.get("schemaVersion") != 1:
        raise OSError(f"Format de manifeste Protocoles inconnu : {path.name}")
    return obj


def _timestamp(value):
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=timezone.utc)
    return instant.astimezone(timezone.utc)


def _iso(instant):
    return instant.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _modified(path):
    return datetime.fromtimestamp(path.stat().st_mtime, timezone.utc)


def _analyses(folder, project_id, official_id):
    index = folder / "analyses" / "index.json"
    if not index.exists() and not index.is_symlink():
        return []
    manifest = _document(index, folder)
    owner = manifest.get("protocol")
    if not isinstance(owner, dict) or owner.get("projectId") != project_id:
        raise OSError(f"Le catalogue des analyses ne correspond pas au projet {folder.name}.")
    records = manifest.get("analyses")
    if not isinstance(records, list):
        raise OSError(f"Catalogue des analyses invalide pour {folder.name}.")
    result = []
    seen = set()
    for record in records:
        if not isinstance(record, dict):
            raise OSError(f"Entrée d’analyse illisible pour {folder.name}.")
        identifier = record.get("id")
        directory = str(record.get("directory", "")).split("/")
        if (not isinstance(identifier, str) or not ANALYSIS_ID.fullmatch(identifier)
                or identifier in seen or len(directory) != 2 or directory[0] != "analyses"
                or not SLUG.fullmatch(directory[1])
                or directory[1].split("-", 1)[0] != identifier):
            raise OSError(f"Identifiant ou dossier d’analyse invalide pour {folder.name}.")
        seen.add(identifier)
        location = folder.joinpath(*directory)
        descriptor = location / "analyse.json"
        if record.get("descriptor") != descriptor.relative_to(folder).as_posix():
            raise OSError(f"Chemin de fiche incohérent pour {folder.name}/{identifier}.")
        analysis = _document(descriptor, folder)
        title = analysis.get("title")
        if (analysis.get("id") != identifier or analysis.get("protocolProjectId") != project_id
                or (official_id and analysis.get("protocolId") != official_id)
                or not isinstance(title, str) or not title.strip()):
            raise OSError(f"Fiche d’analyse incohérente pour {folder.name}/{identifier}.")
        updated = _timestamp(analysis.get("updatedAt")) or _modified(descriptor)
        execution_id = analysis.get("currentExecution")
        if execution_id:
            if not isinstance(execution_id, str) or not EXECUTION_ID.fullmatch(execution_id):
                raise OSError(f"Identifiant d’exécution invalide pour {identifier}.")
            execution_file = location / "executions" / execution_id / "execution.json"
            if record.get("currentExecution") != execution_file.relative_to(folder).as_posix():
                raise OSError(f"Chemin d’exécution incohérent pour {identifier}.")
            execution = _document(execution_file, folder)
            if execution.get("id") != execution_id or execution.get("analysisId") != identifier:
                raise OSError(f"Exécution incohérente pour {identifier}.")
            for field in ("updatedAt", "createdAt", "reportDate"):
                instant = _timestamp(execution.get(field))
                if instant:
                    updated = max(updated, instant)
        elif record.get("currentExecution"):
            raise OSError(f"Exécution absente de la fiche {identifier}.")
        result.append({"id": identifier, "title": title.strip(), "updatedAt": _iso(updated),
                       "reportFacts": _analysis_report_facts(analysis)})
    return sorted(result, key=lambda item: (item["updatedAt"], item["id"]), reverse=True)


def read_catalog(root: Path) -> list:
    """Lit les seuls manifestes actifs. Une source indisponible ou ambiguë lève OSError."""
    base = Path(root).resolve() / "protocoles"
    if base.is_symlink() or not base.is_dir():
        raise OSError("Le dossier local des protocoles est inaccessible.")
    projects = []
    seen = set()
    for folder in sorted(base.iterdir()):
        if (not SLUG.fullmatch(folder.name) or folder.name.lower() in {"archive", "archives"}
                or folder.is_symlink() or not folder.is_dir()):
            continue
        files = [p for p in folder.iterdir()
                 if not p.name.startswith(".") and p.name.endswith(".protocole.json")]
        if not files:
            continue
        if len(files) != 1:
            raise OSError(f"Plusieurs fichiers de protocole actifs dans {folder.name}.")
        project = _document(files[0], base)
        identifier = project.get("id")
        answers = project.get("answers")
        if (not isinstance(identifier, str) or not identifier.strip() or identifier in seen
                or not isinstance(answers, dict)):
            raise OSError(f"Projet Protocoles incomplet ou identifiant dupliqué : {folder.name}.")
        seen.add(identifier)
        official_id = str(answers.get("protocolId") or "").strip()
        analyses = _analyses(folder, identifier, official_id)
        updated = _timestamp(project.get("updatedAt")) or _modified(files[0])
        last_update = max(_iso(updated), analyses[0]["updatedAt"]) if analyses else _iso(updated)
        title = answers.get("title") or answers.get("acronym") or folder.name
        projects.append({"id": identifier, "protocolId": official_id, "title": str(title),
                         "slug": folder.name, "updatedAt": last_update, "analyses": analyses,
                         "protocolFields": _protocol_fields(project),
                         "reportFields": _protocol_fields(project, for_report=True)})
    return sorted(projects, key=lambda item: (item["updatedAt"], item["id"]), reverse=True)

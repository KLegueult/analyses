"""Rapports locaux, versions et association avec le catalogue de Protocoles."""

import base64
import binascii
import json
import re
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path

from . import report_plan
from . import report_template
from .report_verification import verify_report
from . import short_ids


class ConflictError(Exception):
    """L'opération entrerait en conflit avec une identité ou une version."""


SECTIONS = tuple(report_plan.BASE_SECTIONS)
WRITING_FIELD_KEY = re.compile(r"[A-Za-z][A-Za-z0-9_-]{0,63}")
COMMENT_SECTIONS = {*SECTIONS, "title", "common"}
COMMENT_BLOCK_KEY = re.compile(r"commentBlock[1-9][0-9]*")
MAX_CHAPTER_COMMENTS = 40  # Preserve the capacity of legacy writing fields.
MAX_WRITING_FIELDS = 40
VARIABLE_PACK_ID = re.compile(r"[0-9a-f]{64}")
MAX_VARIABLE_REFERENCES = 24
VARIABLE_REFERENCE_TARGETS = {
    *(f"variables.{name}" for name in ("outcomes", "exposures", "confounders", "diagnosticCriteria")),
    *(f"design.{name}" for name in ("criterion", "feasibilityCriterion", "group", "comparator")),
    *(f"mesures.measurementLink{index}" for index in range(1, 25)),
    *(f"variablesQuantitatives.quantitativeUse{index}" for index in range(1, 25)),
    *(f"methodes.statisticalUse{index}.{field}" for index in range(1, 17) for field in ("inputs", "adjustment")),
    *(f"methodes.plannedUse{index}.criterion" for index in range(1, 9)),
    "methodes.plannedCovariates",
}
VARIABLE_REFERENCE_METADATA_LIMITS = {"label": 16000, "type": 512, "packName": 16000, "projectId": 512, "generatedAt": 64}
STUDY_ROW_ID = re.compile(r"[A-Za-z0-9_-]{1,72}")
STUDY_VARIABLE_TARGET = re.compile(r"study\.variables\.[A-Za-z0-9_-]{1,72}")
MAX_STUDY_SIZE = 2 * 1024 * 1024
MAX_FIGURE = 4 * 1024 * 1024
MAX_DOCUMENT = 16 * 1024 * 1024
_BROWSER_WHITESPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_STROBE_FIELD_MOVES = (
    ("objectif", "design", ("criterion", "timepoint", "feasibilityCriterion", "group", "comparator",
                           "model", "referenceModel", "sensitivitySubject", "legacyComparisonType")),
    ("population", "cadre", ("periodAnchor", "plannedPeriod", "observedPeriod", "extraction", "period")),
    ("population", "mesures", ("plannedDataSource", "dataSource")),
)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def date_key(value):
    try:
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if instant.tzinfo is None:
            instant = instant.replace(tzinfo=timezone.utc)
        return instant.timestamp()
    except (TypeError, ValueError, AttributeError):
        return float("-inf")


def recent_first(records):
    records.sort(key=lambda row: (row["title"].casefold(), row["id"]))
    records.sort(key=lambda row: date_key(row["updatedAt"]), reverse=True)
    return records


def text_field(value, name, limit, required=False):
    if not isinstance(value, str) or len(value) > limit or "\x00" in value:
        raise ValueError(f"Champ invalide ou trop long : {name}.")
    if required and not value.strip():
        raise ValueError(f"Renseignez le champ « {name} ».")
    return value


def title_field(value):
    return text_field(value, "Titre", 500, required=True).strip()


def checked_array(value, name, limit):
    if not isinstance(value, list) or len(value) > limit:
        raise ValueError(f"Liste invalide ou trop longue : {name}.")
    return value


def piece_source(piece):
    fields = {}
    for key, label in (("source", "Source"), ("sourceLocator", "Repère dans la source")):
        if key in piece:
            value = text_field(piece[key], label, 512).strip()
            if value:
                fields[key] = value
    if "analysisOutput" in piece:
        output = piece["analysisOutput"]
        if not isinstance(output, dict):
            raise ValueError("Provenance de sortie invalide.")
        identifiers = {
            "id": r"a[0-9]{3,}/e[0-9]{3,}/[tf][0-9]{3,}",
            "executionId": r"e[0-9]{3,}",
            "producerAnalysisId": r"a[0-9]{3,}",
            "producerExecutionId": r"e[0-9]{3,}",
        }
        provenance = {key: text_field(output.get(key), "Identifiant de la sortie", 128, required=True)
                      for key in identifiers}
        if any(not re.fullmatch(pattern, provenance[key]) for key, pattern in identifiers.items()):
            raise ValueError("Identifiant de sortie invalide.")
        for key in ("exportPack", "producerExportPack", "date", "producerDate"):
            provenance[key] = text_field(output.get(key, ""), "Provenance de la sortie", 512).strip()
        fields["analysisOutput"] = provenance
    return fields


def table_import(table):
    if "importedFrom" not in table:
        return {}
    source = table["importedFrom"]
    if not isinstance(source, dict):
        raise ValueError("Référence d’import du tableau invalide.")
    name = text_field(source.get("name"), "Nom du fichier importé", 500, required=True)
    instant = text_field(source.get("importedAt"), "Version du tableau", 32, required=True)
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z", instant) or date_key(instant) == float("-inf"):
        raise ValueError("Date d’import du tableau invalide.")
    return {"importedFrom": {"name": name, "importedAt": instant}}


def checked_citations(table, rows):
    citations = []
    keys = ("start", "row", "column")
    for link in checked_array(table.get("citations", []), "Valeurs liées", 100):
        if not isinstance(link, dict) or any(type(link.get(key)) is not int or link[key] < 0 for key in keys):
            raise ValueError("Adresse de la valeur liée invalide.")
        row, column = link["row"], link["column"]
        if row >= len(rows) or column >= len(rows[row]):
            raise ValueError("La cellule citée n’existe pas dans le tableau.")
        citations.append({key: link[key] for key in keys})
    return {"citations": citations} if citations else {}


def checked_tables(tables):
    result = []
    for table in checked_array(tables, "Tableaux", 24):
        if not isinstance(table, dict):
            raise ValueError("Tableau invalide.")
        title = text_field(table.get("title"), "Titre du tableau", 500)
        headers = checked_array(table.get("headers"), "Colonnes", 200)
        if not headers:
            raise ValueError("Le tableau doit comporter au moins une colonne.")
        headers = [text_field(cell, "En-tête", 20000) for cell in headers]
        rows = []
        for row in checked_array(table.get("rows"), "Lignes du tableau", 5000):
            if not isinstance(row, list) or len(row) != len(headers):
                raise ValueError("Une ligne du tableau comporte un nombre de cellules incorrect.")
            rows.append([text_field(cell, "Cellule", 20000) for cell in row])
        result.append({"title": title, "headers": headers, "rows": rows, **piece_source(table),
                       **table_import(table), **checked_citations(table, rows)})
    return result


def checked_figures(figures):
    result = []
    for figure in checked_array(figures, "Figures", 24):
        if not isinstance(figure, dict):
            raise ValueError("Figure invalide.")
        title = text_field(figure.get("title"), "Titre de la figure", 500)
        data = figure.get("data")
        if not isinstance(data, str) or len(data) > ((MAX_FIGURE + 2) // 3) * 4 + 24:
            raise ValueError("La figure dépasse 4 Mio ou son contenu est invalide.")
        prefix, _, encoded = data.partition(",")
        if prefix not in ("data:image/png;base64", "data:image/jpeg;base64"):
            raise ValueError("Sélectionnez une image PNG ou JPEG.")
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error) as error:
            raise ValueError("Les données de la figure sont invalides.") from error
        signature = b"\x89PNG\r\n\x1a\n" if "png" in prefix else b"\xff\xd8\xff"
        if not raw.startswith(signature) or len(raw) > MAX_FIGURE:
            raise ValueError("Le contenu de la figure ne correspond pas au format ou à la taille prévus.")
        result.append({"title": title, "data": data, **piece_source(figure)})
    return result


def checked_writing_fields(values):
    if not isinstance(values, dict) or set(values) - set(SECTIONS):
        raise ValueError("Les rubriques du formulaire de rédaction sont invalides.")
    result = {}
    for section, fields in values.items():
        if not isinstance(fields, dict) or len(fields) > MAX_WRITING_FIELDS:
            raise ValueError("Les champs du formulaire de rédaction sont invalides ou trop nombreux.")
        if any(not isinstance(key, str) or not WRITING_FIELD_KEY.fullmatch(key)
               or key in {"constructor", "prototype"} for key in fields):
            raise ValueError("Un identifiant de champ du formulaire de rédaction est invalide.")
        if fields:
            result[section] = {key: text_field(value, key, 16000) for key, value in fields.items()}
    return result


def variable_identity(reference):
    return reference["packId"], reference["form"], reference["name"]


def checked_variable_references(values):
    if not isinstance(values, dict) or any(
        not isinstance(target, str) or (target not in VARIABLE_REFERENCE_TARGETS and not STUDY_VARIABLE_TARGET.fullmatch(target))
        for target in values
    ):
        raise ValueError("Les destinations des références de variables sont invalides.")
    result = {}
    for target, entries in values.items():
        limit = 1 if target.startswith(("variablesQuantitatives.", "methodes.plannedUse", "study.variables.")) else MAX_VARIABLE_REFERENCES
        references = []
        identities = set()
        for item in checked_array(entries, "Références de variables", limit):
            if not isinstance(item, dict) or set(item) - {"packId", "form", "name", *VARIABLE_REFERENCE_METADATA_LIMITS}:
                raise ValueError("Une référence de variable est invalide.")
            pack_id = text_field(item.get("packId"), "Identifiant du dictionnaire", 64, required=True)
            if not VARIABLE_PACK_ID.fullmatch(pack_id):
                raise ValueError("L’identifiant du dictionnaire de la variable est invalide.")
            form = text_field(item.get("form"), "Formulaire de la variable", 512)
            name = text_field(item.get("name"), "Nom de la variable", 512, required=True)
            identity = (pack_id, form, name)
            if identity in identities:
                raise ValueError("Une variable est référencée deux fois dans le même champ.")
            identities.add(identity)
            references.append({"packId": pack_id, "form": form, "name": name, **{
                key: text_field(item.get(key, ""), "Métadonnée de la variable", maximum)
                for key, maximum in VARIABLE_REFERENCE_METADATA_LIMITS.items()
            }})
        if references:
            result[target] = references
    return result


def canonical_variable_references(db, values, previous):
    # Une référence déjà enregistrée reste lisible si son dictionnaire devient indisponible.
    archived = {(target, variable_identity(item)): item for target, entries in previous.items() for item in entries}
    wanted = {variable_identity(item) for target, entries in values.items() for item in entries
              if (target, variable_identity(item)) not in archived}
    resolved = {}
    if wanted and db.execute("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='variable_packs'").fetchone():
        pack_ids = json.dumps(sorted({pack_id for pack_id, _, _ in wanted}))
        for row in db.execute("SELECT id,document FROM variable_packs WHERE id IN (SELECT value FROM json_each(?))", (pack_ids,)):
            pack_id = row["id"]
            pack = json.loads(row["document"])
            for variable in pack["variables"]:
                identity = (pack_id, variable["form"], variable["name"])
                if identity in wanted:
                    resolved[identity] = {"packId": pack_id, "form": variable["form"], "name": variable["name"],
                        "label": variable["label"], "type": variable["type"], "packName": pack["name"],
                        "projectId": pack["projectId"], "generatedAt": pack["generatedAt"]}
    if wanted - resolved.keys():
        raise ValueError("Une variable sélectionnée est introuvable dans le dictionnaire indiqué.")
    return checked_variable_references({
        target: [archived.get((target, identity)) or resolved[identity] for identity in map(variable_identity, entries)]
        for target, entries in values.items()
    })


def checked_chapter_comments(values):
    if not isinstance(values, dict) or set(values) - COMMENT_SECTIONS:
        raise ValueError("Les chapitres des commentaires sont invalides.")
    result = {}
    for section, comments in values.items():
        if not isinstance(comments, dict) or len(comments) > MAX_CHAPTER_COMMENTS:
            raise ValueError("Les commentaires du chapitre sont invalides ou trop nombreux.")
        if any(not isinstance(key, str) or not COMMENT_BLOCK_KEY.fullmatch(key) for key in comments):
            raise ValueError("Un identifiant de commentaire est invalide.")
        if comments:
            result[section] = {key: text_field(value, key, 16000) for key, value in comments.items()}
    return result


def strobe_writing_fields(writing_fields):
    result = dict(writing_fields)
    for source, destination, keys in _STROBE_FIELD_MOVES:
        original = result.get(source, {})
        moved = {key: original[key] for key in keys if key in original}
        if not moved:
            continue
        target = {**moved, **result.get(destination, {})}
        if any(target[key].strip() for key in moved if key != "legacyComparisonType"):
            target.setdefault("template", "1")
        if len(target) > MAX_WRITING_FIELDS:
            raise ValueError("Les champs du formulaire de rédaction sont invalides ou trop nombreux.")
        result[destination] = target
        remaining = {key: value for key, value in original.items() if key not in moved}
        if remaining:
            result[source] = remaining
        else:
            result.pop(source)
    return result


def chapter_comment_fields(document, writing_fields):
    context = writing_fields.get("contexte", {})
    legacy = {key: value for key, value in context.items() if COMMENT_BLOCK_KEY.fullmatch(key)}
    if legacy:
        writing_fields = dict(writing_fields)
        remaining = {key: value for key, value in context.items() if key not in legacy}
        if remaining:
            writing_fields["contexte"] = remaining
        else:
            writing_fields.pop("contexte")
    comments = document.get("chapterComments", {"contexte": legacy} if legacy else {})
    return {"writingFields": writing_fields, "chapterComments": checked_chapter_comments(comments)}


def check_citation_text(content):
    tables = content["tables"]
    if not any(table.get("citations") for table in tables):
        return
    fields = content["writingFields"].get("resultats", {})
    try:
        layout = json.loads(fields.get("blockPlan", "null"))
    except (ValueError, RecursionError):
        layout = None
    if (not isinstance(layout, list) or len(layout) > 24 or content["sections"]["resultats"].strip()
            or not all(isinstance(parts, list) and len(parts) == 2
                       and all(type(size) is int and 0 <= size <= 24 for size in parts) for parts in layout)
            or not all(f"blockText{index}" in fields for index in range(1, len(layout) + 1))
            or sum(parts[0] for parts in layout) != len(tables)
            or sum(parts[1] for parts in layout) != len(content["figures"])):
        raise ValueError("Les tableaux liés doivent appartenir à des blocs de résultats valides.")
    first = 0
    for index, (count, _) in enumerate(layout, 1):
        record = fields.get(f"blockText{index}", "")
        prose = record.partition("\n")[2].encode("utf-16-le", "surrogatepass")
        ranges = []
        for table in tables[first:first + count]:
            for link in table.get("citations", []):
                cell = table["rows"][link["row"]][link["column"]].strip(_BROWSER_WHITESPACE)
                value = cell.encode("utf-16-le", "surrogatepass")
                start = link["start"] * 2
                end = start + len(value)
                if not cell or "\n" in cell or "\r" in cell or prose[start:end] != value:
                    raise ValueError("Une valeur liée ne correspond plus au texte du résultat.")
                ranges.append((start, end))
        ranges.sort()
        if any(left[1] > right[0] for left, right in zip(ranges, ranges[1:])):
            raise ValueError("Les valeurs liées dans le texte se chevauchent.")
        first += count


def checked_study_structure(value):
    if not isinstance(value, dict) or len(value) > 80:
        raise ValueError("La structure de l’étude est invalide.")
    result = {}
    size = 0
    for card, rows in value.items():
        if not isinstance(card, str) or not WRITING_FIELD_KEY.fullmatch(card):
            raise ValueError("Le nom d’une fenêtre de l’étude est invalide.")
        identifiers = set()
        checked = []
        for row in checked_array(rows, "Fiches de l’étude", 120):
            if not isinstance(row, dict) or not 1 <= len(row) <= 81:
                raise ValueError("Une fiche de l’étude est invalide.")
            row_id = row.get("_id")
            if not isinstance(row_id, str) or not STUDY_ROW_ID.fullmatch(row_id) or row_id in identifiers:
                raise ValueError("Les identifiants des fiches doivent être distincts dans une fenêtre.")
            identifiers.add(row_id)
            entry = {"_id": row_id}
            for key, field in row.items():
                if key == "_id":
                    continue
                if not isinstance(key, str) or not WRITING_FIELD_KEY.fullmatch(key):
                    raise ValueError("Une décision de la fiche d’étude est invalide.")
                if isinstance(field, list):
                    field = [text_field(item, key, 512, required=True) for item in checked_array(field, key, 120)]
                    if len(set(field)) != len(field):
                        raise ValueError("Un choix figure deux fois dans la même décision.")
                else:
                    field = text_field(field, key, 16000)
                if field:
                    entry[key] = field
            size += len(json.dumps(entry, ensure_ascii=True))
            if size > MAX_STUDY_SIZE:
                raise ValueError("La structure de l’étude atteint sa taille maximale.")
            if len(entry) > 1:
                checked.append(entry)
        if checked:
            result[card] = checked
    return result


def checked_content(payload):
    if not isinstance(payload, dict):
        raise ValueError("Document invalide.")
    sections = payload.get("sections")
    if not isinstance(sections, dict) or set(sections) - set(SECTIONS):
        raise ValueError("Les rubriques du rapport sont invalides.")
    content = {
        "title": title_field(payload.get("title")),
        "sections": {key: text_field(sections.get(key, ""), key, 100000) for key in SECTIONS},
        "tables": checked_tables(payload.get("tables")),
        "figures": checked_figures(payload.get("figures")),
        "variableReferences": checked_variable_references(payload.get("variableReferences", {})),
        "studyStructure": checked_study_structure(payload.get("studyStructure", {})),
        **chapter_comment_fields(payload, strobe_writing_fields(checked_writing_fields(payload.get("writingFields", {})))),
    }
    check_citation_text(content)
    return content


def blank_report(title):
    return {"title": title, "sections": dict.fromkeys(SECTIONS, ""), "tables": [], "figures": [], "writingFields": {}}


def resolve_protocol(key, catalog):
    if not isinstance(key, str) or not key.strip():
        raise ValueError("Choisissez un identifiant de protocole.")
    key = key.strip()
    exact = [entry for entry in catalog if entry["id"] == key]
    matches = exact or [entry for entry in catalog if entry.get("protocolId", "").casefold() == key.casefold()]
    if not matches:
        raise ValueError("Cet identifiant est absent du catalogue de Protocoles.")
    if len(matches) != 1:
        raise ConflictError("Plusieurs protocoles portent cette référence. Utilisez leur identifiant technique.")
    return matches[0]


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection(write=True) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY, title TEXT NOT NULL,
                    protocol_key TEXT UNIQUE, protocol_id TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS analyses (
                    project_id TEXT NOT NULL REFERENCES projects(id),
                    id TEXT NOT NULL, title TEXT NOT NULL, updated_at TEXT NOT NULL,
                    source INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0, source_id TEXT,
                    PRIMARY KEY (project_id, id)
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS versions (
                    project_id TEXT NOT NULL, analysis_id TEXT NOT NULL,
                    revision INTEGER NOT NULL, saved_at TEXT NOT NULL, document TEXT NOT NULL, review TEXT,
                    PRIMARY KEY (project_id, analysis_id, revision),
                    FOREIGN KEY (project_id, analysis_id) REFERENCES analyses(project_id, id)
                        ON UPDATE CASCADE
                )
            """)
            if "review" not in {row["name"] for row in db.execute("PRAGMA table_info(versions)")}:
                db.execute("ALTER TABLE versions ADD COLUMN review TEXT")
            if "source_id" not in {r["name"] for r in db.execute("PRAGMA table_info(analyses)")}:
                db.execute("ALTER TABLE analyses ADD COLUMN source_id TEXT")
                # Les versions suivent la nouvelle clé grâce à ON UPDATE CASCADE.
                db.execute("UPDATE analyses SET source_id=id, id='source-' || id WHERE source=1")
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS analyses_source ON analyses(project_id,source_id)")
            short_ids.initialize(db)
            report_template.initialize(db)

    @contextmanager
    def connection(self, write=False):
        db = sqlite3.connect(str(self.path), timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def register_variable_pack(self, pack):
        document = json.dumps(pack, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":"))
        pack_id = sha256(document.encode("utf-8")).hexdigest()
        with self.connection(write=True) as db:
            db.execute("CREATE TABLE IF NOT EXISTS variable_packs (id TEXT PRIMARY KEY, document TEXT NOT NULL)")
            db.execute("INSERT INTO variable_packs VALUES(?,?) ON CONFLICT(id) DO NOTHING", (pack_id, document))
        return dict(pack, id=pack_id)

    def variable_pack(self, pack_id):
        if not VARIABLE_PACK_ID.fullmatch(pack_id):
            raise ValueError("L’identifiant de l’export pack est invalide.")
        with self.connection() as db:
            registry = db.execute("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='variable_packs'").fetchone()
            row = db.execute("SELECT document FROM variable_packs WHERE id=?", (pack_id,)).fetchone() if registry else None
        if row is None:
            raise KeyError("Le dictionnaire de cet export pack est introuvable.")
        return dict(json.loads(row["document"]), id=pack_id)

    def _projects(self, db, catalog):
        by_key = {entry["id"]: entry for entry in catalog}
        projects = {}
        for row in db.execute("SELECT * FROM projects"):
            remote = by_key.pop(row["protocol_key"], None)
            projects[row["id"]] = self._project_view(row, remote)
        for entry in by_key.values():
            if entry["id"] in projects:
                raise ConflictError("Un projet local et un protocole portent le même identifiant technique.")
            projects[entry["id"]] = self._project_view(None, entry)
        for row in db.execute("SELECT * FROM analyses"):
            project = projects[row["project_id"]]
            source_id = row["source_id"] or ""
            previous = project["analyses"].pop("source-" + source_id, None) if source_id else None
            current_date = row["updated_at"]
            if previous:
                current_date = max(current_date, previous["updatedAt"], key=date_key)
            item = {
                "id": row["id"], "title": row["title"], "updatedAt": current_date,
                "revision": row["revision"], "source": bool(row["source"]),
                "sourceId": source_id, "sourceLinkable": bool(previous and row["source"]),
            }
            project["analyses"][row["id"]] = item
        for project in projects.values():
            project["analyses"] = recent_first(list(project["analyses"].values()))
            if project["analyses"]:
                project["updatedAt"] = max(project["updatedAt"], project["analyses"][0]["updatedAt"], key=date_key)
        short_ids.annotate(db, projects)
        return projects

    @staticmethod
    def _project_view(row, remote):
        analyses = {}
        if remote:
            for analysis in remote["analyses"]:
                source_key = "source-" + analysis["id"]
                analyses[source_key] = {
                    "id": source_key, "sourceId": analysis["id"], "title": analysis["title"],
                    "sourceLinkable": True,
                    "updatedAt": analysis["updatedAt"], "revision": 0, "source": True,
                }
        return {
            "id": row["id"] if row else remote["id"],
            "title": row["title"] if row else remote["title"],
            "protocolKey": (row["protocol_key"] or "") if row else remote["id"],
            "protocolId": remote.get("protocolId", "") if remote else row["protocol_id"],
            "acronym": remote.get("protocolFields", {}).get("acronym", "") if remote else "",
            "updatedAt": max(row["updated_at"] if row else "", remote["updatedAt"] if remote else "", key=date_key),
            "analyses": analyses,
        }

    def snapshot(self, catalog):
        with self.connection(write=True) as db:
            return {"projects": recent_first(list(self._projects(db, catalog).values()))}

    def _project(self, db, project_id, catalog):
        projects = self._projects(db, catalog)
        if project_id in projects:
            return projects[project_id]
        for project in projects.values():
            if (project["protocolKey"] == project_id or project["shortId"] == project_id
                    or project_id in project["shortAliases"]):
                return project
        raise KeyError("Projet introuvable.")

    @staticmethod
    def _materialize(db, project):
        db.execute(
            "INSERT INTO projects(id,title,protocol_key,protocol_id,updated_at) VALUES(?,?,?,?,?) "
            "ON CONFLICT(id) DO NOTHING",
            (project["id"], project["title"], project["protocolKey"] or None, project["protocolId"], project["updatedAt"]),
        )

    def project_create(self, title, protocolKey, catalog):
        title = title_field(title)
        with self.connection(write=True) as db:
            if protocolKey:
                remote = resolve_protocol(protocolKey, catalog)
                existing = db.execute("SELECT id FROM projects WHERE protocol_key=?", (remote["id"],)).fetchone()
                if existing:
                    raise ConflictError("Ce protocole est déjà associé à un projet.")
                project_id = remote["id"]
                protocol_id = remote.get("protocolId", "")
            else:
                project_id, protocol_id = str(uuid.uuid4()), ""
            db.execute("INSERT INTO projects VALUES(?,?,?,?,?)",
                       (project_id, title, project_id if protocolKey else None, protocol_id, now()))
            project = self._project(db, project_id, catalog)
            return {"id": project_id, "shortId": project["shortId"]}

    def project_link(self, projectId, protocolKey, catalog):
        remote = resolve_protocol(protocolKey, catalog)
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            if project["protocolKey"] == remote["id"]:
                return {"id": project["id"], "shortId": project["shortId"]}
            if project["protocolKey"]:
                raise ConflictError("Le projet est déjà rattaché à un autre protocole.")
            other = db.execute("SELECT id FROM projects WHERE protocol_key=?", (remote["id"],)).fetchone()
            if other and other["id"] != remote["id"]:
                raise ConflictError("Ce protocole est déjà associé à un autre projet autonome.")
            if other:
                # Les anciens brouillons autonomes de chacun des projets pouvaient
                # porter le même numéro. Leur ancienne URL reste résolue par _analysis.
                for row in db.execute("SELECT id FROM analyses WHERE project_id=? AND source=0", (other["id"],)).fetchall():
                    if re.fullmatch(r"a[0-9]+", row["id"]):
                        db.execute("UPDATE analyses SET id=? WHERE project_id=? AND id=?",
                                   ("reprise-" + row["id"], other["id"], row["id"]))
                        short_ids.rename_analysis(db, other["id"], row["id"], "reprise-" + row["id"])
                db.execute("UPDATE analyses SET project_id=? WHERE project_id=?", (project["id"], other["id"]))
                report_template.merge_projects(db, other["id"], project["id"])
                db.execute("DELETE FROM projects WHERE id=?", (other["id"],))
            short_ids.absorb(db, remote["id"], "", project["id"], "")
            short_ids.move_project_analyses(db, remote["id"], project["id"])
            db.execute("UPDATE projects SET protocol_key=?,protocol_id=?,updated_at=? WHERE id=?",
                       (remote["id"], remote.get("protocolId", ""), now(), project["id"]))
            return {"id": project["id"], "shortId": project["shortId"]}

    def analysis_create(self, projectId, title, catalog):
        title = title_field(title)
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            self._materialize(db, project)
            # Une séquence locale à l'atelier garde les clés distinctes quand deux projets se rejoignent.
            number = db.execute("SELECT COALESCE(MAX(CAST(substr(id,5) AS INTEGER)),0)+1 "
                                "FROM analyses WHERE id GLOB 'loc-[0-9]*'").fetchone()[0]
            analysis_id = f"loc-{number:03d}"
            db.execute("INSERT INTO analyses(project_id,id,title,updated_at,source) VALUES(?,?,?,?,0)",
                       (project["id"], analysis_id, title, now()))
            return {"id": analysis_id, "shortId": short_ids.issue(db, project["id"], analysis_id)}

    @staticmethod
    def _analysis(project, analysis_id, project_id):
        items = {item["id"]: item for item in project["analyses"]}
        if project_id == project["protocolKey"] != project["id"] and re.fullmatch(r"a[0-9]+", analysis_id):
            # Ancienne URL d'un projet Protocoles absorbé par un projet autonome.
            if "reprise-" + analysis_id in items:
                return items["reprise-" + analysis_id]
            analysis_id = "source-" + analysis_id
        if analysis_id in items:
            return items[analysis_id]
        source_id = analysis_id.removeprefix("source-")
        for analysis in project["analyses"]:
            if analysis["shortId"] == analysis_id or analysis_id in analysis["shortAliases"]:
                return analysis
            if analysis["sourceId"] and analysis["sourceId"] == source_id:
                return analysis
        raise KeyError("Analyse introuvable.")

    def analysis_link(self, projectId, analysisId, sourceId, catalog):
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            local = self._analysis(project, analysisId, projectId)
            if local["source"]:
                raise ConflictError("Choisissez un brouillon indépendant à rattacher.")
            if local["sourceId"] == sourceId:
                return {"id": local["id"], "sourceId": sourceId, "shortId": local["shortId"]}
            if local["sourceId"]:
                raise ConflictError("Cette analyse est déjà rattachée à une autre analyse de Protocoles.")
            source = next((a for a in project["analyses"] if a["sourceId"] == sourceId), None)
            if not source or not project["protocolKey"]:
                raise ValueError("Cette référence d’analyse est absente du protocole associé au projet.")
            if not source["sourceLinkable"]:
                raise ConflictError("Cette analyse de Protocoles est indisponible ou déjà rattachée.")
            if local["revision"] and source["revision"]:
                raise ConflictError("Les deux analyses ont un rapport enregistré. Chacune conserve son historique.")

            owner = project["id"]
            if source["revision"]:
                db.execute("UPDATE versions SET analysis_id=? WHERE project_id=? AND analysis_id=?",
                           (local["id"], owner, source["id"]))
            db.execute("DELETE FROM analyses WHERE project_id=? AND id=?", (owner, source["id"]))
            short_ids.absorb(db, owner, source["id"], owner, local["id"])
            retained = source if source["revision"] else local
            db.execute("UPDATE analyses SET source_id=?,title=?,revision=?,updated_at=? WHERE project_id=? AND id=?",
                       (sourceId, retained["title"], retained["revision"], now(), owner, local["id"]))
            return {"id": local["id"], "sourceId": sourceId, "shortId": local["shortId"]}

    @staticmethod
    def _content(db, project, analysis, catalog, revision):
        if revision:
            row = db.execute("SELECT document,saved_at,review FROM versions WHERE project_id=? AND analysis_id=? AND revision=?",
                             (project["id"], analysis["id"], revision)).fetchone()
            if not row:
                raise KeyError("Version du rapport introuvable.")
            return dict(json.loads(row["document"]), savedAt=row["saved_at"],
                        review=json.loads(row["review"]) if row["review"] else None)
        if analysis["sourceId"]:
            _, record = Store._source(project, analysis, catalog)
            if isinstance(record.get("report"), dict):
                return checked_content(record["report"])
        return blank_report(analysis["title"])

    @staticmethod
    def _source(project, analysis, catalog):
        protocol = next((entry for entry in catalog if entry["id"] == project["protocolKey"]), {})
        record = next((entry for entry in protocol.get("analyses", []) if entry["id"] == analysis["sourceId"]), {})
        return protocol, record

    @classmethod
    def _reference_plan(cls, project, analysis, catalog, previous):
        source, record = cls._source(project, analysis, catalog)
        if not source and project["protocolKey"] and previous:
            return previous
        return report_plan.build(source, record)

    def project_template(self, projectId, catalog, payload=None):
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            if payload is None:
                return report_template.get(db, project, catalog)
            self._materialize(db, project)
            saved = report_template.save(db, project, catalog, payload)
            if saved["revision"] != payload["revision"]:
                db.execute("UPDATE projects SET updated_at=? WHERE id=?", (now(), project["id"]))
            return saved

    def report_get(self, projectId, analysisId, catalog, revision=None, versions=False):
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            analysis = self._analysis(project, analysisId, projectId)
            if versions:
                rows = db.execute("""
                    SELECT revision, json_extract(document, '$.title') AS title,
                           json_extract(document, '$.appliedReportPlan.protocol.version') AS applied_version,
                           json_extract(document, '$.reportPlan.protocol.version') AS protocol_version, review
                    FROM versions WHERE project_id=? AND analysis_id=? ORDER BY revision DESC
                """, (project["id"], analysis["id"]))
                return {"revision": analysis["revision"], "sourceId": analysis["sourceId"], "revisions": [
                    {"revision": row["revision"], "title": row["title"],
                     "protocolVersion": row["applied_version"] if row["applied_version"] is not None else row["protocol_version"],
                     "reviewStatus": "reviewed" if row["review"] else "pending"} for row in rows
                ]}
            historical = revision is not None
            if not historical:
                revision = analysis["revision"]
            elif type(revision) is not int or revision < 1:
                raise ValueError("Numéro de version invalide.")
            elif revision > analysis["revision"]:
                raise KeyError("Version du rapport introuvable.")
            content = self._content(db, project, analysis, catalog, revision)
            saved = content.get("reportContext", report_template.EMPTY_CONTEXT)
            template = report_template.get(db, project, catalog)
            context = saved if historical else report_template.context(template, saved)
            saved_plan = content.get("reportPlan")
            if not historical:
                saved_plan = report_plan.reframe(saved_plan)
            plan = saved_plan if historical else self._reference_plan(project, analysis, catalog, saved_plan)
            applied_plan = content.get("appliedReportPlan", saved_plan if revision else plan)
            writing_fields = content.get("writingFields", {})
            if not historical:
                applied_plan = report_plan.reframe(applied_plan)
                writing_fields = strobe_writing_fields(writing_fields)
            review = content.get("review")
            sections = {key: content["sections"].get(key, "") for key in SECTIONS}
            return dict(content, reportContext=context, contextToken=report_template.token(context),
                        contextChanged=bool(revision and saved != context),
                        variableReferences=content.get("variableReferences", {}),
                        studyStructure=content.get("studyStructure", {}),
                        **chapter_comment_fields(content, writing_fields),
                        sections=sections, reportPlan=plan, planToken=report_template.token(plan),
                        planChanged=bool(not historical and revision and plan != saved_plan),
                        appliedReportPlan=applied_plan, appliedReportContext=content.get("appliedReportContext", saved if revision else context),
                        appliedPlanChanged=bool(not historical and revision and applied_plan != plan),
                        review=review, reviewStatus="reviewed" if review else ("pending" if revision else "draft"),
                        protocolUnavailable=bool(project["protocolKey"] and not template["protocolAvailable"]),
                        savedAt=content.get("savedAt", ""), revision=revision,
                        latestRevision=analysis["revision"], sourceId=analysis["sourceId"],
                        projectShortId=project["shortId"], shortId=analysis["shortId"])

    def report_save(self, projectId, analysisId, payload, catalog):
        content = checked_content(payload)
        revision = payload.get("revision")
        if type(revision) is not int or revision < 0:
            raise ValueError("Numéro de révision invalide.")
        apply_plan = payload.get("applyReferencePlan", False)
        if type(apply_plan) is not bool:
            raise ValueError("Choix du plan appliqué invalide.")
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            analysis = self._analysis(project, analysisId, projectId)
            if revision != analysis["revision"]:
                raise ConflictError("Une version plus récente a été enregistrée. Rechargez le rapport avant de poursuivre.")
            previous = self._content(db, project, analysis, catalog, revision)
            previous_content = checked_content(previous)
            previous_references = previous_content["variableReferences"]
            content["variableReferences"] = (canonical_variable_references(db, content["variableReferences"], previous_references)
                                             if "variableReferences" in payload else previous_references)
            if "writingFields" not in payload:
                content["writingFields"] = previous_content["writingFields"]
            if "studyStructure" not in payload:
                content["studyStructure"] = previous_content["studyStructure"]
            if "chapterComments" not in payload:
                comments = previous_content["chapterComments"]
                legacy = content["chapterComments"].get("contexte")
                if legacy:
                    comments = {**comments, "contexte": {**comments.get("contexte", {}), **legacy}}
                content["chapterComments"] = checked_chapter_comments(comments)
            for key in SECTIONS:
                if key not in payload["sections"]:
                    content["sections"][key] = previous["sections"].get(key, "")
            saved = previous.get("reportContext", report_template.EMPTY_CONTEXT)
            template = report_template.get(db, project, catalog)
            context = report_template.context(template, saved)
            token = report_template.token(context)
            if "contextToken" in payload and payload["contextToken"] != token:
                raise ConflictError("Les rubriques communes du rapport ont changé. Rechargez le rapport pour les relire.")
            saved_plan = report_plan.reframe(previous.get("reportPlan"))
            plan = self._reference_plan(project, analysis, catalog, saved_plan)
            plan_token = report_template.token(plan)
            if (apply_plan or "planToken" in payload) and payload.get("planToken") != plan_token:
                raise ConflictError("Le plan de référence a changé. Rechargez le rapport pour consulter le nouveau plan.")
            old_applied = report_plan.reframe(previous.get("appliedReportPlan", saved_plan))
            applied_plan = plan if apply_plan or not revision else old_applied
            applied_context = context
            if revision and applied_plan != plan:
                old_context = previous.get("appliedReportContext", saved)
                applied_context = {**context, "protocol": old_context["protocol"]}
            unchanged = (previous_content == content and saved == context
                         and (not revision or (saved_plan == plan and applied_plan == old_applied)))
            content["reportContext"] = context
            content["reportPlan"] = plan
            content["appliedReportPlan"] = applied_plan
            content["appliedReportContext"] = applied_context
            response = dict(content, contextToken=token, contextChanged=False,
                            planToken=plan_token, planChanged=False,
                            appliedPlanChanged=bool(revision and applied_plan != plan),
                            protocolUnavailable=bool(project["protocolKey"] and not template["protocolAvailable"]),
                            sourceId=analysis["sourceId"], projectShortId=project["shortId"], shortId=analysis["shortId"])
            if unchanged:
                review = previous.get("review")
                return dict(response, savedAt=previous.get("savedAt", ""), revision=revision, latestRevision=revision,
                            review=review, reviewStatus="reviewed" if review else ("pending" if revision else "draft"))
            serialized = json.dumps(content, ensure_ascii=False, separators=(",", ":"))
            if len(serialized.encode("utf-8")) > MAX_DOCUMENT:
                raise ValueError("Le rapport dépasse 16 Mio. Réduisez la taille de ses pièces.")
            self._materialize(db, project)
            revision += 1
            saved = now()
            db.execute(
                "INSERT INTO analyses(project_id,id,title,updated_at,source,revision,source_id) VALUES(?,?,?,?,?,?,?) "
                "ON CONFLICT(project_id,id) DO UPDATE SET title=excluded.title,updated_at=excluded.updated_at,revision=excluded.revision",
                (project["id"], analysis["id"], content["title"], saved, int(analysis["source"]), revision, analysis["sourceId"] or None),
            )
            db.execute("INSERT INTO versions(project_id,analysis_id,revision,saved_at,document) VALUES(?,?,?,?,?)",
                       (project["id"], analysis["id"], revision, saved, serialized))
            return dict(response, savedAt=saved, revision=revision, latestRevision=revision, review=None, reviewStatus="pending")

    def report_review(self, projectId, analysisId, payload, catalog):
        revision = payload.get("revision")
        if type(revision) is not int or revision < 1 or payload.get("verified") is not True:
            raise ValueError("Sélectionnez une version enregistrée et confirmez la relecture des sources.")
        reviewer = text_field(payload.get("reviewer"), "Nom du relecteur", 160, required=True).strip()
        with self.connection(write=True) as db:
            project = self._project(db, projectId, catalog)
            analysis = self._analysis(project, analysisId, projectId)
            document = self._content(db, project, analysis, catalog, revision)
            if not document["review"]:
                if any(issue["level"] == "error" for issue in verify_report(document)):
                    raise ValueError("Corrigez les incohérences signalées avant de valider la relecture.")
                review = {"reviewer": reviewer, "reviewedAt": now()}
                db.execute("UPDATE versions SET review=? WHERE project_id=? AND analysis_id=? AND revision=?",
                           (json.dumps(review, ensure_ascii=False), project["id"], analysis["id"], revision))
        return self.report_get(projectId, analysisId, catalog, revision=revision)

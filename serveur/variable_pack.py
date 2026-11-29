"""Lit le dictionnaire d’un export pack REDCap, sur dossier transmis ou ZIP."""

import csv
import io
import json
import lzma
import stat
import zipfile
import zlib
from datetime import datetime
from typing import BinaryIO


DOCUMENT_NAMES = ("manifest.json", "dictionnaire.csv", "mapping_choix.csv")
MAX_METADATA_BYTES = 4 * 1024 * 1024
_SCHEMAS = {
    "redcap-dashboard.export-pack.v1",
    "redcap-pack.v2",
    "redcap-pack.v3",
    "redcap-pack.v4",
    "redcap-pack.v5",
}
_VARIABLE_DETAILS = {
    "redcapType": "type_redcap",
    "validation": "validation",
    "validationMin": "validation_min",
    "validationMax": "validation_max",
    "formula": "formule",
    "nature": "nature",
}


def _read_text(raw: bytes, name: str) -> str:
    if not isinstance(raw, bytes) or len(raw) > MAX_METADATA_BYTES:
        raise ValueError(f"Le fichier {name} dépasse la taille acceptée de 4 Mio.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeError as error:
        raise ValueError(f"Le fichier {name} doit être encodé en UTF-8.") from error
    if "\0" in text:
        raise ValueError(f"Le fichier {name} contient un caractère invalide.")
    return text


def _rows(text: str, filename: str, required: set[str]):
    try:
        reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
        headers = reader.fieldnames or []
        if not required.issubset(headers) or len(set(headers)) != len(headers):
            raise ValueError(f"Colonnes manquantes ou ambiguës dans {filename}.")
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"Une ligne de {filename} a un nombre de colonnes incorrect.")
            yield row
    except csv.Error as error:
        raise ValueError(f"Le fichier {filename} n’est pas un CSV lisible.") from error


def _manifest_records(document, key):
    records = document.get(key) if isinstance(document, dict) else None
    return [entry for entry in records if isinstance(entry, dict)] if isinstance(records, list) else []


def _manifest(text: str):
    try:
        manifest = json.loads(text)
    except (ValueError, RecursionError) as error:
        raise ValueError("Le manifeste de l’export pack est illisible.") from error
    schema = manifest.get("schema_version") if isinstance(manifest, dict) else None
    if not isinstance(schema, str) or schema not in _SCHEMAS:
        raise ValueError("Le manifeste ne correspond pas à un export pack REDCap pris en charge.")

    project = manifest.get("redcap_project")
    project = project if isinstance(project, dict) else {}
    dossier = manifest.get("dossier")
    dossier = dossier if isinstance(dossier, dict) else {}
    name = next(
        (title.strip() for title in (project.get("redcap_title"), dossier.get("title"))
         if isinstance(title, str) and title.strip()),
        "Export pack REDCap",
    )
    pid = project.get("pid")
    generated_at = manifest.get("generated_at") or ""
    if generated_at:
        try:
            datetime.fromisoformat(generated_at.replace("Z", "+00:00"))
        except (AttributeError, ValueError) as error:
            raise ValueError("La date du manifeste n’est pas au format ISO.") from error
    pack = {
        "name": name,
        "generatedAt": generated_at,
        "projectId": str(pid).strip() if type(pid) in (str, int) else "",
    }
    form_labels = {}
    for entry in _manifest_records(manifest.get("structure"), "instruments"):
        form, label = entry.get("form_name"), entry.get("label")
        if isinstance(form, str) and isinstance(label, str) and label.strip():
            form_labels[form.strip()] = label.strip()

    origins = {}
    for entry in _manifest_records(manifest.get("projection"), "delivered"):
        form, name, origin = entry.get("form"), entry.get("variable"), entry.get("origin")
        if isinstance(form, str) and isinstance(name, str) and origin in ("raw", "derived"):
            origins.setdefault((form.strip(), name.strip()), set()).add(origin)
    return pack, form_labels, {key: next(iter(values)) for key, values in origins.items() if len(values) == 1}


def parse_documents(documents: dict[str, bytes]) -> dict:
    missing = [name for name in DOCUMENT_NAMES if name not in documents]
    if missing:
        raise ValueError("Fichiers manquants dans l’export pack : " + ", ".join(missing) + ".")
    manifest_name, dictionary_name, mapping_name = DOCUMENT_NAMES
    pack, form_labels, origins = _manifest(_read_text(documents[manifest_name], manifest_name))
    variables = {}
    required = {"formulaire", "variable"}
    for row in _rows(_read_text(documents[dictionary_name], dictionary_name), dictionary_name, required | {"label"}):
        form, name = row["formulaire"].strip(), row["variable"].strip()
        key = (form, name)
        if not name or key in variables:
            raise ValueError("Le dictionnaire contient un nom de variable vide ou en double dans un formulaire.")
        variable = {
            "name": name,
            "form": form,
            "label": row["label"].strip(),
            "type": row.get("type_analyse", "").strip() or row.get("type_redcap", "").strip(),
            "choices": [],
            **{label: value for label, field in _VARIABLE_DETAILS.items() if (value := row.get(field, "").strip())},
        }
        if form in form_labels:
            variable["formLabel"] = form_labels[form]
        if key in origins:
            variable["origin"] = origins[key]
        variables[key] = variable
    if not variables:
        raise ValueError("Le dictionnaire de l’export pack ne contient aucune variable.")

    seen_choices, seen_columns = set(), set()
    for row in _rows(_read_text(documents[mapping_name], mapping_name), mapping_name, required | {"code", "libelle"}):
        key = (row["formulaire"].strip(), row["variable"].strip())
        code = row["code"].strip()
        if key not in variables:
            raise ValueError("Une modalité correspond à une variable absente du dictionnaire.")
        entry = (*key, code)
        if not code or entry in seen_choices:
            raise ValueError("Le fichier des modalités contient un code vide ou en double pour une variable.")
        seen_choices.add(entry)
        variable = variables[key]
        variable["choices"].append([code, row["libelle"].strip()])
        column = row.get("colonne_export", "").strip()
        if column and (key, column) not in seen_columns:
            seen_columns.add((key, column))
            variable.setdefault("exportColumns", []).append(column)
    return {**pack, "variables": list(variables.values())}


def _members(archive: zipfile.ZipFile) -> dict[str, zipfile.ZipInfo]:
    groups = {}
    for info in archive.infolist():
        parts = info.filename.split("/")
        name = parts[-1]
        if name not in DOCUMENT_NAMES or len(parts) > 2 or info.is_dir():
            continue
        parent = parts[0] if len(parts) == 2 else ""
        if len(parts) == 2 and (parent in ("", ".", "..") or "\\" in parent):
            continue
        group = groups.setdefault(parent, {})
        if name in group:
            raise ValueError("Un fichier de métadonnées apparaît plusieurs fois dans le ZIP.")
        group[name] = info
    packs = [group for group in groups.values() if "manifest.json" in group]
    if len(packs) > 1:
        raise ValueError("Le ZIP contient plusieurs manifestes d’export pack.")
    if not packs:
        raise ValueError("Le ZIP ne contient aucun manifeste d’export pack à sa racine ou dans un dossier parent.")
    return packs[0]


def parse_archive(archive: BinaryIO) -> dict:
    documents = {}
    try:
        with zipfile.ZipFile(archive) as source:
            for name, info in _members(source).items():
                if stat.S_ISLNK(info.external_attr >> 16):
                    raise ValueError(f"Le fichier {name} du ZIP ne peut pas être un lien symbolique.")
                if info.file_size > MAX_METADATA_BYTES:
                    raise ValueError(f"Le fichier {name} dépasse la taille acceptée de 4 Mio.")
                with source.open(info) as stream:
                    documents[name] = stream.read(MAX_METADATA_BYTES + 1)
    except (zipfile.BadZipFile, RuntimeError, OSError, EOFError, UnicodeError, lzma.LZMAError, zlib.error) as error:
        raise ValueError("Le ZIP de l’export pack est illisible ou chiffré.") from error
    return parse_documents(documents)

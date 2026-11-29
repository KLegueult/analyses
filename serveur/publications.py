"""Accès en lecture seule aux rapports HTML déclarés dans le manifeste actif."""

from contextlib import contextmanager, ExitStack
import json
import os
from pathlib import Path
import re
import stat

from .catalogue import ANALYSIS_ID, EXECUTION_ID, SLUG, read_catalog


_COMPONENT = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_MANIFEST_LIMIT = 128 * 1024
_HTML_LIMIT = 32 * 1024 * 1024


@contextmanager
def _file(folder, parts, limit):
    """Ouvrir depuis le dossier de confiance, sans suivre aucun lien de la source."""
    if not parts or any(
        not name or name.endswith((".", " ")) or any(c in name for c in "/\\:\x00")
        for name in parts
    ):
        raise ValueError("Chemin de publication invalide.")
    with ExitStack() as stack:
        if os.name == "nt":
            from .windows_files import open_source

            handle = open_source(folder, parts)
        else:
            flags = os.O_RDONLY | os.O_NOFOLLOW
            directory = os.open(folder, flags | os.O_DIRECTORY)
            stack.callback(os.close, directory)
            for name in parts[:-1]:
                directory = os.open(name, flags | os.O_DIRECTORY, dir_fd=directory)
                stack.callback(os.close, directory)
            handle = os.open(parts[-1], flags | os.O_NONBLOCK, dir_fd=directory)
        stack.callback(os.close, handle)
        info = os.fstat(handle)
        if not stat.S_ISREG(info.st_mode) or info.st_size > limit:
            raise ValueError("Fichier de publication invalide ou trop volumineux.")
        with open(handle, "rb", closefd=False) as stream:
            yield stream


def _parts(report, analyses):
    path = report.get("html")
    if not isinstance(path, str):
        raise ValueError("Chemin HTML absent.")
    parts = path.split("/")
    if (parts[-1] != "rapport.html"
            or any(not _COMPONENT.fullmatch(part) or part in {"archive", "archives"}
                   for part in parts[:-1])):
        raise ValueError("Chemin HTML de publication invalide.")
    if report.get("kind") == "compilation":
        if (len(parts) != 4 or parts[:2] != ["rapports", "compilations"]
                or report.get("analysisId") is not None):
            raise ValueError("Compilation publiée incohérente.")
    else:
        analysis = report.get("analysisId")
        execution = report.get("executionId")
        if (not isinstance(analysis, str) or not ANALYSIS_ID.fullmatch(analysis)
                or analysis not in analyses or not isinstance(execution, str)
                or not EXECUTION_ID.fullmatch(execution)
                or len(parts) not in (6, 7) or parts[0] != "analyses"
                or parts[1].split("-", 1)[0] != analysis
                or parts[2:5] != ["executions", execution, "rapport"]):
            raise ValueError("Rapport et chemin de production incohérents.")
    return parts


def _entries(root, slug):
    if not isinstance(slug, str) or not SLUG.fullmatch(slug):
        raise KeyError("Projet inconnu.")
    project = next((p for p in read_catalog(root) if p["slug"] == slug), None)
    if project is None:
        raise KeyError("Projet inconnu.")
    base = Path(root).resolve()
    try:
        with _file(base, ["protocoles", slug, "rapports.json"], _MANIFEST_LIMIT) as source:
            payload = source.read(_MANIFEST_LIMIT + 1)
    except FileNotFoundError:
        return {}
    if len(payload) > _MANIFEST_LIMIT:
        raise ValueError("Catalogue de publications trop volumineux.")
    manifest = json.loads(payload.decode("utf-8-sig"))
    if (not isinstance(manifest, dict) or type(manifest.get("schemaVersion")) is not int
            or manifest["schemaVersion"] != 1 or not isinstance(manifest.get("reports"), list)):
        raise ValueError("Catalogue de publications illisible.")
    entries = {}
    analyses = {a["id"] for a in project["analyses"]}
    for report in manifest["reports"]:
        if (not isinstance(report, dict)
                or any(not isinstance(report.get(k), str) or not report[k].strip()
                       for k in ("id", "title", "version"))):
            raise ValueError("Notice de publication incomplète.")
        identifier = report["id"]
        if not SLUG.fullmatch(identifier) or identifier in entries:
            raise ValueError("Identifiant de publication invalide ou dupliqué.")
        parts = _parts(report, analyses)
        info = {key: report[key] for key in ("id", "title", "version")}
        info.update({key: report[key] for key in ("reference", "date")
                     if isinstance(report.get(key), str) and report[key].strip()})
        info["analysisId"] = report.get("analysisId") or ""
        if info["analysisId"]:
            info["executionId"] = report["executionId"]
        entries[identifier] = (info, ["protocoles", slug, *parts])
    return entries


def published(root, slug):
    """Lister les rapports enregistrés dans le manifeste de publications actif."""
    return [info for info, _ in _entries(root, slug).values()]


def published_html(root, slug, reportId):
    """Lire le fichier enregistré pour cet identifiant dans ce projet."""
    if not isinstance(reportId, str) or not SLUG.fullmatch(reportId):
        raise KeyError("Publication inconnue.")
    entry = _entries(root, slug).get(reportId)
    if entry is None:
        raise KeyError("Publication inconnue.")
    with _file(Path(root).resolve(), entry[1], _HTML_LIMIT) as source:
        data = source.read(_HTML_LIMIT + 1)
    if len(data) > _HTML_LIMIT:
        raise ValueError("Publication HTML trop volumineuse.")
    return data

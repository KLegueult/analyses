"""Éditions locales des rapports structurés déclarés dans Protocoles."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlencode
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import json
import re
import sys

from .catalogue import SLUG
from .publications import _entries, _file, _HTML_LIMIT
from .store import ConflictError, now


CONTENT_LIMIT = 4 * 1024 * 1024
EXECUTION_LIMIT = 256 * 1024
REFERENCE_PLAN = "Plan commun des rapports statistiques"
NUMERIC_VALUE = re.compile(r"(?<!\w)[−+-]?\d+(?:[\u00a0\u202f ]\d{3})*(?:[,.]\d+)?(?:\s*%)?(?!\w)")
LOCAL_COVER_MARKER = b'data-atelier-local-revision="true"'


@lru_cache(maxsize=1)
def native_editor():
    # Les scripts de l’atelier voisin appartiennent au code installé. Le
    # répertoire --protocoles est une source de données, jamais de modules.
    checkout = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(checkout))
    try:
        from Protocoles.scripts import report_content, report_html
    except ImportError as error:
        raise ValueError("Le moteur de rédaction de Protocoles est indisponible.") from error
    finally:
        sys.path.remove(str(checkout))
    return report_content, report_html


def serialize(content):
    value = json.dumps(content, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    if len(value.encode("utf-8")) > CONTENT_LIMIT:
        raise ValueError("Le document structuré dépasse 4 Mio.")
    return value


def endpoint(path, identity, revision=None, download=False):
    project, analysis, report = identity
    query = {"projectId": project, "analysisId": analysis, "reportId": report}
    if revision is not None:
        query["revision"] = revision
    if download:
        query["download"] = 1
    return path + "?" + urlencode(query)


@dataclass(frozen=True)
class Source:
    metadata: dict
    content: dict
    html: bytes
    digest: str


class PublishedReportEditing:
    def __init__(self, store, root):
        self.store = store
        self.root = Path(root).resolve()
        with self.store.connection(write=True) as db:
            db.execute("""
                CREATE TABLE IF NOT EXISTS published_report_sources (
                    protocol_key TEXT NOT NULL, analysis_id TEXT NOT NULL, report_id TEXT NOT NULL,
                    metadata TEXT NOT NULL, content TEXT NOT NULL, html BLOB NOT NULL, digest TEXT NOT NULL,
                    PRIMARY KEY (protocol_key, analysis_id, report_id)
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS published_report_versions (
                    protocol_key TEXT NOT NULL, analysis_id TEXT NOT NULL, report_id TEXT NOT NULL,
                    revision INTEGER NOT NULL CHECK (revision > 0), content TEXT NOT NULL,
                    html BLOB NOT NULL, saved_at TEXT NOT NULL,
                    PRIMARY KEY (protocol_key, analysis_id, report_id, revision),
                    FOREIGN KEY (protocol_key, analysis_id, report_id)
                        REFERENCES published_report_sources(protocol_key, analysis_id, report_id)
                )
            """)
            db.execute("""
                CREATE TABLE IF NOT EXISTS published_report_reviews (
                    protocol_key TEXT NOT NULL, analysis_id TEXT NOT NULL, report_id TEXT NOT NULL,
                    revision INTEGER NOT NULL, reviewer TEXT NOT NULL, reviewed_at TEXT NOT NULL,
                    PRIMARY KEY (protocol_key, analysis_id, report_id, revision),
                    FOREIGN KEY (protocol_key, analysis_id, report_id, revision)
                        REFERENCES published_report_versions(protocol_key, analysis_id, report_id, revision)
                )
            """)

    def _identity(self, db, project_id, analysis_id, catalog):
        project = self.store._project(db, project_id, catalog)
        analysis = self.store._analysis(project, analysis_id, project_id)
        if not project["protocolKey"] or not analysis["sourceId"]:
            raise KeyError("Cette analyse n’est pas rattachée à un rapport de Protocoles.")
        protocol = next((row for row in catalog if row["id"] == project["protocolKey"]), None)
        return project, analysis, protocol

    def _source(self, protocol, analysis_id, report_id):
        if not protocol:
            raise KeyError("La publication de référence n’est pas disponible.")
        entry = _entries(self.root, protocol["slug"]).get(report_id)
        if entry is None or entry[0]["analysisId"] != analysis_id:
            raise KeyError("Rapport introuvable pour cette analyse.")
        info, html_path = entry
        with _file(self.root, html_path, _HTML_LIMIT) as stream:
            html = stream.read(_HTML_LIMIT + 1)
        try:
            with _file(self.root, [*html_path[:-1], "contenu-rapport.json"], CONTENT_LIMIT) as stream:
                content_bytes = stream.read(CONTENT_LIMIT + 1)
        except FileNotFoundError:
            raise ValueError("Le rapport ne dispose pas de contenu structuré modifiable.") from None
        if len(html) > _HTML_LIMIT or len(content_bytes) > CONTENT_LIMIT:
            raise ValueError("Le rapport source dépasse la taille permise.")
        try:
            content = json.loads(content_bytes.decode("utf-8-sig"))
        except (UnicodeError, RecursionError, ValueError):
            raise ValueError("Le contenu structuré du rapport est illisible.") from None
        if not isinstance(content, dict) or content.get("id") != report_id or not isinstance(content.get("cover"), dict):
            raise ValueError("Le contenu structuré ne correspond pas au rapport déclaré.")
        cover = content["cover"]
        if cover.get("version") and cover["version"] != info["version"]:
            raise ValueError("La version du contenu ne correspond pas à la publication.")
        reference = self._reference_protocol(protocol, analysis_id, report_id, html_path, cover)
        plan = REFERENCE_PLAN if content.get("presentation") == "factual-v1" else "Plan du rapport source"
        metadata = {**info, "executionId": html_path[5], "referencePlan": plan, "referenceProtocol": reference}
        if "date" not in metadata and isinstance(cover.get("date"), str) and cover["date"]:
            metadata["date"] = cover["date"]
        digest = sha256()
        for value in (html, content_bytes, serialize(metadata).encode("utf-8")):
            digest.update(sha256(value).digest())
        return Source(metadata, content, html, digest.hexdigest())

    def _reference_protocol(self, protocol, analysis_id, report_id, html_path, cover):
        reference = {key: cover[field] for key, field in
                     (("title", "protocol_title"), ("acronym", "project"), ("reference", "protocol_id"))
                     if isinstance(cover.get(field), str) and cover[field]}
        try:
            with _file(self.root, [*html_path[:6], "execution.json"], EXECUTION_LIMIT) as stream:
                execution = json.load(stream)
        except FileNotFoundError:
            return reference
        if (not isinstance(execution, dict) or execution.get("id") != html_path[5]
                or execution.get("analysisId") != analysis_id):
            raise ValueError("L’exécution référencée ne correspond pas à la publication.")
        documents = execution.get("reportDocuments", {})
        if not isinstance(documents, dict):
            raise ValueError("Les documents de l’exécution sont invalides.")
        document = documents.get(report_id)
        if document is not None and (not isinstance(document, dict)
                or document.get("html") != "/".join(html_path[2:])
                or document.get("content") != "/".join([*html_path[2:-1], "contenu-rapport.json"])):
            raise ValueError("Le contenu éditorial ne correspond pas à l’exécution déclarée.")
        owner = execution.get("protocol")
        if isinstance(owner, dict) and owner.get("projectId") == protocol["id"]:
            for key in ("version", "scientificPlanVersion"):
                if isinstance(owner.get(key), str) and owner[key]:
                    reference[key] = owner[key]
        return reference

    @staticmethod
    def _saved_source(db, key):
        row = db.execute("""SELECT metadata, content, html, digest FROM published_report_sources
                            WHERE protocol_key=? AND analysis_id=? AND report_id=?""", key).fetchone()
        if row:
            return Source(json.loads(row["metadata"]), json.loads(row["content"]), row["html"], row["digest"])
        return None

    @staticmethod
    def _latest(db, key):
        return db.execute("""SELECT COALESCE(MAX(revision),0) FROM published_report_versions
                             WHERE protocol_key=? AND analysis_id=? AND report_id=?""", key).fetchone()[0]

    @staticmethod
    def _revision(db, key, revision):
        row = db.execute("""SELECT content, html, saved_at FROM published_report_versions
                            WHERE protocol_key=? AND analysis_id=? AND report_id=? AND revision=?""",
                         (*key, revision)).fetchone()
        if not row:
            raise KeyError("Version du rapport introuvable.")
        return row

    @staticmethod
    def _review(db, key, revision):
        row = db.execute("""SELECT reviewer, reviewed_at FROM published_report_reviews
                            WHERE protocol_key=? AND analysis_id=? AND report_id=? AND revision=?""",
                         (*key, revision)).fetchone()
        return {"reviewer": row["reviewer"], "reviewedAt": row["reviewed_at"]} if row else None

    def links(self, project_id, analysis_id, catalog):
        with self.store.connection(write=True) as db:
            project, analysis, protocol = self._identity(db, project_id, analysis_id, catalog)
            source_key = (project["protocolKey"], analysis["sourceId"])
            local = {row["report_id"]: json.loads(row["metadata"]) for row in db.execute("""
                SELECT report_id,metadata FROM published_report_sources WHERE protocol_key=? AND analysis_id=?
            """, source_key)}
        try:
            live = {info["id"]: info for info, _ in _entries(self.root, protocol["slug"]).values()
                    if info["analysisId"] == source_key[1]} if protocol else {}
        except (OSError, ValueError, KeyError):
            live = {}
        result = []
        for report_id in dict.fromkeys([*live, *local]):
            info = live.get(report_id) or local[report_id]
            identity = (project["id"], analysis["id"], report_id)
            source_url = "/api/publication?" + urlencode({"projectId": project["id"], "reportId": report_id})
            result.append({"id": report_id, "title": info["title"], "version": info["version"],
                           **{field: info[field] for field in ("reference", "date", "executionId") if field in info},
                           "url": source_url if report_id in live else endpoint("/api/published-preview", identity, 0),
                           "editUrl": endpoint("/api/published-report", identity)})
        return result

    @staticmethod
    def _metadata(source, revision, saved_at, review=None):
        metadata = dict(source.metadata)
        if revision:
            version = Decimal(metadata["version"]) + Decimal(revision) / 10
            metadata["version"] = format(version, ".1f")
            try:
                paris = ZoneInfo("Europe/Paris")
            except ZoneInfoNotFoundError as error:
                raise ValueError("Le fuseau Europe/Paris est indisponible. Installez le paquet Python tzdata.") from error
            instant = datetime.fromisoformat(saved_at.replace("Z", "+00:00"))
            metadata["date"] = instant.astimezone(paris).date().isoformat()
            metadata["localRevision"] = {
                "number": revision, "sourceVersion": source.metadata["version"],
                "executionId": source.metadata.get("executionId", ""),
                "referenceProtocol": source.metadata.get("referenceProtocol", {}), "review": None,
            }
            if review:
                instant = datetime.fromisoformat(review["reviewedAt"].replace("Z", "+00:00"))
                metadata["localRevision"]["review"] = {**review, "date": instant.astimezone(paris).date().isoformat()}
        return metadata

    @staticmethod
    def _token(key, source, revision):
        return sha256(serialize([*key, source.digest, revision]).encode("utf-8")).hexdigest()

    @staticmethod
    def _verification(document, original):
        def fields(report):
            return [*report["fields"], *(field for section in report["sections"] for field in section["fields"])]

        def comparable(number):
            return re.sub(r"\s+", "", number).replace(",", ".").replace("−", "-")

        originals = {field["id"]: field["value"] for field in fields(original)}
        section_tables = {section["id"]: section["tables"] for section in original["sections"]}
        values_by_section = {}
        findings = []
        for field in fields(document):
            before = originals.get(field["id"], "")
            after = field["value"]
            if before == after:
                continue
            original_numbers = NUMERIC_VALUE.findall(before)
            revised_numbers = NUMERIC_VALUE.findall(after)
            if original_numbers or revised_numbers:
                section_id = field.get("sectionId", "cover")
                if section_id not in values_by_section:
                    values_by_section[section_id] = {
                        comparable(value) for table in section_tables.get(section_id, [])
                        for row in table["rows"] for index in table["numericColumns"] if 0 <= index < len(row)
                        for value in NUMERIC_VALUE.findall(row[index])
                    }
                reference_values = values_by_section[section_id] | {comparable(value) for value in original_numbers}
                unmatched = list(dict.fromkeys(value for value in revised_numbers if comparable(value) not in reference_values))
                findings.append({
                    "fieldId": field["id"], "sectionId": section_id, "label": field["label"],
                    "kind": "numeric-context" if original_numbers == revised_numbers else "numeric-values",
                    "sourceNumbers": original_numbers[:12], "revisedNumbers": revised_numbers[:12],
                    "numbersToSource": unmatched[:12],
                })
        return findings

    def _document(self, identity, key, source, content, revision, latest, saved_at, review=None):
        model, _ = native_editor()
        metadata = self._metadata(source, revision, saved_at)
        document = model.editor_document(content, metadata, self._token(key, source, revision))
        normalized = model.normalize(content)
        chapters = model.reading_chapters(normalized)
        sections = {item["id"]: item for item in document["sections"]}
        for index, section, _, _ in model.reading_sections(normalized):
            chapter = chapters.get(model.section_chapter_key(section))
            if chapter:
                sections[f"section-{index}"]["chapter"] = chapter["title"]
        reference = source.metadata.get("referenceProtocol", {})
        verification = []
        if revision:
            original = model.editor_document(source.content, source.metadata, self._token(key, source, 0))
            verification = self._verification(document, original)
        return dict(document, localRevision=revision, latestLocalRevision=latest, savedAt=saved_at,
                    sourceVersion=source.metadata["version"], referencePlan=source.metadata["referencePlan"],
                    sourceExecutionId=source.metadata.get("executionId", ""),
                    sourceStatus=source.content["cover"].get("status", ""),
                    reviewStatus=("reviewed" if review else "pending") if revision else "source",
                    review=review, verification=verification,
                    referenceProtocol=reference, protocolTitle=reference.get("title", ""),
                    protocolVersion=reference.get("version", ""),
                    previewUrl=endpoint("/api/published-preview", identity, revision),
                    downloadUrl=endpoint("/api/published-preview", identity, revision, download=True))

    def _get(self, db, key, identity, source, revision):
        latest = self._latest(db, key)
        revision = latest if revision is None else revision
        if revision:
            row = self._revision(db, key, revision)
            return self._document(identity, key, source, json.loads(row["content"]), revision, latest,
                                  row["saved_at"], self._review(db, key, revision))
        return self._document(identity, key, source, source.content, 0, latest, "")

    def _render(self, source, content, revision, saved_at, review=None):
        _, renderer = native_editor()
        metadata = self._metadata(source, revision, saved_at, review)
        html = renderer.render_report(content, source.html.decode("utf-8-sig"), metadata).encode("utf-8")
        if len(html) > _HTML_LIMIT:
            raise ValueError("Le rapport HTML dépasse 32 Mio.")
        return html

    def _save(self, db, key, identity, source, frozen, project, analysis, payload):
        if not isinstance(payload, dict) or set(payload) != {"revision", "changes"}:
            raise ValueError("Seules la révision et les modifications de texte sont attendues.")
        latest = self._latest(db, key)
        if payload.get("revision") != self._token(key, source, latest):
            raise ConflictError("Le rapport ou sa source a changé. Rechargez la version courante avant de poursuivre.")
        model, _ = native_editor()
        row = self._revision(db, key, latest) if latest else None
        previous = json.loads(row["content"]) if row else source.content
        candidate = model.apply_changes(previous, payload.get("changes"))
        if candidate == previous:
            return self._get(db, key, identity, source, latest)
        revision = latest + 1
        saved_at = now()
        serialized = serialize(candidate)
        document = self._document(identity, key, source, candidate, revision, revision, saved_at)
        html = self._render(source, candidate, revision, saved_at)
        if not frozen:
            db.execute("INSERT INTO published_report_sources VALUES(?,?,?,?,?,?,?)",
                       (*key, serialize(source.metadata), serialize(source.content), source.html, source.digest))
        db.execute("INSERT INTO published_report_versions VALUES(?,?,?,?,?,?,?)",
                   (*key, revision, serialized, html, saved_at))
        self.store._materialize(db, project)
        db.execute("""INSERT INTO analyses(project_id,id,title,updated_at,source,revision,source_id)
                      VALUES(?,?,?,?,?,0,?) ON CONFLICT(project_id,id) DO UPDATE SET updated_at=excluded.updated_at
                      WHERE analyses.updated_at < excluded.updated_at""",
                   (project["id"], analysis["id"], analysis["title"], max(saved_at, analysis["updatedAt"]),
                    int(analysis["source"]), analysis["sourceId"]))
        return document

    def review(self, project_id, analysis_id, report_id, catalog, payload):
        if not SLUG.fullmatch(report_id):
            raise KeyError("Rapport introuvable.")
        if not isinstance(payload, dict) or set(payload) != {"revision", "reviewer", "verified"}:
            raise ValueError("La révision, le nom de la personne et la confirmation de relecture sont attendus.")
        reviewer = payload["reviewer"]
        if not isinstance(reviewer, str) or not reviewer.strip() or len(reviewer) > 120 or not reviewer.isprintable():
            raise ValueError("Renseignez le nom de la personne ayant relu cette version.")
        if payload["verified"] is not True:
            raise ValueError("Confirmez la relecture des résultats et des sources de cette révision.")
        with self.store.connection(write=True) as db:
            project, analysis, _ = self._identity(db, project_id, analysis_id, catalog)
            key = (project["protocolKey"], analysis["sourceId"], report_id)
            identity = (project["id"], analysis["id"], report_id)
            source = self._saved_source(db, key)
            revision = self._latest(db, key)
            if not source or not revision or payload["revision"] != self._token(key, source, revision):
                raise ConflictError("La révision à relire a changé. Rechargez la version enregistrée.")
            review = self._review(db, key, revision)
            if review:
                return self._get(db, key, identity, source, revision)
            row = self._revision(db, key, revision)
            content = json.loads(row["content"])
            review = {"reviewer": reviewer.strip(), "reviewedAt": now()}
            html = self._render(source, content, revision, row["saved_at"], review)
            db.execute("INSERT INTO published_report_reviews VALUES(?,?,?,?,?,?)",
                       (*key, revision, review["reviewer"], review["reviewedAt"]))
            db.execute("""UPDATE published_report_versions SET html=? WHERE
                          protocol_key=? AND analysis_id=? AND report_id=? AND revision=?""",
                       (html, *key, revision))
            return self._document(identity, key, source, content, revision, revision, row["saved_at"], review)

    def report(self, project_id, analysis_id, report_id, catalog, revision=None, payload=None):
        if not SLUG.fullmatch(report_id):
            raise KeyError("Rapport introuvable.")
        with self.store.connection(write=True) as db:
            project, analysis, protocol = self._identity(db, project_id, analysis_id, catalog)
            key = (project["protocolKey"], analysis["sourceId"], report_id)
            identity = (project["id"], analysis["id"], report_id)
            frozen = self._saved_source(db, key)
            source = frozen or self._source(protocol, key[1], report_id)
            if payload is None:
                return self._get(db, key, identity, source, revision)
            return self._save(db, key, identity, source, frozen, project, analysis, payload)

    def preview(self, project_id, analysis_id, report_id, catalog, revision=None):
        if not SLUG.fullmatch(report_id):
            raise KeyError("Rapport introuvable.")
        with self.store.connection(write=True) as db:
            project, analysis, protocol = self._identity(db, project_id, analysis_id, catalog)
            key = (project["protocolKey"], analysis["sourceId"], report_id)
            if revision is None:
                revision = self._latest(db, key)
            if revision:
                row = self._revision(db, key, revision)
                html = row["html"]
                if LOCAL_COVER_MARKER not in html:
                    source = self._saved_source(db, key)
                    html = self._render(source, json.loads(row["content"]), revision, row["saved_at"],
                                        self._review(db, key, revision))
            else:
                source = self._saved_source(db, key) or self._source(protocol, key[1], report_id)
                html = source.html
            filename = f"{project['shortId']}-{analysis['shortId']}-{report_id}-v{revision}.html"
            return html, filename

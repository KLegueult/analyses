"""Serveur local de l’atelier Analyses."""

import argparse
import errno
import json
import socket
import sqlite3
import sys
import webbrowser
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryFile
from threading import Thread
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen

from .analysis_outputs import read_analysis_outputs
from .catalogue import read_catalog
from .publications import published_html
from .published_editing import PublishedReportEditing
from .report_template import TemplateConflict
from .report_verification import verify_report
from .store import ConflictError, Store, checked_content
from .variable_pack import DOCUMENT_NAMES, parse_archive, parse_documents


APP_ROOT = Path(__file__).resolve().parents[1]
APP_ID = "atelier-analyses-local-v1"
LIMIT = 18 * 1024 * 1024
VARIABLE_PACK_ROUTE = "/api/variable-pack"
MAX_VARIABLE_PACK_BYTES = 512 * 1024 * 1024
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/editor.js": ("editor.js", "text/javascript; charset=utf-8"),
    "/method-planning.js": ("method-planning.js", "text/javascript; charset=utf-8"),
    "/method-review.js": ("method-review.js", "text/javascript; charset=utf-8"),
    "/study-amont.js": ("study-amont.js", "text/javascript; charset=utf-8"),
    "/study-aval.js": ("study-aval.js", "text/javascript; charset=utf-8"),
    "/study-editor.js": ("study-editor.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/editor.css": ("editor.css", "text/css; charset=utf-8"),
    "/published-editor.js": ("published-editor.js", "text/javascript; charset=utf-8"),
    "/published-editor.css": ("published-editor.css", "text/css; charset=utf-8"),
}
REPORT_HTML_POLICY = ("sandbox allow-modals; default-src 'none'; img-src data:; style-src 'unsafe-inline'; "
                      "font-src data:; base-uri 'none'; form-action 'none'")


class RequestProblem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def text_param(fields, name, optional=False):
    value = fields.get(name, "" if optional else None)
    if not isinstance(value, str) or (not optional and not value.strip()):
        raise ValueError("Champ manquant ou invalide : " + name)
    return value.strip()


def revision_param(query, minimum=1):
    if "revision" not in query:
        return None
    value = query["revision"]
    if not value.isascii() or not value.isdecimal() or len(value) > 18 or int(value) < minimum:
        raise ValueError("Numéro de version invalide.")
    return int(value)


class Application:
    def __init__(self, database, protocols):
        self.store = Store(database)
        self.protocols = Path(protocols)
        self.published_editor = PublishedReportEditing(self.store, self.protocols)

    def catalog(self):
        try:
            return read_catalog(self.protocols), True
        except OSError as error:
            print("Catalogue Protocoles indisponible :", error, file=sys.stderr)
            return [], False

    def source_project(self, project_id, catalog):
        if not catalog:
            return None
        direct = next((row for row in catalog if row["id"] == project_id), None)
        if direct:
            return direct
        projects = self.store.snapshot(catalog)["projects"]
        key = next((p["protocolKey"] for p in projects if project_id in
                    (p["id"], p["shortId"], *p["shortAliases"])), None)
        return next((row for row in catalog if row["id"] == key), None)

    def handle(self, method, path, fields):
        if method == "GET" and path == "/api/health":
            return {"app": APP_ID}
        catalog, available = self.catalog()
        if method == "GET" and path == "/api/workspace":
            workspace = self.store.snapshot(catalog)
            by_source = {p["protocolKey"]: p for p in workspace["projects"] if p["protocolKey"]}
            workspace["catalog"] = [
                dict({k: p[k] for k in ("id", "title", "protocolId")},
                     shortId=by_source[p["id"]]["shortId"]) for p in catalog
            ]
            workspace["catalogAvailable"] = available
            return workspace
        if path == "/api/projects" and method == "POST":
            return self.store.project_create(text_param(fields, "title"),
                                             text_param(fields, "protocolKey", True), catalog)
        if path == "/api/link" and method == "POST":
            return self.store.project_link(text_param(fields, "projectId"),
                                          text_param(fields, "protocolKey"), catalog)
        if path == "/api/analyses" and method == "POST":
            return self.store.analysis_create(text_param(fields, "projectId"),
                                             text_param(fields, "title"), catalog)
        if path == "/api/analysis-link" and method == "POST":
            return self.store.analysis_link(text_param(fields, "projectId"),
                                            text_param(fields, "analysisId"),
                                            text_param(fields, "sourceId"), catalog)
        raise RequestProblem(404, "Cette adresse est inconnue.")

    def report(self, method, query, body=None):
        project_id = text_param(query, "projectId")
        analysis_id = text_param(query, "analysisId")
        catalog, _ = self.catalog()
        if method == "GET":
            revision = revision_param(query)
            versions = query.get("versions")
            if versions is not None and (versions != "1" or revision is not None):
                raise ValueError("Option d’historique invalide.")
            document = self.store.report_get(project_id, analysis_id, catalog, revision=revision, versions=versions == "1")
        else:
            if "revision" in query:
                raise RequestProblem(405, "Les versions enregistrées sont accessibles en lecture seule.")
            document = self.store.report_save(project_id, analysis_id, body, catalog)
        links = self.published_editor.links(project_id, analysis_id, catalog) if document["sourceId"] else []
        return dict(document, published=links, resultCellCitations=True, analysisOutputPicker=True)

    def analysis_outputs(self, query):
        identity = {"projectId", "analysisId"}
        selection = {"executionId", "objectId"}
        if set(query) not in (identity, identity | selection):
            raise ValueError("Les paramètres de la sortie d’analyse sont invalides.")
        project_id = text_param(query, "projectId")
        analysis_id = text_param(query, "analysisId")
        execution_id = text_param(query, "executionId") if "executionId" in query else None
        object_id = text_param(query, "objectId") if execution_id is not None else None
        catalog, _ = self.catalog()
        with self.store.connection(write=True) as db:
            project = self.store._project(db, project_id, catalog)
            analysis = self.store._analysis(project, analysis_id, project_id)
            protocol, record = self.store._source(project, analysis, catalog)
        linked = bool(project["protocolKey"] and analysis["sourceId"])
        if not protocol or not record:
            if execution_id is not None:
                raise KeyError("Les sorties de cette analyse sont introuvables.")
            return {"linked": linked, "executions": []}
        return read_analysis_outputs(self.protocols, protocol["slug"], record["id"], execution_id, object_id)

    def report_review(self, query, body):
        catalog, _ = self.catalog()
        return self.store.report_review(text_param(query, "projectId"), text_param(query, "analysisId"), body, catalog)

    def published_report(self, method, query, body=None):
        project_id = text_param(query, "projectId")
        analysis_id = text_param(query, "analysisId")
        report_id = text_param(query, "reportId")
        catalog, _ = self.catalog()
        if method == "GET":
            return self.published_editor.report(project_id, analysis_id, report_id, catalog,
                                                revision=revision_param(query, minimum=0))
        if "revision" in query:
            raise RequestProblem(405, "Les versions enregistrées sont accessibles en lecture seule.")
        return self.published_editor.report(project_id, analysis_id, report_id, catalog, payload=body)

    def published_preview(self, query):
        project_id = text_param(query, "projectId")
        analysis_id = text_param(query, "analysisId")
        report_id = text_param(query, "reportId")
        catalog, _ = self.catalog()
        return self.published_editor.preview(project_id, analysis_id, report_id, catalog,
                                             revision=revision_param(query, minimum=0))

    def published_review(self, query, body):
        if "revision" in query:
            raise RequestProblem(405, "Les versions archivées sont accessibles en lecture seule.")
        catalog, _ = self.catalog()
        return self.published_editor.review(text_param(query, "projectId"), text_param(query, "analysisId"),
                                            text_param(query, "reportId"), catalog, body)

    def publication(self, query):
        catalog, _ = self.catalog()
        source = self.source_project(text_param(query, "projectId"), catalog)
        if not source:
            raise KeyError("Ce projet ne possède pas de publication Protocoles disponible.")
        return published_html(self.protocols, source["slug"], text_param(query, "reportId"))


class Handler(BaseHTTPRequestHandler):
    def __init__(self, *args, application, **kwargs):
        self.application = application
        super().__init__(*args, **kwargs)

    def send_bytes(self, status, mime, data, policy=None, attachment=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        if policy:
            self.send_header("Content-Security-Policy", policy)
        if attachment:
            self.send_header("Content-Disposition", f'attachment; filename="{attachment}"')
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, status, data):
        self.send_bytes(status, "application/json; charset=utf-8",
                        json.dumps(data, ensure_ascii=False, allow_nan=False).encode("utf-8"))

    def check_local(self, path):
        port = self.server.server_port
        hosts = (f"127.0.0.1:{port}", f"localhost:{port}")
        if self.headers.get("Host") not in hosts:
            raise RequestProblem(403, "Cet atelier est accessible sur ce Mac.")
        if self.command in ("POST", "PUT"):
            origin = self.headers.get("Origin")
            if origin is not None and origin != "http://" + self.headers["Host"]:
                raise RequestProblem(403, "Cette demande provient d’une autre page.")
            content_type = self.headers.get_content_type()
            pack_zip = path == VARIABLE_PACK_ROUTE and self.command == "POST" and content_type == "application/zip"
            if not pack_zip and content_type != "application/json":
                raise RequestProblem(415, "Le corps de la demande doit être au format JSON.")

    def body_size(self):
        length = self.headers.get("Content-Length", "")
        if not length.isascii() or not length.isdecimal() or len(length) > 10:
            raise ValueError("Longueur du document invalide.")
        return int(length)

    def read_json(self, size_error="Le rapport dépasse la taille permise."):
        size = self.body_size()
        if size > LIMIT:
            raise RequestProblem(413, size_error)
        try:
            document = json.loads(self.rfile.read(size).decode("utf-8"))
        except (ValueError, UnicodeError, RecursionError):
            raise ValueError("Le document JSON est illisible.") from None
        if not isinstance(document, dict):
            raise ValueError("Un objet JSON est attendu.")
        return document

    def read_variable_pack(self):
        if self.headers.get_content_type() == "application/zip":
            remaining = self.body_size()
            if remaining > MAX_VARIABLE_PACK_BYTES:
                raise RequestProblem(413, "L’archive ZIP dépasse 512 Mio. Importez le dossier décompressé.")
            with TemporaryFile() as archive:
                while remaining:
                    chunk = self.rfile.read(min(remaining, 128 * 1024))
                    if not chunk:
                        raise ValueError("Le transfert de l’archive ZIP est incomplet.")
                    archive.write(chunk)
                    remaining -= len(chunk)
                archive.seek(0)
                return parse_archive(archive)
        body = self.read_json("Les métadonnées de l’export pack dépassent la taille permise.")
        files = body.get("files")
        if (set(body) != {"files"} or not isinstance(files, dict) or set(files) - set(DOCUMENT_NAMES)
                or any(not isinstance(value, str) for value in files.values())):
            raise ValueError("Fournissez le manifeste, le dictionnaire et les modalités éventuelles de l’export pack.")
        try:
            return parse_documents({name: value.encode("utf-8") for name, value in files.items()})
        except UnicodeError:
            raise ValueError("Les métadonnées de l’export pack doivent être au format UTF-8.") from None

    def serve(self):
        try:
            parts = urlsplit(self.path)
            self.check_local(parts.path)
            if self.command == "GET" and parts.path in ASSETS:
                filename, mime = ASSETS[parts.path]
                self.send_bytes(200, mime, (APP_ROOT / "web" / filename).read_bytes())
                return
            parameters = parse_qs(parts.query, keep_blank_values=True)
            if any(len(values) != 1 for values in parameters.values()):
                raise ValueError("Un paramètre figure plusieurs fois dans l’adresse.")
            query = {key: values[0] for key, values in parameters.items()}
            if parts.path == VARIABLE_PACK_ROUTE:
                if self.command == "GET" and set(query) == {"packId"}:
                    response = self.application.store.variable_pack(text_param(query, "packId"))
                elif self.command == "POST" and not query:
                    response = self.application.store.register_variable_pack(self.read_variable_pack())
                elif self.command in ("GET", "POST"):
                    raise ValueError("Les paramètres de l’export pack sont invalides.")
                else:
                    raise RequestProblem(405, "Cette méthode n’est pas autorisée pour les export packs.")
                self.send_json(200, response)
                return
            body = self.read_json() if self.command in ("PUT", "POST") else {}
            if parts.path == "/api/publication" and self.command == "GET":
                html = self.application.publication(query)
                self.send_bytes(200, "text/html; charset=utf-8", html, REPORT_HTML_POLICY)
                return
            if parts.path == "/api/published-preview" and self.command == "GET":
                if "download" in query and query["download"] != "1":
                    raise ValueError("Option de téléchargement inconnue.")
                html, filename = self.application.published_preview(query)
                self.send_bytes(200, "text/html; charset=utf-8", html, REPORT_HTML_POLICY,
                                attachment=filename if query.get("download") else None)
                return
            if parts.path == "/api/project-template" and self.command in ("GET", "PUT"):
                catalog, _ = self.application.catalog()
                response = self.application.store.project_template(
                    text_param(query, "projectId"), catalog, body if self.command == "PUT" else None)
            elif parts.path == "/api/report" and self.command in ("GET", "PUT"):
                response = self.application.report(self.command, query, body)
            elif parts.path == "/api/analysis-outputs" and self.command == "GET":
                response = self.application.analysis_outputs(query)
            elif parts.path == "/api/report-verification" and self.command == "POST":
                response = {"issues": verify_report(checked_content(body))}
            elif parts.path == "/api/report-review" and self.command == "POST":
                response = self.application.report_review(query, body)
            elif parts.path == "/api/published-report" and self.command in ("GET", "PUT"):
                response = self.application.published_report(self.command, query, body)
            elif parts.path == "/api/published-review" and self.command == "POST":
                response = self.application.published_review(query, body)
            else:
                response = self.application.handle(self.command, parts.path, body)
            self.send_json(201 if parts.path in ("/api/projects", "/api/analyses") and self.command == "POST" else 200, response)
        except RequestProblem as error:
            self.send_json(error.status, {"error": str(error)})
        except (ConflictError, TemplateConflict) as error:
            self.send_json(409, {"error": str(error)})
        except KeyError as error:
            self.send_json(404, {"error": str(error.args[0]) if error.args else "Élément introuvable."})
        except (ValueError, TypeError) as error:
            self.send_json(400, {"error": str(error)})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, sqlite3.Error) as error:
            print(type(error).__name__, str(error), file=sys.stderr)
            self.send_json(503, {"error": "Le dossier de travail est indisponible. Vérifiez son accès local."})

    do_GET = do_POST = do_PUT = serve

    def log_message(self, fmt, *args):
        # Keep project identifiers and queries out of terminal logs.
        pass


class LocalHTTPServer(ThreadingHTTPServer):
    def server_bind(self):
        if sys.platform == "win32":
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def open_in_browser(address):
    try:
        webbrowser.open(address)
    except (OSError, ValueError, webbrowser.Error):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4183)
    parser.add_argument("--protocoles", type=Path,
                        default=APP_ROOT.parent / "Protocoles")
    parser.add_argument("--database", type=Path, default=APP_ROOT / "donnees" / "analyses.sqlite3")
    parser.add_argument("--ouvrir-navigateur", action="store_true", help="Ouvrir Analyses dans le navigateur par défaut.")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Le port doit être compris entre 1 et 65535.")
    address = f"http://127.0.0.1:{args.port}/"
    try:
        server = LocalHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as error:
        occupied = (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", errno.EADDRINUSE),
                    getattr(errno, "WSAEACCES", errno.EADDRINUSE))
        if error.errno in occupied:
            try:
                with urlopen(address + "api/health", timeout=2) as response:
                    if json.load(response).get("app") == APP_ID:
                        print("Analyses est déjà ouvert sur", address, flush=True)
                        if args.ouvrir_navigateur:
                            open_in_browser(address)
                        return
            except (OSError, ValueError, AttributeError):
                pass
        parser.exit(1, f"Impossible d’ouvrir le port local {args.port} ({error.strerror}).\n")
    with server:
        args.database.parent.mkdir(parents=True, exist_ok=True)
        app = Application(args.database, args.protocoles)
        server.RequestHandlerClass = partial(Handler, application=app)
        print(f"Analyses est prêt. Ouvrez {address} dans votre navigateur.", flush=True)
        print("Gardez cette fenêtre ouverte. Ctrl+C arrête l’atelier.", flush=True)
        if args.ouvrir_navigateur:
            Thread(target=open_in_browser, args=(address,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

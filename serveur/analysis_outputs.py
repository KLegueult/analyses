"""Importe des pièces déclarées dans la production courante de Protocoles."""

import sys
from base64 import b64encode
from functools import lru_cache
from pathlib import Path

from .publications import _file
from .store import MAX_FIGURE, checked_figures, checked_tables


@lru_cache(maxsize=1)
def native_library():
    # Le répertoire de données --protocoles ne fournit aucun module Python.
    checkout = str(Path(__file__).resolve().parents[2])
    sys.path.insert(0, checkout)
    try:
        from Protocoles.scripts.analysis_library import AnalysisLibrary
    except ImportError as error:
        raise ValueError("Le lecteur des sorties de Protocoles est indisponible.") from error
    finally:
        sys.path.remove(checkout)
    return AnalysisLibrary


def execution_date(execution):
    report_date = execution.get("reportDate")
    if isinstance(report_date, str) and report_date:
        return report_date
    created = execution.get("createdAt")
    return created[:10] if isinstance(created, str) else ""


def producer(context, item):
    analysis_id, execution_id, _ = item["id"].split("/")
    execution = context._execution(analysis_id, execution_id)
    pack = execution.get("exportPack", "")
    return {
        "producerAnalysisId": analysis_id,
        "producerExecutionId": execution_id,
        "producerExportPack": pack if isinstance(pack, str) else "",
        "producerDate": execution_date(execution),
    }


def figure_data(root, context, analysis_id, item):
    path, _ = context.figure_files[(analysis_id, item["number"], "png")]
    with _file(root, path.relative_to(root).parts, MAX_FIGURE) as stream:
        data = stream.read(MAX_FIGURE + 1)
    return "data:image/png;base64," + b64encode(data).decode("ascii")


def read_analysis_outputs(root, slug, analysis_id, execution_id=None, object_id=None):
    root = Path(root).resolve()
    try:
        context = native_library()(root)._context(slug)
        detail = context.detail(analysis_id)
    except FileNotFoundError:
        raise KeyError("Les sorties de cette analyse sont introuvables.") from None
    current = detail["executionId"]
    if execution_id is not None and execution_id != current:
        raise KeyError("Cette exécution n’est pas la production courante de l’analyse.")
    result = {"linked": True, "executions": []}
    if not current:
        return result

    execution = context._execution(analysis_id, current)
    date = execution_date(execution)
    pack = detail["exportPack"]
    available = [("tables", item) for item in detail["tables"]]
    available.extend(("figures", item) for item in detail["figures"] if "png" in item)
    if object_id is None:
        items = []
        for kind, item in available:
            entry = {"id": item["id"], "kind": kind, "title": item["title"],
                     "number": item.get("displayNumber", item["number"]), **producer(context, item)}
            if "reference" in item:
                entry["reference"] = item["reference"]
            items.append(entry)
        result["executions"].append({"id": current, "date": date, "exportPack": pack,
                                     "version": detail["reportVersion"], "current": True, "items": items})
        return result

    selection = next(((kind, item) for kind, item in available if item["id"] == object_id), None)
    if selection is None:
        raise KeyError("Cette pièce ne fait pas partie des sorties importables de l’analyse.")
    kind, item = selection
    owner = producer(context, item)
    source = [f"Protocoles · {owner['producerAnalysisId']} / {owner['producerExecutionId']}"]
    if owner["producerExportPack"]:
        source.append("Export pack " + owner["producerExportPack"])
    output = {"id": object_id, "executionId": current, "exportPack": pack, "date": date, **owner}
    piece = {
        "title": item["title"],
        "source": " · ".join(source),
        "sourceLocator": item.get("reference") or object_id,
        "analysisOutput": output,
    }
    if kind == "tables":
        piece.update(headers=item["headers"], rows=item["rows"])
        piece, = checked_tables([piece])
    else:
        piece["data"] = figure_data(root, context, analysis_id, item)
        piece, = checked_figures([piece])
    return {"kind": kind, "piece": piece}

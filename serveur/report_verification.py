"""Vérifications déterministes des informations structurées du RAS."""

import json
import re


PROSE_COUNT = re.compile(r"\bn\s*=\s*([0-9]+(?:[ \u00a0\u202f][0-9]{3})*)(?![0-9.,])", re.IGNORECASE)
STATISTICAL_USE = re.compile(r"statisticalUse(?:[1-9]|1[0-6])")


def count(value):
    compact = re.sub(r"[ \u00a0\u202f]", "", value) if isinstance(value, str) else ""
    return int(compact) if re.fullmatch(r"[0-9]{1,16}", compact) else None


def read_list(value):
    try:
        result = json.loads(value)
    except (TypeError, ValueError):
        return []
    return result if isinstance(result, list) else []


def statistical_uses(fields):
    for key, value in fields.items():
        if not STATISTICAL_USE.fullmatch(key):
            continue
        try:
            record = json.loads(value)
        except (TypeError, ValueError, RecursionError):
            continue
        if isinstance(record, dict):
            yield {key: part.strip() for key, part in record.items() if isinstance(part, str)}


def verify_report(document):
    sections = document["sections"]
    fields = document.get("writingFields", {})
    study = document.get("studyStructure", {})
    issues = []

    def flag(section, message, level="warning", block=None):
        issues.append({"section": section, "message": message, "level": level, "block": block})

    def has_text(section, *keys):
        return sections.get(section, "").strip() or any(fields.get(section, {}).get(key, "").strip() for key in keys)

    def detail(row, key, fallback=""):
        value = row.get(key)
        return value.strip() if isinstance(value, str) and value.strip() else fallback

    if not has_text("objectif", "question") and not any(detail(row, "name") for row in study.get("questions", [])):
        flag("objectif", "Renseigner la question d’analyse.", "error")
    methods = list(statistical_uses(fields.get("methodes", {})))
    method_named = any(
        method.get("family") and method.get(
            "custom" if method["family"] == "specific" or method.get("technique") == "other" else "technique"
        )
        for method in methods
    )
    applied = study.get("applied", [])
    named_applied = any(detail(row, "method") or detail(row, "details") or
                        (detail(row, "status") == "notDone" and detail(row, "reason")) for row in applied)
    if not method_named and not named_applied and not has_text("methodes", "appliedMethod", "summaryMethod", "feasibilityMethod", "method", "otherMethod"):
        flag("methodes", "Préciser la méthode appliquée ou la raison pour laquelle elle n’a pas pu l’être.")
    for method in methods:
        if method.get("decision") == "changed" and not method.get("reason"):
            label = method.get("subject")
            message = f"Renseigner le motif de l’écart au plan pour « {label} »." if label else "Renseigner le motif de l’écart au plan."
            flag("methodes", message, "error")
    for row in applied:
        if detail(row, "status") in {"changed", "notDone", "added"} and not detail(row, "reason"):
            flag("methodes", "Renseigner le motif de la décision pour « " + detail(row, "name", "Méthode appliquée") + " ».", "error")

    population = fields.get("population", {})
    if population.get("populationLayout") == "2":
        initial, analysed, excluded = (count(population.get(key)) for key in ("initialCount", "analysedCount", "excludedCount"))
        if initial is not None and analysed is not None:
            exclusions = population.get("hasExclusions")
            excluded = 0 if exclusions == "no" else (excluded if exclusions == "yes" else None)
            if analysed > initial or (excluded is not None and initial != analysed + excluded):
                flag("population", "Les effectifs devraient se réconcilier s’ils portent sur le même périmètre et la même unité. Vérifiez les chiffres ou expliquez la différence.")

    results = fields.get("resultats", {})
    layout = read_list(results.get("blockPlan"))[:24]
    tables = document.get("tables", [])
    figures = document.get("figures", [])
    structured_outputs = {row["_id"]: row for row in study.get("outputs", [])}
    has_structured_result = False
    for row in structured_outputs.values():
        status = detail(row, "status")
        if status == "present" and any(detail(row, key) for key in ("finding", "estimate", "numerator", "evidence")):
            has_structured_result = True
            if not (detail(row, "evidence") and (detail(row, "sourceUrl") or detail(row, "execution"))):
                flag("resultats", "Préciser la preuve du résultat « " + detail(row, "name", "Sortie") + " ».")
        if status in {"missing", "notApplicable"}:
            has_structured_result |= bool(detail(row, "reason"))
            if not detail(row, "reason"):
                flag("resultats", "Indiquer le motif de couverture pour « " + detail(row, "name", "Sortie") + " ».", "error")
    for check in study.get("resultCountChecks", []):
        if check.get("comparison") != "same":
            continue
        left, right = count(check.get("textCount")), count(check.get("sourceCount"))
        if left is None or right is None:
            flag("resultats", "Renseigner les deux effectifs vérifiés pour « " + detail(check, "name", "Rapprochement") + " ».")
        elif left != right:
            label = detail(check, "name", "Rapprochement")
            flag("resultats", f"Les deux effectifs vérifiés diffèrent ({left} et {right}) pour « {label} ».", "error")
    legacy_results = bool(has_text("resultats", "finding", "unavailableReason") or sections.get("comparaisons", "").strip())
    has_results = has_structured_result or legacy_results
    table_start = figure_start = 0
    for index, sizes in enumerate(layout):
        if not isinstance(sizes, list) or len(sizes) != 2 or any(type(size) is not int or not 0 <= size <= 24 for size in sizes):
            flag("resultats", "Les pièces et les blocs enregistrés ne peuvent pas être associés. Relire les résultats.", "error")
            break
        table_count, figure_count = sizes
        pieces = tables[table_start:table_start + table_count] + figures[figure_start:figure_start + figure_count]
        table_start += table_count
        figure_start += figure_count
        pair = read_list(results.get(f"blockReperes{index // 2 + 1}"))
        notes = pair[index % 2] if len(pair) > index % 2 else None
        notes = {key: value.strip() for key, value in notes.items() if isinstance(value, str)} if isinstance(notes, dict) else {}
        prose = results.get(f"blockText{index + 1}", "").partition("\n")[2].strip()
        output_id = notes.get("studyOutputId")
        linked = structured_outputs.get(output_id, {})
        if output_id and not linked:
            flag("resultats", "La fiche associée au bloc est introuvable.", "error", index)
        coverage = detail(linked, "status") or notes.get("coverage")
        if not (prose or pieces or notes):
            continue
        has_results |= bool(prose or pieces or any(notes.get(key) for key in ("estimate", "denominators", "coverageReason")))
        if coverage not in ("present", "missing", "notApplicable"):
            flag("resultats", "Indiquer le statut de couverture du résultat.", block=index)
        if coverage in ("missing", "notApplicable") and not (detail(linked, "reason") or notes.get("coverageReason")):
            flag("resultats", "Indiquer le motif du statut de couverture.", "error", index)
        elif coverage == "missing":
            flag("resultats", "Le résultat est signalé comme manquant. Relire le motif et le périmètre.", block=index)
        elif coverage != "notApplicable":
            if not (notes.get("source") and notes.get("sourceLocator")) and not detail(linked, "evidence"):
                flag("resultats", "Préciser la sortie qui étaye le résultat et le repère où le vérifier.", block=index)
        for piece in pieces:
            if not (piece.get("source") and piece.get("sourceLocator")):
                title = piece.get("title", "") or "pièce sans titre"
                flag("resultats", f"Préciser la source et son repère pour « {title} ».", block=index)

        reported = notes.get("reportedCount")
        reference = notes.get("referenceCount")
        if reported or reference:
            left, right = count(reported), count(reference)
            if left is None or right is None:
                flag("resultats", "Renseigner les deux effectifs comparés en nombres entiers.", "error", index)
            elif left != right:
                flag("resultats", f"Le même effectif est indiqué à {left} dans le texte et à {right} dans la sortie.", "error", index)
            else:
                prose_counts = {count(value) for value in PROSE_COUNT.findall(prose)}
                if len(prose_counts) == 1 and left not in prose_counts:
                    flag("resultats", "L’effectif cité dans les repères diffère du seul « n = … » du texte. Vérifier qu’ils décrivent le même effectif.", block=index)
    if layout and (table_start != len(tables) or figure_start != len(figures)):
        flag("resultats", "Des pièces ne correspondent à aucun bloc enregistré.", "error")
    if not layout and (legacy_results or tables or figures):
        has_results = True
        flag("resultats", "Relire les résultats historiques et les rapprocher des sorties sources.")
    if not has_results:
        flag("resultats", "Renseigner un résultat ou documenter pourquoi il est indisponible.", "error")
    return issues

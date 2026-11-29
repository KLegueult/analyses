"""Charge des extraits publics MR-004 dans une base d'essai neuve et les relit."""

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from serveur.store import Store, checked_study_structure


CORPUS = Path(__file__).parent / "fixtures" / "mr004-corpus.json"
CATALOG = []

# Codes de l'éditeur associés à la mesure et à la méthode publiées.
ANALYSIS_TYPES = {
    "renho": ("proportion", "summary", "summary"),
    "iru": ("proportion", "summary", "summary"),
    "epoca": ("pairedDifference", "pairedWilcoxon", "comparison"),
    "aspergillose-greffe": ("oddsRatio", "conditionalLogistic", "comparison"),
    "dengue-reunion": ("accuracy", "diagnosis", "diagnostic"),
    "odiasp": ("agreement", "icc", "agreement"),
    "chc-survie-prediction": ("predictionPerformance", "predictionModel", "prediction"),
    "glycoger": ("proportion", "summary", "feasibility"),
    "onc-omop-indicateurs": ("algorithmAccuracy", "ruleValidation", "validation"),
    "mucormycose-emulation": ("hazardRatio", "cloneCensorWeight", "timeToEvent"),
}

EFFECTS = {
    "aspergillose-greffe": ("OR ajusté, antécédent d’insuffisance rénale", "4.13", "2.35", "7.24"),
    "dengue-reunion": ("Sensibilité de la définition OMS (%)", "64", "60", "67"),
    "odiasp": ("Coefficient de corrélation intraclasse avant correction", "0.971", "0.825", "0.989"),
    "mucormycose-emulation": ("Rapport des risques au repère J14", "0.80", "0.29", "1.99"),
}


def dossier_structure(study):
    study_id = study["id"]
    quantity, method, output_kind = ANALYSIS_TYPES[study_id]
    structure = {}

    def add(card, row_id, **values):
        row = {"_id": row_id, **values}
        structure.setdefault(card, []).append(row)
        return row

    def window(row_id, name, mode="civil", **values):
        return add("windows", row_id, name=name, mode=mode, **values)

    def population(row_id, name, unit="person", kind="analysed", **values):
        return add("populations", row_id, name=name, unit=unit, kind=kind, **values)

    def variable(row_id, name, definition, scale="binary", **values):
        return add("variables", row_id, name=name, definition=definition, scale=scale, **values)

    def flow(row_id, name, count, population_id="pop", unit="person", stage="analysed"):
        return add("flow", row_id, name=name, stage=stage, population=population_id,
                   unit=unit, countStatus="known", count=str(count), source=study["url"])

    profile = add("profile", "profile", family=study["family"], timing=study["timing"], origin="routine",
                  dependency=["individualMatching" if value == "matched" else value for value in study["dependency"]])
    add("clinicalContext", "context", topic=study["criterion"], population="pop", details=study["designRationale"])
    add("evidence", "publication", name="Publication originale", statement=study["evidence"],
        source=study["url"], status="confirmed")
    question = add("questions", "question", name=study["criterion"], intent=study["intent"], population="pop")
    criterion = add("criteria", "criterion", name=study["criterion"], scale=study["scale"], definition=study["criterion"],
                    construction="derived", variable="criterion-variable", window="window")
    variable("criterion-variable", study["criterion"], study["criterion"], study["scale"],
             window="window", roles=["outcome"], sources=["primary-source"])
    primary_window = window("window", "Cadre temporel publié", observedStart=study["window"])
    population("pop", "Population analysée dans la publication", study["unit"], definition=study["population"])
    flow("total", "Effectif indiqué pour la population de l’étude", study["reportedN"], unit=study["unit"])
    add("analysisSets", "reported-set", name="Ensemble de référence publié", population="pop",
        unit=study["unit"], count=str(study["reportedN"]), definition=study["population"], source=study["url"])
    add("sources", "primary-source", name="Données de soins décrites dans la publication", state="applied",
        population=study["source"], url=study["url"])
    add("methodSources", "study-publication", name="Publication et mention MR-004", kind="other",
        source="primary-source", url=study["url"], access="public", details=study["evidence"])
    add("variableSources", "source-criterion", name="Source du critère", variable="criterion-variable",
        sources=["primary-source"])
    analysis = add("analyses", "analysis", name="Analyse rapportée par les auteurs", question="question", population="pop",
                   criterion="criterion", window="window", quantity=quantity, planStatus="unavailable")
    add("applied", "publication-method", name="Méthode appliquée dans la publication", analysis="analysis",
        status="noPlan", method=method, population="pop", details=study["method"])

    def output(row_id, name, finding, measure, **values):
        content = {"population": "pop", "window": "window", **values}
        return add("outputs", row_id, name=name, origin="free", kind=output_kind, status="present",
                   analysis="analysis", applied="publication-method", finding=finding, measure=measure,
                   evidence=study["result"], sourceUrl=study["url"], **content)

    if study["intent"] not in {"prepare", "feasibility"}:
        question.update(criterion="criterion", window="window")
    output_values = {}
    if study_id in EFFECTS:
        measure, estimate, lower, upper = EFFECTS[study_id]
        output_values.update(estimate=estimate, lower=lower, upper=upper, confidence="95")
    else:
        measure = study["estimate"]

    if study_id == "renho":
        population("residents", "Résidents participant à la période P1", definition="Résidents d’EHPAD ayant consulté aux urgences en P1.")
        flow("people", "Résidents en P1", 1514, "residents")
        primary_window.update(observedStart="2019-04-01", observedEnd="2020-03-31", precision="day")
        add("surveyDesign", "survey", waves="single", moment="window")
        output_values.update(denominatorStage="analysed", denominator="2024", numerator="470", unit="passage")
        measure = "Passages attribués à un effet indésirable (%)"
        output_values["estimate"] = "23.2"
        output("residents-result", "Fréquence par résident en P1", "En P1, 409 des 1 514 résidents sont concernés.",
               "Résidents concernés (%)", population="residents", denominatorStage="analysed", denominator="1514",
               numerator="409", unit="personne", estimate="27.0")
    elif study_id == "iru":
        profile["centres"] = "multiple"
        primary_window.update(mode="relative", anchor="other", customAnchor="Début de la ventilation non invasive",
                              unit="hour", observedOffsetStart="0", observedOffsetEnd="1")
        primary_window.pop("observedStart")
        window("recruitment", "Inclusions de janvier 2024", phase="recruitment", observedStart="2024-01-15",
               observedEnd="2024-01-20", precision="day")
        window("j7", "Critères secondaires jusqu’à J7", mode="relative", anchor="other", customAnchor="Début de la ventilation non invasive",
               unit="day", observedOffsetStart="0", observedOffsetEnd="7")
        variable("intubation", "Intubation", "Intubation pendant l’intervalle de la définition de détérioration.", sources=["primary-source"])
        variable("presumed-intubation", "Critères présomptifs d’intubation", "Critères cliniques présomptifs selon la publication.", sources=["primary-source"])
        criterion.update(construction="composite", components=["intubation", "presumed-intubation"], combination="any")
        add("studyCentres", "network", name="Réseau français IRU", count="68", role="Services d’urgence")
        output_values.update(denominatorStage="analysed", denominator="198", numerator="81", unit="personne", estimate="41")
        measure = "Détérioration clinique à une heure (%)"
    elif study_id == "epoca":
        profile["centres"] = "multiple"
        add("temporalDesign", "temporal", mode="twoPoints", change="window", observations="same")
        window("previous-year", "Période Y − 1 de même durée", observedStart="Période correspondante de l’année précédant l’entrée EPOCA")
        for group_id, title, timeframe in [("before", "Période Y − 1", "previous-year"), ("after", "Période Y", "window")]:
            add("groups", group_id, name=title, kind="time", population="pop", time=timeframe)
        question.update(groups=["before", "after"], comparison="repeated")
        analysis.update(groups=["before", "after"], contrast="Comparaison des mêmes 120 personnes sur deux périodes de durée égale")
        output_values.update(denominatorStage="pairs", denominator="120", unit="personne avec deux périodes")
    elif study_id == "aspergillose-greffe":
        profile["centres"] = "multiple"
        population("source", "Population source de greffés", kind="source", definition="Greffés hépatiques dans les centres et la période de la publication.")
        add("caseControlDesign", "matched-design", sourcePopulation="source", index="index", controlOrigin="nested")
        window("index", "Diagnostic ou pseudo-date à délai apparié", mode="relative", anchor="intervention", phase="eligibility",
               change="La date index du témoin est établie au même délai après sa greffe que celle du cas après la sienne.")
        add("matching", "matching", method="individual", observedRatio="1:1",
            tolerance="Témoin issu de la population source, avec pseudo-date alignée sur le délai du cas depuis sa greffe.")
        for group_id, label in [("cases", "Cas d’aspergillose"), ("controls", "Témoins appariés")]:
            add("groups", group_id, name=label, kind="case" if group_id == "cases" else "control", population="source")
        flow("source-count", "Greffés dans la population source", 14332, "source", stage="candidate")
        variable("renal-history", "Antécédent d’insuffisance rénale chronique", "Antécédent étudié comme facteur associé.", roles=["exposure"], sources=["primary-source"])
        question.update(groups=["cases", "controls"], exposure="renal-history")
        analysis.update(groups=["cases", "controls"], exposures=["renal-history"])
        output_values["estimateKind"] = "adjusted"
    elif study_id == "dengue-reunion":
        profile["centres"] = "single"
        population("eligible", "Personnes avec définition OMS renseignée", kind="included")
        flow("eligible", "Définition OMS renseignée", 1662, "eligible", stage="included")
        window("symptoms", "Évaluation dans les cinq premiers jours", mode="relative", anchor="other", unit="day",
               customAnchor="Début des symptômes", observedOffsetStart="0", observedOffsetEnd="5")
        variable("index-test", "Définition OMS 2009 de dengue probable", "Définition clinique évaluée contre le résultat RT-PCR.", sources=["primary-source"])
        variable("reference-test", "RT-PCR dengue", "Résultat RT-PCR utilisé comme standard de référence.", sources=["primary-source"],
                 unobserved="Résultat de référence indisponible pour une partie des personnes.")
        question.update(indexTest="index-test", referenceTest="reference-test", condition="Dengue", window="symptoms")
        output("specificity", "Spécificité publiée", "Estimation pour la définition OMS initiale sur les personnes avec référence.",
               "Spécificité de la définition OMS (%)", estimate="57", lower="52", upper="61", confidence="95")
    elif study_id == "odiasp":
        profile["centres"] = "single"
        profile["repeatIdentifier"] = "Deux segmentations de la même image index, sans mesure à une autre date."
        population("images", "Images du sous-échantillon de validation", "sample",
                   definition="Une image index comparée par segmentation automatique et manuelle.")
        structure["flow"][0].update(population="images", unit="sample", name="Images évaluées dans le sous-échantillon")
        structure["analysisSets"][0].update(population="images", unit="sample", definition="Sous-échantillon de 674 images.")
        question["population"] = "images"
        variable("odiasp-auto", "Segmentation ODIASP", "Surface musculaire L3 en cm² mesurée automatiquement.", "continuous", sources=["primary-source"])
        variable("odiasp-manual", "Segmentation manuelle", "Surface musculaire L3 en cm² mesurée manuellement.", "continuous", sources=["primary-source"])
        question.update(comparedMeasures=["odiasp-auto", "odiasp-manual"], measurementConditions=profile["repeatIdentifier"])
        analysis["population"] = structure["applied"][0]["population"] = "images"
        output_values.update(population="images", denominator="674", unit="image")
        output("bias-corrected", "Accord après correction du biais systématique", "ICC de la même comparaison après correction.",
               "Coefficient de corrélation intraclasse", population="images", estimate="0.984", lower="0.982", upper="0.986", confidence="95")
    elif study_id == "chc-survie-prediction":
        profile["centres"] = "multiple"
        population("development", "Jeu de développement")
        population("validation", "Jeu indépendant de validation externe")
        flow("development", "Patients du développement", 663, "development")
        flow("validation", "Patients de validation externe", 59, "validation")
        variable("recurrence", "Première récidive", "Première récidive du carcinome hépatocellulaire après chirurgie.", sources=["primary-source"])
        variable("death", "Décès", "Décès pendant la période de suivi après chirurgie.", sources=["primary-source"])
        criterion.update(event="Première récidive ou décès", unit="mois", construction="composite",
                         combination="any", components=["recurrence", "death"])
        question.update(prediction="compare", evaluation="Développement sur 663 patients et validation externe sur 59 patients.")
        add("models", "cox", name="Modèle de Cox", mode="single", criterion="criterion", population="validation")
        add("models", "forest", name="Forêt de survie aléatoire", mode="compare", reference="cox", criterion="criterion",
            population="validation", evaluation="C-index et AUC dépendante du temps sur le jeu indépendant.")
        add("appliedMissing", "missing", name="Imputation multiple des prédicteurs", analysis="analysis", strategy="imputation",
            population="development", details="Imputation des prédicteurs admissibles et pas du critère.")
        output_values.update(population="validation", denominator="59", unit="personne", estimate="0.817",
                             validation="Validation externe de la forêt pré et postopératoire. L’AUC moyenne dépendante du temps est de 0,863.")
        measure = "C-index de la forêt de survie"
    elif study_id == "glycoger":
        population("screened", "Patients présélectionnés", kind="source")
        flow("screened", "Présélectionnés", 57, "screened", stage="candidate")
        question.update(feasibility="completeness", decisionRule="Activité du capteur au moins égale à 70 % du temps.",
                        deliverable="Poursuite du capteur et activité sur le séjour")
        output_values.update(denominatorStage="included", denominator="52", numerator="40", unit="personne", estimate="77")
        measure = "Activité du capteur au moins égale à 70 % (%)"
        output("continuation", "Poursuite de la mesure continue", "46 personnes sur 52 ont poursuivi la mesure pendant le séjour.",
               "Nombre ayant poursuivi", denominatorStage="included", numerator="46", denominator="52", unit="personne")
    elif study_id == "onc-omop-indicateurs":
        profile["centres"] = "multiple"
        population("validation", "Échantillon de dossiers 2023 revu manuellement")
        structure["flow"][0]["name"] = "Population chirurgicale de l’AP-HP"
        add("sources", "pathology", name="Comptes rendus anatomopathologiques", kind="chart", state="applied",
            system="Codes ADICAP")
        add("sources", "procedures", name="Actes CCAM", kind="administrative", state="applied")
        add("sourceAssemblies", "source-link", name="Croisement des actes et données anatomopathologiques", kind="linked",
            sources=["procedures", "pathology"], unit="Personne")
        variable_sources = structure["variableSources"][0]
        variable_sources.update(sources=["procedures", "pathology"], reconciliation="priority",
                                discordance="L’étude documente une priorité entre sources et la date de substitution.")
        question.update(preparation="merge", decisionRule="Comparer la détection automatisée à une revue manuelle des dossiers.")
        analysis.update(evaluationSample="validation", validation="Échantillon aléatoire de dossiers en 2023, avec revue de référence.")
        output_values.update(population="validation", estimate="84")
        measure = "Exactitude de la règle CCAM et ADICAP (%)"
        output("ccam-only", "Exactitude de la règle CCAM seule", "Exactitude de 65 % sur l’échantillon de validation.",
               "Exactitude (%)", population="validation", estimate="65")
    elif study_id == "mucormycose-emulation":
        population("source", "Cohorte source de cas pulmonaires", kind="source")
        flow("source", "Cas pulmonaires dans la cohorte source", 94, "source", stage="candidate")
        window("grace", "Fenêtre de grâce de sept jours", mode="relative", anchor="other", unit="day", observedOffsetStart="0",
               observedOffsetEnd="7", customAnchor="Repère d’éligibilité à J14 de traitement")
        primary_window.update(mode="event", anchor="other", customAnchor="Repère d’éligibilité à J14 de traitement", unit="day",
                              observedOffsetStart="0", observedEventEnd="Horizon de 180 jours. Censure lors d’une déviation de stratégie dans l’émulation.")
        primary_window.pop("observedStart")
        question.update(causalFramework="targetTrial", indexWindow="window",
                        emulation="Comparaison de deux stratégies de durée. Éligibilité à J14, grâce de sept jours et horizon de 180 jours.")
        criterion.update(event="Décès", unit="jour", censoring="Clonage des observations et censure lors d’une déviation de stratégie.")
        analysis.update(timeOrigin="Repère d’éligibilité à J14", censoring="Censure à la déviation et pondération inverse de la probabilité de censure.")
        output_values["estimateKind"] = "adjusted"

    output("main", "Résultat documenté", study["result"], measure, **output_values)
    return structure


def blocks(study, structure):
    writing = {}
    outputs = structure["outputs"]
    writing["blockPlan"] = json.dumps([[0, 0] for _ in outputs])
    reperes = []
    for index, output in enumerate(outputs, start=1):
        text = [output["finding"]]
        if output["_id"] == "main":
            text.append(study["estimate"])
        writing[f"blockText{index}"] = output["name"] + "\n" + "\n".join(text)
        reperes.append({"studyOutputId": output["_id"], "coverage": "present", "source": study["url"],
                        "sourceLocator": output["evidence"][:512]})
    for index in range(0, len(reperes), 2):
        writing[f"blockReperes{index // 2 + 1}"] = json.dumps(reperes[index:index + 2], ensure_ascii=False)
    return writing


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def trial(database, corpus):
    os.close(os.open(database, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    store = Store(database)
    project_id = store.project_create("Recette locale MR-004, résultats agrégés publics", None, CATALOG)["id"]
    for study in corpus:
        study_id = study["id"]
        analysis_id = store.analysis_create(project_id, study["title"], CATALOG)["id"]
        initial = store.report_get(project_id, analysis_id, CATALOG)
        earlier = "Version de référence de la recette. Les résultats sont transcrits depuis la publication."
        initial["sections"]["contexte"] = earlier
        initial.pop("studyStructure", None)
        version_one = store.report_save(project_id, analysis_id, initial, CATALOG)["revision"]

        draft = store.report_get(project_id, analysis_id, CATALOG)
        structure = dossier_structure(study)
        block_fields = blocks(study, structure)
        draft["studyStructure"] = structure
        draft["writingFields"]["resultats"] = block_fields
        saved = store.report_save(project_id, analysis_id, draft, CATALOG)
        version_two = saved["revision"]
        check(version_two == version_one + 1, f"{study_id}: révision structurée non créée")
        loaded = store.report_get(project_id, analysis_id, CATALOG)
        check(loaded["studyStructure"] == checked_study_structure(structure), f"{study_id}: différence à la relecture des fiches")
        check(loaded["writingFields"]["resultats"] == block_fields, f"{study_id}: blocs ou références différents à la relecture")
        check(loaded["sections"]["contexte"] == earlier, f"{study_id}: section précédente perdue")

        legacy_payload = dict(loaded)
        legacy_payload.pop("studyStructure")
        legacy_payload["sections"] = {"discussion": "Relecture depuis un client qui ne transmet pas les fiches structurées."}
        legacy_saved = store.report_save(project_id, analysis_id, legacy_payload, CATALOG)
        check(legacy_saved["revision"] == version_two + 1, f"{study_id}: révision du client précédent non créée")
        check(legacy_saved["studyStructure"] == loaded["studyStructure"], f"{study_id}: fiches perdues depuis le client précédent")
        check(legacy_saved["sections"]["contexte"] == earlier, f"{study_id}: rubrique non envoyée effacée")
        old = store.report_get(project_id, analysis_id, CATALOG, revision=version_one)
        snapshot = store.report_get(project_id, analysis_id, CATALOG, revision=version_two)
        check(old["studyStructure"] == {} and old["sections"]["contexte"] == earlier, f"{study_id}: ancienne version altérée")
        check(snapshot["studyStructure"] == loaded["studyStructure"] and snapshot["sections"]["discussion"] == "",
              f"{study_id}: la révision structurée a suivi l’écriture ultérieure")
        print(f"{study_id}\t{analysis_id}\t{len(structure)} fenêtres\t{len(structure['outputs'])} sorties\trév. {version_one}/{version_two}/{legacy_saved['revision']}")
    print(f"Recette MR-004 validée : {len(corpus)} dossiers. Projet {project_id}. Base : {database}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True, help="Chemin d’une base SQLite qui n’existe pas encore.")
    parser.add_argument("--partial", action="store_true", help="Permet de tester un corpus intermédiaire de moins de dix études.")
    args = parser.parse_args()
    corpus = json.loads(CORPUS.read_text(encoding="utf-8"))
    ids = [study["id"] for study in corpus]
    if not 0 < len(ids) <= 10 or len(ids) != len(set(ids)) or (not args.partial and len(ids) != 10):
        parser.error("Le corpus doit contenir dix études distinctes, sauf en mode --partial.")
    dois = {study["doi"].strip().casefold() for study in corpus}
    if "" in dois or len(dois) != len(corpus):
        parser.error("Chaque dossier doit correspondre à une publication distincte.")
    if not all(study["url"].startswith("https://") and "mr-004" in study["evidence"].casefold().replace("–", "-")
               for study in corpus):
        parser.error("Chaque étude doit documenter la déclaration MR-004 et son lien public.")
    try:
        trial(args.database, corpus)
    except FileExistsError:
        parser.error(f"La base existe déjà : {args.database}")


if __name__ == "__main__":
    main()

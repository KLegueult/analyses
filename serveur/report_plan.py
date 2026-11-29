"""Plan de rédaction commun et repères vérifiables du protocole lié."""


# Les rubriques de méthode suivent l’ordre des items 4 à 12 de STROBE.
BASE_SECTIONS = {
    "contexte": (
        "Rationnel scientifique",
        "Présenter le contexte scientifique et justifier la question étudiée.",
    ),
    "objectif": (
        "Objectif",
        "Énoncer l’objectif et préciser le type d’analyse.",
    ),
    "design": (
        "Design",
        "Présenter le schéma de l’étude et les éléments essentiels de l’analyse, notamment le critère et la comparaison.",
    ),
    "cadre": (
        "Cadre et calendrier",
        "Préciser les lieux et les dates de recrutement, d’exposition, de suivi et de recueil des données.",
    ),
    "population": (
        "Participants",
        "Décrire l’unité d’analyse, les critères d’éligibilité et la sélection des participants.",
    ),
    "variables": (
        "Variables",
        "Définir les critères de jugement, les expositions, les prédicteurs et les facteurs de confusion ou de modification d’effet.",
    ),
    "mesures": (
        "Sources et mesures",
        "Documenter les sources de données, les modalités de mesure et leur comparabilité entre les groupes.",
    ),
    "biais": (
        "Biais",
        "Décrire les mesures prises pour limiter les principaux risques de biais.",
    ),
    "tailleEtude": (
        "Taille de l’étude",
        "Expliquer comment la taille de l’étude a été déterminée.",
    ),
    "variablesQuantitatives": (
        "Variables quantitatives",
        "Indiquer le traitement des variables quantitatives et justifier les regroupements retenus.",
    ),
    "methodes": (
        "Méthodes statistiques",
        "Préciser les méthodes, les ajustements, les données manquantes et les analyses complémentaires.",
    ),
    "resultats": (
        "Population décrite et résultats par question",
        "Présenter les effectifs, les données manquantes, les estimations et leur incertitude. Insérer les tableaux et figures disponibles.",
    ),
    "comparaisons": (
        "Comparaisons complémentaires",
        "Pour chaque analyse complémentaire ou de sensibilité, décrire ce qui change et reprendre les résultats disponibles.",
    ),
    "resume": (
        "Résumé de l’analyse",
        "Synthèse facultative des faits rapportés.",
    ),
    "discussion": (
        "Discussion et limites",
        "Préciser, si utile, les limites qui conditionnent la lecture des résultats.",
    ),
    "conclusion": (
        "Conclusion",
        "Si elle est utile, formuler une conclusion compatible avec la question, la population et l’incertitude observée.",
    ),
    "annexeResultats": (
        "A. Résultats détaillés",
        "Rassembler les résultats détaillés par question, avec leurs effectifs et les renvois depuis le rapport.",
    ),
    "annexes": (
        "B. Méthodologie et références",
        "Rassembler les méthodes complètes, les sources, les amendements et les références utiles à la lecture.",
    ),
}

_PROTOCOL_REFERENCES = {
    "contexte": (
        ("background", "Contexte scientifique (2.1)"),
    ),
    "objectif": (
        ("question", "Question de recherche de l’étude (2.2)"),
        ("hypothesis", "Hypothèse de l’étude (2.2)"),
        ("mainObjective", "Objectif principal de l’étude (3.1)"),
        ("otherObjectives", "Objectifs secondaires et exploratoires de l’étude (3.2)"),
    ),
    "design": (
        ("studyDesign", "Schéma et chronologie de l’étude"),
        ("groups", "Groupes et comparateurs prévus (4.3)"),
        ("mainOutcome", "Critère principal de l’étude (3.3)"),
        ("mainTimepoint", "Échéance du critère principal (3.3)"),
        ("estimand", "Paramètre cible de l’étude (3.5)"),
    ),
    "cadre": (
        ("centres", "Centres de l’étude (1.1)"),
        ("plannedFollowup", "Suivi et calendrier prévus (5.5 et 7.1)"),
    ),
    "population": (
        ("unit", "Unité principale d’analyse prévue (4.2)"),
        ("population", "Population cible et source (5.1)"),
        ("eligibility", "Critères d’éligibilité (5.2)"),
        ("sampling", "Échantillonnage prévu (5.4)"),
        ("analysisSets", "Populations d’analyse prévues (10.2)"),
    ),
    "variables": (
        ("otherOutcomes", "Critères secondaires de l’étude (3.4)"),
        ("plannedVariableDefinitions", "Variables et définitions prévues (9.2)"),
        ("caseDefinition", "Définition opérationnelle du cas (9.3)"),
    ),
    "mesures": (
        ("dataSources", "Sources de données prévues (9.1)"),
    ),
    "biais": (
        ("plannedBiases", "Biais anticipés et prévention prévue (4.6)"),
    ),
    "tailleEtude": (
        ("plannedSampleSize", "Effectif prévu et hypothèses (10.1)"),
    ),
    "methodes": (
        ("mainAnalysis", "Méthode ou modèle principal prévu (10.3)"),
        ("confidence", "Niveau des intervalles d’incertitude (10.3)"),
        ("adjustments", "Ajustements prévus (10.5)"),
        ("missingStrategy", "Stratégie prévue pour les données manquantes (10.6)"),
        ("secondaryAnalyses", "Analyses secondaires et multiplicité (10.4)"),
        ("sensitivity", "Analyses de sensibilité prévues (10.7)"),
    ),
    "annexes": (
        ("plannedSoftware", "Logiciels prévus (10.9)"),
        ("analysisPlanDate", "Date du plan d’analyse statistique (10.9)"),
    ),
}

_ANALYSIS_REFERENCES = {
    "objectif": (
        ("objective", "Objectif de l’analyse"),
        ("category", "Catégorie"),
        ("tags", "Étiquettes enregistrées"),
        ("progress", "Avancement enregistré"),
        ("protocolVersion", "Version du protocole citée"),
        ("sections", "Sections citées"),
    ),
    "population": (("population", "Population indiquée"),),
    "methodes": (("method", "Méthode indiquée"),),
    "resultats": (("expectedOutputs", "Sorties attendues"),),
    "annexes": (("amendmentReference", "Référence de l’amendement indiqué"),),
}

_CATEGORIES = {
    "preparation": "Préparation", "feasibility": "Faisabilité", "descriptive": "Descriptive",
    "primary": "Principale", "secondary": "Secondaire",
}
_TAGS = {"sensitivity": "Sensibilité", "exploratory": "Exploratoire", "subgroup": "Sous-groupe", "validation": "Validation"}
_PROGRESS = {
    "planned": "Prévue", "in-progress": "En cours", "to-review": "À relire",
    "validated": "Validée", "not-feasible": "Non réalisable",
}


def reframe(plan):
    """Présente un plan déjà enregistré dans la nouvelle structure, avec ses références figées."""
    if not plan or "sections" not in plan:
        return plan
    previous = {section["key"]: section for section in plan["sections"]}
    if tuple(previous) == tuple(BASE_SECTIONS):
        return plan
    protocol_sections = {field: key for key, references in _PROTOCOL_REFERENCES.items()
                         for field, _ in references}
    grouped = {key: [] for key in BASE_SECTIONS}
    for key, section in previous.items():
        for reference in section.get("references", []):
            destination = protocol_sections.get(reference["key"], key)
            grouped.setdefault(destination, []).append(reference)

    sections = []
    for key, (label, hint) in BASE_SECTIONS.items():
        ordering = ["analysis" + field[0].upper() + field[1:] for field, _ in _ANALYSIS_REFERENCES.get(key, ())]
        ordering.extend(field for field, _ in _PROTOCOL_REFERENCES.get(key, ()))
        positions = {field: index for index, field in enumerate(ordering)}
        references = sorted(grouped[key], key=lambda ref: positions.get(ref["key"], len(positions)))
        sections.append({**previous.get(key, {}), "key": key, "label": label, "hint": hint, "references": references})
    sections.extend({**section, "references": grouped.get(key, [])}
                    for key, section in previous.items() if key not in BASE_SECTIONS)
    return {**plan, "sections": sections}


def build(source, analysis):
    """Le plan guide la rédaction. Il ne préremplit aucun résultat."""
    fields = source.get("protocolFields", {})
    protocol = {
        "title": fields.get("title", ""),
        "acronym": fields.get("acronym", ""),
        "reference": fields.get("protocolId", ""),
        "version": fields.get("version", ""),
        "date": fields.get("date", ""),
    }
    protocol_values = {**fields, **source.get("reportFields", {})}
    facts = analysis.get("reportFacts", {})
    analysis_values = {
        **facts,
        "category": _CATEGORIES.get(facts.get("category"), ""),
        "tags": ", ".join(_TAGS[tag] for tag in facts.get("tags", []) if tag in _TAGS),
        "progress": _PROGRESS.get(facts.get("progress"), ""),
    }

    sections = []
    for key, (label, hint) in BASE_SECTIONS.items():
        references = [
            {"key": "analysis" + field[0].upper() + field[1:],
             "label": "Fiche d’analyse · " + title, "value": analysis_values[field]}
            for field, title in _ANALYSIS_REFERENCES.get(key, ()) if analysis_values.get(field)
        ]
        references.extend(
            {"key": field, "label": "Protocole · " + title, "value": protocol_values[field]}
            for field, title in _PROTOCOL_REFERENCES.get(key, ()) if protocol_values.get(field)
        )
        sections.append({"key": key, "label": label, "hint": hint, "references": references})
    return {"protocol": protocol, "sections": sections}

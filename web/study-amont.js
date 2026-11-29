(() => {
  "use strict";

  const field = (key, label, type, extra = {}) => ({key, label, type, ...extra});
  const text = (key, label, extra) => field(key, label, "text", extra);
  const area = (key, label, extra) => field(key, label, "area", extra);
  const choose = (key, label, options, extra) => field(key, label, "select", {options, ...extra});
  const multi = (key, label, options, extra) => field(key, label, "multi", {options, ...extra});
  const number = (key, label, extra) => field(key, label, "number", extra);
  const ref = (key, label, target, extra) => field(key, label, "ref", {target, ...extra});
  const url = (key, label, extra) => field(key, label, "url", extra);
  const named = label => text("name", label, {required:true});
  const is = (key, ...allowed) => row => allowed.includes(row[key]);
  const alreadyDocumented = (value, original) => typeof original === "string" && original.trim() &&
    (!value || (typeof value === "string" && value.trim() === original.trim()));
  const criterionOwnValue = (key, ...scales) => (row, ctx) => {
    const variable = ctx.get("variables", row.variable);
    return row.construction !== "source" || (scales.length > 0 && !scales.includes(variable.scale)) ||
      !alreadyDocumented(row[key], variable[key]);
  };
  const checkQuestion = (row, ctx) => ctx.get("questions", row.question);
  const checkKind = (row, ctx) => row.kind || checkQuestion(row, ctx).intent;
  const checkOwnValue = (row, ctx, key, originalKey) => {
    const question = checkQuestion(row, ctx);
    return question.intent !== checkKind(row, ctx) || !alreadyDocumented(row[key], question[originalKey]);
  };
  const matchingFromDesign = ctx => {
    const selected = ctx.one("profile").dependency ?? [];
    const individual = selected.includes("individualMatching"), frequency = selected.includes("frequencyMatching");
    return individual === frequency ? "" : individual ? "individual" : "frequency";
  };
  const matchingIs = (...methods) => (row, ctx) => methods.includes(row.method || matchingFromDesign(ctx));
  const withFamily = (...allowed) => ctx => allowed.includes(ctx.family || ctx.one("profile").family);
  const hasIntent = (...allowed) => ctx => ctx.rows("questions").some(row => allowed.includes(row.intent)) || allowed.includes(ctx.intent);
  const forIntent = (...allowed) => (_row, ctx) => hasIntent(...allowed)(ctx);
  const other = ["other", "Autre à préciser"];
  const undocumented = ["undocumented", "Non documenté"];
  const units = [["person", "Personne"], ["stay", "Séjour"], ["visit", "Visite"], ["sample", "Lésion ou prélèvement"],
    ["centre", "Centre ou grappe"], other];
  const anchors = [["enrolment", "Inclusion"], ["admission", "Admission"], ["intervention", "Intervention"],
    ["exposure", "Exposition"], ["discharge", "Sortie"], ["visit", "Visite ou mesure"], ["allocation", "Allocation"], other];
  const intentions = [["describe", "Décrire"], ["compare", "Comparer"], ["association", "Étudier une association"],
    ["causal", "Estimer un effet causal"], ["predict", "Prédire"], ["diagnostic", "Évaluer un test"], ["agreement", "Évaluer l’accord entre mesures"],
    ["sensitivity", "Évaluer la robustesse"], ["feasibility", "Évaluer la faisabilité"], ["prepare", "Préparer les données"]];
  const sensitivities = [["population", "Population"], ["criterion", "Définition du critère"], ["window", "Fenêtre"],
    ["method", "Méthode"], ["adjustment", "Ajustement"], ["missing", "Données manquantes"], ["assumption", "Hypothèse"], other];
  const feasibility = [["availability", "Disponibilité des champs"], ["completeness", "Complétude"],
    ["size", "Effectif exploitable"], ["linkage", "Qualité du rapprochement"], ["recruitment", "Recrutement ou suivi"], other];
  const preparation = [["assemble", "Constituer le jeu"], ["consistency", "Contrôler la cohérence"], ["merge", "Rapprocher les sources"],
    ["deduplicate", "Dédupliquer"], ["recode", "Recoder"], ["completeness", "Contrôler la complétude"], other];
  const shapes = [["binary", "Événement binaire"], ["nominal", "Catégorie nominale"], ["ordinal", "Catégorie ordinale"],
    ["continuous", "Valeur continue"], ["count", "Comptage"], ["time", "Délai jusqu’à un événement"]];
  const scientific = ["describe", "compare", "association", "causal", "predict", "diagnostic", "agreement", "sensitivity"];
  const selectionModes = [["exhaustive", "Ensemble des éligibles"], ["consecutive", "Recrutement consécutif"],
    ["simple", "Tirage aléatoire simple"], ["stratified", "Tirage stratifié"], ["cluster", "Tirage en grappes"],
    ["targeted", "Sélection ciblée"], ["convenience", "Échantillon disponible"], other, undocumented];
  const stages = ctx => {
    const byFamily = {
      cohort:[["candidate", "Identifiés"], ["eligible", "Éligibles"], ["included", "Inclus"], ["followed", "Suivis"],
        ["event", "Événements"], ["censored", "Censurés"]],
      crossSectional:[["frame", "Base de sondage"], ["eligible", "Éligibles"], ["invited", "Invités"], ["included", "Inclus"],
        ["responded", "Répondants"], ["measured", "Mesurés"]],
      caseControl:[["candidate", "Identifiés"], ["eligible", "Éligibles"], ["included", "Inclus"]],
      trial:[["eligible", "Éligibles"], ["assigned", "Assignés"], ["treated", "Intervention reçue"], ["followed", "Suivis"]],
      beforeAfter:[["before", "Observés avant"], ["after", "Observés après"], ["paired", "Observés aux deux périodes"]],
    };
    const matched = ctx.one("matching").method === "individual" || ctx.one("profile").dependency?.includes("individualMatching");
    return [...(byFamily[ctx.family || ctx.one("profile").family] ?? [["candidate", "Identifiés"], ["included", "Inclus"]]),
      ...(matched ? [["matched", "Après appariement"], ["unmatched", "Non appariés"]] : []),
      ...(hasIntent("diagnostic")(ctx) ? [["tested", "Test index réalisé"], ["verified", "Référence diagnostique disponible"]] : []),
      ["analysed", "Analysés"], ["excluded", "Exclus"], ["unavailable", "Non évaluables"], other];
  };

  Object.assign(window.studyCards ??= {}, {
    contexte:[
      {id:"clinicalContext", label:"Problème étudié", fields:[
        choose("kind", "Nature du problème", [["event", "Événement de santé"], ["care", "Traitement ou parcours"],
          ["measure", "Test ou mesure"], ["data", "Qualité ou disponibilité des données"], other]),
        text("topic", "Problème étudié", {required:true}), ref("population", "Population concernée", "populations"),
        area("details", "Contexte dans lequel le problème se pose"),
      ]},
      {id:"practicalPurpose", label:"Enjeu pratique", fields:[
        choose("purpose", "Finalité", [["burden", "Estimer une charge"], ["risk", "Repérer un risque"],
          ["compare", "Comparer des pratiques"], ["followUp", "Guider le suivi"], ["decision", "Éclairer une décision"],
          ["transfer", "Évaluer la transférabilité"], ["data", "Vérifier la disponibilité des données"], other]),
        text("audience", "Destinataire de la réponse"), area("decision", "Décision ou usage attendu"),
      ]},
      {id:"evidence", label:"Connaissances disponibles", repeat:true, fields:[
        named("Intitulé du constat"), choose("kind", "Type de constat", [["consistent", "Résultats convergents"],
          ["discordant", "Résultats discordants"], ["population", "Population peu étudiée"],
          ["measurement", "Incertitude sur une mesure"], ["local", "Données locales à confirmer"], other]),
        area("statement", "Constat documenté"), text("scope", "Population ou périmètre"),
        url("source", "Référence"), area("alternative", "Résultat ou contexte à rapprocher", {when:is("kind", "discordant")}),
        url("alternativeSource", "Référence du second résultat", {when:is("kind", "discordant")}),
        choose("status", "État de la référence", [["confirmed", "Vérifiée"], ["pending", "À sourcer"]], {internal:true}),
      ]},
      {id:"studySituation", label:"Situation de l’étude", fields:[
        choose("basis", "Contexte retenu", [["reference", "Reprendre Participants et Cadre"], ["specific", "Contexte propre à cette analyse"]]),
        ref("population", "Population", "populations", {when:is("basis", "reference")}),
        ref("site", "Lieu de l’étude", "settings", {when:is("basis", "reference")}),
        text("specificPopulation", "Population ou unité propre", {when:is("basis", "specific")}),
        text("specificSite", "Lieu propre", {when:is("basis", "specific")}),
        area("particularity", "Particularités de la situation étudiée"), url("parentStudy", "Référence à l’étude d’origine, si applicable"),
      ]},
      {id:"rationale", label:"Justification de l’analyse", fields:[
        choose("angle", "Incertitude à éclaircir", [["frequency", "Fréquence mal connue"], ["discordance", "Résultats discordants"],
          ["population", "Population peu étudiée"], ["measurement", "Mesure ou définition incertaine"],
          ["practice", "Décision opérationnelle"], other]),
        ref("evidence", "Constats à reprendre", "evidence", {multiple:true}),
        area("gap", "Information qui manque dans ce périmètre", {required:true}), ref("question", "Question associée", "questions"),
      ]},
    ],
    objectif:[
      {id:"questions", label:"Formuler l’objectif", repeat:true, fields:[
        named("Question d’analyse"), choose("intent", "Intention", intentions, {required:true}),
        choose("role", "Place dans le plan", [["primary", "Principale"], ["secondary", "Secondaire"], ["exploratory", "Exploratoire"]]),
        ref("population", "Population de la question", "populations"),
        ref("criterion", "Critère ou indicateur", "criteria", {when:is("intent", ...scientific)}),
        ref("window", "Moment ou fenêtre de l’évaluation", "windows", {when:is("intent", ...scientific)}),
        ref("groups", "Groupes à étudier", "groups", {multiple:true, when:is("intent", "compare", "causal", "association")}),
        choose("description", "Quantité descriptive", (_row, ctx) => [["profile", "Profil"], ["frequency", "Fréquence"],
          ["distribution", "Distribution"], ["change", "Évolution"], ...(withFamily("cohort", "trial", "beforeAfter")(ctx)
            ? [["risk", "Risque cumulé"], ["rate", "Taux en personne-temps"]] : [])], {when:is("intent", "describe")}),
        choose("comparison", "Type de comparaison", [["independent", "Groupes indépendants"], ["matched", "Groupes appariés"],
          ["repeated", "Mêmes unités à plusieurs temps"], ["arms", "Bras de l’étude"], ["stratified", "Description stratifiée"]], {when:is("intent", "compare")}),
        ref("exposure", "Exposition étudiée", "variables", {when:is("intent", "association", "causal")}),
        area("contrast", "Comparaison, référence ou mesure recherchée", {when:is("intent", "compare", "association", "causal")}),
        choose("causalFramework", "Cadre de l’estimation causale", [["observational", "Analyse observationnelle"],
          ["trial", "Analyse d’un essai"], ["targetTrial", "Émulation d’un essai cible"], other], {when:is("intent", "causal")}),
        ref("indexWindow", "Début du suivi et horizon", "windows", {when:is("intent", "causal")}),
        area("intercurrent", "Événements intercurrents ou concurrents pertinents", {when:is("intent", "causal")}),
        area("emulation", "Essai cible et transposition aux données", {when:row => row.intent === "causal" && row.causalFramework === "targetTrial"}),
        choose("prediction", "Objectif de prédiction", [["develop", "Développer"], ["evaluate", "Évaluer"],
          ["update", "Mettre à jour"], ["compare", "Comparer plusieurs modèles"]], {when:is("intent", "predict")}),
        ref("predictors", "Prédicteurs disponibles au moment d’usage", "variables", {multiple:true, when:is("intent", "predict")}),
        area("evaluation", "Jeux de développement ou d’évaluation et horizon", {when:is("intent", "predict")}),
        ref("indexTest", "Test index", "variables", {when:is("intent", "diagnostic")}),
        ref("referenceTest", "Standard de référence", "variables", {when:is("intent", "diagnostic")}),
        text("condition", "Condition cible", {when:is("intent", "diagnostic")}),
        choose("thresholdStatus", "Statut du seuil", [["prespecified", "Préspecifié"], ["exploratory", "Exploratoire"], undocumented], {when:is("intent", "diagnostic")}),
        text("threshold", "Seuil et délai entre les mesures", {when:is("intent", "diagnostic")}),
        area("indeterminate", "Règle pour un résultat indéterminé", {when:is("intent", "diagnostic")}),
        ref("comparedMeasures", "Mesures ou évaluateurs comparés", "variables", {multiple:true, when:is("intent", "agreement")}),
        area("measurementConditions", "Même unité, répétitions et conditions de mesure", {when:is("intent", "agreement")}),
        ref("reference", "Question de référence", "questions", {when:is("intent", "sensitivity"), required:true}),
        multi("variation", "Dimensions mises à l’épreuve", sensitivities, {when:is("intent", "sensitivity")}),
        area("variationReason", "Motif et règle de comparaison", {when:is("intent", "sensitivity")}),
        choose("feasibility", "Critère de faisabilité", feasibility, {when:is("intent", "feasibility")}),
        choose("preparation", "Opération de préparation", preparation, {when:is("intent", "prepare")}),
        area("decisionRule", "Indicateur, périmètre et seuil s’il est défini", {when:is("intent", "feasibility", "prepare")}),
        text("deliverable", "Livrable attendu", {when:is("intent", "feasibility", "prepare")}),
        choose("hypothesisStatus", "Statut de l’hypothèse", [["prespecified", "Préspecifiée"], ["exploratory", "Exploratoire"],
          undocumented, ["na", "Sans objet"]]),
        area("hypothesis", "Hypothèse et sens attendu", {when:is("hypothesisStatus", "prespecified", "exploratory")}),
        text("hypothesisSource", "Référence dans le plan", {when:is("hypothesisStatus", "prespecified")}),
      ]},
    ],
    design:[
      {id:"profile", label:"Schéma de l’étude", fields:[
        choose("family", "Famille de l’étude", [["cohort", "Cohorte"], ["crossSectional", "Transversale"], ["caseControl", "Cas-témoins"],
          ["trial", "Interventionnelle"], ["beforeAfter", "Avant-après ou série temporelle"], other], {required:true}),
        text("otherFamily", "Schéma à préciser", {when:is("family", "other"), required:true}),
        choose("subdesign", "Rapport à l’étude d’origine", [["same", "Même schéma"], ["substudy", "Sous-étude ou sous-plan"], undocumented]),
        area("subdesignDetails", "Étude d’origine et plan de cette analyse", {when:is("subdesign", "substudy")}),
        choose("timing", "Temporalité du recueil", [["retrospective", "Données déjà disponibles"], ["prospective", "Recueil ultérieur"],
          ["mixed", "Données déjà disponibles et recueil ultérieur"], undocumented]),
        choose("origin", "Origine des données", [["dedicated", "Recueil dédié"], ["routine", "Données de soins réutilisées"],
          ["mixed", "Sources mixtes"], undocumented]),
        area("mixedOrigin", "Sources et périodes de chaque composante", {when:row => row.timing === "mixed" || row.origin === "mixed"}),
        choose("centres", "Centres", [["single", "Un centre"], ["multiple", "Plusieurs centres"], ["na", "Hors réseau de centres"], undocumented]),
        multi("dependency", "Structure des observations", [["independent", "Observations indépendantes"],
          ["individualMatching", "Appariement individuel"], ["frequencyMatching", "Appariement en fréquence"],
          ["repeated", "Mesures répétées"], ["cluster", "Grappes"], undocumented]),
        text("repeatIdentifier", "Unité ou identifiant des mesures répétées", {when:row => row.dependency?.includes("repeated")}),
        text("clusterIdentifier", "Niveau des grappes", {when:row => row.dependency?.includes("cluster")}),
        area("notes", "Précisions sur le schéma"),
      ]},
      {id:"studyCentres", label:"Centres ou groupes de centres", repeat:true, when:ctx => ctx.one("profile").centres === "multiple", fields:[
        named("Centre ou groupe"), text("location", "Implantation ou périmètre"), text("role", "Rôle dans l’étude"),
        number("count", "Nombre de centres pour ce groupe"), area("details", "Particularités par rapport aux autres centres"),
      ]},
      {id:"cohortDesign", label:"Entrée et suivi de la cohorte", when:withFamily("cohort"), fields:[
        choose("entry", "Type d’entrée", [["fixed", "Entrée définie au départ"], ["dynamic", "Entrée au fil du temps"], other]),
        ref("sourcePopulation", "Population source", "populations"), ref("index", "Ancre d’entrée", "windows"),
        choose("contribution", "Épisodes par unité", [["first", "Premier épisode"], ["multiple", "Épisodes multiples"], other]),
        area("contributionRule", "Règle pour les épisodes multiples", {when:is("contribution", "multiple", "other")}),
        ref("followUp", "Fenêtre de suivi", "windows"), area("capture", "Repérage des événements et fin de couverture des données"),
        choose("exposureTiming", "Moment de définition de l’exposition", [["entry", "À l’entrée"], ["prior", "Sur une fenêtre précédente"],
          ["changing", "Exposition variable dans le temps"], other], {when:forIntent("compare", "association", "causal")}),
      ]},
      {id:"surveyDesign", label:"Coupe transversale et sondage", when:withFamily("crossSectional"), fields:[
        choose("waves", "Mesures", [["single", "Une coupe"], ["multiple", "Coupes répétées"], other]),
        choose("continuity", "Relation entre les vagues", [["same", "Mêmes personnes"], ["different", "Échantillons distincts"],
          ["partial", "Recouvrement partiel"], undocumented], {when:is("waves", "multiple")}),
        ref("moment", "Date ou période de référence", "windows"),
        choose("sampling", "Plan de sondage", [["none", "Sans sondage complexe"], ["complex", "Sondage complexe"], undocumented]),
        ref("strata", "Strates", "variables", {multiple:true, when:is("sampling", "complex")}),
        ref("clusters", "Grappes", "variables", {multiple:true, when:is("sampling", "complex")}),
        ref("weights", "Poids", "variables", {when:is("sampling", "complex")}),
        area("variance", "Prise en compte du plan pour la variance", {when:is("sampling", "complex")}),
      ]},
      {id:"caseControlDesign", label:"Cas-témoins et date index", when:withFamily("caseControl"), fields:[
        choose("caseStatus", "Type de cas", [["incident", "Incidents"], ["prevalent", "Prévalents"], other, undocumented]),
        ref("sourcePopulation", "Population source commune", "populations"),
        choose("controlOrigin", "Origine des témoins", [["population", "Population générale"], ["care", "Services de soins"],
          ["registry", "Registre"], ["nested", "Cohorte d’origine"], other, undocumented]),
        choose("controlSampling", "Mode de sélection des témoins", [["riskSet", "Ensemble à risque à la date index"],
          ["cumulative", "Non-cas à la fin de la période"], ["base", "Échantillon de la population source"], other, undocumented]),
        ref("index", "Date ou règle d’attribution de l’index", "windows"), ref("exposureWindow", "Fenêtre d’exposition avant l’index", "windows"),
      ]},
      {id:"trialDesign", label:"Attribution de l’intervention", when:withFamily("trial"), fields:[
        choose("allocation", "Attribution", [["random", "Randomisée"], ["nonRandom", "Non randomisée"], undocumented]),
        choose("layout", "Organisation", [["parallel", "Parallèle"], ["crossover", "Croisée"], ["factorial", "Factorielle"],
          ["singleArm", "Bras unique"], other]),
        choose("allocationUnit", "Unité d’attribution", units), ref("arms", "Bras", "groups", {multiple:true}),
        area("sequenceGeneration", "Méthode de génération de la séquence", {when:is("allocation", "random")}),
        area("allocationConcealment", "Dissimulation de l’attribution", {when:is("allocation", "random")}),
        area("assignmentRule", "Règle d’attribution et moment", {when:is("allocation", "nonRandom")}),
        multi("blinding", "Personnes en insu", [["participants", "Participants"], ["care", "Soignants"],
          ["assessors", "Évaluateurs"], ["analysts", "Analystes"], ["none", "Aucun insu"], undocumented]),
        area("sequencePeriods", "Séquences, périodes et intervalle entre interventions", {when:is("layout", "crossover")}),
        number("nClusters", "Nombre de grappes attribuées", {when:is("allocationUnit", "centre")}),
      ]},
      {id:"temporalDesign", label:"Avant-après et séries temporelles", when:withFamily("beforeAfter"), fields:[
        choose("mode", "Structure temporelle", [["twoPoints", "Avant-après ponctuel"], ["series", "Série temporelle interrompue"], other]),
        ref("change", "Intervention ou date de rupture", "windows"), ref("comparison", "Témoin éventuel", "groups"),
        choose("observations", "Relation entre les observations", [["same", "Mêmes unités"], ["different", "Unités distinctes"], undocumented]),
        text("cadence", "Cadence des mesures", {when:is("mode", "series")}),
        area("trend", "Tendance, saisonnalité et co-interventions pertinentes", {when:is("mode", "series")}),
      ]},
      {id:"criteria", label:"Critères et indicateurs", repeat:true, fields:[
        named("Critère ou indicateur"), choose("scale", "Forme du critère", shapes, {required:true}),
        choose("construction", "Construction", [["source", "Variable source"], ["derived", "Variable dérivée"], ["composite", "Critère composite"]]),
        ref("variable", "Variable de référence", "variables"),
        ref("components", "Composants", "variables", {multiple:true, when:is("construction", "derived", "composite")}),
        choose("combination", "Règle de combinaison", [["any", "Au moins un"], ["all", "Tous"], ["ordered", "Hiérarchie"], other], {when:is("construction", "composite")}),
        area("definition", "Définition opérationnelle", {when:criterionOwnValue("definition")}), ref("window", "Fenêtre de mesure", "windows"),
        text("event", "Événement ou état recherché", {when:is("scale", "binary", "time", "count")}),
        text("coding", "Codage de la présence et de l’absence", {when:is("scale", "binary")}),
        area("levels", "Modalités et ordre si applicable", {when:(row, ctx) => is("scale", "ordinal", "nominal")(row) &&
          criterionOwnValue("levels", "binary", "ordinal", "nominal")(row, ctx)}),
        text("unit", "Unité", {when:(row, ctx) => is("scale", "continuous", "count", "time")(row) &&
          criterionOwnValue("unit", "continuous", "count", "time")(row, ctx)}),
        area("countRule", "Première occurrence, répétitions et règle de comptage", {when:is("scale", "count")}),
        area("censoring", "Fin de suivi, censure et événements concurrents si pertinents", {when:is("scale", "time")}),
      ]},
      {id:"groups", label:"Groupes, comparateurs et conditions", repeat:true, when:ctx => withFamily("caseControl", "trial")(ctx) ||
        hasIntent("describe", "compare", "association", "causal")(ctx), fields:[
        named("Nom du groupe"), choose("kind", "Rôle", [["reference", "Référence"], ["compared", "Groupe comparé"],
          ["stratum", "Strate descriptive"], ["time", "Condition ou temps"], ["control", "Témoin"], ["case", "Cas"], ["arm", "Bras"]]),
        ref("population", "Population du groupe", "populations"), ref("variable", "Variable d’exposition ou d’affectation", "variables"),
        area("definition", "Définition opérationnelle"), ref("time", "Repère de la condition", "windows", {when:is("kind", "time")}),
      ]},
      {id:"contrasts", label:"Comparaisons des groupes", repeat:true, when:hasIntent("compare", "association", "causal"), fields:[
        named("Nom du contraste"), choose("mode", "Structure", [["global", "Comparaison globale"], ["groups", "Contraste entre groupes"],
          ["repeated", "Comparaison au sein des mêmes unités"], ["matched", "Comparaison d’ensembles appariés"], other]),
        ref("groups", "Groupes ou conditions comparés", "groups", {multiple:true}),
        ref("reference", "Référence", "groups", {when:is("mode", "groups", "repeated", "matched")}),
        area("details", "Sens, échelle et interprétation du contraste"),
      ]},
      {id:"models", label:"Modèle et cible", repeat:true, when:hasIntent("predict"), fields:[
        named("Nom et version du modèle"), choose("mode", "Périmètre", [["single", "Modèle unique"], ["compare", "Comparaison de modèles"]]),
        ref("criterion", "Cible", "criteria"), ref("population", "Population d’évaluation", "populations"),
        ref("reference", "Modèle de référence", "models", {when:is("mode", "compare")}),
        area("evaluation", "Métriques et conditions communes d’évaluation", {when:is("mode", "compare")}),
      ]},
      {id:"designChecks", label:"Faisabilité, préparation et sensibilité", repeat:true,
        when:hasIntent("feasibility", "prepare", "sensitivity"), fields:[
          named("Contrôle ou variante"), ref("question", "Question associée", "questions"),
          choose("kind", "Nature", [["feasibility", "Faisabilité"], ["prepare", "Préparation"], ["sensitivity", "Sensibilité"]],
            {when:(row, ctx) => !["feasibility", "prepare", "sensitivity"].includes(checkQuestion(row, ctx).intent) ||
              checkOwnValue(row, ctx, "kind", "intent")}),
          ref("reference", "Question de référence", "questions", {when:(row, ctx) => checkKind(row, ctx) === "sensitivity" &&
            (!ctx.get("questions", checkQuestion(row, ctx).reference)._id || checkOwnValue(row, ctx, "reference", "reference"))}),
          area("variant", "Paramètre varié et motif", {when:(row, ctx) => checkKind(row, ctx) === "sensitivity" &&
            checkOwnValue(row, ctx, "variant", "variationReason")}),
          area("rule", "Règle de contrôle et indicateur", {when:(row, ctx) => ["prepare", "feasibility"].includes(checkKind(row, ctx))}),
          text("output", "Livrable"),
        ]},
    ],
    cadre:[
      {id:"windows", label:"Calendrier et fenêtres", repeat:true, fields:[
        named("Nom de la fenêtre"), choose("phase", "Phase", (_row, ctx) => [["recruitment", "Recrutement ou identification"],
          ["eligibility", "Éligibilité"], ["baseline", "Mesure initiale"], ["exposure", "Exposition ou attribution"],
          ...(withFamily("crossSectional")(ctx) ? [] : [["followUp", "Suivi"]]), ["endpoint", "Évaluation du critère"],
          ["collection", "Recueil"], ["freeze", "Gel ou extraction"]]),
        choose("mode", "Repère temporel", [["civil", "Date ou période civile"], ["relative", "Fenêtre relative au repère"],
          ["event", "Jusqu’à événement ou censure"], ["extraction", "Version d’extraction"], ["na", "Sans fenêtre pertinente"]], {required:true}),
        choose("precision", "Précision des dates", [["day", "Jour"], ["month", "Mois"], ["year", "Année"], undocumented], {when:is("mode", "civil")}),
        choose("anchor", "Ancre", anchors, {when:is("mode", "relative", "event")}),
        text("customAnchor", "Repère propre", {when:row => row.anchor === "other" && ["relative", "event"].includes(row.mode)}),
        choose("unit", "Unité", [["hour", "Heure"], ["day", "Jour"], ["week", "Semaine"], ["month", "Mois"], ["year", "Année"]], {when:is("mode", "relative", "event")}),
        number("start", "Début prévu relatif au repère", {when:is("mode", "relative", "event")}),
        number("end", "Fin prévue relative au repère", {when:is("mode", "relative")}),
        number("observedOffsetStart", "Début observé relatif au repère", {when:is("mode", "relative", "event")}),
        number("observedOffsetEnd", "Fin observée relative au repère", {when:is("mode", "relative")}),
        choose("bounds", "Inclusion des bornes", [["closed", "Deux bornes incluses"], ["start", "Début inclus"],
          ["end", "Fin incluse"], ["open", "Deux bornes exclues"], undocumented], {when:is("mode", "relative")}),
        area("eventEnd", "Règle prévue de fin et de censure", {when:is("mode", "event")}),
        area("observedEventEnd", "Règle appliquée de fin et de censure", {when:is("mode", "event")}),
        text("plannedStart", "Début ou date prévue", {when:is("mode", "civil")}),
        text("plannedEnd", "Fin prévue si période", {when:is("mode", "civil")}),
        text("observedStart", "Début ou date observée", {when:is("mode", "civil")}),
        text("observedEnd", "Fin observée si période", {when:is("mode", "civil")}),
        area("change", "Écart entre prévu et observé et motif", {when:is("mode", "civil", "relative", "event")}),
        text("extractedOn", "Date d’extraction connue", {when:is("mode", "extraction")}),
        text("pack", "Identifiant ou version de l’export", {when:is("mode", "extraction")}),
        text("coverageEnd", "Fin de couverture des données", {when:is("mode", "extraction")}),
        text("executionDate", "Date d’exécution du calcul", {when:is("mode", "extraction")}),
      ]},
      {id:"settings", label:"Lieux et modalités de suivi", repeat:true, fields:[
        named("Nom du cadre ou du site"), choose("type", "Cadre", [["hospital", "Centre hospitalier"], ["ambulatory", "Ambulatoire"],
          ["registry", "Registre ou base"], ["survey", "Enquête"], ["multi", "Plusieurs sites"], other]),
        area("setting", "Contexte, territoire et conditions de soins"),
        ref("window", "Calendrier propre si différent", "windows"),
        choose("followUp", "Mode de suivi", [["visits", "Visites"], ["records", "Dossiers"], ["registry", "Registre"],
          ["linked", "Couplage"], other, undocumented], {when:(_row, ctx) => withFamily("cohort", "trial", "beforeAfter")(ctx)}),
        area("followUpEnd", "Critères de fin de suivi", {when:(_row, ctx) => withFamily("cohort", "trial", "beforeAfter")(ctx)}),
        area("collection", "Moment et mode de collecte", {when:(_row, ctx) => withFamily("crossSectional")(ctx)}),
        area("caseSource", "Cadre commun d’identification des cas et des témoins", {when:(_row, ctx) => withFamily("caseControl")(ctx)}),
      ]},
    ],
    population:[
      {id:"populations", label:"Populations et unités", repeat:true, fields:[
        named("Nom de la population"), choose("kind", "Périmètre", [["target", "Population cible"], ["source", "Population source"],
          ["included", "Ensemble inclus"], ["analysed", "Ensemble analysé"], ["atRisk", "Population à risque"]]),
        choose("unit", "Unité d’analyse", units, {required:true}),
        text("otherUnit", "Préciser l’unité", {when:is("unit", "other")}),
        choose("inclusionUnit", "Unité d’inclusion si différente", units), choose("measurementUnit", "Unité de mesure si différente", units),
        area("definition", "Définition de la population"),
        choose("contribution", "Contribution d’une personne", [["single", "Une observation"], ["multiple", "Plusieurs observations"], undocumented]),
        area("contributionRule", "Règle de contribution et identifiant de regroupement", {when:is("contribution", "multiple")}),
      ]},
      {id:"selection", label:"Mode de sélection", repeat:true, fields:[
        named("Nom du parcours de sélection"), ref("population", "Population ou ensemble d’origine", "populations"),
        choose("arm", "Parcours", (_row, ctx) => withFamily("caseControl")(ctx) ? [["case", "Cas"], ["control", "Témoins"]]
          : [["all", "Parcours commun"], ["group", "Parcours propre à un groupe"]]),
        ref("group", "Groupe concerné", "groups", {when:is("arm", "case", "control", "group")}),
        choose("mode", "Mode de sélection", selectionModes, {required:true}),
        ref("window", "Période d’application", "windows"),
        area("frame", "Base de sondage et méthode de tirage", {when:is("mode", "simple", "stratified", "cluster")}),
        area("interruptions", "Lieu et interruptions éventuelles", {when:is("mode", "consecutive")}),
        area("reason", "Règle et justification de la sélection", {when:is("mode", "targeted", "convenience", "other")}),
        area("identification", "Mode d’identification dans la source"),
        area("controlRationale", "Justification du choix des témoins", {when:is("arm", "control")}),
      ]},
      {id:"eligibility", label:"Critères d’éligibilité prévus", repeat:true, fields:[
        named("Intitulé du critère"), choose("type", "Action", [["include", "Inclure"], ["exclude", "Exclure"]], {required:true}),
        ref("selection", "Parcours concerné", "selection"), ref("variable", "Variable concernée", "variables"),
        choose("operator", "Opérateur", [["eq", "Égal à"], ["ne", "Différent de"], ["lt", "Inférieur à"],
          ["le", "Inférieur ou égal à"], ["gt", "Supérieur à"], ["ge", "Supérieur ou égal à"], ["in", "Appartient à"],
          ["between", "Dans un intervalle"], ["absent", "Absence observée"], ["present", "Présence observée"], ["rule", "Règle documentée"]]),
        text("value", "Seuil ou modalités", {when:is("operator", "eq", "ne", "lt", "le", "gt", "ge", "in", "between")}),
        text("upper", "Borne supérieure", {when:is("operator", "between")}),
        ref("window", "Fenêtre d’application", "windows"), number("order", "Ordre d’application si pertinent"),
        area("rule", "Règle complète et traitement d’une valeur non observée"),
      ]},
      {id:"matching", label:"Appariement", when:ctx => withFamily("caseControl")(ctx) ||
        ctx.one("profile").dependency?.some(value => ["individualMatching", "frequencyMatching"].includes(value)), fields:[
        choose("method", "Mode d’appariement", [["none", "Aucun appariement"], ["individual", "Appariement individuel"],
          ["frequency", "Appariement en fréquence"], other, undocumented],
          {when:(row, ctx) => !alreadyDocumented(row.method, matchingFromDesign(ctx))}),
        ref("criteria", "Variables d’appariement", "variables", {multiple:true, when:matchingIs("individual", "frequency", "other")}),
        area("tolerance", "Tolérances et règle de rapprochement", {when:matchingIs("individual")}),
        text("plannedRatio", "Ratio prévu", {when:matchingIs("individual")}), text("observedRatio", "Ratio obtenu", {when:matchingIs("individual")}),
        choose("replacement", "Remplacement", [["with", "Avec remplacement"], ["without", "Sans remplacement"], undocumented], {when:matchingIs("individual")}),
        area("strata", "Strates et fréquences visées", {when:matchingIs("frequency")}),
        area("details", "Précisions ou exceptions"),
      ]},
      {id:"flow", label:"Parcours de sélection réalisé", tab:"observed", repeat:true, fields:[
        named("Intitulé de l’étape"), choose("stage", "Type d’étape", (_row, ctx) => stages(ctx)),
        ref("population", "Population concernée", "populations"), ref("group", "Groupe ou bras", "groups"), ref("window", "Période", "windows"),
        choose("unit", "Unité de l’effectif", units),
        choose("countStatus", "Disponibilité de l’effectif", [["known", "Effectif connu"], undocumented, ["na", "Sans objet"]]),
        number("count", "Effectif observé", {when:row => !row.countStatus || row.countStatus === "known"}),
        area("reason", "Motif ou règle de passage"), text("source", "Preuve ou source de l’effectif"),
      ]},
      {id:"analysisSets", label:"Ensembles effectivement analysés", tab:"observed", repeat:true, fields:[
        named("Nom de l’ensemble analysé"), choose("kind", "Périmètre", [["all", "Tous les inclus"], ["measured", "Mesurés à l’échéance"],
          ["complete", "Cas complets"], ["matched", "Ensemble apparié"], ["weighted", "Répondants pondérés"],
          ["trial", "Ensemble d’essai défini"], other]),
        ref("population", "Population d’origine", "populations"), ref("questions", "Analyses qui utilisent cet ensemble", "questions", {multiple:true}),
        choose("grouping", "Contraste analysé", [["assigned", "Par groupe assigné"], ["received", "Par traitement reçu"], other], {when:is("kind", "trial")}),
        choose("unit", "Unité analysée", units), number("count", "Nombre effectivement analysé"),
        area("definition", "Règles de passage et éventuel écart au prévu"), text("source", "Source de l’effectif"),
      ]},
    ],
  });
})();

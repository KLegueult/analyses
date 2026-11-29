(() => {
  "use strict";

  const text = (key, label, extra = {}) => ({key, label, type:"text", ...extra});
  const area = (key, label, extra = {}) => ({key, label, type:"area", ...extra});
  const number = (key, label, extra = {}) => ({key, label, type:"number", ...extra});
  const date = (key, label, extra = {}) => ({key, label, type:"date", ...extra});
  const url = (key, label) => ({key, label, type:"url"});
  const select = (key, label, options, extra = {}) => ({key, label, type:"select", options, ...extra});
  const multi = (key, label, options, extra = {}) => ({key, label, type:"multi", options, ...extra});
  const ref = (key, label, target, extra = {}) => ({key, label, type:"ref", target, ...extra});
  const card = (id, label, fields, extra = {}) => ({id, label, fields, ...extra});
  const repeated = (id, label, item, fields, extra = {}) => card(id, label, [text("name", item, {required:true}), ...fields], {repeat:true, ...extra});
  const on = (key, ...values) => row => values.includes(row[key]);
  const options = entries => Object.entries(entries);
  const chosen = (row, key, values) => [...(Array.isArray(row[key]) ? row[key] : row[key] ? [row[key]] : [])].some(value => values.includes(value));

  const diagnostics = (row, ctx) => analysisIntent(row, ctx) === "diagnostic";
  const predicts = (row, ctx) => analysisIntent(row, ctx) === "predict";
  const temporality = (row, ctx) => criterion(row, ctx).scale === "time";
  const question = (row, ctx) => ctx.get("questions", row.question) ?? {};
  const criterion = (row, ctx) => ctx.get("criteria", row.criterion) ?? {};
  const originalAnalysis = (row, ctx) => ctx.get("analyses", row.analysis) ?? {};
  const questionOfResult = (row, ctx) => question(originalAnalysis(row, ctx), ctx);
  const analysisIntent = (row, ctx) => {
    const entry = question(row, ctx);
    return entry.intent === "sensitivity" ? ctx.get("questions", entry.reference)?.intent ?? entry.intent : entry.intent;
  };
  const anyQuestion = (ctx, ...intents) => ctx.rows("questions").some(row => intents.includes(row.intent));
  const operational = (row, ctx) => ["prepare", "feasibility"].includes(analysisIntent(row, ctx));
  const dependency = (ctx, ...values) => chosen(ctx.one("profile"), "dependency", values);
  const individualMatch = ctx => dependency(ctx, "individualMatching") || ctx.one("matching").method === "individual";
  const repeatedMeasures = ctx => dependency(ctx, "repeated") ||
    (ctx.family === "beforeAfter" && ctx.one("temporalDesign").observations === "same");
  const paired = ctx => individualMatch(ctx) || repeatedMeasures(ctx);
  const clustered = ctx => dependency(ctx, "cluster") || (ctx.family === "trial" && ctx.one("trialDesign").allocationUnit === "centre");
  const matching = ctx => individualMatch(ctx) || dependency(ctx, "frequencyMatching") || ctx.one("matching").method === "frequency";
  const hasSurvey = ctx => ctx.family === "crossSectional" && (ctx.one("surveyDesign").sampling === "complex" ||
    ctx.rows("selection").some(row => ["stratified", "cluster"].includes(row.mode)));
  const hasCases = ctx => ctx.family === "caseControl" || anyQuestion(ctx, "diagnostic") ||
    ctx.rows("variables").some(row => chosen(row, "roles", ["caseDefinition"]));

  const stageChoices = options({eligible:"Éligibles", included:"Inclus", measured:"Mesurés", analysed:"Analysés", pairs:"Paires",
    clusters:"Grappes", events:"Événements", personTime:"Temps-personne", atRisk:"À risque", tested:"Tests valides",
    referencePositive:"Référence positive", referenceNegative:"Référence négative", validationSample:"Échantillon de validation", other:"Autre étape"});
  const roles = options({outcome:"Critère de jugement", exposure:"Exposition", assigned:"Bras assigné", received:"Traitement reçu",
    predictor:"Prédicteur", adjustment:"Ajustement", precision:"Précision", interaction:"Modification d’effet", matching:"Appariement",
    stratum:"Stratification", weight:"Poids", caseDefinition:"Définition des cas", intermediary:"Médiateur", other:"Autre rôle"});
  const dataTypes = options({binary:"Binaire", nominal:"Catégoriel nominal", ordinal:"Catégoriel ordinal", continuous:"Continu",
    count:"Comptage", time:"Délai jusqu’à l’événement", date:"Date", text:"Texte"});
  const sourceTypes = options({dedicated:"Recueil dédié ou REDCap", chart:"Dossier de soins", registry:"Registre", administrative:"Base administrative",
    questionnaire:"Questionnaire", lab:"Laboratoire", imaging:"Imagerie", other:"Autre source"});
  const planStates = options({planned:"Prévu", applied:"Appliqué", both:"Prévu et appliqué", different:"Écart au prévu", unavailable:"Information indisponible"});
  const missingKinds = options({absent:"Valeur absente", notCollected:"Donnée non recueillie", failed:"Mesure impossible", indeterminate:"Résultat indéterminé",
    dropOut:"Perte de suivi", censored:"Censure", notApplicable:"Sans objet"});
  const missingChoices = options({describe:"Décrire", available:"Cas observés par variable", complete:"Cas complets", imputation:"Imputation",
    weighting:"Pondération", verifiedNone:"Absence vérifiée de données manquantes", unavailable:"Information indisponible",
    notApplicable:"Sans objet", other:"Autre stratégie"});

  const information = {
    count:"Effectif ou nombre d’événements", proportion:"Proportion, fréquence ou prévalence", distribution:"Résumé d’une distribution",
    rate:"Taux en temps-personne", meanDifference:"Différence de moyennes ou de résumés", pairedDifference:"Différence intra-unité ou sur paires",
    oddsRatio:"Rapport de cotes (OR)", riskRatio:"Rapport de probabilités (risque ou prévalence)", riskDifference:"Différence de probabilités (risque ou prévalence)",
    coefficient:"Coefficient, pente ou corrélation", survival:"Probabilité de survie à une échéance", hazardRatio:"Rapport des risques instantanés (HR)",
    cumulativeIncidence:"Incidence cumulée", accuracy:"Performance diagnostique", predictionPerformance:"Performance de prédiction",
    agreement:"Accord ou reproductibilité", weightedProportion:"Proportion pondérée", algorithmAccuracy:"Validité d’une règle automatisée",
    completeness:"Complétude, faisabilité ou qualité", other:"Autre quantité"
  };
  const comparison = ["compare", "association", "causal"];
  const measuresWithDenominator = ["count", "proportion", "weightedProportion", "rate", "riskRatio", "riskDifference", "completeness", "algorithmAccuracy"];
  const allowed = (catalogue, keys) => keys.map(key => [key, catalogue[key]]);

  function quantities(row, ctx) {
    const intent = analysisIntent(row, ctx);
    if (intent === "predict") return allowed(information, ["predictionPerformance", "other"]);
    if (intent === "diagnostic") return allowed(information, ["accuracy", "other"]);
    if (intent === "agreement") return allowed(information, ["agreement", "other"]);
    if (intent === "prepare") return allowed(information, ["completeness", "count", "proportion", "algorithmAccuracy", "other"]);
    if (intent === "feasibility") return allowed(information, ["completeness", "count", "proportion", "other"]);
    const scale = criterion(row, ctx).scale;
    const compares = !intent || comparison.includes(intent) || intent === "sensitivity";
    const cohortTime = ["cohort", "trial", "beforeAfter"].includes(ctx.family);
    let keys = ["count", "distribution"];
    if (["binary", "nominal", "ordinal", "count", ""].includes(scale ?? "")) {
      keys.push("proportion");
      if (hasSurvey(ctx)) keys.push("weightedProportion");
    }
    if (cohortTime && ["count", "time", "binary", ""].includes(scale ?? "")) keys.push("rate");
    if ((!ctx.family || cohortTime) && (scale === "time" || !scale)) keys.push("survival", "cumulativeIncidence");
    if (compares) {
      if (["continuous", "count", ""].includes(scale ?? "")) keys.push(paired(ctx) ? "pairedDifference" : "meanDifference", "coefficient");
      if (paired(ctx) && ["binary", "nominal", "ordinal", "continuous", ""].includes(scale ?? "")) keys.push("agreement");
      if (["binary", "nominal", "ordinal", ""].includes(scale ?? "")) {
        keys.push("oddsRatio");
        if (ctx.family !== "caseControl") keys.push("riskDifference", "riskRatio");
      }
      if ((!ctx.family || cohortTime) && (scale === "time" || !scale)) keys.push("hazardRatio");
    }
    return allowed(information, [...keys, "other"]).map(([key, label]) =>
      key === "proportion" && ctx.family === "caseControl" ? [key, "Proportion observée dans l’échantillon"] : [key, label]);
  }

  const methodNames = {
    summary:"Résumé descriptif", direct:"Estimation directe et intervalle", contingency:"Table de contingence", absolute:"Différence absolue",
    independent:"Comparaison de groupes indépendants", paired:"Comparaison sur paires ou sur mêmes unités", pairedWilcoxon:"Test des rangs signés de Wilcoxon",
    repeated:"Analyse répétée ou longitudinale",
    linear:"Régression linéaire", logistic:"Régression logistique", conditionalLogistic:"Régression logistique conditionnelle",
    logBinomial:"Régression log-binomiale", poisson:"Régression de Poisson", negativeBinomial:"Régression binomiale négative",
    ordinal:"Régression ordinale", multinomial:"Régression multinomiale", clustered:"Modèle mixte, GEE ou variance par grappe",
    survey:"Estimation tenant compte du plan de sondage", standardization:"Standardisation", adjusted:"Estimation ajustée",
    propensity:"Appariement, stratification ou pondération de propension", cloneCensorWeight:"Clonage, censure et pondération",
    timeSeries:"Série temporelle interrompue", ruleValidation:"Validation d’une règle contre une revue de référence",
    km:"Kaplan–Meier ou analyse de survie", cox:"Régression de Cox", competing:"Analyse des risques concurrents",
    diagnosis:"Performance du test et intervalle", roc:"Courbe ROC ou évaluation des seuils", predictionModel:"Développement ou évaluation d’un modèle",
    agreement:"Mesure d’accord, répétabilité ou concordance", blandAltman:"Bland–Altman", kappa:"Kappa, éventuellement pondéré",
    icc:"Coefficient de corrélation intraclasse (CCI)", quality:"Contrôles de complétude et cohérence", other:"Autre méthode à documenter"
  };

  function methods(row, ctx) {
    const intent = analysisIntent(row, ctx);
    const scale = criterion(row, ctx).scale;
    let keys;
    if (row.quantity === "algorithmAccuracy") keys = ["ruleValidation", "contingency", "direct"];
    else if (["feasibility", "prepare"].includes(intent)) keys = ["quality", "summary", "direct"];
    else if (row.quantity === "agreement") {
      keys = ["agreement", ...(["binary", "nominal", "ordinal"].includes(scale) ? ["kappa"] : ["blandAltman", "icc"])];
    } else if (intent === "diagnostic" || row.quantity === "accuracy") keys = ["diagnosis", "contingency", "roc"];
    else if (intent === "predict" || row.quantity === "predictionPerformance") keys = ["predictionModel"];
    else if (row.quantity === "hazardRatio") keys = ["cox", "competing"];
    else if (row.quantity === "cumulativeIncidence") keys = ["competing", "km", "direct"];
    else if (row.quantity === "survival" || scale === "time") keys = ["km", "cox", "competing", "direct"];
    else if (row.quantity === "pairedDifference" && paired(ctx)) keys = ["paired", "pairedWilcoxon", "direct"];
    else if (row.quantity === "rate" || scale === "count") keys = ["direct", "poisson", "negativeBinomial", "summary"];
    else if (intent === "describe") keys = ["summary", "direct"];
    else if (ctx.family === "caseControl" && individualMatch(ctx)) keys = ["conditionalLogistic", "paired"];
    else {
      keys = ["direct", "adjusted"];
      if (!scale || scale === "continuous") keys.push(paired(ctx) ? "paired" : "independent", "linear");
      if (!scale || scale === "binary") keys.push("contingency", "logistic", "logBinomial", "poisson", "absolute");
      if (scale === "ordinal") keys.push("ordinal", "contingency");
      if (scale === "nominal") keys.push("multinomial", "contingency");
      if (intent === "causal") keys.push("standardization", "propensity");
    }
    if (repeatedMeasures(ctx)) keys.push("repeated");
    if (hasSurvey(ctx) && (intent !== "prepare" && intent !== "feasibility")) keys.push("survey");
    if (clustered(ctx)) keys.push("clustered");
    if (ctx.family === "beforeAfter" && ctx.one("temporalDesign").mode === "series") keys.push("timeSeries");
    if (intent === "causal" && question(row, ctx).causalFramework === "targetTrial") keys.push("cloneCensorWeight");
    return allowed(methodNames, [...new Set([...keys, "other"])]);
  }

  const riskNames = {selection:"Sélection", outcome:"Classement ou mesure du critère", exposure:"Mesure de l’exposition",
    attrition:"Attrition et pertes de suivi", confounding:"Confusion", timeZero:"Alignement de l’entrée et du suivi", recall:"Mémoire des participants",
    controlChoice:"Choix des témoins", matching:"Appariement", nonresponse:"Non-réponse", representativeness:"Représentativité",
    chronology:"Chronologie exposition-critère", deviations:"Écarts dans l’intervention", blindness:"Insu des évaluateurs",
    partialVerification:"Vérification partielle", wrongReference:"Référence imparfaite", indeterminate:"Exclusion des tests indéterminés",
    leak:"Fuite d’information", overfitting:"Surajustement", transport:"Transférabilité", cointervention:"Co-intervention",
    reliability:"Fiabilité des données ou du couplage", other:"Autre risque"};
  const familyRisks = {cohort:["attrition", "timeZero"], caseControl:["controlChoice", "recall", "exposure", "matching"],
    crossSectional:["nonresponse", "representativeness", "chronology"], trial:["deviations", "attrition", "blindness"],
    beforeAfter:["cointervention", "chronology"], other:[]};
  function risks(row, ctx) {
    const intent = questionOfResult(row, ctx).intent;
    const declared = tests => intent ? tests.includes(intent) : anyQuestion(ctx, ...tests);
    const keys = [...(familyRisks[ctx.family] ?? []), "selection", "outcome", "reliability"];
    if (ctx.family !== "trial" && declared(comparison)) keys.push("confounding", "exposure");
    if (declared(["diagnostic"])) keys.push("partialVerification", "wrongReference", "indeterminate");
    if (declared(["predict"])) keys.push("leak", "overfitting", "transport");
    return allowed(riskNames, [...new Set([...keys, "other"])]);
  }

  const sizeBases = options({exhaustive:"Ensemble des éligibles", available:"Échantillon disponible", precision:"Calcul de précision",
    power:"Calcul de puissance a priori", modelling:"Dimensionnement pour un modèle", feasibility:"Critère de faisabilité", other:"Autre justification"});
  const hasSampleCalculation = on("basis", "precision", "power", "modelling");
  const transformation = options({raw:"Continue brute", rescaled:"Continue regraduée", transform:"Transformée", categorized:"Catégorisée",
    nonlinear:"Relation non linéaire", repeated:"Mesures répétées", other:"Autre traitement"});
  const presentations = options({mean:"Moyenne et écart-type", median:"Médiane et quartiles", range:"Étendue", frequencies:"Fréquences et proportions",
    count:"Comptage", rate:"Taux et temps-personne", other:"Autre résumé"});
  const outputKinds = options({flow:"Flux de sélection", summary:"Description", comparison:"Comparaison", timeToEvent:"Délai ou survie",
    diagnostic:"Performance diagnostique", agreement:"Accord", prediction:"Performance de prédiction", validation:"Validation d’un indicateur",
    sensitivity:"Sensibilité", feasibility:"Faisabilité", other:"Autre sortie"});
  const outputFormats = options({text:"Texte", table:"Tableau", figure:"Graphique", extract:"Extraction ou jeu de données"});
  const outputState = options({present:"Présent", missing:"Manquant", notApplicable:"Sans objet"});
  const availableResult = on("status", "present");
  const resultKind = (row, ...kinds) => availableResult(row) && kinds.includes(row.kind);
  const pendingAnalysis = originalAnalysis;
  const documentedPlan = row => row.planStatus !== "unavailable";
  const crossTabGuidance = "Les pièces produites dans l’exécution peuvent être rattachées dans le bloc de résultat.";

  const inheritedOutputAnalysis = (row, ctx) => ctx.get("analyses", ctx.get("applied", row.applied)?.analysis)?._id ||
    ctx.get("analyses", ctx.get("expectedOutputs", row.expected)?.analysis)?._id;
  const outputAnalysis = (row, ctx) => row.analysis || inheritedOutputAnalysis(row, ctx);
  window.studyOutputAnalysis = outputAnalysis;

  function directOutputAnalysis(row, ctx) {
    const inherited = inheritedOutputAnalysis(row, ctx);
    return !inherited || Boolean(row.analysis && row.analysis !== inherited);
  }

  function directVariableSources(row, ctx) {
    const linked = new Set(ctx.rows("variableSources").filter(link => link.variable === row._id && Array.isArray(link.sources))
      .flatMap(link => link.sources));
    const direct = new Set(row.sources ?? []);
    return !linked.size || (direct.size > 0 && (direct.size !== linked.size || [...direct].some(source => !linked.has(source))));
  }

  const directExtraction = (key, windowKey) => (row, ctx) => {
    const extraction = ctx.get("windows", row.coverage);
    const value = typeof row[key] === "string" ? row[key].trim() : row[key];
    const inherited = extraction?.mode === "extraction" && typeof extraction[windowKey] === "string" && extraction[windowKey].trim();
    return !inherited || Boolean(value && value !== inherited);
  };

  function proposedOutputs(row, ctx) {
    const analysisId = outputAnalysis(row, ctx);
    const analysis = ctx.get("analyses", analysisId) ?? {};
    if (!analysisId) return outputKinds;
    const intent = question(analysis, ctx).intent;
    const quantities = {accuracy:"diagnostic", agreement:"agreement", predictionPerformance:"prediction", algorithmAccuracy:"validation",
      hazardRatio:"timeToEvent", cumulativeIncidence:"timeToEvent", survival:"timeToEvent", completeness:"feasibility"};
    const intents = {describe:"summary", compare:"comparison", association:"comparison", causal:"comparison", predict:"prediction",
      diagnostic:"diagnostic", sensitivity:"sensitivity", feasibility:"feasibility", prepare:"feasibility"};
    const preferred = intent === "sensitivity" ? "sensitivity" : quantities[analysis.quantity] ?? intents[intent];
    return [...outputKinds.filter(([id]) => id === preferred), ...outputKinds.filter(([id]) => id !== preferred)];
  }

  Object.assign(window.studyCards ??= {}, {
    variables:[
      repeated("variables", "Définition et rôles des variables", "Nom de la variable", [
        select("origin", "Origine du critère ou de la variable", options({source:"Champ source", recoded:"Champ recodé", derived:"Variable dérivée", composite:"Critère composite", external:"Définition externe"})),
        {key:"dictionary", label:"Champ exact du dictionnaire importé", type:"dictionary", when:row => row.origin !== "external"},
        ref("components", "Variables composantes", "variables", {multiple:true, excludeSelf:true, when:on("origin", "recoded", "derived", "composite")}),
        select("composition", "Règle du composite", options({any:"Au moins un composant", all:"Tous les composants", ordered:"Hiérarchie", other:"Autre règle"}), {when:on("origin", "composite")}),
        area("formula", "Recodage, dérivation ou hiérarchie", {when:on("origin", "recoded", "derived", "composite")}),
        select("scale", "Échelle de la variable", dataTypes),
        text("unit", "Unité de mesure", {when:on("scale", "continuous", "count", "time")}),
        area("levels", "Modalités, ordre et codage", {when:on("scale", "binary", "nominal", "ordinal")}),
        text("positive", "Événement ou modalité positive", {when:on("scale", "binary")}),
        text("negative", "Modalité négative ou absence vérifiée d’événement", {when:on("scale", "binary")}),
        text("referenceLevel", "Catégorie ou valeur de référence", {when:on("scale", "binary", "nominal", "ordinal", "continuous")}),
        area("definition", "Définition opérationnelle", {required:true}),
        multi("roles", "Rôles de la variable", roles),
        ref("window", "Fenêtre de mesure", "windows"),
        select("timing", "Temporalité d’exposition ou de disponibilité", options({baseline:"À l’entrée", previous:"Fenêtre antérieure", variable:"Variable au cours du suivi",
          atPrediction:"Disponible lors de la prédiction", assigned:"Au moment de l’assignation", received:"Au moment de la réception", other:"Autre temporalité"}),
          {when:row => chosen(row, "roles", ["exposure", "predictor", "assigned", "received"])}),
        area("unobserved", "Codage non observé, indéterminé ou sans objet"),
        ref("sources", "Sources déjà définies", "sources", {multiple:true, when:directVariableSources})
      ]),
      repeated("variableRoles", "Usages par analyse", "Nom de l’usage", [
        ref("variable", "Variable", "variables", {required:true}), ref("analysis", "Analyse", "analyses", {required:true}),
        multi("roles", "Rôles pour cette analyse", roles, {required:true}), ref("window", "Fenêtre propre à l’usage", "windows"),
        text("reference", "Modalité de référence ou incrément"), area("reason", "Justification et moment de mesure")
      ]),
      repeated("caseDefinitions", "Définition des cas, témoins et tests", "Nom de la définition", [
        select("kind", "Définition de", options({case:"Cas", control:"Témoin", index:"Test index", reference:"Référence diagnostique", other:"Autre groupe"})),
        ref("group", "Groupe", "groups", {when:on("kind", "case", "control", "other")}),
        select("rule", "Type de règle", options({codes:"Codes diagnostiques", threshold:"Seuil", confirmed:"Confirmation clinique", composite:"Combinaison de règles", other:"Autre règle"})),
        area("codes", "Codes, système et version", {when:on("rule", "codes", "composite")}),
        text("operator", "Opérateur, seuil et borne inclusive ou exclusive", {when:on("rule", "threshold", "composite")}),
        area("definition", "Logique, ordre et critères de validation", {required:true}),
        ref("variables", "Variables utilisées", "variables", {multiple:true}), ref("window", "Fenêtre d’identification", "windows"),
        text("validation", "Référence de validation"), area("indeterminate", "Résultats indéterminés", {when:on("kind", "index", "reference")})
      ], {when:hasCases})
    ],
    mesures:[
      repeated("sources", "Provenance des données", "Nom de la source", [
        select("kind", "Type de source", sourceTypes), select("state", "Utilisation prévue et réalisée", planStates),
        text("system", "Système ou établissement"), text("version", "Version, export ou identifiant", {when:directExtraction("version", "pack")}),
        ref("coverage", "Fenêtre de couverture ou d’extraction", "windows"),
        date("extractedAt", "Date d’extraction", {when:directExtraction("extractedAt", "extractedOn")}),
        area("population", "Population, sites et données couvertes"),
        select("access", "Modalités d’accès", options({public:"Public", restricted:"Sous restriction", aggregate:"Données agrégées uniquement", unavailable:"Non documenté"})),
        url("url", "Adresse publique de la source"), area("difference", "Motif de l’écart de source", {when:on("state", "different"), required:true})
      ]),
      repeated("sourceAssemblies", "Assemblage et couplage entre sources", "Nom de l’assemblage", [
        select("kind", "Organisation des sources", options({single:"Source unique", linked:"Sources couplées", sites:"Coordination multisite"})),
        ref("sources", "Sources concernées", "sources", {multiple:true, required:true}),
        select("linkage", "Méthode de couplage", options({deterministic:"Déterministe", probabilistic:"Probabiliste", other:"Autre ou mixte"}), {when:on("kind", "linked")}),
        text("unit", "Unité de rapprochement", {when:on("kind", "linked")}),
        area("criteria", "Critères de rapprochement et ambiguïtés", {when:on("kind", "linked")}),
        area("quality", "Qualité du couplage et unités non reliées", {when:on("kind", "linked")}),
        area("harmonization", "Sources communes, propres aux sites et harmonisation", {when:on("kind", "sites")})
      ]),
      repeated("measurements", "Conditions de mesure", "Nom de la procédure de mesure", [
        select("method", "Type de collecte", options({direct:"Mesure directe", declared:"Mesure déclarative", extracted:"Extraction", calculated:"Dérivation"})),
        text("instrument", "Instrument, lecteur et version"), text("unit", "Unité"), ref("window", "Fenêtre de mesure", "windows"),
        area("quality", "Formation, contrôle qualité et règle si mesures répétées"),
        select("comparability", "Comparabilité", options({common:"Procédure commune", groups:"Différence par groupe", sites:"Différence par site",
          period:"Différence dans le temps", infeasible:"Non comparable", na:"Sans objet"})),
        area("difference", "Différences et conséquences pour la mesure", {when:on("comparability", "groups", "sites", "period", "infeasible")}),
        area("reading", "Ordre des tests, délai et informations disponibles pour les lecteurs", {when:(row, ctx) => anyQuestion(ctx, "diagnostic")}),
        text("blinding", "Insu ou information disponible pour les évaluateurs", {when:(row, ctx) => ctx.family === "trial"})
      ]),
      repeated("variableSources", "Sources et modalités par variable", "Nom de la correspondance", [
        ref("variable", "Variable", "variables", {required:true}), ref("sources", "Sources", "sources", {multiple:true, required:true}),
        ref("measurement", "Procédure de mesure", "measurements"),
        select("reconciliation", "Règle avec plusieurs sources", options({priority:"Priorité d’une source", fusion:"Fusion", validation:"Validation croisée", other:"Autre"}),
          {when:row => Array.isArray(row.sources) && row.sources.length > 1}),
        area("discordance", "Priorité, discordances et données absentes", {when:row => Array.isArray(row.sources) && row.sources.length > 1})
      ])
    ],
    biais:[
      repeated("risks", "Risques de biais", "Nom du risque", [ref("analysis", "Analyse concernée", "analyses"),
        select("kind", "Type de risque", risks, {required:true}),
        select("status", "Appréciation", options({plausible:"Plausible", observed:"Observé", uncertain:"Indéterminé", na:"Sans objet"})),
        ref("groups", "Groupes concernés", "groups", {multiple:true}), area("mechanism", "Mécanisme ou raison de non-applicabilité"),
        text("source", "Preuve ou référence disponible"), area("impact", "Conséquence pour la lecture du résultat")
      ]),
      repeated("mitigations", "Mesures prises pour limiter les biais", "Nom de la mesure", [
        ref("risk", "Risque concerné", "risks", {required:true}),
        select("kind", "Type d’action", options({restriction:"Restriction ou critères d’éligibilité", uniform:"Uniformisation des mesures",
          checking:"Vérification des données", matching:"Appariement ou stratification", adjustment:"Ajustement", weighting:"Pondération",
          sensitivity:"Analyse de sensibilité", none:"Aucune mesure documentée", other:"Autre action"})),
        select("state", "Prévu et appliqué", planStates), area("plan", "Action prévue", {when:on("state", "planned", "both", "different")}),
        area("actual", "Action réalisée et preuve", {when:on("state", "applied", "both", "different")}),
        area("reason", "Motif de l’écart", {when:on("state", "different"), required:true}),
        area("residual", "Risque restant et direction si elle est justifiée")
      ])
    ],
    tailleEtude:[
      repeated("sampleSizes", "Justification de l’effectif", "Nom du périmètre ou du calcul", [
        ref("population", "Population", "populations"), ref("analysis", "Analyse liée", "analyses"),
        select("basis", "Base de l’effectif", sizeBases, {required:true}),
        ref("window", "Période et périmètre", "windows", {when:on("basis", "exhaustive", "available")}),
        number("available", "Effectif disponible", {when:on("basis", "available", "feasibility")}),
        number("target", "Effectif cible", {when:hasSampleCalculation}),
        text("targetQuantity", "Quantité ou contraste visé", {when:hasSampleCalculation}),
        text("precision", "Précision ou marge d’erreur cible", {when:on("basis", "precision")}),
        number("confidence", "Niveau de confiance prévu (en %)", {when:on("basis", "precision")}),
        text("expectedEffect", "Effet cible, fréquence ou variabilité", {when:on("basis", "power")}),
        text("alpha", "Alpha", {when:on("basis", "power")}), number("power", "Puissance (en %)", {when:on("basis", "power")}),
        text("allocation", "Ratio d’allocation", {when:(row, ctx) => on("basis", "power")(row) || (hasSampleCalculation(row) && ctx.family === "caseControl")}),
        text("modelEvents", "Fréquence du critère, événements, paramètres et méthode de dimensionnement", {when:on("basis", "modelling")}),
        text("clusters", "Nombre et taille des grappes et hypothèse de corrélation", {when:(row, ctx) => hasSampleCalculation(row) && clustered(ctx)}),
        text("source", "Hypothèses, référence du calcul et logiciel", {when:hasSampleCalculation}),
        area("reason", "Justification ou contrainte documentée", {required:true})
      ]),
      repeated("sampleCounts", "Effectifs de la sélection", "Nom de l’effectif", [
        ref("step", "Étape déjà saisie dans Participants", "flow"), ref("population", "Population", "populations", {when:row => !row.step}),
        ref("group", "Groupe", "groups", {when:row => !row.step}), ref("window", "Fenêtre", "windows", {when:row => !row.step}),
        select("stage", "Étape ou base", stageChoices, {when:row => !row.step, required:true}),
        number("count", "Effectif ou durée", {when:row => !row.step}), text("unit", "Unité", {when:row => !row.step}),
        text("source", "Source de l’effectif", {when:row => !row.step}), area("difference", "Écart à la cible ou périmètre distinct")
      ])
    ],
    variablesQuantitatives:[
      repeated("quantitativeUses", "Traitement par variable", "Nom du traitement", [
        ref("variable", "Variable", "variables", {required:true}), ref("analysis", "Analyse", "analyses", {required:true}),
        multi("roles", "Usages dans l’analyse", roles), select("kind", "Traitement", transformation, {required:true}),
        text("unit", "Unité d’interprétation", {when:on("kind", "raw", "rescaled", "transform", "nonlinear", "repeated")}),
        text("increment", "Valeur ou incrément de comparaison", {when:on("kind", "raw", "rescaled", "nonlinear")}),
        text("function", "Fonction, base ou nœuds et paramètres", {when:on("kind", "transform", "nonlinear"), required:true}),
        area("domain", "Domaine de la transformation et règle hors domaine", {when:on("kind", "transform")}),
        area("bounds", "Catégories et seuils ouverts ou fermés", {when:on("kind", "categorized"), required:true}),
        text("reference", "Catégorie ou valeur de référence", {when:on("kind", "categorized", "nonlinear")}),
        select("repeated", "Résumé des mesures répétées", options({visit:"Valeur à la visite", change:"Variation depuis l’inclusion", slope:"Pente", aggregate:"Agrégation", other:"Autre"}), {when:on("kind", "repeated")}),
        ref("window", "Visite ou fenêtre utilisée", "windows", {when:on("kind", "repeated")}),
        area("reason", "Justification et date de fixation du traitement")
      ]),
      repeated("quantitativeSummaries", "Description générale et exceptions", "Nom du résumé", [
        ref("analysis", "Analyse ou tableau", "analyses"), ref("variable", "Variable si exception", "variables"),
        multi("kind", "Résumé descriptif", presentations, {required:true}), text("unit", "Unité et règle d’arrondi"),
        ref("groups", "Groupes", "groups", {multiple:true}), ref("window", "Fenêtre", "windows"), text("denominator", "Dénominateur du résumé")
      ])
    ],
    methodes:[
      repeated("analyses", "Fiches d’analyse et plan", "Nom de l’analyse", [
        ref("question", "Question", "questions", {required:true}), ref("population", "Population et unité", "populations", {required:true}),
        ref("criterion", "Critère", "criteria", {required:(row, ctx) => !operational(row, ctx),
          when:(row, ctx) => !operational(row, ctx) || ctx.rows("criteria").length > 0}),
        area("operationalCriterion", "Indicateur, condition de réussite et périmètre", {when:operational}),
        ref("window", "Fenêtre propre à l’analyse", "windows"),
        ref("groups", "Groupes ou conditions comparés", "groups", {multiple:true, when:(row, ctx) => comparison.includes(analysisIntent(row, ctx))}),
        ref("exposures", "Expositions ou prédicteurs", "variables", {multiple:true, when:(row, ctx) => [...comparison, "predict"].includes(analysisIntent(row, ctx))}),
        select("quantity", "Quantité à estimer", quantities, {required:true}),
        select("denominatorStage", "Base du dénominateur", stageChoices, {when:on("quantity", ...measuresWithDenominator)}),
        text("denominator", "Définition et unité du dénominateur", {when:on("quantity", ...measuresWithDenominator)}),
        text("contrast", "Contraste ou échelle d’interprétation", {when:(row, ctx) => comparison.includes(analysisIntent(row, ctx))}),
        select("planStatus", "Disponibilité du plan", options({documented:"Plan documenté", unavailable:"Plan indisponible", draft:"Plan en rédaction"})),
        select("method", "Famille ou méthode de calcul prévue", methods, {when:documentedPlan, required:true}),
        area("methodDetails", "Paramétrage, termes, hypothèses et contrôles prévus", {when:documentedPlan}),
        text("methodOther", "Nom de la méthode prévue", {when:row => documentedPlan(row) && row.method === "other", required:true}),
        select("conventions", "Conventions communes", options({inherit:"Hériter", override:"Dérogation spécifique"}), {when:documentedPlan}),
        area("override", "Conventions propres et motif", {when:row => documentedPlan(row) && row.conventions === "override", required:true}),
        select("state", "État du plan", options({draft:"Brouillon", confirmed:"Confirmé", amended:"Amendé"}), {when:documentedPlan, internal:true}),
        text("planVersion", "Version ou référence du plan", {when:documentedPlan}),
        area("diagnostic", "Test index, référence, seuil et indéterminés", {when:diagnostics}),
        area("prediction", "Jeux de données, évaluation et métriques", {when:predicts}),
        area("agreement", "Mesures appariées, répétitions et modèle d’accord", {when:on("quantity", "agreement")}),
        ref("evaluationSample", "Échantillon de validation de la règle", "populations", {when:on("quantity", "algorithmAccuracy")}),
        area("validation", "Comparateur de référence, échantillonnage et métriques", {when:on("quantity", "algorithmAccuracy")}),
        area("emulation", "Règle de clonage, période de grâce, censure et poids prévus", {when:row => documentedPlan(row) && row.method === "cloneCensorWeight"}),
        text("timeOrigin", "Origine et fin du suivi", {when:temporality}), area("censoring", "Censure et événements concurrents", {when:temporality}),
        area("remaining", "Décisions à clarifier", {internal:true})
      ]),
      card("plannedConventions", "Méthode générale prévue", [
        number("confidence", "Niveau des intervalles de confiance (en %)"),
        select("sides", "Alternative testée lorsqu’un test est prévu", options({two:"Bilatérale", one:"Unilatérale motivée", na:"Sans objet"})),
        text("alpha", "Seuil alpha si prévu"), text("software", "Logiciel et version prévus"),
        select("multiplicity", "Comparaisons multiples", options({no:"Aucun ajustement prévu", family:"Famille de tests définie", other:"Autre stratégie"})),
        area("multiplicityDetails", "Famille de tests, ordre et procédure", {when:on("multiplicity", "family", "other")}),
        area("presentation", "Conventions de présentation et d’arrondi")
      ]),
      repeated("adjustments", "Ajustement prévu", "Nom de l’ajustement", [
        ref("analysis", "Analyse", "analyses", {required:true}),
        select("strategy", "Stratégie d’ajustement", options({none:"Aucun prévu", fixed:"Variables fixées", documented:"Sélection documentée", na:"Sans objet"}), {required:true}),
        ref("variables", "Covariables", "variables", {multiple:true, when:on("strategy", "fixed", "documented")}),
        area("details", "Justification, codage et références", {when:on("strategy", "fixed", "documented")})
      ]),
      repeated("plannedMissing", "Données manquantes prévues", "Nom de la règle prévue", [
        ref("analysis", "Analyse", "analyses", {required:true}), ref("variables", "Variables concernées", "variables", {multiple:true}),
        multi("kinds", "Situations traitées", missingKinds),
        select("strategy", "Stratégie prévue", missingChoices.filter(([id]) => !["verifiedNone", "unavailable"].includes(id))),
        area("imputation", "Méthode, auxiliaires et mise en commun", {when:on("strategy", "imputation")}),
        number("imputations", "Nombre d’imputations", {when:on("strategy", "imputation")}),
        area("weighting", "Population, construction des poids et contrôles", {when:on("strategy", "weighting")}),
        area("details", "Hypothèse, périmètre et vérification de sensibilité")
      ]),
      repeated("applied", "Méthodes réalisées", "Nom de la méthode réalisée", [
        ref("analysis", "Fiche d’analyse associée", "analyses"),
        select("status", "Comparaison avec le plan", options({followed:"Conforme au plan", changed:"Modifiée", added:"Ajoutée après le plan", notDone:"Non réalisée", noPlan:"Plan indisponible"}), {required:true}),
        select("method", "Méthode appliquée", (row, ctx) => methods(pendingAnalysis(row, ctx), ctx), {when:row => row.status !== "notDone"}),
        area("details", "Modèle ou estimateur effectivement utilisé", {when:row => row.status !== "notDone"}),
        ref("population", "Population effectivement analysée", "populations", {when:row => row.status !== "notDone"}),
        ref("analysisSet", "Ensemble effectivement analysé dans Participants", "analysisSets", {when:row => row.status !== "notDone"}),
        ref("adjustments", "Variables d’ajustement retenues", "variables", {multiple:true, when:row => row.status !== "notDone"}),
        text("execution", "Exécution et repère de calcul", {when:row => row.status !== "notDone"}),
        area("checks", "Hypothèses et contrôles effectivement examinés", {when:row => row.status !== "notDone"}),
        area("emulation", "Règle de clonage, période de grâce, censure et poids appliqués", {when:row => row.status !== "notDone" && row.method === "cloneCensorWeight"}),
        area("reason", "Motif du changement, de l’ajout ou de l’absence d’analyse", {when:on("status", "changed", "added", "notDone"), required:true}),
        date("date", "Date de décision", {when:on("status", "changed", "added", "notDone")})
      ], {tab:"applied"}),
      repeated("methodChanges", "Écarts par décision", "Nom de la décision modifiée", [
        ref("applied", "Méthode réalisée", "applied", {required:true}),
        select("decision", "Décision modifiée", options({population:"Population", criterion:"Critère ou fenêtre", quantity:"Quantité cible",
          method:"Méthode", adjustment:"Ajustement", missing:"Données manquantes", output:"Sortie", other:"Autre"}), {required:true}),
        area("planned", "Valeur prévue", {required:true}), area("actual", "Valeur appliquée", {required:true}), area("reason", "Motif", {required:true}),
        date("date", "Date de décision"), text("source", "Référence de la décision")
      ], {tab:"applied", when:ctx => ctx.rows("applied").some(row => row.status === "changed")}),
      card("appliedConventions", "Description générale appliquée", [
        select("status", "Conventions communes", options({followed:"Reprises du plan", changed:"Modifiées", undocumented:"Plan indisponible"})),
        area("details", "Conventions effectivement utilisées"), area("reason", "Motif d’une dérogation", {when:on("status", "changed")}),
        text("software", "Logiciels et versions utilisés")
      ], {tab:"applied"}),
      repeated("appliedMissing", "Données manquantes traitées", "Nom de la règle appliquée", [
        ref("analysis", "Analyse", "analyses"), ref("planned", "Règle prévue", "plannedMissing"), ref("variables", "Variables concernées", "variables", {multiple:true}),
        multi("kinds", "Situations réellement constatées", missingKinds),
        select("strategy", "Traitement appliqué", [["same", "Prévu repris"], ...missingChoices]),
        number("observedMissing", "Nombre de valeurs ou dossiers manquants"), ref("population", "Périmètre concerné", "populations"),
        area("imputation", "Imputation effectuée, auxiliaires et mise en commun", {when:on("strategy", "imputation")}),
        number("imputations", "Nombre d’imputations", {when:on("strategy", "imputation")}),
        area("weighting", "Règle de construction et contrôle des poids", {when:on("strategy", "weighting")}),
        area("details", "Justification, effectif conservé et différences par groupe")
      ], {tab:"applied"}),
      repeated("designMethods", "Particularités du design dans l’analyse", "Nom de la particularité", [
        ref("analysis", "Analyse", "analyses", {required:true}),
        area("matching", "Appariement, strates ou paires dans la méthode", {when:(row, ctx) => matching(ctx)}),
        area("survey", "Poids, strates, grappes et estimation de la variance", {when:(row, ctx) => hasSurvey(ctx)}),
        area("repeated", "Dépendance des mesures, visites ou grappes", {when:(row, ctx) => paired(ctx) || clustered(ctx)}),
        area("followUp", "Début et fin de suivi et pertes", {when:(row, ctx) => ctx.family === "cohort" || temporality(pendingAnalysis(row, ctx), ctx)}),
        area("censoring", "Censure et événements concurrents", {when:(row, ctx) => temporality(pendingAnalysis(row, ctx), ctx)}),
        area("trial", "Groupe assigné ou reçu, ensemble choisi et événements intercurrents", {when:(row, ctx) => ctx.family === "trial"}),
        area("diagnostic", "Référence, vérification partielle et résultats indéterminés", {when:(row, ctx) => diagnostics(pendingAnalysis(row, ctx), ctx)}),
        area("prediction", "Évaluation interne ou externe, calibration et discrimination", {when:(row, ctx) => predicts(pendingAnalysis(row, ctx), ctx)}),
        area("other", "Autre règle effectivement appliquée")
      ], {tab:"applied"}),
      repeated("interactions", "Sous-groupes et interactions", "Nom de l’examen", [ref("analysis", "Analyse", "analyses", {required:true}),
        select("kind", "Type d’examen", options({descriptive:"Description stratifiée", interaction:"Interaction évaluée", exploratory:"Analyse exploratoire"})),
        ref("variable", "Facteur ou sous-groupe", "variables"), text("levels", "Niveaux ou groupes"),
        area("contrast", "Contraste, estimation et incertitude", {when:on("kind", "interaction")}), text("status", "Prévu ou exploratoire")
      ], {tab:"applied"}),
      repeated("predictionEvaluations", "Développement et validation des prédictions", "Nom de l’évaluation", [
        ref("analysis", "Analyse de prédiction", "analyses", {required:true}), ref("population", "Population évaluée", "populations"),
        ref("analysisSet", "Ensemble évalué dans Participants", "analysisSets"),
        select("role", "Rôle des données", options({development:"Développement", internal:"Validation interne", external:"Évaluation externe", other:"Autre"})),
        ref("window", "Horizon d’évaluation", "windows"), number("count", "Effectif de cet ensemble"),
        area("procedure", "Séparation des données, validation et métriques effectivement calculées")
      ], {tab:"applied", when:ctx => anyQuestion(ctx, "predict")}),
      repeated("sensitivity", "Analyses de sensibilité et complémentaires", "Nom de la variante", [
        ref("reference", "Analyse de référence", "analyses", {required:true}), ref("analysis", "Analyse variante", "analyses"),
        select("kind", "Lien avec la question originale", options({sensitivity:"Sensibilité pour la même quantité cible", complementary:"Analyse complémentaire"})),
        multi("variation", "Dimensions modifiées", options({population:"Population", criterion:"Définition du critère", window:"Fenêtre", method:"Méthode",
          adjustment:"Ajustement", missing:"Données manquantes", assumptions:"Hypothèse", other:"Autre"})),
        area("reason", "Motif et éléments maintenus pour la comparaison", {required:true}), ref("output", "Sortie liée", "outputs")
      ], {tab:"applied"}),
      repeated("expectedOutputs", "Sorties attendues", "Nom de la sortie attendue", [
        ref("analysis", "Analyse", "analyses", {required:true}), select("kind", "Type de résultat", proposedOutputs, {required:true}),
        select("format", "Support", outputFormats), area("layout", "Lignes, colonnes, visualisation et dénominateur attendus")
      ])
    ],
    resultats:[
      repeated("outputs", "Sorties et résultats", "Nom de la sortie", [
        select("origin", "Origine", options({expected:"Sortie attendue", exploratory:"Résultat exploratoire", free:"Résultat libre"})),
        ref("expected", "Sortie attendue", "expectedOutputs", {when:on("origin", "expected")}),
        ref("applied", "Méthode réalisée", "applied", {help:"L’analyse associée peut être reprise de la méthode."}),
        ref("analysis", "Analyse associée", "analyses", {when:directOutputAnalysis}),
        select("kind", "Nature du résultat", proposedOutputs), select("format", "Support", outputFormats),
        select("status", "Couverture du résultat", outputState, {required:true}),
        area("reason", "Motif si le résultat manque ou ne s’applique pas", {when:on("status", "missing", "notApplicable"), required:true}),
        ref("population", "Population effectivement décrite", "populations", {when:availableResult}),
        ref("group", "Groupe", "groups", {when:availableResult}), ref("window", "Fenêtre", "windows", {when:availableResult}),
        select("denominatorStage", "Base du dénominateur", stageChoices, {when:availableResult}),
        number("numerator", "Numérateur ou événements", {when:row => resultKind(row, "summary", "comparison", "timeToEvent", "feasibility", "flow")}),
        number("denominator", "Effectif ou durée au dénominateur", {when:availableResult}), text("unit", "Unité du dénominateur", {when:availableResult}),
        select("estimateKind", "Niveau d’ajustement", options({crude:"Brut", adjusted:"Ajusté", na:"Sans objet"}), {when:row => resultKind(row, "comparison", "timeToEvent")}),
        ref("referenceGroup", "Groupe de référence", "groups", {when:row => resultKind(row, "comparison", "timeToEvent")}),
        text("measure", "Mesure rapportée", {when:availableResult}), number("estimate", "Estimation", {when:availableResult}),
        number("lower", "Borne inférieure de l’intervalle", {when:availableResult}), number("upper", "Borne supérieure de l’intervalle", {when:availableResult}),
        number("confidence", "Niveau de confiance (en %)", {when:availableResult}), text("pValue", "Valeur de p rapportée", {when:row => resultKind(row, "comparison", "timeToEvent", "sensitivity")}),
        area("atRisk", "Nombre à risque aux échéances et suivi", {when:row => resultKind(row, "timeToEvent")}),
        area("contingency", "Tableau croisé du test et de la référence, indéterminés", {when:row => resultKind(row, "diagnostic")}),
        area("agreement", "Mesures appariées, limites d’accord et repère du graphique", {when:row => resultKind(row, "agreement")}),
        area("validation", "Calibration, discrimination et jeu d’évaluation", {when:row => resultKind(row, "prediction")}),
        area("referenceValidation", "Règle, référence et validation sur l’échantillon", {when:row => resultKind(row, "validation")}),
        area("finding", "Constat rédigé sur ce périmètre", {when:availableResult}),
        text("evidence", "Pièce, tableau, figure ou repère dans la sortie", {when:availableResult, help:crossTabGuidance}),
        text("execution", "Identifiant d’exécution, ligne ou cellule", {when:availableResult}), url("sourceUrl", "Lien public vers la preuve")
      ]),
      repeated("resultCountChecks", "Vérifier un effectif", "Nom du rapprochement", [
        ref("output", "Sortie", "outputs", {required:true}),
        select("comparison", "Comparabilité", options({same:"Même périmètre, unité, temps et étape", different:"Périmètres distincts", unverifiable:"Non vérifiable"})),
        number("textCount", "Effectif dans le texte", {when:on("comparison", "same")}), number("sourceCount", "Effectif dans la source", {when:on("comparison", "same")}),
        text("locator", "Repère de la preuve"), area("reason", "Motif ou explication", {when:on("comparison", "different", "unverifiable")})
      ])
    ],
    resume:[card("summary", "Résumé des résultats", [ref("outputs", "Sorties confirmées", "outputs", {multiple:true}),
      ref("risks", "Réserves à rappeler", "risks", {multiple:true}), area("synthesis", "Synthèse rédigée")])],
    discussion:[repeated("limitations", "Limites de l’analyse", "Nom de la limite", [ref("risk", "Risque déjà documenté", "risks"),
      ref("output", "Résultat affecté", "outputs"),
      select("kind", "Famille", options({selection:"Sélection ou représentativité", measurement:"Mesure", confounding:"Confusion",
        missing:"Données manquantes", precision:"Précision", transport:"Transférabilité", other:"Autre limite"})),
      select("direction", "Direction si elle peut être établie", options({increase:"Augmentation", decrease:"Diminution", uncertain:"Indéterminée"})),
      area("reason", "Mécanisme et conséquence pour la lecture", {required:true})])],
    conclusion:[card("conclusionDecisions", "Conclusion de l’analyse", [ref("outputs", "Résultats dont découle la conclusion", "outputs", {multiple:true}),
      select("kind", "Portée de la conclusion", options({description:"Description", comparison:"Comparaison", association:"Association", causal:"Effet causal documenté",
        performance:"Performance", feasibility:"Faisabilité"})),
      area("decision", "Règle de décision documentée", {when:on("kind", "feasibility")}), area("text", "Interprétation, périmètre et incertitude")])],
    annexeResultats:[repeated("appendixOutputs", "Sorties et renvois", "Nom du renvoi", [ref("outputs", "Sorties à joindre", "outputs", {multiple:true, required:true}),
      select("kind", "Type d’annexe", options({flow:"Flux complet", secondary:"Résultats secondaires", checks:"Contrôles et diagnostics",
        sensitivity:"Analyse de sensibilité", other:"Autre complément"})), area("note", "Précision sur les pièces")])],
    annexes:[
      repeated("methodAppendix", "Registres méthodologiques", "Nom du registre", [
        select("kind", "Type de registre", options({definitions:"Définitions", selection:"Sélection", codes:"Codes et dérivations", matching:"Appariement ou sondage",
          plan:"Plan et amendements", diagnostics:"Diagnostics", other:"Autre"})),
        ref("variables", "Variables ou codes documentés", "variables", {multiple:true}), ref("analyses", "Analyses concernées", "analyses", {multiple:true}),
        area("details", "Contenu complémentaire et modalités d’accès")
      ]),
      repeated("methodSources", "Sources et code", "Nom de la référence", [
        select("kind", "Type de référence", options({protocol:"Protocole", sap:"Plan d’analyse", dictionary:"Dictionnaire", extraction:"Extraction", script:"Script",
          execution:"Exécution", data:"Données ou agrégats", other:"Autre référence"})),
        ref("source", "Source déjà définie", "sources"), text("version", "Version et identifiant"), url("url", "Lien vers le document"),
        select("access", "Accès", options({public:"Public", restricted:"Sous restriction", aggregate:"Agrégats accessibles", unavailable:"Information indisponible"})),
        area("details", "Modalités d’accès, code ou repère vers le document")
      ], {tab:"sources"}),
      card("studyGovernance", "Cadre et enregistrement déclarés", [
        select("framework", "Cadre explicitement déclaré dans la source", options({mr004:"MR-004", other:"Autre cadre", undocumented:"Non documenté"})),
        text("registration", "Référence et registre"), url("url", "Lien vers la déclaration publique"),
        area("evidence", "Section du rapport et éléments documentés")
      ], {tab:"sources"})
    ]
  });
})();

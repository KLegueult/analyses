(() => {
  "use strict";

  const hasText = value => typeof value === "string" && Boolean(value.trim());
  const hasAny = (...values) => values.some(hasText);
  const variableRoles = [
    ["outcomes", "Définir le critère", "Précisez ce qui compte comme événement ou mesure et la fenêtre retenue."],
    ["exposures", "Définir l’exposition ou le prédicteur", "Précisez la fenêtre, l’unité ou le codage réellement utilisé."],
    ["confounders", "Préciser le rôle dans l’analyse", "Indiquez si cette variable sert à l’ajustement ou à étudier une modification d’effet."],
    ["diagnosticCriteria", "Définir les cas", "Décrivez la règle qui permet de classer une observation comme un cas."]
  ];
  const legacyVariableReference = /^(?:.* )?\[[a-zA-Z_][a-zA-Z0-9_]*(?: · [^\[\]\n]+)?\]$/;

  function add(out, field, label, detail, tab) {
    out.push({label, detail, field, ...(tab ? {tab} : {})});
  }

  function rows(kind, fields) {
    return (window.analysisMethodDesign?.methodRows(kind, key => fields[key]) ?? [])
      .filter(([, values]) => Object.values(values).some(hasText));
  }

  const chapters = {
    contexte(fields, state, out) {
      if (state.legacy || (hasText(fields.background) && !hasAny(fields.clinicalProblem, fields.practicalRelevance,
        fields.currentKnowledge, fields.studySituation))) return;
      if (!hasText(fields.clinicalProblem)) {
        add(out, "clinicalProblem", "Situer le problème clinique", "Décrivez ce qui motive cette analyse dans la prise en charge ou le recueil.");
      }
      if (hasAny(fields.clinicalProblem, fields.currentKnowledge, fields.studySituation) && !hasText(fields.rationale)) {
        add(out, "rationale", "Expliquer ce qui reste à éclaircir", "Reliez les connaissances disponibles à l’incertitude précise que l’analyse doit éclairer.");
      }
    },

    objectif(fields, state, out) {
      if (state.legacy) return;
      if (!hasText(fields.question)) {
        add(out, "question", "Formuler la question d’analyse", "Indiquez l’action attendue, ce qui est étudié et la population concernée.");
      } else if (!state.type) {
        add(out, "analysisType", "Choisir le type d’objectif", "Le choix permet d’adapter les champs de Design à ce que l’analyse doit établir.");
      }
    },

    design(fields, state, out) {
      const {type, legacy} = state;
      const knownDesign = hasAny(fields.studyDesign, state.planned("studyDesign"));
      const started = hasAny(fields.designCollection, fields.designCentres);
      if (!fields.designFamily && (!knownDesign || started) && !legacy) {
        add(out, "designFamily", "Identifier le schéma d’étude", "Indiquez le plan de l’étude dont proviennent les données de cette analyse.");
      }
      if (fields.designFamily && !fields.designCollection && !legacy && !knownDesign) {
        add(out, "designCollection", "Situer le recueil dans le temps", "Précisez si les données existaient déjà au démarrage ou devaient encore être recueillies.");
      }
      if (legacy || (hasText(fields.studyDesign) && !fields.designFamily && !started)) return;
      if (["feasibility", "preparation"].includes(type) && !hasText(fields.feasibilityCriterion) &&
          !state.references("design.feasibilityCriterion").length) {
        add(out, "feasibilityCriterion", type === "preparation" ? "Décrire le contrôle de préparation" : "Définir le critère de faisabilité",
          "Précisez le contrôle ou la condition qui permet de conclure sur la préparation des données ou la faisabilité.");
      }
      if (type === "sensitivity" && !hasText(fields.sensitivitySubject)) {
        add(out, "sensitivitySubject", "Nommer la variante évaluée", "Indiquez ce qui change par rapport à l’analyse de référence.");
      }
      if (["comparative", "model"].includes(type) && !hasAny(fields.criterion, state.planned("mainOutcome")) &&
          !state.references("design.criterion").length) {
        add(out, "criterion", "Préciser le critère étudié", "Nommez le résultat qui sera comparé, expliqué ou prédit.");
      }
      const group = hasText(fields.group) || state.references("design.group").length;
      const comparator = hasText(fields.comparator) || state.references("design.comparator").length;
      if (type === "comparative" && (!group || !comparator)) {
        add(out, group ? "comparator" : "group", "Identifier les groupes comparés", "Nommez la population étudiée et le groupe de comparaison.");
      }
      if (fields.designFamily === "cohort" && fields.designOutcomeScale === "event" && fields.designHiddenTiming !== "1" &&
          hasText(fields.criterion) && !hasAny(fields.timepoint, state.planned("mainTimepoint"))) {
        add(out, "timepoint", "Situer la fenêtre du critère", "Indiquez à partir de quel événement et pendant quelle durée le critère a été recherché.");
      }
    },

    cadre(fields, state, out) {
      if (state.legacy) return;
      const hasPeriod = hasAny(fields.plannedPeriod, fields.observedPeriod, fields.period);
      const anchor = window.analysisMethodDesign?.presetText?.("periodAnchor", fields.periodAnchorChoice, fields.periodAnchor) || fields.periodAnchor;
      if (hasPeriod && !hasText(anchor)) {
        const field = fields.periodAnchorChoice === "other" ? "periodAnchor" : "periodAnchorChoice";
        add(out, field, "Nommer l’événement qui date la période", "Précisez quelle date détermine l’appartenance à la période, par exemple l’admission ou la mesure.");
      }
      if (!hasAny(fields.followupPeriods, state.planned("plannedFollowup"))) {
        if (hasText(fields.observedPeriod) && !fields.observedPhase) {
          add(out, "observedPhase", "Préciser la phase observée", "Indiquez si la période documente le recrutement, l’exposition, le suivi ou le recueil.");
        } else if (hasText(fields.plannedPeriod) && !fields.plannedPhase) {
          add(out, "plannedPhase", "Préciser la phase prévue", "Identifiez la phase à laquelle correspondent les dates prévues.");
        }
      }
      if (!hasPeriod && !hasAny(fields.followupPeriods, state.planned("plannedFollowup")) &&
          hasAny(fields.extraction, state.fields("mesures").dataSource)) {
        add(out, "observedPeriod", "Distinguer observation et extraction", "Situez la période des événements ou données auxquels l’analyse se rapporte.");
      }
    },

    population(fields, state, out) {
      const current = fields.populationLayout === "2" || (!fields.populationLayout && !hasAny(fields.included, fields.excluded));
      if (!state.legacy && !hasAny(fields.eligibility, state.planned("eligibility"))) {
        add(out, "eligibility", "Décrire les critères de sélection", "Précisez qui pouvait être inclus et à quel moment les critères étaient appliqués.", "content");
      }
      if (current && !state.legacy && hasAny(fields.eligibility, fields.plannedPopulation) && !hasAny(fields.selection, state.planned("sampling"))) {
        const detail = state.family === "caseControl"
          ? "Expliquez comment les cas et les témoins ont été identifiés et pourquoi ces témoins ont été choisis."
          : state.family === "cohort" ? "Décrivez le repérage des participants et les modalités de suivi, si elles s’appliquent."
            : "Décrivez la source et la méthode utilisées pour identifier les participants.";
        add(out, "selection", "Préciser comment les participants ont été sélectionnés", detail, "content");
      }
      if (!current) return;
      if (fields.hasExclusions === "yes" && !hasText(fields.excludedCount)) {
        add(out, "excludedCount", "Renseigner l’effectif exclu", "Les exclusions sont indiquées dans le parcours réalisé. Renseignez leur effectif s’il est connu.", "observed");
      }
      if (fields.hasExclusions === "yes" && !hasText(fields.exclusionReasons)) {
        add(out, "exclusionReasons", "Documenter les motifs d’exclusion", "Associez les motifs au périmètre qui a effectivement été écarté.", "observed");
      }
      if (!state.legacy && hasText(fields.initialCount) && !hasText(fields.analysedCount)) {
        add(out, "analysedCount", "Préciser l’effectif analysé", "Indiquez combien d’unités ont contribué à l’analyse, sur le périmètre réellement retenu.", "observed");
      }
    },

    variables(fields, state, out) {
      if (state.legacy) return;
      for (const [field, label, detail] of variableRoles) {
        const lines = (fields[field] ?? "").split("\n").map(line => line.trim()).filter(Boolean);
        const referencesOnly = lines.length && lines.every(line => legacyVariableReference.test(line));
        if (referencesOnly || (!lines.length && state.references("variables." + field).length)) {
          add(out, field, label, detail);
        }
      }
      if (!out.length && !hasText(fields.outcomes) &&
          (hasAny(state.fields("design").criterion, state.planned("mainOutcome")) || state.references("design.criterion").length) &&
          !["feasibility", "preparation", "descriptive"].includes(state.type)) {
        add(out, "outcomes", "Définir le critère dans les données", "Transformez le critère nommé dans Design en une règle de mesure ou de classement reproductible.");
      }
    },

    mesures(fields, state, out) {
      const measurements = rows("measurementLink", fields);
      for (const [name, measurement] of measurements) {
        if (!hasText(measurement.subject) && !state.references("mesures." + name).length) {
          add(out, name + ".subject", "Identifier la variable mesurée", "Reliez la source ou le procédé déjà saisi à la variable qu’il décrit.");
        } else if (!hasText(measurement.source)) {
          add(out, name + ".source", "Identifier la source réellement utilisée", "Indiquez d’où provient cette variable pour l’analyse réalisée.");
        } else if (!hasText(measurement.method)) {
          add(out, name + ".method", "Décrire la mesure de la variable", "Précisez l’instrument, la procédure ou le moment qui détermine la valeur utilisée.");
        }
      }
      if (state.legacy || measurements.length) return;
      if (!hasText(fields.dataSource) && hasAny(fields.plannedDataSource, fields.measurement, state.planned("dataSources"))) {
        add(out, "dataSource", "Identifier la source finalement utilisée", "Indiquez la source effective, y compris si elle correspond au plan.");
      } else if (hasText(fields.dataSource) && !hasText(fields.measurement)) {
        add(out, "measurement", "Documenter le mode de mesure", "Pour le critère principal, précisez comment la valeur a été mesurée ou obtenue à partir de cette source.");
      }
      if (!out.length && !hasAny(fields.dataSource, fields.measurement) && state.references("variables.outcomes").length) {
        add(out, "add-measurementLink", "Relier le critère à sa mesure", "Indiquez la source utilisée et comment la valeur a été obtenue pour le critère déjà référencé.");
      }
      if (state.type === "comparative" && hasText(fields.measurement) && !hasText(fields.comparability)) {
        const {group, comparator} = state.fields("design");
        if (hasText(group) && hasText(comparator) && group.trim() !== comparator.trim()) {
          add(out, "comparability", "Relire la mesure entre les groupes", "Précisez les différences de procédure ou indiquez la procédure commune si elle est pertinente pour l’interprétation.");
        }
      }
    },

    biais(fields, state, out) {
      const biases = rows("biasLink", fields);
      for (const [name, bias] of biases) {
        if (!hasText(bias.subject)) {
          add(out, name + ".subject", "Nommer le risque concerné", "Indiquez à quel biais la mesure mise en œuvre répond.");
        } else if (!hasText(bias.method)) {
          add(out, name + ".method", "Documenter la mesure prise", "Précisez ce qui a été fait ou indiquez qu’aucune mesure spécifique n’a été appliquée.");
        }
      }
      const noSpecificBias = /^(?:aucun\b|sans objet\b|non applicable\b)/i.test(fields.bias?.trim() ?? "");
      if (!state.legacy && hasText(fields.bias) && !noSpecificBias && !hasText(fields.biasMitigation) && !biases.length) {
        add(out, "biasMitigation", "Relier les biais aux mesures prises", "Décrivez la mesure réellement mise en œuvre pour chaque risque important, s’il y en a une.");
      }
      if (!state.legacy && !hasAny(fields.bias, fields.biasMitigation) && !biases.length &&
          state.fields("population").hasExclusions === "yes" && hasText(state.fields("population").exclusionReasons)) {
        add(out, "bias", "Relire le risque lié aux exclusions", "Les exclusions sont décrites dans Participants. Précisez si elles ont pu modifier le profil de la population analysée.");
      }
    },

    tailleEtude(fields, state, out) {
      if (state.legacy || hasText(fields.sizeRationale)) return;
      const population = state.fields("population");
      if (["preparation", "feasibility"].includes(state.type) && !hasAny(population.initialCount, population.analysedCount, population.included)) return;
      add(out, "sizeRationale", "Expliquer comment l’effectif a été fixé",
        "Indiquez si l’effectif découle des dossiers éligibles sur une période ou d’un calcul prévu, puis précisez la base du choix.");
    },

    variablesQuantitatives(fields, state, out) {
      const treatments = rows("quantitativeUse", fields);
      for (const [name, use] of treatments) {
        if (!hasText(use.subject)) {
          add(out, name + ".subject", "Nommer la variable quantitative", "Indiquez à quelle variable correspond le traitement saisi.");
        } else if (!use.mode) {
          add(out, name + ".mode", "Indiquer le traitement appliqué", "Précisez si la variable a été conservée en continu, transformée ou regroupée.");
        } else if (use.mode === "grouped") {
          if (!hasText(use.bounds)) add(out, name + ".bounds", "Préciser les bornes des catégories", "Indiquez où se rangent les valeurs exactement égales à une borne.");
          if (!hasText(use.reason)) add(out, name + ".reason", "Justifier le regroupement", "Expliquez l’origine des seuils et précisez quand ils ont été choisis si cela est connu.");
        } else if (use.mode === "transformed" && !hasText(use.method)) {
          add(out, name + ".method", "Décrire la transformation appliquée", "Nommez la transformation et l’échelle interprétée dans l’analyse.");
        } else if (use.mode === "continuous" && !hasText(use.method) && ["comparative", "model"].includes(state.type)) {
          add(out, name + ".method", "Préciser l’échelle du résultat", "Si l’effet est rapporté pour un incrément donné, indiquez lequel et précisez la forme utilisée si elle est pertinente.");
        }
      }
      if (!state.legacy && !treatments.length && !hasAny(fields.quantitativeHandling, fields.cutoffs) &&
          variableRoles.some(([role]) => state.references("variables." + role).some(item => /^(?:numeric|integer|continuous)$/i.test(item.type)))) {
        add(out, "add-quantitativeUse", "Décrire le traitement d’une variable quantitative", "Indiquez comment une variable quantitative référencée a été introduite dans l’analyse.");
      }
    },

    methodes(fields, state, out) {
      const methods = rows("statisticalUse", fields);
      const technique = window.analysisMethodDesign?.statisticalTechnique;
      const plan = hasAny(fields.plannedMethod, state.planned("mainAnalysis"), state.planned("analysisMethod")) ||
        state.plans.some(item => hasText(item.method));
      if (!state.legacy && !state.plans.length && plan) {
        add(out, "add-plannedUse", "Décliner le plan en fiches d’analyse",
          "Reliez chaque question à son critère, à son dénominateur et à la sortie attendue.", "content");
      }
      for (const [name, method] of methods) {
        if (method.decision === "changed" && !hasText(method.reason)) {
          add(out, name + ".reason", "Expliquer l’écart au plan", "Indiquez la raison du changement pour cette analyse.", "applied");
        }
        if (!technique?.(method)) {
          const field = !method.family ? "family" : method.family === "specific" || method.technique === "other" ? "custom" : "technique";
          add(out, name + "." + field, "Nommer la méthode appliquée", "Identifiez le test, le modèle ou la règle réellement utilisée pour cette analyse.", "applied");
        }
      }
      const legacyMethod = hasAny(fields.appliedMethod, fields.summaryMethod, fields.feasibilityMethod, fields.method, fields.otherMethod);
      if (!state.legacy && !methods.length && !legacyMethod) {
        add(out, "appliedMethod", "Documenter ce qui a été réalisé",
          plan ? "Décrivez la méthode utilisée et son éventuel écart par rapport au plan de référence."
            : "Décrivez la méthode utilisée ou expliquez pourquoi l’analyse n’a pas pu être réalisée.", "applied");
      }
      if (!state.legacy && fields.plannedAdjustment === "yes" && ["comparative", "model", "sensitivity"].includes(state.type) &&
          !hasAny(fields.plannedCovariates, state.planned("adjustments")) && !state.references("methodes.plannedCovariates").length) {
        add(out, "plannedCovariates", "Préciser l’ajustement prévu", "Indiquez quelles variables devaient être prises en compte et, si utile, pourquoi.", "content");
      }
      if (!state.legacy && (legacyMethod || methods.some(([, method]) => technique?.(method))) &&
          hasAny(fields.plannedMissing, state.planned("missingStrategy")) && !hasAny(fields.appliedMissing, fields.missingData, fields.missingDetail)) {
        add(out, "appliedMissing", "Préciser le traitement réellement appliqué", "La stratégie prévue est documentée. Indiquez comment les données manquantes ont été traitées dans l’analyse réalisée.", "applied");
      }
      for (const item of state.plans) {
        if (item.status === "confirmed") continue;
        if (hasText(item.remaining)) {
          add(out, item.id + ".remaining", "Revoir une décision du plan", "Reprenez la question laissée ouverte dans cette fiche d’analyse et consignez le choix et son motif.", "content");
        } else if (hasText(item.question) && !hasText(item.method)) {
          add(out, item.id + ".method", "Indiquer la méthode prévue pour cette question", "Nommez la méthode pressentie ou indiquez la décision encore ouverte dans la fiche.", "content");
        } else if (hasText(item.method) && !hasText(item.question)) {
          add(out, item.id + ".question", "Relier la méthode prévue à sa question", "Indiquez quelle question d’analyse cette fiche doit permettre de traiter.", "content");
        }
      }
    }
  };

  function review(chapter, context = {}) {
    if (!Object.hasOwn(chapters, chapter)) return [];
    const fields = key => context.chapters?.[key] ?? {};
    const refs = (context.references ?? []).flatMap(item => item?.references ?? [item]);
    const state = {
      fields,
      type: fields("objectif").analysisType || fields("design").analysisType,
      family: fields("design").designFamily,
      legacy: hasText(context.sections?.[chapter]),
      plans: (context.planned ?? []).filter(item => /^plannedUse[1-8]$/.test(item?.id)),
      planned: key => refs.find(item => item?.key === key)?.value,
      references: key => context.variableReferences?.[key] ?? []
    };
    const out = [];
    chapters[chapter](fields(chapter), state, out);
    if (context.tab) out.sort((a, b) => Number(b.tab === context.tab) - Number(a.tab === context.tab));
    return out.slice(0, 3);
  }

  window.analysisMethodReview = {review};
})();

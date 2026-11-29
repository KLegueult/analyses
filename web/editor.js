// Dispositions de rédaction et commandes des fenêtres de méthode.
(() => {
  "use strict";

  const dayFormat = new Intl.DateTimeFormat("fr-FR", {day:"2-digit", month:"2-digit", year:"numeric"});
  const timelineFields = [
    ["plannedPeriod", "planned", "Période prévue", true],
    ["observedPeriod", "observed", "Période observée", true],
    ["extraction", "extraction", "Extraction", false]
  ];

  function datedValue(input, range, parseDate) {
    const value = input.value.trim();
    const [from, to] = parseDate(value, range);
    if (from && (!range || to)) return {state:to && to > from ? "range" : "point", from, to:to ?? from};
    return {state:value ? "text" : "empty"};
  }

  function calendarDay(value) {
    const day = new Date(0);
    day.setUTCFullYear(value.getFullYear(), value.getMonth(), value.getDate());
    return day.getTime();
  }

  function calendarTimeline(ctx, fields) {
    const {el, parseDate} = ctx;
    const firstDate = el("span", {});
    const lastDate = el("span", {});
    const axis = el("div", {class:"ed-method-timeline-axis", "aria-hidden":"true"},
      el("div", {class:"ed-method-timeline-dates"}, firstDate, lastDate));
    const lanes = timelineFields.filter(([key]) => fields[key]).map(([key, kind, label, range]) => {
      const field = fields[key];
      const input = field.querySelector(".ed-input");
      const trigger = field.querySelector(".ed-date-trigger");
      const dialog = field.querySelector("dialog");
      const trackText = el("span", {class:"ed-method-track-text", id:dialog.id + "-track-value"});
      const scale = el("span", {class:"ed-method-track-scale", "aria-hidden":"true"},
        el("span", {class:"ed-method-track-mark"}));
      const caption = el("span", {class:"ed-method-track-label", text:label});
      const track = el("button", {type:"button", class:"ed-method-track", "data-kind":kind,
        "aria-label":"Ouvrir le calendrier — " + label, "aria-haspopup":"dialog", "aria-controls":dialog.id,
        "aria-describedby":trackText.id}, caption,
      el("span", {class:"ed-method-track-data"}, scale, trackText), trigger.firstElementChild.cloneNode(true));
      track.addEventListener("click", () => {
        trigger.click();
        if (dialog.open) dialog.addEventListener("close", () => track.focus({preventScroll:true}), {once:true});
      });
      const updatePhase = () => {
        const phase = calendarPhaseLabel(ctx.value(kind + "Phase"));
        caption.textContent = [label, phase].filter(Boolean).join(" · ");
        track.setAttribute("aria-label", "Ouvrir le calendrier — " + caption.textContent);
      };
      if (range) {
        ctx.onValuesChange(updatePhase);
        updatePhase();
      }
      // Le dialogue reste accessible depuis la frise lorsque les champs sont repliés.
      return {range, input, track, trackText, dialog};
    });

    function updateTimeline() {
      const values = lanes.map(({input, range}) => datedValue(input, range, parseDate));
      const dates = values.flatMap(({from, to}) => from ? [from, to] : []).sort((a, b) => a - b);
      const first = dates[0];
      const last = dates.at(-1);
      axis.hidden = !first;
      axis.dataset.single = String(Boolean(first && first.getTime() === last.getTime()));
      firstDate.textContent = first ? dayFormat.format(first) : "";
      lastDate.textContent = last && last - first ? dayFormat.format(last) : "";
      const start = first ? calendarDay(first) : 0;
      const end = last ? calendarDay(last) : 0;
      const position = date => end === start ? "50%" : (100 * (calendarDay(date) - start) / (end - start)) + "%";

      lanes.forEach(({range, input, track, trackText}, index) => {
        const {state, from, to} = values[index];
        track.dataset.state = state;
        track.style.setProperty("--track-start", from ? position(from) : "0%");
        track.style.setProperty("--track-end", to ? position(to) : "0%");
        trackText.textContent = state === "empty" ? (range ? "Choisir une période" : "Choisir une date") :
          state === "text" ? input.value.trim() : state === "point" ? dayFormat.format(from) :
          dayFormat.format(from) + " au " + dayFormat.format(to);
      });
    }

    lanes.forEach(({input}) => input.addEventListener("input", updateTimeline));
    updateTimeline();
    return el("div", {class:"ed-method-timeline", role:"group", "aria-label":"Frise des périodes et de l’extraction"},
      axis, ...lanes.flatMap(({track, dialog}) => [track, dialog]));
  }

  function methodDisclosure(ctx, key, help) {
    const {el} = ctx;
    const field = prompted(ctx, key, help);
    if (!field) return undefined;
    const label = field.firstElementChild;
    const input = field.querySelector(".ed-input");
    const state = el("small", {class:"ed-method-disclosure-state", text:"Renseigné"});
    const summary = el("summary", {}, el("span", {text:label.textContent}), state);
    label.classList.add("sr-only");
    const update = () => { state.hidden = !input.value.trim(); };
    input.addEventListener("input", update);
    update();
    return el("details", {class:"ed-method-disclosure"}, summary, field);
  }

  function prompted(ctx, name, placeholder, className = "") {
    const field = ctx.slot(name, className);
    const input = field?.querySelector(".ed-input");
    if (input && !input.placeholder) input.placeholder = placeholder;
    return field;
  }

  function writingHint(ctx, field, key, initial = "") {
    if (!field) return undefined;
    const input = field.querySelector(".ed-input");
    const label = field.firstElementChild;
    const hint = ctx.el("small", {class:"ed-writing-field-hint ed-context-hint", id:"ed-hint-" + key, text:initial});
    hint.hidden = !initial;
    label.after(hint);
    if (field.matches("label")) {
      // Give the input a visible label and announce the help separately.
      label.id = hint.id + "-label";
      input.setAttribute("aria-labelledby", label.id);
    }
    const descriptions = input.getAttribute("aria-describedby");
    input.setAttribute("aria-describedby", [descriptions, hint.id].filter(Boolean).join(" "));
    return hint;
  }

  const missingChoices = [
    ["complete", "Analyse en cas complets", "Précisez les variables nécessaires et le périmètre retenu."],
    ["imputation", "Imputation", "Précisez les variables imputées et la méthode d’imputation."],
    ["weighting", "Pondération", "Précisez comment les poids sont calculés."],
    ["other", "Autre stratégie", "Décrivez la stratégie retenue et ses conditions d’application."]
  ];
  const writingPresets = {
    rationale:["Angle du rationnel", [
      ["frequency", "Fréquence mal connue", "Ex. La fréquence de l’événement reste à estimer dans la population étudiée."],
      ["mixed", "Résultats discordants", "Ex. Expliquez quelles études divergent et sur quel résultat."],
      ["population", "Population peu étudiée", "Ex. Précisez la population qui manque dans les études disponibles."],
      ["practice", "Besoin opérationnel", "Ex. Nommez la décision que cette analyse doit éclairer."]
    ]],
    periodAnchor:["Événement qui date la période", [
      ["admission", "Admission", "Ex. Admission dans le service index"],
      ["inclusion", "Inclusion", "Ex. Date d’inclusion consignée dans le registre"],
      ["intervention", "Intervention", "Ex. Date de l’intervention index"],
      ["discharge", "Sortie", "Ex. Sortie du séjour index"],
      ["measurement", "Mesure", "Ex. Date du prélèvement initial"],
      ["other", "Autre repère", "Indiquez l’événement et la date retenue."]
    ]],
    selection:["Mode de sélection", [
      ["all", "Tous les éligibles", "Précisez le périmètre et la période couverts."],
      ["consecutive", "Inclusions consécutives", "Précisez le lieu, la période et les interruptions éventuelles."],
      ["random", "Tirage aléatoire", "Précisez la base de sondage et la méthode de tirage."],
      ["targeted", "Sélection ciblée", "Précisez les règles qui déterminent la sélection."],
      ["other", "Autre mode", "Décrivez le mode de sélection."]
    ]],
    diagnosticCriteria:["Règle d’identification des cas", [
      ["code", "Code diagnostique", "Indiquez le système de codage, les codes et la période retenue."],
      ["threshold", "Seuil de mesure", "Précisez l’unité, le seuil et le nombre de mesures requises."],
      ["clinical", "Confirmation clinique", "Précisez les critères cliniques et le mode de confirmation."],
      ["composite", "Règle combinée", "Précisez les critères combinés et les conditions à remplir."],
      ["other", "Autre règle", "Décrivez comment un cas a été identifié."]
    ]],
    dataSource:["Type de source utilisée", [
      ["care", "Dossier de soins", "Indiquez les dossiers de soins et le périmètre consultés."],
      ["registry", "Registre ou base administrative", "Nommez la base, la version et la période couvertes."],
      ["questionnaire", "Questionnaire", "Nommez le questionnaire et le contexte de passation."],
      ["linked", "Sources couplées", "Nommez les sources et la règle de rapprochement."],
      ["other", "Autre source", "Nommez la source et précisez sa provenance."]
    ]],
    sizeRationale:["Base de l’effectif", [
      ["eligible", "Ensemble des éligibles", "Indiquez le périmètre et la période d’inclusion."],
      ["precision", "Calcul de précision", "Précisez le paramètre, la précision cible et les hypothèses du calcul."],
      ["power", "Calcul de puissance", "Précisez l’effet cible, la puissance visée et les hypothèses du calcul."],
      ["available", "Échantillon disponible", "Expliquez la contrainte qui a fixé le nombre d’observations."],
      ["other", "Autre justification", "Expliquez comment la taille a été fixée."]
    ]],
    plannedMissing:["Stratégie prévue", missingChoices],
    appliedMissing:["Stratégie appliquée", missingChoices]
  };

  function presetText(name, choice, detail) {
    const text = String(detail ?? "").trim();
    if (!choice || choice === "other" || name === "rationale" || (!text && name !== "periodAnchor")) return text;
    const label = writingPresets[name]?.[1].find(([id]) => id === choice)?.[1];
    if (!label || label.localeCompare(text, "fr", {sensitivity:"base"}) === 0) return text;
    return [label, text].filter(Boolean).join(" · ");
  }

  function writingChoice(ctx, name, field) {
    if (!field || !Object.hasOwn(writingPresets, name)) return null;
    const [label, options] = writingPresets[name];
    const key = name + "Choice";
    const input = field.querySelector(".ed-input");
    const placeholder = input.placeholder;
    const axis = choiceAxis(ctx, key, label, options.map(([id, title, help]) => [id, title, null, help]));
    axis.classList.add("ed-method-choice");
    ctx.onValuesChange(() => {
      input.placeholder = options.find(([id]) => id === ctx.value(key))?.[2] ?? placeholder;
    });
    return axis;
  }

  const calendarPhases = [
    ["recruitment", "Recrutement"], ["exposure", "Exposition"], ["followup", "Suivi"], ["collection", "Recueil"]
  ];
  const calendarPhaseLabel = key => calendarPhases.find(([phase]) => phase === key)?.[1] ?? "";

  // Also recognize references inserted by earlier versions of the editor.
  const packReferenceLine = /^(?:.* )?\[[a-zA-Z_][a-zA-Z0-9_]*(?: · [^\[\]\n]+)?\]$/;
  function variableStatus(value) {
    const lines = value.split("\n").map(line => line.trim()).filter(Boolean);
    return !lines.length ? "" : lines.every(line => packReferenceLine.test(line)) ? "Référence ajoutée" : "Définition saisie";
  }

  const packVariableLabel = variable => variable.label || variable.name;
  const packVariableAddress = variable => [variable.form, variable.name].filter(Boolean).join(" / ");
  const packSearch = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").trim();
  const packVariableSearch = variable => packSearch([variable.name, variable.label, variable.form, variable.formLabel,
    variable.type, variable.redcapType, ...(variable.exportColumns ?? [])].join(" "));
  function packLabel(pack) {
    const date = new Date(pack.generatedAt);
    const identity = pack.id || pack.packId;
    return [pack.packId ? pack.packName : pack.name, pack.projectId && "REDCap " + pack.projectId,
      Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("fr-FR", {dateStyle:"medium", timeStyle:"short"}).format(date),
      identity && "Dictionnaire " + identity.slice(0, 10)
    ].filter(Boolean).join(" · ");
  }

  function dictionaryFields(variable) {
    return [
      ["Nom technique", variable.name], ["Formulaire", [variable.formLabel, variable.form].filter(Boolean).join(" · ")],
      ["Type d’analyse", variable.type], ["Type REDCap", variable.redcapType],
      ["Origine", ({raw:"Brute", derived:"Dérivée"})[variable.origin]], ["Nature", variable.nature],
      ["Validation", variable.validation], ["Minimum de validation", variable.validationMin],
      ["Maximum de validation", variable.validationMax], ["Colonnes déclarées", variable.exportColumns?.join(", ")],
      ["Formule", variable.formula]
    ].filter(([, value]) => value);
  }

  function dictionaryRecord(el, variable) {
    return el("div", {}, el("dl", {class:"ed-variable-choices", "aria-label":"Définition de la variable"},
      ...dictionaryFields(variable).flatMap(([label, text]) => [el("dt", {text:label}), el("dd", {text})])),
      variable.choices?.length ? el("section", {class:"ed-variable-modalities"},
        el("h3", {text:"Modalités"}), el("dl", {class:"ed-variable-choices"},
          ...variable.choices.flatMap(([code, label]) => [el("dt", {text:code}), el("dd", {text:label})]))) : null);
  }

  function dictionaryCSV(pack) {
    // Les métadonnées, notamment les formules REDCap, s’ouvrent comme du texte dans un tableur.
    const cell = value => {
      const text = String(value ?? "");
      return '"' + (/^\s*[=+\-@]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
    };
    const headings = ["Formulaire", "Libellé du formulaire", "Variable", "Libellé", "Type d’analyse", "Type REDCap",
      "Origine", "Nature", "Validation", "Minimum", "Maximum", "Colonnes déclarées", "Modalités", "Formule",
      "Projet REDCap", "Généré le", "Identifiant du dictionnaire"];
    return "\uFEFF" + [headings, ...pack.variables.map(variable => [variable.form, variable.formLabel, variable.name, variable.label,
      variable.type, variable.redcapType, variable.origin, variable.nature, variable.validation, variable.validationMin,
      variable.validationMax, variable.exportColumns?.join(", "), variable.choices.map(([code, name]) => code + " = " + name).join(" | "),
      variable.formula, pack.projectId, pack.generatedAt, pack.id])].map(row => row.map(cell).join(";")).join("\r\n") + "\r\n";
  }

  function variables(ctx) {
    const design = {...ctx, icon:designIcon};
    const roles = [
      ["outcomes", "Critères de jugement", "target", "Précisez l’événement, sa fenêtre et son codage. Ex. Réhospitalisation non programmée dans les 30 jours suivant la sortie, codée oui, non ou inconnue si le suivi est incomplet."],
      ["exposures", "Expositions et prédicteurs", "variant", "Précisez l’unité et, selon le cas, la fenêtre ou la référence. Ex. Dose quotidienne prescrite à l’inclusion, en mg."],
      ["confounders", "Confusion et interactions", "compare", "Indiquez la définition et le rôle de la variable. Ex. Âge à l’inclusion, en années révolues, retenu pour l’ajustement."],
      ["diagnosticCriteria", "Définition des cas", "verify", "Précisez les critères d’identification. Ex. Cas confirmé par deux mesures au-dessus du seuil retenu, à des dates distinctes."]
    ];
    const index = ctx.el("div", {class:"ed-method-variable-roles", role:"tablist", "aria-label":"Rôles des variables"});
    const writing = ctx.el("div", {class:"ed-method-variable-writing"});
    const entries = [];
    let activeRole;
    function activate(target, focus = false) {
      activeRole = target;
      for (const entry of entries) {
        const selected = entry === target;
        entry.button.setAttribute("aria-selected", String(selected));
        entry.button.tabIndex = selected ? 0 : -1;
        entry.panel.hidden = !selected;
      }
      ctx.showPreview([target.key]);
      if (focus) target.button.focus();
    }
    for (const [key, label, iconName, help] of roles) {
      const field = ctx.slot(key);
      if (!field) continue;
      writingHint(ctx, field, key, help);
      const id = "ed-method-variable-" + key;
      const status = ctx.el("span", {class:"ed-method-variable-status", "aria-hidden":"true"});
      const button = ctx.el("button", {type:"button", id:id + "-tab", role:"tab",
        "aria-controls":id + "-panel", class:"ed-method-variable-role"},
      design.icon(iconName, 17), ctx.el("span", {text:label}), status);
      const panel = ctx.el("div", {id:id + "-panel", role:"tabpanel", "aria-labelledby":button.id},
        writingChoice(design, key, field), field, ctx.variableTools(key));
      const input = field.querySelector(".ed-input");
      const entry = {key, label, field, input, button, panel};
      const syncStatus = () => {
        const state = variableStatus(input.value) || (ctx.variableReferences(key).length ? "Référence ajoutée" : "");
        status.textContent = state;
        status.hidden = !state;
        button.classList.toggle("is-filled", state === "Définition saisie");
        button.setAttribute("aria-label", state ? label + " (" + state.toLowerCase() + ")" : label);
      };
      syncStatus();
      ctx.onValuesChange(syncStatus);
      input.addEventListener("input", syncStatus);
      field.addEventListener("method-reveal", () => activate(entry));
      button.addEventListener("click", () => activate(entry));
      button.addEventListener("keydown", event => {
        const current = entries.indexOf(entry);
        let target;
        switch (event.key) {
          case "ArrowUp": case "ArrowLeft": target = (current + entries.length - 1) % entries.length; break;
          case "ArrowDown": case "ArrowRight": target = (current + 1) % entries.length; break;
          case "Home": target = 0; break;
          case "End": target = entries.length - 1; break;
          default: return;
        }
        event.preventDefault();
        activate(entries[target], true);
      });
      entries.push(entry);
      index.append(button);
      writing.append(panel);
    }
    if (entries.length) activate(entries[0]);
    const stage = designWindow(design, {
      key:"variableRoles", title:"Définition des variables", heading:"h2", iconName:"target", required:true,
      className:"ed-design-stage ed-variable-stage", body:[index, writing],
      isFilled:() => entries.every(({input}) => variableStatus(input.value) === "Définition saisie"),
      summary:() => fieldRecap(ctx, entries.map(({field}) => field))
    });

    function addVariable(variable, role, pack) {
      const target = entries.find(({key}) => key === role);
      if (ctx.hasVariableReferences) {
        activate(target);
        target.input.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
        return ctx.addVariableReference(role, variable, pack) ? "Référence ajoutée dans « " + target.label + " »." :
          "Cette référence figure déjà dans « " + target.label + " ».";
      }
      const caption = variable.label && variable.label !== variable.name ? variable.label + " " : "";
      const reference = caption + "[" + variable.name + (variable.form ? " · " + variable.form : "") + "]";
      const lines = target.input.value.trimEnd();
      if (lines.split("\n").some(line => line.trim() === reference)) return "Cette référence figure déjà dans « " + target.label + " ».";
      const updated = [lines, reference].filter(Boolean).join("\n");
      if (updated.length > target.input.maxLength) throw Error("Le texte de ce rôle atteint la taille maximale. Raccourcissez-le avant l’ajout.");
      activate(target);
      target.input.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
      target.input.value = updated;
      target.input.dispatchEvent(new Event("input", {bubbles:true}));
      target.input.focus();
      target.input.setSelectionRange(updated.length, updated.length);
      return "Référence insérée dans « " + target.label + " ».";
    }

    return ctx.el("div", {class:"ed-design-primary ed-variables-primary"}, stage,
      variableDictionary(design, entries, () => activeRole?.key, addVariable));
  }

  const variablePackEndpoint = "/api/variable-pack";
  const variablePackDocuments = ["manifest.json", "dictionnaire.csv", "mapping_choix.csv"];

  async function readVariablePackFolder(files) {
    const paths = new Map(files.map(file => [file.webkitRelativePath || file.name, file]));
    const manifests = [...paths.keys()].filter(path => path.split("/").at(-1) === "manifest.json");
    const folders = manifests.map(path => path.slice(0, -"manifest.json".length))
      .filter(folder => variablePackDocuments.every(name => paths.has(folder + name)));
    if (folders.length !== 1) throw Error("Choisissez un dossier contenant un seul export pack avec son manifeste, son dictionnaire et ses modalités.");
    const documents = await Promise.all(variablePackDocuments.map(async name => {
      const file = paths.get(folders[0] + name);
      if (file.size > 4 * 1024 * 1024) throw Error("Un fichier de métadonnées dépasse 4 Mio.");
      const bytes = await file.arrayBuffer();
      try { return [name, new TextDecoder("utf-8", {fatal:true}).decode(bytes)]; }
      catch { throw Error("Les métadonnées de l’export pack doivent être au format UTF-8."); }
    }));
    return window.api(variablePackEndpoint, {method:"POST", body:JSON.stringify({files:Object.fromEntries(documents)})});
  }

  function variableDictionary(ctx, roles = [], activeRole = () => "", add) {
    const {el, icon} = ctx;
    const label = "ed-variable-dictionary-title";
    const pageSize = 12;
    let visibleCount = pageSize;
    let variables = [];
    let dictionary;
    const provenance = el("p", {class:"ed-variable-provenance", hidden:""});
    const status = el("p", {class:"ed-variable-status", role:"status", text:"ZIP ou dossier décompressé de REDCap Studio."});
    const search = el("input", {id:"ed-variable-search", class:"ed-input", type:"search", autocomplete:"off", spellcheck:"false",
      placeholder:"Ex. âge, age, inclusion"});
    const count = el("p", {class:"ed-variable-result-count", role:"status"});
    const list = el("ul", {class:"ed-variable-results", "aria-label":"Variables du dictionnaire"});
    const more = el("button", {type:"button", class:"ed-button", text:"Voir plus de variables"});
    const download = el("button", {type:"button", class:"ed-button", text:"Télécharger le dictionnaire CSV", hidden:""});
    download.addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob([dictionaryCSV(dictionary)], {type:"text/csv;charset=utf-8"}));
      const link = el("a", {href:url, download:"dictionnaire-" + dictionary.id.slice(0, 12) + ".csv"});
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    const browser = el("div", {class:"ed-variable-browser", hidden:""},
      el("search", {class:"ed-field"}, el("label", {for:search.id, text:"Rechercher une variable"}), search),
      count, list, more);
    const filePickers = [
      picker("Importer un ZIP", {accept:".zip,application/zip"}, ([file]) => {
        if (file.size > 512 * 1024 * 1024) throw Error("L’archive ZIP dépasse 512 Mio. Importez le dossier décompressé.");
        return window.api(variablePackEndpoint, {method:"POST", headers:{"Content-Type":"application/zip"}, body:file});
      }, true),
      picker("Choisir un dossier", {webkitdirectory:"", multiple:""}, readVariablePackFolder)
    ];
    const section = el("section", {class:"ed-design-secondary ed-variable-dictionary", "aria-labelledby":label},
      el("header", {class:"ed-variable-dictionary-head"},
        el("h2", {class:"ed-design-window-title", id:label},
          el("span", {class:"ed-design-window-icon"}, icon("reference", 18)), el("span", {text:"Dictionnaire de données"})),
        el("div", {class:"ed-actions"}, ...filePickers.flatMap(({input, button}) => [input, button]), download)),
      provenance, status, browser);

    function picker(title, attributes, read, primary = false) {
      const input = el("input", {type:"file", hidden:"", ...attributes});
      const button = el("button", {type:"button", class:"ed-button" + (primary ? " ed-primary" : ""), text:title});
      button.addEventListener("click", () => input.click());
      input.addEventListener("change", () => {
        const files = Array.from(input.files);
        input.value = "";
        if (files.length) void load(() => ctx.importPack(() => read(files)), true);
      });
      return {input, button};
    }

    function variableRow(variable) {
      const info = [variable.name, variable.form, variable.type].filter(Boolean).join(" · ");
      const details = el("details", {class:"ed-variable-record", name:"ed-variable-record"},
        el("summary", {}, el("strong", {text:variable.label || variable.name}), el("small", {text:info})));
      const body = el("div", {class:"ed-variable-record-body"}, dictionaryRecord(el, variable));
      details.append(body);
      if (!roles.length) return el("li", {}, details);
      const destination = el("select", {class:"ed-input"}, ...roles.map(({key, label}) => el("option", {value:key, text:label})));
      destination.value = activeRole() ?? "";
      const insert = el("button", {type:"button", class:"ed-button ed-primary", text:"Référencer dans ce rôle"});
      const feedback = el("p", {class:"ed-variable-status", role:"status"});
      insert.addEventListener("click", () => {
        try { feedback.textContent = add(variable, destination.value, dictionary); feedback.classList.remove("ed-error"); }
        catch (error) { feedback.textContent = error.message; feedback.classList.add("ed-error"); }
      });
      body.append(el("div", {class:"ed-variable-add"},
        el("label", {class:"ed-field"}, el("span", {text:"Rôle dans le rapport"}), destination), insert), feedback);
      details.addEventListener("toggle", () => {
        if (details.open) destination.value = activeRole() ?? "";
      });
      return el("li", {}, details);
    }

    function showResults() {
      const words = packSearch(search.value).split(/\s+/).filter(Boolean);
      const matches = variables.filter(item => words.every(word => item.search.includes(word)));
      list.replaceChildren(...matches.slice(0, visibleCount).map(({item}) => variableRow(item)));
      more.hidden = matches.length <= visibleCount;
      count.textContent = matches.length ? matches.length + (matches.length === 1 ? " variable" : " variables") : "Aucune variable trouvée.";
    }
    search.addEventListener("input", () => { visibleCount = pageSize; showResults(); });
    more.addEventListener("click", () => {
      const next = visibleCount;
      visibleCount += pageSize;
      showResults();
      list.children[next]?.querySelector("summary")?.focus();
    });

    async function load(request, imported = false) {
      const linkedPack = ctx.value("packId");
      status.classList.remove("ed-error");
      status.textContent = "Lecture du dictionnaire…";
      for (const {button} of filePickers) button.disabled = true;
      try {
        const pack = await request();
        if (!pack || !section.isConnected) return;
        dictionary = pack;
        variables = pack.variables.map(item => ({item, search:packVariableSearch(item)}));
        provenance.textContent = packLabel(pack);
        provenance.hidden = browser.hidden = download.hidden = false;
        status.textContent = "";
        if (imported) status.textContent = pack.id === linkedPack ? "Ce dictionnaire est déjà lié au brouillon." :
          "Dictionnaire importé. Enregistrez le brouillon pour conserver le lien." + (linkedPack ?
            " Si ce pack alimente vos résultats, réimportez les tableaux recalculés dans Résultats pour comparer les valeurs liées." : "");
        if (!ctx.hasVariableReferences) status.textContent += (status.textContent ? " " : "") +
          "Relancez l’atelier pour activer les liens vers les fiches de variables.";
        visibleCount = pageSize;
        search.value = "";
        showResults();
      } catch (error) {
        if (!section.isConnected) return;
        status.textContent = imported && (error.status === 405 || error.status === 404)
          ? "Relancez le serveur Analyses pour activer l’import." : error.message;
        status.classList.add("ed-error");
      } finally {
        for (const {button} of filePickers) button.disabled = false;
      }
    }
    const packId = ctx.value("packId");
    if (packId) void load(() => ctx.loadVariablePack(packId));
    return section;
  }

  const methodRowFields = {
    measurementLink:[["subject", "Variable ou groupe de variables"], ["source", "Source utilisée"],
      ["method", "Instrument, procédure et moment"], ["comparison", "Différences entre groupes, si pertinentes"]],
    biasLink:[["subject", "Biais identifié"], ["kind", "Type de biais"], ["method", "Mesure effectivement prise"]],
    quantitativeUse:[["subject", "Variable"], ["mode", "Traitement appliqué"], ["unit", "Unité"],
      ["analysis", "Analyse concernée, si utile"], ["method", "Modalités d’analyse"],
      ["bounds", "Catégories et bornes"], ["reference", "Catégorie de référence, si utilisée"], ["reason", "Justification des bornes"]],
    statisticalUse:[["subject", "Analyse concernée"], ["family", "Famille de méthode"], ["technique", "Méthode utilisée"],
      ["custom", "Nom de la méthode"], ["inputs", "Variables et groupes"], ["adjustment", "Ajustements et références"],
      ["estimate", "Estimation et incertitude"], ["diagnostics", "Diagnostics réalisés"], ["source", "Repère de la sortie ou du script"],
      ["decision", "Comparaison au prévu"], ["planned", "Prévu pour cet écart"], ["reason", "Motif de l’écart"],
      ["plannedUseId", "Fiche d’analyse prévue"]]
  };
  const statisticalFamilies = {
    descriptive:{label:"Description", methods:[["summary", "Statistiques descriptives"]],
      inputs:"Variables, groupes et dénominateurs", estimate:"Indicateurs présentés",
      help:"Indiquez les résumés utilisés. Ex. Durée de séjour en médiane et quartiles, réadmission en n/N et pourcentage."},
    numeric:{label:"Comparaison quantitative", methods:[["student", "Test t de Student indépendant"], ["welch", "Test t de Welch"],
      ["pairedT", "Test t apparié"], ["mannWhitney", "Test de Mann–Whitney"], ["wilcoxon", "Test de Wilcoxon apparié"],
      ["anova", "Analyse de variance (ANOVA)"], ["kruskal", "Test de Kruskal–Wallis"]],
      inputs:"Critère, groupes ou temps comparés", diagnostics:true,
      help:"Précisez l’indépendance ou l’appariement des observations et, s’il y a lieu, les comparaisons multiples."},
    categorical:{label:"Comparaison de proportions", methods:[["chisq", "Test du χ²"], ["fisher", "Test exact de Fisher"], ["mcnemar", "Test de McNemar"]],
      inputs:"Événement, groupes et appariement éventuel",
      help:"Distinguez le test effectué de la mesure estimée. Ex. Test exact de Fisher et différence de proportions avec intervalle de confiance."},
    model:{label:"Association et régression", methods:[["pearson", "Corrélation de Pearson"], ["spearman", "Corrélation de Spearman"],
      ["linear", "Régression linéaire"], ["logistic", "Régression logistique"], ["poisson", "Régression de Poisson"],
      ["negativeBinomial", "Régression binomiale négative"], ["mixed", "Modèle mixte ou multiniveau"]],
      inputs:"Critère ou événement et prédicteurs", adjustment:true, diagnostics:true,
      help:"Indiquez les variables, leurs rôles et les contrôles réalisés. Pour une logistique, précisez l’événement et l’échelle de l’effet rapporté."},
    survival:{label:"Temps jusqu’à un événement", methods:[["kaplan", "Kaplan–Meier"], ["logrank", "Test du log-rank"], ["cox", "Modèle de Cox"]],
      inputs:"Événement, origine du temps et censure", adjustment:true, diagnostics:true,
      help:"Précisez la définition de l’événement et la censure. Pour un modèle de Cox, indiquez les diagnostics réalisés, si disponibles."},
    specific:{label:"Autre méthode", methods:[], inputs:"Population, variables ou règle utilisée",
      help:"Nommez la méthode appliquée et détaillez la règle retenue. Ex. Faisabilité mesurée par la proportion de dossiers exploitables."}
  };
  const statisticalDecisions = [["same", "Suivi comme prévu"], ["changed", "Écart au plan"], ["unknown", "Plan non documenté"]];
  const statisticalUseLimit = 16;
  const biasKinds = [
    ["selection", "Sélection"], ["measurement", "Mesure ou classement"], ["confounding", "Confusion"],
    ["missing", "Données manquantes ou suivi"], ["other", "Autre biais"]
  ];

  function statisticalFamily(value) {
    return Object.hasOwn(statisticalFamilies, value) ? statisticalFamilies[value] : undefined;
  }

  function statisticalFields(data) {
    const family = statisticalFamily(data.family);
    if (!family) return undefined;
    const survivalSummary = ["kaplan", "logrank"].includes(data.technique);
    return {...family, adjustment:family.adjustment && !survivalSummary && !["pearson", "spearman"].includes(data.technique),
      diagnostics:family.diagnostics && !survivalSummary};
  }

  function statisticalTechnique(data) {
    const family = statisticalFamily(data.family);
    if (!family) return "";
    if (data.technique === "other" || !family.methods.length) return (data.custom ?? "").trim();
    return family.methods.find(([key]) => key === data.technique)?.[1] ?? "";
  }
  const quantitativeModes = [
    ["continuous", "Conservée en continu", "Indiquez l’incrément et, si elle compte pour l’interprétation, la forme du modèle. Ex. Effet pour une augmentation de 10 ans."],
    ["transformed", "Transformée", "Nommez la transformation et l’échelle utilisée dans l’analyse. Ex. Concentration transformée en logarithme de base 2, effet pour un doublement."],
    ["grouped", "Regroupée en catégories", "Indiquez les bornes exactes. Ex. Moins de 65 ans, de 65 à moins de 75 ans, 75 ans ou plus."]
  ];
  const groupingFields = new Set(["bounds", "reference", "reason"]);
  const methodRowLimit = 24;

  function methodRows(key, value) {
    return Array.from({length:key === "statisticalUse" ? statisticalUseLimit : methodRowLimit}, (_, index) => {
      const name = key + (index + 1);
      const raw = value(name);
      if (!raw) return [name, {}];
      try {
        const data = JSON.parse(raw);
        return [name, Object.fromEntries(methodRowFields[key].map(([part]) =>
          [part, typeof data?.[part] === "string" ? data[part] : ""]))];
      } catch {
        return [name, {}];
      }
    });
  }

  function methodRowEditor(ctx, key) {
    const {el, value, setValues, variableLabels} = ctx;
    const measurement = key === "measurementLink";
    const quantitative = key === "quantitativeUse";
    const heading = measurement ? "Sources et méthodes par variable" : "Correspondance entre biais et mesures";
    const list = el("div", {class:"ed-method-pair-list"});
    const added = new Set();
    const suggestionsId = "ed-" + key + "-variable-suggestions";
    const suggestions = (measurement || quantitative) && variableLabels.length ? el("datalist", {id:suggestionsId},
      ...variableLabels.map(label => el("option", {value:label}))) : null;
    const add = el("button", {type:"button", id:"ed-add-" + key, class:"ed-button ed-subtle",
      text:quantitative ? "Ajouter un traitement" : measurement ? "Ajouter une variable à documenter" : "Associer un biais à une mesure"});
    const example = quantitative
      ? "Décrivez le traitement d’une variable. Si elle a été analysée de plusieurs façons, ajoutez un traitement et précisez l’analyse concernée."
      : measurement
      ? "Ex. Réhospitalisation à 30 jours : base des séjours, rapprochement par identifiant et contrôle des dates de sortie et de réadmission."
      : "Ex. Sous-identification des réadmissions hors centre : croisement avec les séjours des établissements partenaires.";
    const hint = el("p", {class:"ed-context-hint", text:example});
    const updateAdd = () => { add.disabled = added.size === methodRowLimit; };

    function appendRow(name, data) {
      added.add(name);
      const current = {...data};
      let refreshChoice;
      const index = Number(name.slice(key.length));
      const legend = el("legend", {class:"sr-only", text:quantitative ? "Traitement d’une variable" :
        measurement ? "Variable et modalités de mesure" : "Biais et mesure associée"});
      const row = el("fieldset", {class:"ed-method-pair-row", "data-row-index":index}, legend);
      const modeHelp = quantitative ? el("p", {class:"ed-context-hint ed-quantitative-help", id:"ed-" + name + "-example"}) : null;
      function update(part, next) {
        current[part] = next;
        refreshChoice?.();
        if (quantitative) syncQuantitativeControls();
        setValues({[name]:Object.values(current).some(filled) ? JSON.stringify(current) : ""});
      }
      const controls = methodRowFields[key].map(([part, title]) => {
        if (part === "mode" || part === "kind") {
          const axisName = name + "." + part;
          const field = choiceAxis({...ctx, value:() => current[part], setValues:values => update(part, values[axisName]),
            onValuesChange:listener => { refreshChoice = listener; }}, axisName, title,
            (part === "mode" ? quantitativeModes : biasKinds).map(([id, label]) => [id, label]));
          field.classList.add("ed-method-choice", "ed-method-row-choice");
          row.append(field);
          if (modeHelp) {
            field.setAttribute("aria-describedby", modeHelp.id);
            row.append(modeHelp);
          }
          return [part, null, field];
        }
        const long = part === "method" || part === "comparison" || part === "bounds" || part === "reason";
        const id = "ed-" + name + "-" + part;
        const attrs = {class:"ed-input", id, maxlength:long ? (quantitative ? 1250 : 2000) : 250, ...(long ? {rows:2} : {})};
        if (part === "subject" && suggestions) attrs.list = suggestionsId;
        const input = el(long ? "textarea" : "input", attrs);
        input.value = current[part] ?? "";
        input.addEventListener("input", () => update(part, input.value));
        const field = quantitative ? el("div", {class:"ed-field ed-quantitative-field", "data-part":part},
          el("label", {for:id, text:title}), input) : el("label", {class:"ed-field"}, el("span", {text:title}), input);
        if (part === "reason") {
          const note = el("small", {class:"ed-context-hint", id:id + "-hint",
            text:"Précisez le motif et quand les bornes ont été choisies, si cette information est connue."});
          field.append(note);
          input.setAttribute("aria-describedby", note.id);
        }
        if (part === "subject" && (measurement || quantitative)) {
          const tools = ctx.variableTools(name, {single:quantitative, subject:input});
          if (quantitative) field.append(tools ?? "");
          row.append(quantitative ? field : el("div", {class:"ed-variable-subject"}, field, tools));
        } else row.append(field);
        return [part, input, field];
      });

      function syncQuantitativeControls() {
        const mode = quantitativeModes.some(([id]) => id === current.mode) ? current.mode : "";
        const subject = controls[0][1].value.trim();
        legend.textContent = subject ? "Traitement de " + subject : "Traitement d’une variable";
        const help = quantitativeModes.find(([value]) => value === mode)?.[2];
        modeHelp.textContent = help ?? "";
        modeHelp.hidden = !help;
        for (const [part, , field] of controls) {
          if (groupingFields.has(part)) field.hidden = mode !== "grouped";
          if (part === "method") field.hidden = !mode;
        }
      }
      if (quantitative) syncQuantitativeControls();
      const remove = el("button", {type:"button", class:"ed-button ed-subtle", text:"Retirer",
        "aria-label":quantitative ? "Retirer ce traitement" : measurement ?
          "Retirer cette variable de la liste de mesures" : "Retirer cette association"});
      remove.addEventListener("click", () => {
        const removed = ctx.clearVariableReferences(name);
        if (value(name) || removed) setValues({[name]:""});
        added.delete(name);
        row.remove();
        updateAdd();
        add.focus();
      });
      row.append(remove);
      list.insertBefore(row, [...list.children].find(candidate => Number(candidate.dataset.rowIndex) > index) ?? null);
      updateAdd();
      return controls[0][1];
    }
    for (const [name, data] of methodRows(key, value)) {
      if (Object.values(data).some(text => text.trim()) || ctx.variableReferences(name).length) appendRow(name, data);
    }
    add.addEventListener("click", () => {
      const next = methodRows(key, value).find(([name]) => !added.has(name));
      if (next) appendRow(...next).focus();
    });
    return quantitative ? el("div", {class:"ed-quantitative-list"}, hint, suggestions, add, list) :
      el("section", {class:"ed-method-pair-section"}, el("h2", {text:heading}), hint, suggestions, list, add);
  }

  function mesures(ctx) {
    const {el} = ctx;
    const design = {...ctx, icon:designIcon};
    const sources = [
      ["reference", prompted(ctx, "plannedDataSource", "Nommez la source prévue dans le protocole ou le plan d’analyse.")],
      ["crossSectional", prompted(ctx, "dataSource", "Identifiez les dossiers, bases ou questionnaires effectivement utilisés.")]
    ];
    const conditions = [
      prompted(ctx, "measurement", "Décrivez comment les mesures ont été obtenues, par qui et à quel moment."),
      prompted(ctx, "comparability", "Précisez les procédures communes et les différences entre groupes.")
    ].filter(Boolean);

    const sourceFields = pairedTextFields(design, sources);
    return el("div", {class:"ed-design-primary ed-sources-primary"},
      designWindow(design, {
        key:"dataProvenance", title:"Provenance des données", iconName:"reference", heading:"h2",
        className:"ed-design-stage ed-comparison-stage", required:true,
        ...sourceFields, body:[writingChoice(design, "dataSource", sources[1][1]), sourceFields.body]
      }),
      designWindow(design, {
        key:"measurementConditions", title:"Conditions de mesure", iconName:"target", heading:"h2",
        className:"ed-design-secondary ed-sources-conditions", required:true,
        body:el("div", {class:"ed-design-text-pair"}, ...conditions),
        isFilled:() => conditions.every(fieldText),
        summary:() => {
          const recap = fieldRecap(ctx, conditions);
          return recap.length ? el("div", {class:"ed-design-text-pair"}, ...recap) : undefined;
        }
      }), methodRowEditor(ctx, "measurementLink"));
  }

  function biais(ctx) {
    const design = {...ctx, icon:designIcon};
    const fields = [
      ["flag", prompted(ctx, "bias", "Pour chaque biais plausible, décrivez son origine et son effet possible sur le résultat.")],
      ["verify", prompted(ctx, "biasMitigation", "Reprenez chaque biais décrit et précisez les mesures effectivement mises en œuvre pour le limiter.")]
    ];
    return ctx.el("div", {class:"ed-design-primary"},
      designWindow(design, {
        key:"biasAndMeasures", title:"Risques et mesures prises", iconName:"flag", heading:"h2",
        className:"ed-design-stage ed-comparison-stage", required:true,
        ...pairedTextFields(design, fields, true)
      }), methodRowEditor(ctx, "biasLink"));
  }

  function tailleEtude(ctx) {
    const {el, slot, participantFields} = ctx;
    const design = {...ctx, icon:designIcon};
    const rationale = slot("sizeRationale");
    return el("div", {class:"ed-design-primary ed-size-primary"},
      designWindow(design, {
        key:"studySizeRationale", title:"Justifier l’effectif", iconName:"target", heading:"h2",
        className:"ed-design-stage ed-size-stage", required:true,
        body:[writingChoice(design, "sizeRationale", rationale), rationale],
        isFilled:() => Boolean(fieldText(rationale)),
        summary:() => fieldRecap(ctx, [rationale])
      }),
      selectionReferences(design, participantFields));
  }

  function selectionReferences({el, icon, link}, values) {
    const legacy = values.populationLayout ? values.populationLayout !== "2" :
      Boolean(values.included?.trim() || values.excluded?.trim());
    const analysed = legacy ? values.included : values.analysedCount;
    const excluded = legacy ? values.excluded : values.excludedCount;
    const {hasExclusions} = values;
    const exclusionText = hasExclusions === "yes" ? cohortCount(excluded) :
      {text:hasExclusions === "no" ? "Aucune exclusion" : "À préciser"};
    const metrics = [
      ...(!legacy ? [["Effectif initial", cohortCount(values.initialCount)]] : []),
      ["Effectif exclu", exclusionText],
      [legacy ? "Effectif retenu" : "Effectif analysé", cohortCount(analysed)]
    ];
    const hasCounts = [legacy ? "" : values.initialCount, analysed, hasExclusions].some(filled);
    const unitOptions = window.writingGuide.templateFields("population", values).find(({key}) => key === "unit")?.options;
    const unit = values.unit === "other" ? values.otherUnit : unitOptions?.find(([key]) => key === values.unit)?.[1];

    return el("section", {class:"ed-design-secondary ed-size-references", "aria-labelledby":"ed-size-count-title"},
      el("header", {class:"ed-size-count-head"},
        el("h2", {id:"ed-size-count-title", class:"ed-design-window-title"},
          el("span", {class:"ed-design-window-icon", "aria-hidden":"true"}, icon("cohort", 18)),
          el("span", {text:"Effectifs de la sélection"})),
        link("population", "Voir dans Participants", legacy ? "content" : "observed")),
      hasCounts ? el("dl", {class:"ed-size-counts"},
        ...metrics.map(([label, count]) => el("div", {class:count.valid ? "has-count" : ""},
          el("dt", {text:label}), el("dd", {text:count.text})))) :
        el("p", {class:"ed-size-count-note", text:"Aucun effectif renseigné dans Participants."}),
      hasCounts && filled(unit) ? el("p", {class:"ed-size-count-note", text:"Unité d’analyse · " + unit.trim()}) : null);
  }

  function variablesQuantitatives(ctx) {
    const {el, slot, value} = ctx;
    const design = {...ctx, icon:designIcon};
    const fields = [slot("quantitativeHandling"), slot("cutoffs")].filter(Boolean);
    const named = () => methodRows("quantitativeUse", value).map(([, data]) => data).filter(data => filled(data.subject));
    const modeLabel = mode => quantitativeModes.find(([key]) => key === mode)?.[1] ?? "";
    return el("div", {class:"ed-design-primary ed-quantitative-primary"},
      designWindow(design, {
        key:"quantitativeUses", title:"Traitement par variable", iconName:"variant", heading:"h2", required:true,
        className:"ed-design-stage ed-quantitative-stage", body:methodRowEditor(ctx, "quantitativeUse"),
        isFilled:() => {
          const rows = methodRows("quantitativeUse", value).map(([, data]) => data).filter(data => Object.values(data).some(filled));
          return rows.length > 0 && rows.every(data => filled(data.subject) && modeLabel(data.mode) &&
            (data.mode === "grouped" ? filled(data.bounds) && filled(data.reason) : filled(data.method)));
        },
        summary:() => named().map(data => el("div", {class:"ed-quantitative-recap"},
          el("strong", {text:data.subject}), el("span", {text:[modeLabel(data.mode), data.analysis].filter(filled).join(" · ") })))
      }),
      fields.length ? designWindow(design, {
        key:"quantitativeOverview", title:"Description générale", iconName:"reference", heading:"h2", required:true,
        className:"ed-design-secondary", body:fields,
        isFilled:() => true, summary:() => fieldRecap(ctx, fields)
      }) : null);
  }

  function statisticalMethodCards(ctx) {
    const {el, value, setValues} = ctx;
    const list = el("div", {class:"ed-stat-cards"});
    const add = el("button", {type:"button", id:"ed-add-statisticalUse", class:"ed-button ed-primary", text:"Ajouter une méthode appliquée"});
    const slots = new Set();
    const fieldLabels = Object.fromEntries(methodRowFields.statisticalUse);

    function appendCard(key, saved, open) {
      const data = {...saved};
      const title = el("span", {class:"ed-stat-card-name"});
      const badge = el("span", {class:"ed-stat-card-status"});
      const summary = el("summary", {}, title, " ", badge);
      const card = el("details", {class:"ed-stat-card", "data-row-index":Number(key.slice("statisticalUse".length))}, summary);
      card.open = open;
      const fields = {};
      const refreshChoices = [];

      function update(part, value) {
        data[part] = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
        if (part === "family") updateTechnique();
        sync();
        setValues({[key]:Object.values(data).some(filled) ? JSON.stringify(data) : ""});
      }

      function make(part, choices) {
        if (part === "family" || part === "decision") {
          const name = key + "." + part;
          const field = choiceAxis({...ctx, value:() => data[part], setValues:values => update(part, values[name]),
            onValuesChange:listener => refreshChoices.push(listener)}, name, fieldLabels[part], choices);
          field.classList.add("ed-method-choice", "ed-method-row-choice");
          fields[part] = {field};
          return field;
        }
        const select = Boolean(choices);
        const short = ["subject", "custom", "source"].includes(part);
        const id = "ed-" + key + "-" + part;
        const label = el("label", {for:id, text:fieldLabels[part]});
        const input = el(select ? "select" : short ? "input" : "textarea", select ? {class:"ed-input", id} :
          {class:"ed-input", id, maxlength:short ? 250 : 1000, ...(short ? {} : {rows:2})});
        if (select) input.append(...choices.map(([value, text]) => el("option", {value, text})));
        input.value = data[part] ?? "";
        input.addEventListener(select ? "change" : "input", () => update(part, input.value));
        const field = el("div", {class:"ed-field ed-stat-field", "data-part":part}, label, input);
        if (part === "inputs" || part === "adjustment") field.append(ctx.variableTools(key + "." + part) ?? "");
        fields[part] = {field, input, label};
        return field;
      }

      const families = Object.entries(statisticalFamilies).map(([name, family]) => [name, family.label]);
      const help = el("p", {class:"ed-context-hint ed-stat-help", id:"ed-" + key + "-help"});
      const applied = el("div", {class:"ed-stat-fields"},
        make("subject"), make("family", families), make("technique", []), make("custom"), help,
        make("inputs"), make("estimate"), make("adjustment"), make("diagnostics"), make("source"));
      const linked = el("p", {class:"ed-context-hint ed-stat-help"});
      const change = el("div", {class:"ed-stat-fields ed-stat-change-fields"}, make("plannedUseId", []), linked,
        make("decision", statisticalDecisions), make("planned"), make("reason"));
      fields.family.field.setAttribute("aria-describedby", help.id);
      const remove = el("button", {type:"button", class:"ed-button ed-subtle", text:"Retirer la méthode"});
      remove.addEventListener("click", () => {
        const removed = ctx.clearVariableReferences(key + ".inputs", key + ".adjustment");
        if (value(key) || removed) setValues({[key]:""});
        slots.delete(key);
        card.remove();
        add.disabled = false;
        add.focus();
      });
      card.append(el("div", {class:"ed-stat-card-body"}, applied, change, remove));

      let lastOptions;
      function syncPlan() {
        const plans = window.analysisPlanning?.read(value) ?? [];
        const plan = plans.find(item => item.id === data.plannedUseId);
        const options = [["", "Aucune fiche liée"], ...plans.filter(item => filled(item.question)).map(item => [item.id, item.question])];
        if (data.plannedUseId && !options.some(([id]) => id === data.plannedUseId)) options.push([data.plannedUseId, "Fiche à compléter"]);
        const signature = JSON.stringify(options);
        if (signature !== lastOptions) {
          fields.plannedUseId.input.replaceChildren(...options.map(([value, text]) => el("option", {value, text})));
          lastOptions = signature;
        }
        fields.plannedUseId.input.value = data.plannedUseId ?? "";
        fields.plannedUseId.field.hidden = options.length === 1;
        linked.textContent = [plan?.status === "confirmed" ? "Choix confirmés" : plan && "Choix à préciser", plan?.method].filter(Boolean).join(" · ");
        linked.hidden = !linked.textContent;
      }
      ctx.onValuesChange(() => { if (card.isConnected) syncPlan(); });

      function updateTechnique() {
        const methods = statisticalFamily(data.family)?.methods ?? [];
        const choices = [["", "Choisir une méthode"], ...methods, ["other", "Autre méthode de cette famille"]];
        fields.technique.input.replaceChildren(...choices.map(([value, text]) => el("option", {value, text})));
        if (!choices.some(([choice]) => choice === data.technique)) data.technique = "";
        fields.technique.input.value = data.technique ?? "";
      }

      function sync() {
        refreshChoices.forEach(update => update());
        syncPlan();
        const family = statisticalFields(data);
        const changed = data.decision === "changed";
        const name = statisticalTechnique(data);
        title.textContent = [data.subject?.trim(), name].filter(Boolean).join(" · ") || "Méthode à renseigner";
        badge.textContent = changed && !filled(data.reason) ? "Motif à préciser" :
          statisticalDecisions.find(([code]) => code === data.decision)?.[1] ?? "";
        badge.hidden = !badge.textContent;
        badge.dataset.pending = String(changed && !filled(data.reason));
        fields.technique.field.hidden = !family?.methods.length;
        fields.custom.field.hidden = !family || (Boolean(family.methods.length) && data.technique !== "other");
        for (const part of ["inputs", "estimate"]) fields[part].field.hidden = !family;
        for (const part of ["adjustment", "diagnostics"]) fields[part].field.hidden = !family?.[part];
        for (const part of ["planned", "reason"]) fields[part].field.hidden = !changed;
        fields.inputs.label.textContent = family?.inputs ?? fieldLabels.inputs;
        fields.estimate.label.textContent = family?.estimate ?? fieldLabels.estimate;
        help.textContent = family?.help ?? "";
        help.hidden = !family;
        remove.setAttribute("aria-label", "Retirer la méthode" + (data.subject?.trim() ? " · " + data.subject.trim() : ""));
      }

      updateTechnique();
      sync();
      slots.add(key);
      list.insertBefore(card, [...list.children].find(node => Number(node.dataset.rowIndex) > Number(card.dataset.rowIndex)) ?? null);
      add.disabled = slots.size === statisticalUseLimit;
      return fields.subject.input;
    }

    for (const [key, data] of methodRows("statisticalUse", value)) {
      if (Object.values(data).some(filled) || ["inputs", "adjustment"].some(part => ctx.variableReferences(key + "." + part).length)) {
        appendCard(key, data, false);
      }
    }
    add.addEventListener("click", () => {
      const next = methodRows("statisticalUse", value).find(([name]) => !slots.has(name));
      if (next) appendCard(...next, true).focus();
    });
    return [add, list];
  }

  function statisticalPlanStrip(ctx) {
    const {el, value, onValuesChange, plannedProtocol, plannedReference, showTab} = ctx;
    const text = el("p", {});
    const source = el("small", {class:"ed-context-hint",
      text:plannedProtocol?.version ? "Protocole de référence du rapport · version " + plannedProtocol.version : ""});
    source.hidden = !source.textContent;
    const link = el("button", {type:"button", class:"ed-button ed-method-link", text:"Voir la méthode prévue"});
    link.addEventListener("click", () => showTab("content"));
    onValuesChange(() => {
      text.textContent = value("plannedMethod").trim() || plannedReference || "Méthode prévue à renseigner.";
    });
    return el("section", {class:"ed-stat-plan", "aria-label":"Méthode prévue"},
      el("div", {}, el("h3", {text:"Prévu"}), source, text), link);
  }

  function methodes(ctx) {
    const {el, slot, tab, value, designFamily} = ctx;
    const design = {...ctx, icon:designIcon};
    function writingCard(key, title, iconName, fields, body = fields, featured = false) {
      return designWindow(design, {
        key, title, iconName, heading:"h2", required:true,
        className:featured ? "ed-design-stage ed-stat-stage" : "ed-design-secondary", body,
        isFilled:() => fields.length > 0 && fields.every(fieldText), summary:() => fieldRecap(ctx, fields)
      });
    }
    if (tab === "content") {
      const planned = slot("plannedMethod");
      writingHint(ctx, planned, "plannedMethod",
        "Indiquez le test ou modèle prévu, les variables concernées et la mesure d’effet attendue, si pertinente.");
      const missing = slot("plannedMissing");
      const adjustments = [slot("plannedAdjustment"), slot("plannedCovariates")].filter(Boolean);
      const choices = [...adjustments, missing].filter(Boolean);
      const missingChoice = writingChoice(design, "plannedMissing", missing);
      const planning = window.analysisPlanning?.editor(ctx);
      return el("div", {class:"ed-design-primary"}, planning && designWindow(design, {
        key:"plannedAnalyses", title:"Analyses prévues", iconName:"target", heading:"h2",
        required:true, className:"ed-design-stage ed-stat-stage", body:[planning], isFilled:() => false
      }),
        writingCard("statisticalPlan", "Méthode générale prévue", "reference", [planned].filter(Boolean), planned, !planning),
        choices.length ? writingCard("statisticalPlannedChoices", "Ajustement et données manquantes", "verify", choices,
          [...adjustments, missingChoice, missing].filter(Boolean)) : null);
    }

    const cards = designWindow(design, {
      key:"statisticalUses", title:"Méthodes réalisées", iconName:"target", heading:"h2", required:true,
      className:"ed-design-stage ed-stat-stage",
      body:[statisticalPlanStrip(ctx), ...statisticalMethodCards(ctx)],
      isFilled:() => false,
      summary:() => methodRows("statisticalUse", value).flatMap(([, data]) => {
        const label = [data.subject?.trim(), statisticalTechnique(data)].filter(Boolean).join(" · ");
        return label ? [el("p", {class:"ed-design-brief-value", text:label})] : [];
      })
    });
    const missing = slot("appliedMissing");
    writingHint(ctx, missing, "appliedMissing",
      "Indiquez le traitement réellement utilisé, les variables concernées et l’ensemble analysé.");
    const designHelp = {
      cohort:"Précisez comment les pertes de suivi ont été prises en compte dans l’analyse, si pertinent.",
      caseControl:"Précisez comment l’appariement a été pris en compte dans l’analyse, si pertinent.",
      crossSectional:"Précisez comment le plan de sondage a été pris en compte dans l’analyse, si pertinent."
    };
    const complementary = [
      methodDisclosure(ctx, "subgroupsInteractions", "Précisez les sous-groupes ou interactions examinés et leur caractère prévu ou exploratoire."),
      methodDisclosure(ctx, "designSpecificAnalysis", designHelp[designFamily] || "Précisez les aspects du schéma pris en compte dans l’analyse."),
      methodDisclosure(ctx, "sensitivityAnalyses", "Indiquez quelle hypothèse, définition ou méthode a été modifiée et dans quelle analyse.")
    ].filter(Boolean);
    const narrative = slot("appliedMethod");
    if (narrative) narrative.firstElementChild.textContent = "Description générale de la méthode appliquée";
    return el("div", {class:"ed-design-primary"}, cards,
      narrative && el("details", {class:"ed-method-other-fields", ...(fieldText(narrative) ? {open:""} : {})},
        el("summary", {text:"Description générale"}), narrative),
      missing && writingCard("statisticalMissing", "Données manquantes", "verify", [missing],
        [writingChoice(design, "appliedMissing", missing), missing]),
      complementary.length ? el("section", {class:"ed-design-secondary ed-stat-complements"},
        el("h2", {class:"ed-design-window-title", text:"Analyses complémentaires"}), ...complementary) : null);
  }

  const svgNamespace = "http://www.w3.org/2000/svg";
  const paths = {
    cohort: [
      "M5 12h4m0 0 5-6h6m-11 6 5 6h6",
      "M17 3l3 3-3 3m0 6 3 3-3 3",
      "M5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
    ],
    crossSectional: [
      "M3 6h18M3 12h18M3 18h18",
      "M12 3v18M10 3h4m-4 18h4",
    ],
    caseControl: [
      "M9 5.5h4l2 3h6M9 18.5h4l2-3h6",
      "M9 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM4 16h5v5H4Z",
      "M18 6v5m0 2v5",
    ],
    trial: [
      "M5 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0Zm4 0h3m0 0 3-5h4m-7 5 3 5h4",
      "M19 5h3v4h-3zM19 15h3v4h-3z",
      "M2 12h3",
    ],
    other: [
      "M20 9.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5",
      "M8 12h.01M12 12h.01M16 12h.01",
    ],
    retrospective: [
      "M19 12H4m0 0 4-4m-4 4 4 4",
      "M16 7V4m0 16v-3M21 8v8",
    ],
    prospective: [
      "M5 12h15m0 0-4-4m4 4-4 4",
      "M3 8v8M8 7V4m0 16v-3",
    ],
    mixed: [
      "M3 12h18m-18 0 4-4m-4 4 4 4m14-4-4-4m4 4-4 4",
      "M12 8V4m0 16v-4",
    ],
    singleCentre: [
      "M5 21V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v15M3 21h18",
      "M9 9h1m4 0h1m-6 4h1m4 0h1m-5 8v-4h4v4",
    ],
    multiCentre: [
      "M3 20V7h8v13M13 20V4h8v16M2 20h20M11 14h2",
      "M6 10h2m-2 3h2m-2 3h2m8-9h2m-2 3h2m-2 3h2m-2 3h2",
    ],
    notApplicable: ["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-11 0h6"],
    check: ["m5 12 4 4L19 6"],
    target: [
      "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-4 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-4 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
    ],
    flag: [
      "M5 21V3m0 1c3-2 6-1 8 0s4 2 7 0v9c-3 2-5 1-7 0s-5-2-8 0",
    ],
    clock: [
      "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
    ],
    people: [
      "M14 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 19v-1.5A3.5 3.5 0 0 1 8.5 14h5a3.5 3.5 0 0 1 3.5 3.5V19",
      "M17 5.5a2.8 2.8 0 0 1 0 5.5m2 3a3.5 3.5 0 0 1 3 3.5V19",
    ],
    reference: [
      "M5 4h7a4 4 0 0 1 4 4v12a4 4 0 0 0-4-2H5V4Zm11 4a4 4 0 0 1 4-4h1v14h-1a4 4 0 0 0-4 2",
      "M8 8h4m-4 4h4",
    ],
    compare: [
      "M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4",
    ],
    model: [
      "M4 4v16h16M7 16l4-5 4 2 4-6",
      "M7 13h.01M12 15h.01M16 9h.01M20 4h.01",
    ],
    variant: [
      "M4 12h5m0 0 5-6h6m-11 6 5 6h6",
      "M17 3l3 3-3 3m0 6 3 3-3 3",
      "M9 9v.01m0 6v.01",
    ],
    verify: [
      "M20 11.5V6l-8-3-8 3v5.5c0 4.5 3 7.5 8 9.5 5-2 8-5 8-9.5Z",
      "M8.5 12l2 2 5-5",
    ],
    chevron: ["m9 6 6 6-6 6"],
    plus: ["M12 5v14M5 12h14"],
  };

  function designIcon(name, size = 20) {
    const icon = document.createElementNS(svgNamespace, "svg");
    const attributes = {
      class: "ed-design-icon",
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.55",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      focusable: "false",
    };
    for (const [key, value] of Object.entries(attributes)) icon.setAttribute(key, value);

    const geometry = Object.hasOwn(paths, name) ? paths[name] : paths.other;
    for (const line of geometry) {
      const path = document.createElementNS(svgNamespace, "path");
      path.setAttribute("d", line);
      icon.append(path);
    }
    return icon;
  }

  const actionLabels = {
    remove: "Supprimer",
    minimize: "Réduire",
    expand: "Développer",
  };
  const actionSymbols = {remove:"×", minimize:"−", expand:"+"};

  function hiddenKey(key) {
    return "designHidden" + key[0].toUpperCase() + key.slice(1);
  }

  function nodes(content) {
    return (Array.isArray(content) ? content : [content]).filter(node => node != null && node !== false && node !== "");
  }

  const filled = value => Boolean(String(value ?? "").trim());

  function designWindow(ctx, {
    key, title, iconName, className = "", required = false, heading = "h3",
    isFilled, body, summary, persistent, compact = false,
  }) {
    const {el, icon, designPanelStates, value, setValues, onValuesChange} = ctx;
    const id = "ed-design-window-" + key;
    const flag = hiddenKey(key);
    // L’état initial est calculé à l’ouverture de la rubrique et reste stable pendant la saisie.
    if (!designPanelStates.has(key)) designPanelStates.set(key, isFilled());
    const isRemoved = () => !required && value(flag) === "1";
    const isReduced = () => designPanelStates.get(key);
    const block = el("section", {
      class:["ed-design-window", className].filter(Boolean).join(" "),
      "data-design-window":key,
      "data-required":String(required),
    });
    const controls = el("div", {
      class:"ed-design-window-controls", role:"group", "aria-label":"Commandes de « " + title + " »",
    });
    const control = (action, run) => {
      const label = actionLabels[action] + " « " + title + " »";
      const accessibleLabel = action === "remove" && required ? label + " (bloc obligatoire)" : label;
      const button = el("button", {
        type:"button",
        class:"ed-design-window-button",
        "data-action":action,
        "aria-label":accessibleLabel,
        "aria-controls":id + "-body",
        title:accessibleLabel,
      }, el("span", {class:"ed-design-window-symbol", "aria-hidden":"true", text:actionSymbols[action]}));
      button.addEventListener("click", run);
      return button;
    };
    const remove = control("remove", () => {
      if (required) return;
      setValues({[flag]:"1"});
      restore.focus();
    });
    remove.disabled = required;
    const minimize = control("minimize", () => {
      setReduced(true);
      expand.focus();
    });
    const expand = control("expand", () => {
      setReduced(false);
      minimize.focus();
    });
    controls.append(remove, minimize, expand);

    const headingNode = el(heading, {id:id + "-title", class:"ed-design-window-title"},
      iconName ? el("span", {class:"ed-design-window-icon", "aria-hidden":"true"}, icon(iconName, 19)) : null,
      el("span", {text:title}));
    const toggle = compact ? el("button", {type:"button", class:"ed-study-window-toggle", "aria-controls":id + "-body"},
      icon("chevron", 18)) : null;
    toggle?.addEventListener("click", () => setReduced(!isReduced()));
    const head = el("header", {class:"ed-design-window-head"}, compact ? null : controls, headingNode, toggle);
    const content = el("div", {class:"ed-design-window-body", id:id + "-body"}, ...nodes(body));
    const preview = el("div", {class:"ed-design-window-summary"});
    const restore = el("button", {
      type:"button", class:"ed-design-window-restore", "aria-label":"Rétablir « " + title + " »",
    }, icon("plus", 16), el("span", {text:"Rétablir « " + title + " »"}));
    restore.addEventListener("click", () => {
      if (required) return;
      designPanelStates.set(key, false);
      setValues({[flag]:""});
      minimize.focus();
    });
    block.append(head, ...nodes(persistent), content, preview, restore);
    block.addEventListener("design-window-reveal", () => {
      if (!isRemoved() && isReduced()) setReduced(false);
    });
    onValuesChange(refresh);
    refresh();
    return block;

    function setReduced(reduced) {
      designPanelStates.set(key, reduced);
      refresh();
    }

    function refresh() {
      const removed = isRemoved();
      const reduced = isReduced();
      block.dataset.state = removed ? "removed" : reduced ? "reduced" : "expanded";
      head.hidden = removed;
      if (persistent) persistent.hidden = removed;
      content.hidden = removed || reduced;
      restore.hidden = !removed;
      minimize.disabled = reduced;
      expand.disabled = !reduced;
      expand.setAttribute("aria-expanded", String(!reduced));
      if (toggle) {
        toggle.setAttribute("aria-expanded", String(!reduced));
        toggle.setAttribute("aria-label", actionLabels[reduced ? "expand" : "minimize"] + " « " + title + " »");
      }
      if (removed) {
        block.removeAttribute("aria-labelledby");
        block.setAttribute("aria-label", title);
      } else {
        block.removeAttribute("aria-label");
        block.setAttribute("aria-labelledby", headingNode.id);
      }
      const recap = removed || !reduced ? [] : nodes(summary?.());
      preview.replaceChildren(...recap);
      preview.hidden = !recap.length;
    }
  }

  const outcomeScales = [
    ["event", "Événement", "flag"],
    ["measure", "Valeur", "target"],
    ["category", "Catégorie", "crossSectional"],
    ["time", "Délai", "clock"],
  ];

  const measurementPresets = [7, 30, 90];

  function promptedField(ctx, name, instruction, hideLabel = false) {
    const field = ctx.slot(name, "ed-design-visual-field");
    const input = field?.querySelector(".ed-input");
    if (input && !input.placeholder) input.placeholder = instruction;
    if (hideLabel && field) field.firstElementChild?.classList.add("sr-only");
    return field;
  }

  function fieldText(field) {
    return field.querySelector(".ed-input").value.trim();
  }

  function fieldRecap({el, value}, fields) {
    return fields.filter(Boolean).flatMap(field => {
      const input = field.querySelector(".ed-input");
      const name = input.dataset.methodField;
      const detail = fieldText(field);
      const text = input.selectedOptions && detail ? input.selectedOptions[0]?.text : presetText(name, value(name + "Choice"), detail);
      return text ? [el("div", {class:"ed-rationale-summary-entry"},
        el("strong", {class:"ed-design-brief-label", text:field.firstElementChild.textContent}),
        el("p", {class:"ed-design-brief-value ed-design-brief-excerpt", text}))] : [];
    });
  }

  function pairedTextFields(ctx, candidates, directional = false) {
    const {el, icon} = ctx;
    const fields = candidates.filter(([, field]) => field);
    for (const [iconName, field] of fields) field.firstElementChild.prepend(icon(iconName, 16));

    function layout(reduced) {
      const lanes = fields.map(([, field], index) => {
        const recap = reduced ? fieldRecap(ctx, [field])[0] ??
          el("div", {class:"ed-rationale-summary-entry"},
            el("strong", {class:"ed-design-brief-label", text:field.firstElementChild.textContent}),
            el("p", {class:"ed-design-text-empty", text:"À renseigner"})) : field;
        return el("div", {class:"ed-design-text-lane", "data-emphasis":String(index === 1)}, recap);
      });
      if (directional && lanes.length === 2) {
        const direction = el("span", {class:"ed-design-versus ed-design-text-direction", "aria-hidden":"true"}, icon("chevron", 17));
        return el("div", {class:"ed-design-text-pair is-directed"}, lanes[0], direction, lanes[1]);
      }
      return el("div", {class:"ed-design-text-pair"}, ...lanes);
    }

    return {body:layout(false), summary:() => layout(true), isFilled:() => fields.every(([, field]) => fieldText(field))};
  }

  function briefValue(ctx, field) {
    const text = fieldText(field);
    return text ? ctx.el("p", {class:"ed-design-brief-value", text}) : undefined;
  }

  function criterion(ctx) {
    const field = promptedField(ctx, "criterion", "Définissez précisément ce qui est mesuré ou décrit.", true);
    if (!field) return undefined;
    const label = field.firstElementChild?.textContent || "Critère étudié";
    const options = ctx.el("div", {class:"ed-design-outcome-options", role:"group", "aria-label":"Type de critère"});
    const buttons = outcomeScales.map(([value, text, icon]) => {
      const control = ctx.el("button", {class:"ed-design-scale-chip", type:"button"},
        ctx.icon(icon, 15), ctx.el("span", {text}));
      control.addEventListener("click", () => {
        const chosen = ctx.value("designOutcomeScale") === value ? "" : value;
        ctx.setValues({designOutcomeScale:chosen});
        update();
      });
      options.append(control);
      return [control,value];
    });

    function update() {
      const current = ctx.value("designOutcomeScale");
      for (const [control,value] of buttons) control.setAttribute("aria-pressed", String(current === value));
    }
    update();

    return designWindow(ctx, {
      key:"criterion", title:label, iconName:"target", className:"ed-design-criterion", required:true,
      isFilled:() => Boolean(fieldText(field)),
      body:[options, field, ctx.variableTools("criterion"), ctx.accessory],
      summary:() => {
        const scale = outcomeScales.find(([id]) => id === ctx.value("designOutcomeScale"));
        const choice = scale ? ctx.el("span", {class:"ed-design-brief-choice"},
          ctx.icon(scale[2], 15), ctx.el("span", {text:scale[1]})) : undefined;
        const text = briefValue(ctx, field);
        return choice || text ? ctx.el("div", {class:"ed-design-brief"}, choice, text) : undefined;
      }
    });
  }

  function parseTimepoint(text) {
    const normalized = text.trim().normalize("NFKC");
    const anchored = /^du\s+(.+?)\s+jusqu[’']au\s+([1-9]\d{0,3})(?:er|e|ème)?\s+jour\s+inclus\.?$/i.exec(normalized);
    if (anchored) {
      const [, anchor, days] = /^du\s+(.+?)\s+jusqu[’']au\s+([1-9]\d{0,3})/i.exec(text.trim()) ?? anchored;
      return {anchor, days:Number(days)};
    }
    const duration = /^pendant\s+les\s+([1-9]\d{0,3})\s+premiers\s+jours\s+du\s+suivi\.?$/i.exec(normalized);
    return duration ? {anchor:"", days:Number(duration[1])} : null;
  }

  function proposalFor(days, current) {
    return current?.anchor
      ? "Du " + current.anchor + " jusqu’au " + days + "ᵉ jour inclus."
      : "Pendant les " + days + " premiers jours du suivi.";
  }

  function timing(ctx) {
    const field = promptedField(ctx, "timepoint", "Indiquez la période de mesure et son point de départ.", true);
    if (!field) return undefined;

    const input = field.querySelector(".ed-input");
    const anchor = ctx.el("strong");
    const limit = ctx.el("strong");
    const graphic = ctx.el("div", {class:"ed-design-timing-graphic", role:"img"},
      ctx.el("div", {class:"ed-design-time-line", "aria-hidden":"true"},
        ctx.el("span", {class:"ed-design-time-node ed-design-time-node-start"}),
        ctx.el("span", {class:"ed-design-time-node ed-design-time-node-end"})),
      ctx.el("div", {class:"ed-design-time-labels", "aria-hidden":"true"},
        ctx.el("div", {class:"ed-design-time-start"}, ctx.el("span", {text:"Point de départ"}), anchor),
        ctx.el("div", {class:"ed-design-time-end"}, ctx.el("span", {text:"Échéance"}), limit)));
    const presets = ctx.el("div", {class:"ed-design-time-presets", role:"group", "aria-label":"Proposer une durée de mesure"});
    const proposedText = ctx.el("p", {"aria-live":"polite"});
    const cancel = ctx.el("button", {class:"ed-design-time-cancel", type:"button", text:"Annuler"});
    const apply = ctx.el("button", {class:"ed-design-time-apply", type:"button", text:"Appliquer la fenêtre"});
    const proposal = ctx.el("div", {class:"ed-design-time-proposal"}, proposedText,
      ctx.el("div", {class:"ed-design-time-actions"}, cancel, apply));
    const buttons = measurementPresets.map(days => {
      const control = ctx.el("button", {class:"ed-design-chip", type:"button", text:"J" + days,
        "aria-label":"Proposer " + days + " jours"});
      control.addEventListener("click", () => {
        const current = parseTimepoint(input.value);
        pending = current?.days === days || pending === days ? null : days;
        update();
      });
      presets.append(control);
      return [control, days];
    });
    let pending = null;

    function update() {
      const current = parseTimepoint(input.value);
      const precise = Boolean(current);
      graphic.dataset.window = precise ? "precise" : input.value.trim() ? "custom" : "empty";
      const start = current?.anchor || "Début du suivi";
      anchor.textContent = start[0].toLocaleUpperCase("fr") + start.slice(1);
      limit.textContent = precise ? "J" + current.days : input.value.trim() ? "Selon la saisie" : "À préciser";
      graphic.setAttribute("aria-label", anchor.textContent + " → " + limit.textContent);
      buttons.forEach(([control, days]) => {
        control.dataset.pending = String(pending === days);
        control.setAttribute("aria-pressed", String(current?.days === days));
      });
      proposedText.textContent = pending ? proposalFor(pending, current) : "";
      proposal.hidden = pending === null;
    }

    input.addEventListener("input", () => {
      pending = null;
      update();
    });
    cancel.addEventListener("click", () => {
      const trigger = buttons.find(([, days]) => days === pending)?.[0];
      pending = null;
      update();
      trigger?.focus();
    });
    apply.addEventListener("click", () => {
      if (pending === null) return;
      input.value = proposalFor(pending, parseTimepoint(input.value));
      input.dispatchEvent(new Event("input", {bubbles:true}));
      input.focus();
    });

    update();
    return designWindow(ctx, {
      key:"timing", title:"Fenêtre de mesure", iconName:"clock", className:"ed-design-timing",
      isFilled:() => filled(input.value),
      body:[graphic, presets, proposal, field],
      summary:() => {
        const text = briefValue(ctx, field);
        if (!text) return undefined;
        const timepoint = parseTimepoint(input.value);
        const limit = timepoint ? ctx.el("span", {class:"ed-design-brief-choice"},
          ctx.icon("clock", 15), ctx.el("span", {text:"J" + timepoint.days})) : undefined;
        return ctx.el("div", {class:"ed-design-brief"}, limit, text);
      }
    });
  }

  function comparison(ctx, type) {
    const isModel = type === "model";
    const first = isModel ? "model" : "group";
    const second = isModel ? "referenceModel" : "comparator";
    const fields = [
      [promptedField(ctx, first, isModel ? "Nommez les prédicteurs ou le modèle étudié." : "Précisez ce qui définit ce groupe."), isModel ? "model" : "people", first],
      [promptedField(ctx, second, isModel ? "Indiquez le modèle utilisé pour la comparaison." : "Précisez la population servant de référence."), "reference", second]
    ].filter(([field]) => field);
    if (!fields.length) return undefined;
    const card = (content, icon) => ctx.el("div",
      {class:"ed-design-compare-card", "data-side":icon === "reference" ? "reference" : "study"},
      ctx.el("span", {class:"ed-design-compare-icon", "aria-hidden":"true"}, ctx.icon(icon, 20)), content);
    const lanes = (cards, className) => ctx.el("div", {class:className},
      cards[0], cards.length === 2 ? ctx.el("span", {class:"ed-design-versus", "aria-hidden":"true", text:"vs"}) : undefined, cards[1]);
    return designWindow(ctx, {
      key:isModel ? "models" : "groups", title:isModel ? "Comparaison des modèles" : "Comparaison des groupes",
      iconName:"compare", className:"ed-design-compare", required:true,
      isFilled:() => fields.every(([field]) => fieldText(field)),
      body:lanes(fields.map(([field, icon, name]) => card(isModel ? field :
        ctx.el("div", {class:"ed-variable-subject"}, field, ctx.variableTools(name)), icon)), "ed-design-compare-lanes"),
      summary:() => {
        const cards = fields.flatMap(([field,icon]) => {
          const text = briefValue(ctx, field);
          return text ? [card(ctx.el("div", {},
            ctx.el("span", {class:"ed-design-brief-label", text:field.firstElementChild.textContent}), text), icon)] : [];
        });
        return cards.length ? lanes(cards, "ed-design-compare-lanes ed-design-brief-comparison") : undefined;
      }
    });
  }

  function procedure(ctx, key, fieldName, iconName, instruction) {
    const field = promptedField(ctx, fieldName, instruction, true);
    if (!field) return undefined;
    return designWindow(ctx, {
      key, title:field.firstElementChild.textContent, iconName, className:"ed-design-procedure", required:true,
      isFilled:() => Boolean(fieldText(field)),
      body:[field, fieldName === "feasibilityCriterion" ? ctx.variableTools(fieldName) : null],
      summary:() => briefValue(ctx, field)
    });
  }

  function designAnalysisScene(ctx) {
    const criterionCard = criterion(ctx);
    const timingCard = timing(ctx);
    const measures = criterionCard || timingCard
      ? ctx.el("div", {class:"ed-design-measure"}, criterionCard, timingCard) : undefined;
    const parts = [
      procedure(ctx, "feasibility", "feasibilityCriterion", "verify", "Indiquez la condition à vérifier et la règle utilisée pour conclure."),
      measures,
      comparison(ctx, "group"),
      comparison(ctx, "model"),
      procedure(ctx, "sensitivity", "sensitivitySubject", "variant", "Indiquez l’hypothèse ou le choix méthodologique que vous faites varier.")
    ].filter(Boolean);

    if (!parts.length) return undefined;
    return ctx.el("section", {class:"ed-design-scene"},
      ctx.el("h2", {class:"ed-design-scene-title", text:"Définition de l’analyse"}), ...parts);
  }

  const families = [
    ["cohort", "Cohorte", "cohort", "Un groupe observé dans le temps."],
    ["crossSectional", "Transversale", "crossSectional", "Une mesure à un moment ou sur une période donnée."],
    ["caseControl", "Cas-témoins", "caseControl", "Des cas et des témoins définis par le statut du critère."],
    ["trial", "Interventionnelle", "trial", "Une intervention est attribuée selon le protocole."],
    ["other", "Autre", "other", "Décrivez le type d’étude dans les précisions."]
  ];
  const collection = [
    ["retrospective", "Rétrospectif", "retrospective", "Données déjà recueillies au début de l’étude."],
    ["prospective", "Prospectif", "prospective", "Données à recueillir selon le protocole."],
    ["mixed", "Ambispectif", "mixed", "Données existantes et recueil prospectif."],
  ];
  const centres = [
    ["singleCentre", "Unicentrique", "singleCentre", "Un seul centre participe."],
    ["multiCentre", "Multicentrique", "multiCentre", "Plusieurs centres participent."],
    ["notApplicable", "Sans objet", "notApplicable", "La notion de centre ne s’applique pas."],
  ];
  const schemeAxes = [
    ["designFamily", "Type d’étude", families],
    ["designCollection", "Temporalité du recueil", collection],
    ["designCentres", "Centres", centres],
  ];
  const compositionFamilies = {
    cohort:"Étude de cohorte", crossSectional:"Étude transversale",
    caseControl:"Étude cas-témoins", trial:"Étude interventionnelle",
  };
  const directionText = {retrospective:"rétrospectif", prospective:"prospectif", mixed:"ambispectif"};
  const centreText = {singleCentre:"unicentrique", multiCentre:"multicentrique"};
  const scales = {event:"Événement", measure:"Mesure quantitative", category:"Catégorie", time:"Délai jusqu’à un événement"};

  function scheme(values) {
    const family = compositionFamilies[values.designFamily];
    const direction = Object.hasOwn(directionText, values.designCollection) ? directionText[values.designCollection] : "";
    const centre = Object.hasOwn(centreText, values.designCentres) ? centreText[values.designCentres] : "";
    const composition = [];
    if (values.designFamily === "cohort") {
      const adjective = direction && direction.slice(0, -1) + "ve";
      composition.push([family, adjective, centre].filter(Boolean).join(" ") + ".");
    } else {
      if (Object.hasOwn(compositionFamilies, values.designFamily)) composition.push([family, centre].filter(Boolean).join(" ") + ".");
      else if (centre) composition.push("Étude " + centre + ".");
      if (direction) composition.push("Le recueil des données est " + direction + ".");
    }
    return composition.join(" ");
  }

  function choiceAxis(ctx, key, label, variants) {
    const {el, icon, onValuesChange, setValues, value} = ctx;
    const choiceInputs = [];
    const keyActions = el("button", {type:"button", class:"ed-design-clear", "aria-label":"Effacer le choix « " + label + " »",
      title:"Effacer le choix « " + label + " »", text:"×"});
    const options = el("div", {class:"ed-design-options"});
    for (const [id, title, pictogram, help] of variants) {
      const description = key + "-" + id + "-tip";
      const input = el("input", {type:"radio", name:key, value:id, ...(help ? {"aria-describedby":description} : {})});
      const labelFace = el("span", {class:"ed-design-option-face"},
        pictogram ? icon(pictogram, 17) : null, el("span", {text:title}));
      const card = el("label", {class:"ed-design-option"}, input, labelFace);
      if (help) {
        card.title = help;
        card.append(el("span", {id:description, class:"sr-only", text:help}));
        input.setAttribute("aria-label", title);
      }
      input.addEventListener("change", () => {
        if (input.checked) setValues({[key]:id});
      });
      choiceInputs.push(input);
      options.append(card);
    }
    keyActions.addEventListener("click", () => {
      setValues({[key]:""});
      choiceInputs[0].focus();
    });
    function sync() {
      const selected = value(key);
      keyActions.hidden = !selected;
      for (const input of choiceInputs) input.checked = input.value === selected;
    }
    sync();
    onValuesChange(sync);
    const caption = el("legend", {class:"ed-design-axis-legend", text:label});
    const controls = el("div", {class:"ed-design-axis-controls"}, options, keyActions);
    return el("fieldset", {class:"ed-design-axis", "data-design-axis":key}, caption, controls);
  }

  function designStage(ctx) {
    const {el, value, slot, icon} = ctx;
    const details = slot("studyDesign");
    if (details) {
      details.classList.add("ed-design-notes");
      details.firstElementChild.textContent = "Précisions sur le schéma";
      const familyHints = {
        cohort:"Précisez le point de départ de l’observation et les groupes comparés, s’il y a lieu. Ex. Suivi à partir de la sortie, selon l’exposition à l’inclusion.",
        crossSectional:"Précisez quand et dans quelle population les mesures ont été faites. Ex. Caractéristiques et symptômes relevés lors de la même consultation.",
        caseControl:"Indiquez ce qui distingue les cas des témoins et d’où ils proviennent. Ex. Cas confirmés et témoins sélectionnés dans la même population source.",
        trial:"Précisez comment l’intervention a été attribuée et quel comparateur a été utilisé. Ex. Deux groupes parallèles comparant l’intervention aux soins usuels."
      };
      const hint = writingHint(ctx, details, "studyDesign");
      ctx.onValuesChange(() => {
        hint.textContent = familyHints[value("designFamily")] || "Précisez comment l’étude a été constituée et à quel moment les observations ont été faites.";
        hint.hidden = false;
      });
    }

    const selected = (key, options) => options.find(([id]) => id === value(key));
    const notes = () => String(value("studyDesign") ?? "").trim();
    function brief() {
      const choices = schemeAxes.flatMap(([key, , options]) => {
        const option = selected(key, options);
        return option ? [el("span", {class:"ed-design-brief-choice"}, icon(option[2], 17), el("span", {text:option[1]}))] : [];
      });
      const text = notes();
      return choices.length || text ? el("div", {class:"ed-design-brief"},
        choices.length ? el("div", {class:"ed-design-brief-choices"}, ...choices) : null,
        text ? el("p", {class:"ed-design-brief-value ed-design-brief-excerpt", text}) : null) : undefined;
    }

    function isFilled() {
      // Les anciennes versions documentaient le schéma dans le champ libre.
      if (schemeAxes.every(([key]) => !filled(value(key)))) return Boolean(notes());
      return schemeAxes.every(([key, , options]) => selected(key, options)) &&
        (value("designFamily") !== "other" || Boolean(notes()));
    }

    return designWindow(ctx, {
      key:"scheme", title:"Schéma de l’étude", heading:"h2", className:"ed-design-stage", required:true,
      body:[el("div", {class:"ed-design-axes"}, ...schemeAxes.map(([key, label, options]) => choiceAxis(ctx, key, label, options))), details],
      isFilled, summary:brief
    });
  }

  function design(ctx) {
    const design = {...ctx, icon:designIcon};
    return ctx.el("div", {class:"ed-design-primary"},
      designStage(design), designAnalysisScene(design));
  }

  function cadre(ctx) {
    const {el, slot, value} = ctx;
    const design = {...ctx, icon:designIcon};
    const dates = Object.fromEntries(timelineFields.map(([key]) => [key, slot(key)]));
    const dateFields = [dates.plannedPeriod, slot("plannedPhase"), dates.observedPeriod, slot("observedPhase"), dates.extraction].filter(Boolean);
    const anchor = slot("periodAnchor");
    const anchorChoice = writingChoice(design, "periodAnchor", anchor);
    const phases = slot("followupPeriods");
    writingHint(ctx, phases, "followupPeriods",
      "Indiquez les dates de recrutement, d’exposition, de suivi ou de recueil qui s’appliquent. Ex. Recrutement de janvier à mars, suivi jusqu’à fin juin.");
    const contextFields = [
      prompted(ctx, "setting", "Indiquez le ou les centres et le contexte de prise en charge."),
      phases
    ].filter(Boolean);
    return el("div", {class:"ed-design-primary ed-cadre-primary"},
      designWindow(design, {
        key:"calendar", title:"Calendrier de l’étude", heading:"h2", iconName:"clock",
        className:"ed-design-stage ed-cadre-stage", required:true,
        persistent:calendarTimeline(ctx, dates),
        body:[el("div", {class:"ed-cadre-date-fields"}, ...dateFields), anchorChoice, anchor],
        isFilled:() => Object.values(dates).filter(Boolean).every(fieldText) &&
          (!anchor || Boolean(presetText("periodAnchor", value("periodAnchorChoice"), fieldText(anchor)))),
        summary:() => fieldRecap(ctx, [anchor])
      }),
      designWindow(design, {
        key:"setting", title:"Lieux et suivi", heading:"h2", iconName:"singleCentre",
        className:"ed-design-secondary", required:true,
        body:el("div", {class:"ed-method-flow-pair"}, ...contextFields),
        isFilled:() => contextFields.every(fieldText), summary:() => fieldRecap(ctx, contextFields)
      }));
  }

  const cohortCountFormat = new Intl.NumberFormat("fr-FR");

  function cohortCount(value) {
    const raw = String(value ?? "").trim();
    const count = Number(raw);
    const valid = raw !== "" && Number.isSafeInteger(count) && count >= 0;
    return {valid, text:valid ? cohortCountFormat.format(count) : raw ? "À vérifier" : "À renseigner"};
  }

  function cohortFlow(ctx, {initial, analysed, exclusions, excluded}) {
    const {el, icon, onValuesChange} = ctx;
    const metric = (field, label, status) => {
      const display = el("strong", {class:"ed-cohort-value"});
      const input = field.querySelector(".ed-input");
      const node = el("button", {type:"button", class:"ed-cohort-metric"},
        el("span", {class:"ed-cohort-label", text:label}), display, icon("chevron", 14));
      const refresh = () => {
        const raw = input.value.trim();
        const count = cohortCount(raw);
        node.classList.toggle("has-count", !status && count.valid);
        display.textContent = status?.(raw) ?? count.text;
      };
      node.addEventListener("click", () => {
        node.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
        input.focus();
      });
      onValuesChange(refresh);
      refresh();
      return node;
    };
    return el("div", {class:"ed-cohort-diagram", "data-has-branch":String(Boolean(excluded)), role:"group",
      "aria-label":"Effectifs du parcours de sélection"},
      el("div", {class:"ed-cohort-path"},
        metric(initial, "Effectif initial"),
        el("span", {class:"ed-cohort-route", "aria-hidden":"true"}, icon("chevron", 17)),
        metric(analysed, "Effectif analysé")),
      el("div", {class:"ed-cohort-branch"},
        excluded ? metric(excluded, "Effectif exclu") :
          metric(exclusions, "Exclusions après sélection", raw => raw === "no" ? "Aucune exclusion" : "À préciser")));
  }

  function cohortWarning(ctx) {
    const warning = ctx.el("p", {class:"ed-method-warning", role:"status", hidden:""});
    let last;
    let timer;
    const update = () => {
      const fields = Object.fromEntries(["populationLayout", "initialCount", "analysedCount", "hasExclusions", "excludedCount"]
        .map(name => [name, ctx.value(name)]));
      const serialized = JSON.stringify(fields);
      if (last === serialized) return;
      last = serialized;
      window.clearTimeout(timer);
      warning.hidden = true;
      if (!fields.initialCount || !fields.analysedCount) return;
      timer = window.setTimeout(async () => {
        if (!warning.isConnected) return;
        try {
          const {issues} = await window.api("/api/report-verification", {method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({title:"Contrôle des effectifs", sections:{}, tables:[], figures:[],
              writingFields:{population:fields}})});
          if (!warning.isConnected || last !== serialized) return;
          const issue = issues.find(item => item.section === "population");
          warning.textContent = issue?.message ?? "";
          warning.hidden = !issue;
        } catch {
          if (!warning.isConnected || last !== serialized) return;
          warning.textContent = "La vérification des effectifs est temporairement indisponible.";
          warning.hidden = false;
        }
      }, 250);
    };
    ctx.onValuesChange(update);
    return warning;
  }

  function population(ctx) {
    const {el, tab, slot, value, accessory} = ctx;
    const design = {...ctx, icon:designIcon};
    const writingCard = (key, title, iconName, candidates, featured = false, reference) => {
      const fields = candidates.filter(Boolean);
      if (!fields.length && !reference) return undefined;
      return designWindow(design, {
        key, title, iconName, heading:"h2", required:true,
        className:featured ? "ed-design-stage ed-participants-stage" : "ed-design-secondary",
        body:[...fields.flatMap(field => [writingChoice(design, field.querySelector(".ed-input").dataset.methodField, field), field]), reference],
        isFilled:() => fields.every(fieldText),
        summary:() => [...fieldRecap(ctx, fields), reference?.cloneNode(true)]
      });
    };

    if (tab === "content") {
      return el("div", {class:"ed-design-primary ed-participants-primary"},
        writingCard("eligibility", "Éligibilité prévue", "verify", [
          prompted(ctx, "eligibility", "Précisez les règles d’inclusion et d’exclusion, ainsi que leur fenêtre d’application."),
          prompted(ctx, "selection", "Décrivez comment les participants étaient identifiés et, si pertinent, suivis ou appariés.")
        ], true),
        writingCard("plannedPopulation", "Population et unité", "people",
          [slot("plannedPopulation"), slot("unit"), slot("otherUnit")], false, accessory));
    }

    const initial = slot("initialCount");
    const analysed = slot("analysedCount");
    const exclusions = slot("hasExclusions");
    const excluded = slot("excludedCount");
    const reasons = slot("exclusionReasons");
    const flow = initial && analysed && exclusions ? designWindow(design, {
      key:"participantFlow", title:"Parcours de sélection", iconName:"cohort", heading:"h2", required:true,
      className:"ed-design-stage ed-participants-stage",
      persistent:el("div", {}, cohortFlow(design, {initial, analysed, exclusions, excluded}), cohortWarning(ctx)),
      body:[el("div", {class:"ed-participants-count-fields"}, initial, analysed, exclusions, excluded), reasons],
      isFilled:() => Boolean(fieldText(initial) && fieldText(analysed) && value("hasExclusions") &&
        (!excluded || (fieldText(excluded) && fieldText(reasons)))),
      summary:() => fieldRecap(ctx, [reasons])
    }) : undefined;
    const scope = slot("analysedPopulation");
    writingHint(ctx, scope, "analysedPopulation", "Décrivez le périmètre des données analysées et expliquez tout changement d’unité ou de périmètre depuis la sélection initiale.");
    return el("div", {class:"ed-design-primary ed-participants-primary"}, flow,
      writingCard("analysedPopulation", "Périmètre analysé", "people",
        [scope], false, accessory));
  }

  const prompts = ["clinicalProblem", "practicalRelevance", "currentKnowledge", "studySituation", "rationale"];

  function contexte(ctx) {
    const {el, slot, value} = ctx;
    const fields = prompts.flatMap(key => {
      const classes = key === "rationale" ? "ed-rationale-prompt ed-rationale-prompt-featured" : "ed-rationale-prompt";
      const field = slot(key, classes);
      return field ? [[key, field]] : [];
    });

    const summaryEntry = (key, label) => {
      const text = String(value(key) ?? "").trim();
      return text ? el("div", {class:"ed-rationale-summary-entry"},
        label ? el("strong", {class:"ed-design-brief-label", text:label}) : null,
        el("p", {class:"ed-design-brief-value ed-design-brief-excerpt", text})) : undefined;
    };
    const summary = () => {
      const entries = fields.flatMap(([key, field]) => {
        const entry = summaryEntry(key, field.querySelector(":scope > span")?.textContent);
        return key === "rationale" ? [summaryEntry("background", "Contexte scientifique"), entry] : [entry];
      }).filter(Boolean);
      return entries.length ? el("div", {class:"ed-rationale-summary"}, ...entries) : undefined;
    };

    function isFilled() {
      if (!fields.length) return false;
      if (fields.every(([key]) => filled(value(key)))) return true;
      // L’ancienne trame comportait un contexte libre et une justification.
      return filled(value("background")) && filled(value("rationale")) &&
        fields.every(([key]) => key === "rationale" || !filled(value(key)));
    }

    const design = {...ctx, icon:designIcon};
    const stage = designWindow(design, {
      key:"scientific",
      title:"Contexte et justification",
      heading:"h2",
      className:"ed-design-stage ed-rationale-stage",
      required:true,
      body:[writingChoice(design, "rationale", fields.find(([key]) => key === "rationale")?.[1]),
        el("div", {class:"ed-rationale-grid"}, ...fields.map(([, field]) => field))],
      isFilled, summary,
    });
    return el("div", {class:"ed-design-primary"}, stage);
  }

  function reportPreview(element, id = "ed-design-report-preview", title = "Dans le rapport", {paper = false} = {}) {
    const empty = "Le passage apparaîtra au fil de la rédaction.";
    const excerpt = element("span", {class:"ed-design-preview-inline-excerpt"});
    const modalBody = element("div", {class:"ed-design-preview-dialog-body", tabindex:"0",
      role:"region", "aria-label":"Passage du rapport"});
    const close = element("button", {type:"button", class:"ed-design-preview-close",
      "aria-label":"Fermer l’aperçu", title:"Fermer l’aperçu", text:"×"});
    const dialog = element("dialog", {class:"ed-design-preview-dialog", id, "aria-labelledby":id + "-title"},
      element("div", {class:"ed-design-preview-window"},
        element("header", {class:"ed-design-preview-dialog-head"},
          element("h2", {id:id + "-title", text:title}), close),
        modalBody));
    const glyph = element("span", {class:"ed-design-preview-expand", "aria-hidden":"true", text:"↗"});
    const action = element("button", {type:"button", class:paper ? "ed-button ed-design-preview-action" : "ed-design-preview-inline",
      "aria-haspopup":"dialog", "aria-expanded":"false", "aria-controls":id});
    const node = paper ? element("section", {class:"ed-design-preview-inline ed-design-preview-paper"},
      element("h2", {class:"ed-design-preview-inline-head", text:title}), excerpt, action) : action;
    if (paper) action.append("Lire le passage", glyph);
    else {
      action.setAttribute("aria-label", "Ouvrir l’aperçu du rapport");
      action.append(element("span", {class:"ed-design-preview-inline-head"}, element("span", {text:"Dans le rapport"}), glyph), excerpt);
    }

    let opener;
    let currentKey;
    function show(trigger = action) {
      if (dialog.open) return;
      opener = trigger;
      dialog.showModal();
      close.focus({preventScroll:true});
      const current = [...modalBody.children].find(section => currentKey && section.dataset.entry === currentKey);
      modalBody.scrollTop = 0;
      if (current) modalBody.scrollTop = current.getBoundingClientRect().top - modalBody.getBoundingClientRect().top - 12;
      if (opener.hasAttribute("aria-expanded")) opener.setAttribute("aria-expanded", "true");
    }
    action.addEventListener("click", () => show());
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      if (opener?.hasAttribute("aria-expanded")) opener.setAttribute("aria-expanded", "false");
      opener?.focus({preventScroll:true});
    });
    let pressOnBackdrop = false;
    dialog.addEventListener("pointerdown", event => { pressOnBackdrop = event.target === dialog; });
    dialog.addEventListener("click", event => {
      if (pressOnBackdrop && event.target === dialog) dialog.close();
      pressOnBackdrop = false;
    });

    return {node, dialog, show, update(entries, fullEntries = entries, activeKey) {
      currentKey = activeKey;
      const inlineEntries = entries.slice(0, paper ? 2 : 6).map(({label, text, inlineLabel, inlineText}, index) => {
        const source = inlineText ?? text;
        const prose = (paper ? source : source.replace(/\s+/g, " ")).trim();
        const limit = index === 0 ? 245 : 115;
        const segment = prose.slice(0, limit);
        const boundary = segment.search(/\s+\S*$/);
        const value = prose.length > limit ? segment.slice(0, boundary > 0 ? boundary : limit) + "…" : prose;
        return element("span", {class:"ed-design-preview-inline-entry"},
          element("strong", {class:"ed-design-preview-inline-label", text:inlineLabel ?? label}),
          element("span", {class:"ed-design-preview-inline-value", text:value}));
      });
      excerpt.replaceChildren(...(inlineEntries.length ? inlineEntries :
        [element("span", {class:"ed-design-preview-empty", text:empty})]));
      const contents = fullEntries.map(({key, label, text}) => element("section", {class:"ed-design-preview-entry",
        "data-entry":key ?? "", "data-current":String(Boolean(activeKey && key === activeKey))},
        element("h3", {class:"ed-design-preview-entry-heading", text:label}),
        element("p", {class:"ed-design-preview-entry-text", text})));
      modalBody.replaceChildren(...(contents.length ? contents : [element("p", {class:"ed-design-preview-empty", text:empty})]));
    }};
  }

  function objectiveChapter(session, {element, field, edit, singleChapterTab, objectiveExample, objectiveTypeWriting, enterSection, review, plan}) {
    const draft = session.draft;
    const guide = window.writingGuide;
    const defaults = guide.templateDefaults("objectif", plan);
    const values = draft.writingFields.objectif ?? {};
    const earlierText = draft.sections.objectif ?? "";
    const question = values.question ?? (earlierText.trim() ? "" : defaults.question);
    const type = values.analysisType ?? defaults.analysisType;
    const {label, options} = guide.templateFields("objectif", values).find(entry => entry.key === "analysisType");
    const saveFields = changes => {
      const previous = draft.writingFields.objectif;
      const analysisType = changes.analysisType ?? previous?.analysisType ?? type;
      draft.writingFields.objectif = {question, ...previous, ...changes, analysisType, template:"1"};
      if (draft.writingFields.methodes?.template === "1") draft.writingFields.methodes.analysisType = analysisType;
    };
    const currentType = () => draft.writingFields.objectif?.analysisType ?? type;
    const refreshers = [];
    const report = reportPreview(element);
    const icon = designIcon;
    const objectiveIcons = {descriptive:"crossSectional", comparative:"compare", model:"model",
      sensitivity:"variant", feasibility:"verify", preparation:"reference"};

    const initialText = [...new Set([question, earlierText].map(value => value.trim()).filter(Boolean))].join("\n\n");
    const objective = field("Objectif", initialText, value => {
      edit(session, () => {
        const useFreeText = Boolean(earlierText.trim()) || value.length > 16000;
        draft.sections.objectif = useFreeText ? value : "";
        saveFields({question:useFreeText ? "" : value});
      });
      refresh();
    }, {area:true, rows:5, max:100000, placeholder:objectiveExample(type)});
    objective.classList.add("ed-design-notes", "ed-objective-design-question");
    const input = objective.querySelector("textarea");
    input.dataset.methodField = "question";
    const help = element("p", {class:"ed-objective-help", id:"ed-objective-help"},
      element("span", {text:"Commencez par un verbe d’action, puis précisez ce que l’analyse cherche à établir et dans quelle population."}),
      element("span", {text:"Si une hypothèse a été formulée à l’avance dans le protocole ou le plan d’analyse, ajoutez-la à la suite."}));
    input.setAttribute("aria-describedby", help.id);

    const choices = element("div", {class:"ed-design-options ed-objective-design-choices"});
    const labels = new Map();
    for (const [value, title] of options) {
      if (!value) continue;
      const caption = objectiveTypeWriting[value]?.label ?? title;
      const pictogram = objectiveIcons[value] || "target";
      labels.set(value, {caption, pictogram});
      const radio = element("input", {type:"radio", name:"ed-objective-type", value, "aria-label":caption, "data-method-field":"analysisType"});
      radio.checked = value === type;
      radio.addEventListener("change", () => selectType(value));
      choices.append(element("label", {class:"ed-design-option", title:caption}, radio,
        element("span", {class:"ed-design-option-face"},
          icon(pictogram, 17), element("span", {text:caption}))));
    }
    const clear = element("button", {type:"button", class:"ed-design-clear", title:"Effacer le type d’objectif",
      "aria-label":"Effacer le type d’objectif", text:"×"});
    clear.addEventListener("click", () => {
      const selected = choices.querySelector("input:checked");
      if (selected) selected.checked = false;
      selectType("");
      choices.querySelector("input")?.focus();
    });
    clear.hidden = !type;
    const typeField = element("fieldset", {class:"ed-design-axis ed-objective-design-type"},
      element("legend", {class:"ed-design-axis-legend", text:label}),
      element("div", {class:"ed-design-axis-controls"}, choices, clear));

    const methodElement = (tag, attributes, ...children) => element(tag, attributes, ...nodes(children));
    const ctx = {
      el:methodElement, icon, designPanelStates:session.designPanelStates ??= new Map(),
      value:key => draft.writingFields.objectif?.[key],
      setValues:changes => {
        edit(session, () => saveFields(changes));
        refresh();
      },
      onValuesChange:listener => refreshers.push(listener)
    };
    const card = designWindow(ctx, {
      key:"objective", title:"Formuler l’objectif", iconName:"target", className:"ed-design-stage ed-objective-design-card",
      required:true, heading:"h2", body:[typeField, objective, help],
      isFilled:() => labels.has(currentType()) && filled(input.value),
      summary:() => {
        const selected = labels.get(currentType());
        const text = input.value.trim();
        return selected || text ? methodElement("div", {class:"ed-design-brief"},
          selected ? element("span", {class:"ed-design-brief-choice"}, icon(selected.pictogram, 17),
            element("span", {text:selected.caption})) : null,
          text ? element("p", {class:"ed-design-brief-value ed-design-brief-excerpt", text}) : null) : null;
      }
    });
    const primary = element("div", {class:"ed-design-primary"}, card);
    const back = element("button", {type:"button", class:"ed-button ed-method-link", text:"Revoir le rationnel"});
    back.addEventListener("click", () => enterSection(session, "contexte"));
    back.setAttribute("data-workshop-navigation", "");
    const rail = element("aside", {class:"ed-method-rail ed-design-preview-rail", "aria-label":"Aperçu du rapport"},
      review.node, report.node, element("div", {class:"ed-method-related"}, back));
    refresh();
    return singleChapterTab("objectif", element("div", {
      class:"ed-method-layout ed-objective-design-layout", "data-method-page":"objectif", "data-method-tab":"content"
    }, primary, rail, report.dialog));

    function refresh() {
      review.update();
      report.update(guide.templateEntries("objectif", {question:input.value, analysisType:currentType()}));
      for (const listener of refreshers) listener();
    }

    function selectType(value) {
      edit(session, () => saveFields({analysisType:value}));
      input.placeholder = objectiveExample(value);
      clear.hidden = !value;
      refresh();
    }
  }

  window.analysisMethodDesign = {
    calendarPhases, calendarPhaseLabel, methodRows, methodRowFields, quantitativeModes, groupingFields,
    statisticalFields, statisticalTechnique, presetText, biasKinds,
    dictionary:{label:packVariableLabel, address:packVariableAddress, packLabel, search:packSearch,
      index:packVariableSearch, record:dictionaryRecord, csv:dictionaryCSV},
    layouts:{design, cadre, population, contexte, variables, mesures, biais, tailleEtude, variablesQuantitatives, methodes},
    objectiveChapter,
    reportPreview, designWindow, designIcon, variableDictionary,
    composition:{scheme, scales},
  };
})();
// Formulaire de rédaction et composition des paragraphes.
(() => {
  "use strict";

  const analysisTypes = [
    ["descriptive", "Description"], ["comparative", "Comparaison"],
    ["model", "Modèle statistique ou prédictif"], ["sensitivity", "Analyse de sensibilité"],
    ["feasibility", "Faisabilité"], ["preparation", "Préparation du jeu d’analyse"]
  ];
  const categories = [
    ["primary", "Principale"], ["secondary", "Secondaire"], ["descriptive", "Descriptive"],
    ["feasibility", "Faisabilité"], ["preparation", "Préparation"]
  ];
  const units = [
    ["person", "Personne"], ["stay", "Séjour ou événement"], ["visit", "Visite"],
    ["site", "Centre ou grappe"], ["specimen", "Échantillon"], ["other", "Autre unité"]
  ];
  const methods = [
    ["means", "Différence de moyennes"], ["proportions", "Différence de proportions"],
    ["logistic", "Régression logistique"], ["linear", "Régression linéaire"],
    ["poisson", "Régression de Poisson"], ["cox", "Modèle de Cox"], ["other", "Autre méthode"]
  ];
  const missingMethods = [
    ["absent", "Aucune donnée manquante"], ["complete", "Analyse en cas complets"],
    ["imputation", "Imputation"], ["weighting", "Pondération"], ["other", "Autre traitement"]
  ];
  const measures = [
    ["or", "Odds ratio (OR)"], ["rr", "Risque relatif (RR)"], ["hr", "Hazard ratio (HR)"],
    ["difference", "Différence"], ["coefficient", "Coefficient"], ["auc", "Aire sous la courbe (AUC)"],
    ["other", "Autre mesure"]
  ];
  const yesNo = [["yes", "Oui"], ["no", "Non"]];

  const text = (key, label, when) => ({key, label, type: "text", when});
  const dates = (key, label, calendar, when) => ({...text(key, label, when), calendar});
  const area = (key, label, when) => ({key, label, type: "textarea", rows: 3, when});
  const number = (key, label, when, min = 0, step = 1, max) => ({key, label, type: "number", min, max, step, when});
  const select = (key, label, options, when) => ({key, label, type: "select", options, when});
  const is = (key, ...choices) => values => choices.includes(values[key]);
  const analysisType = select("analysisType", "Type d’analyse", analysisTypes);
  const compared = is("analysisType", "comparative", "model", "sensitivity");
  const feasibility = is("analysisType", "feasibility", "preparation");
  const estimates = values => values.resultState !== "unavailable" && compared(values);
  const interval = values => estimates(values) && values.interval === "yes";
  const unitFields = [select("unit", "Unité d’analyse", units), text("otherUnit", "Nom de l’unité", is("unit", "other"))];
  const objectiveQuestion = "À quelle question cette analyse doit-elle répondre ?";
  const scientificContextQuestions = [
    {...area("clinicalProblem", "Quel problème clinique motive cette étude ?"),
      placeholder:"Décrivez le problème observé. Ex. Le grade estimé sur les biopsies peut être inférieur au grade définitif après l’opération."},
    {...area("practicalRelevance", "Pourquoi ce problème compte-t-il en pratique ?"),
      placeholder:"Précisez ce que ce problème complique pour le patient ou le clinicien, par exemple l’évaluation du risque avant un traitement."},
    {...area("currentKnowledge", "Que sait-on déjà sur ce problème ?"),
      placeholder:"Donnez les faits utiles et définissez les termes nécessaires. Ex. On parle d’upgrading lorsque le grade définitif dépasse le grade biopsique."},
    {...area("studySituation", "Dans quelle situation précise l’étudie-t-on ici ?"),
      placeholder:"Situez les patients, l’étape de leur prise en charge et l’origine des données. Ex. Bilan préopératoire des patients traités par prostatectomie dans une cohorte hospitalière."}
  ].map(field => ({...field, group:"scientific", rows:2}));
  const contextQuestions = [
    ...scientificContextQuestions,
    {...area("rationale", "Qu’est-ce qui reste à éclaircir dans cette situation ?"), group:"scientific",
      rows:2, placeholder:"Nommez l’information qui manque. Ex. L’apport des marqueurs préopératoires au-delà du modèle clinique reste à évaluer."}
  ];

  const sections = {
    contexte: contextQuestions,
    objectif: [
      analysisType, select("category", "Place de l’analyse dans le plan", categories),
      area("question", objectiveQuestion), area("protocolQuestion", "Question prévue au protocole"),
      text("criterion", "Critère évalué", values => !feasibility(values)),
      text("timepoint", "Échéance de mesure", values => !feasibility(values)),
      text("feasibilityCriterion", "Condition de faisabilité étudiée", feasibility),
      text("group", "Groupe étudié", compared), text("comparator", "Groupe de comparaison", compared)
    ],
    population: [
      area("plannedPopulation", "Population prévue"), area("analysedPopulation", "Population effectivement analysée"),
      area("dataSource", "Source des données recueillies"), dates("period", "Période observée", "range"),
      ...unitFields,
      number("included", "Effectif retenu"), select("hasExclusions", "Exclusions après sélection initiale", yesNo),
      number("excluded", "Effectif exclu", is("hasExclusions", "yes")),
      area("exclusionReasons", "Motifs d’exclusion", is("hasExclusions", "yes"))
    ],
    methodes: [
      analysisType, area("plannedMethod", "Méthode prévue"),
      area("summaryMethod", "Indicateurs et mode de description", values => !compared(values) && !feasibility(values)),
      area("feasibilityMethod", "Règle d’évaluation de la faisabilité", feasibility),
      select("method", "Méthode appliquée", methods, compared),
      area("otherMethod", "Description de la méthode appliquée", values => compared(values) && values.method === "other"),
      select("adjustment", "Ajustement réalisé", yesNo, compared),
      area("covariates", "Variables d’ajustement", values => compared(values) && values.adjustment === "yes"),
      select("missingData", "Traitement des données manquantes", missingMethods),
      area("missingDetail", "Variables concernées et modalités de traitement", is("missingData", "complete", "imputation", "weighting", "other")),
      select("deviation", "Écart au plan prévu", yesNo), area("deviationDetail", "Écart et justification", is("deviation", "yes"))
    ],
    resultats: [
      analysisType, select("resultState", "Disponibilité des résultats", [["available", "Résultats disponibles"], ["unavailable", "Analyse non réalisable"]]),
      area("unavailableReason", "Motif de l’absence de résultat", is("resultState", "unavailable")),
      number("sampleSize", "Effectif analysé pour ce résultat", values => values.resultState !== "unavailable"),
      area("finding", "Résultat observé", values => values.resultState !== "unavailable"),
      select("measure", "Mesure présentée", measures, estimates),
      text("otherMeasure", "Nom et unité de la mesure", values => estimates(values) && values.measure === "other"),
      text("estimate", "Valeur de l’estimation", estimates),
      select("interval", "Intervalle de confiance disponible", yesNo, estimates),
      number("confidence", "Niveau de confiance (%)", interval, 0, "any", 100),
      text("lower", "Borne inférieure", interval), text("upper", "Borne supérieure", interval)
    ],
    comparaisons: [
      select("comparisonType", "Ce qui change dans l’analyse complémentaire", [
        ["population", "Population"], ["criterion", "Critère"], ["method", "Méthode"], ["groups", "Groupes comparés"], ["other", "Autre"]
      ]),
      area("populationChange", "Population ou sous-groupe étudié", is("comparisonType", "population")),
      area("criterionChange", "Critère ou échéance retenue", is("comparisonType", "criterion")),
      area("modelChange", "Variante du modèle ou de la méthode", is("comparisonType", "method")),
      area("groupChange", "Groupes et comparateur retenus", is("comparisonType", "groups")),
      area("otherChange", "Variante et justification", is("comparisonType", "other")),
      number("comparisonCount", "Effectif de la comparaison"), area("comparisonFinding", "Résultat de la comparaison complémentaire")
    ],
    resume: [area("question", "Question traitée"), area("finding", "Résultat principal"), area("scope", "Périmètre du résultat")],
    discussion: [area("limitation", "Limite documentée"), area("impact", "Conséquence pour la lecture du résultat")],
    conclusion: [area("answer", "Réponse à la question d’analyse"), area("uncertainty", "Réserve ou incertitude à conserver")],
    annexeResultats: [area("detailedResults", "Résultats détaillés à documenter"), area("references", "Renvois vers les sorties")],
    annexes: [area("technicalDetails", "Détails des méthodes"), area("software", "Logiciels et versions utilisés"),
      area("amendment", "Amendement et référence"), area("references", "Références")]
  };

  const templateSections = {
    ...sections,
    objectif: [area("question", "Objectif"), {...analysisType, label:"Type d’objectif"}],
    cadre: [area("setting", "Lieux et contexte de l’étude"),
      {...text("periodAnchor", "Précision sur le type de date"), reportLabel:"Type de date", placeholder:"Ex. date opératoire"},
      dates("plannedPeriod", "Période prévue", "range"),
      select("plannedPhase", "Phase de la période prévue", [["", "Non précisée"], ...window.analysisMethodDesign.calendarPhases]),
      dates("observedPeriod", "Période observée", "range"),
      select("observedPhase", "Phase de la période observée", [["", "Non précisée"], ...window.analysisMethodDesign.calendarPhases]),
      dates("period", "Période observée (saisie antérieure)", "range", values => Boolean(values.period)),
      dates("extraction", "Date ou version d’extraction", "single"),
      area("followupPeriods", "Calendrier de recrutement, d’exposition, de suivi et de recueil")],
    population: [
      area("plannedPopulation", "Population prévue"), area("eligibility", "Critères de sélection"),
      ...unitFields,
      area("analysedPopulation", "Population analysée")
    ],
    variables: [area("outcomes", "Définition des critères de jugement"),
      area("exposures", "Expositions ou prédicteurs"),
      area("confounders", "Facteurs de confusion et modificateurs d’effet"),
      area("diagnosticCriteria", "Critères diagnostiques ou définition des cas")],
    mesures: [area("plannedDataSource", "Sources de données prévues"), area("dataSource", "Sources utilisées"),
      area("measurement", "Mesure des variables"), area("comparability", "Comparabilité des mesures entre groupes")],
    biais: [area("bias", "Sources possibles de biais"), area("biasMitigation", "Mesures prises pour limiter les biais")],
    tailleEtude: [{...area("sizeRationale", "Comment la taille d’étude a-t-elle été déterminée ?"),
      placeholder:"Précisez le calcul prévu ou le choix d’inclure tous les sujets éligibles, selon le cas."}],
    variablesQuantitatives: [area("quantitativeHandling", "Traitement des variables quantitatives"),
      area("cutoffs", "Seuils, catégories et justification")],
    methodes: [
      area("plannedMethod", "Méthode prévue"),
      select("plannedAdjustment", "Ajustement prévu", yesNo, compared),
      area("plannedCovariates", "Variables d’ajustement prévues", values => compared(values) && values.plannedAdjustment === "yes"),
      area("plannedMissing", "Gestion prévue des données manquantes"),
      area("appliedMethod", "Description générale de la méthode appliquée"),
      area("appliedMissing", "Traitement appliqué aux données manquantes"),
      area("subgroupsInteractions", "Sous-groupes et interactions"),
      area("designSpecificAnalysis", "Prise en compte du suivi, de l’appariement ou du sondage"),
      area("sensitivityAnalyses", "Analyses de sensibilité")
    ],
    resultats: [
      area("expectedOutputs", "Résultats attendus"), area("finding", "Résultats observés")
    ],
    annexes: [...sections.annexes, {...area("code", "Code ou script de l’analyse"), rows:6, code:true}]
  };

  function designFields(values) {
    const type = values.analysisType;
    const criteria = [];
    if (feasibility(values) || values.feasibilityCriterion) {
      criteria.push(area("feasibilityCriterion", type === "preparation" ? "Contrôles à réaliser" : "Condition de faisabilité"));
    }
    if (!feasibility(values) || values.criterion || values.timepoint) {
      const label = type === "descriptive" ? "Variables ou indicateurs à décrire" :
        type === "model" ? "Variable à expliquer ou à prédire" : "Critère étudié";
      criteria.push({...area("criterion", label), rows:2}, {...area("timepoint", "Moment ou période de mesure"), rows:2});
    }
    if (type === "comparative" || (type && type === values.legacyComparisonType) || values.group || values.comparator) {
      criteria.push(text("group", "Groupe étudié"), text("comparator", "Groupe de comparaison"));
    }
    if (type === "model" || values.model || values.referenceModel) criteria.push(text("model", "Modèle ou prédicteurs étudiés"), text("referenceModel", "Modèle de référence"));
    if (type === "sensitivity" || values.sensitivitySubject) criteria.push(area("sensitivitySubject", "Hypothèse ou variante à évaluer"));

    return [area("studyDesign", "Schéma et éléments clés de l’étude"),
      ...criteria.map(field => ({...field, group:"criterion"}))];
  }

  function populationFields() {
    const planned = [
      {...area("plannedPopulation", "Population prévue"), rows:4},
      ...unitFields,
    ];
    const excluded = is("hasExclusions", "yes");
    const observed = [
      area("analysedPopulation", "Population analysée"),
      number("initialCount", "Effectif initial"),
      number("analysedCount", "Effectif analysé"),
      {...select("hasExclusions", "Exclusions après sélection", yesNo), wide:true},
      number("excludedCount", "Effectif exclu", excluded),
      area("exclusionReasons", "Motifs d’exclusion", excluded),
    ];
    return [...planned.map(field => ({...field, group:"planned"})),
      {...area("eligibility", "Critères de sélection prévus"), rows:6, group:"eligibility"},
      {...area("selection", "Sélection, suivi ou appariement"), group:"eligibility"},
      ...observed.map(field => ({...field, group:"observed"}))];
  }

  const categoryLabels = {"Principale": "primary", "Secondaire": "secondary", "Descriptive": "descriptive",
    "Faisabilité": "feasibility", "Préparation": "preparation"};
  const referencesByKey = plan => Object.fromEntries((plan?.sections || []).flatMap(section => section.references || [])
    .map(({key, value}) => [key, String(value ?? "")]));
  function defaults(key, plan, options = {}) {
    const refs = referencesByKey(plan);
    const category = categoryLabels[options.category || refs.analysisCategory] || options.category || "";
    const tags = options.tags || refs.analysisTags || "";
    const type = options.type || (/(?:sensitivity|sensibilité)/i.test(tags) ? "sensitivity" :
      ["descriptive", "feasibility", "preparation"].includes(category) ? category : "");
    const prepared = {
      objectif: {question: refs.analysisObjective, protocolQuestion: refs.question || refs.mainObjective,
        criterion: category === "primary" ? refs.mainOutcome : "", timepoint: category === "primary" ? refs.mainTimepoint : ""},
      population: {plannedPopulation: refs.analysisPopulation || refs.population,
        unit: units.find(([, label]) => label === refs.unit)?.[0]},
      methodes: {plannedMethod: refs.analysisMethod || (category === "primary" ? refs.mainAnalysis : "")},
      annexes: {amendment: refs.analysisAmendmentReference}
    };
    const values = {analysisType: type, category, ...prepared[key]};
    return Object.fromEntries((sections[key] || []).map(field => {
      const value = values[field.key] || "";
      return [field.key, field.options && !field.options.some(([candidate]) => candidate === value) ? "" : value];
    }));
  }

  function visibleFields(descriptors, values) {
    return (descriptors || []).filter(field => !field.when || field.when(values)).map(({when, ...field}) =>
      field.options ? {...field, options: [["", "Choisir…"], ...field.options]} : field);
  }
  function fields(key, values = {}) {
    return visibleFields(sections[key], values);
  }

  function templateDefaults(key, plan) {
    const refs = referencesByKey(plan);
    const guided = defaults(key, plan);
    if (key === "contexte") return {contextLayout:"2", ...guided};
    if (key === "objectif") {
      return {question:(refs.analysisObjective || "").slice(0, 16000), analysisType:guided.analysisType};
    }
    const version = plan?.protocol?.version;
    const mismatched = version && refs.analysisProtocolVersion && version !== refs.analysisProtocolVersion;
    if (key === "design") return {studyDesign:(mismatched ? "" : refs.studyDesign || "").slice(0, 16000)};
    if (key === "population") {
      return {populationLayout:"2",
        plannedPopulation:mismatched ? "" : (refs.population || "").slice(0, 16000),
        eligibility:mismatched ? "" : (refs.eligibility || "").slice(0, 16000),
        unit:mismatched ? "" : guided.unit};
    }
    const fromProtocol = {
      cadre: {followupPeriods:mismatched ? "" : refs.plannedFollowup},
      mesures: {plannedDataSource:mismatched ? "" : refs.dataSources},
      methodes: {plannedMissing:refs.missingStrategy},
      resultats: {expectedOutputs:refs.analysisExpectedOutputs}
    };
    const prepared = {...guided, ...fromProtocol[key]};
    const values = Object.fromEntries((templateSections[key] || []).map(field =>
      [field.key, (prepared[field.key] || "").slice(0, 16000)]));
    if (key === "methodes") values.analysisType = guided.analysisType;
    return values;
  }

  function templateDescriptors(key, values) {
    if (key === "design") return designFields(values);
    if (key === "population" && values.populationLayout === "2") return populationFields();
    return templateSections[key];
  }
  function templateFields(key, values) {
    return visibleFields(templateDescriptors(key, values), values);
  }

  function templateText(key, values) {
    if (key === "contexte") {
      if (values.contextLayout === "2") return contextProse(values);
      return [["background", "Contexte scientifique"], ["rationale", "Justification de l’analyse"]]
        .filter(([name]) => clean(values[name])).map(([name, label]) => label + "\n" + clean(values[name])).join("\n\n");
    }
    return templateEntries(key, values).map(({label, text}) => label + "\n" + text).join("\n\n");
  }

  function templateEntries(key, values) {
    const entries = (templateDescriptors(key, values) || []).flatMap(field => {
      if (field.code || (field.when && !field.when(values))) return [];
      if (key === "design") {
        const {scheme, scales} = window.analysisMethodDesign.composition;
        if (field.key === "timepoint" && values.designHiddenTiming === "1") return [];
        if (field.key === "studyDesign") {
          const text = [scheme(values), clean(values.studyDesign)].filter(Boolean).join(" ");
          return text ? [{key:field.key, label:field.label, text}] : [];
        }
        if (field.key === "criterion" && clean(values.criterion)) {
          const scale = scales[values.designOutcomeScale];
          return [{key:field.key, label:field.label, text:clean(values.criterion)},
            ...(scale ? [{key:"designOutcomeScale", label:"Type de mesure", text:scale}] : [])];
        }
      }
      if (key === "cadre" && ["plannedPhase", "observedPhase"].includes(field.key)) return [];
      const selected = clean(values[field.key]);
      const value = field.options ? optionLabel(field.options, selected) :
        window.analysisMethodDesign.presetText(field.key, values[field.key + "Choice"], selected);
      const phaseKey = field.key === "plannedPeriod" ? "plannedPhase" : field.key === "observedPeriod" ? "observedPhase" : "";
      const phase = key === "cadre" && phaseKey ? window.analysisMethodDesign.calendarPhaseLabel(values[phaseKey]) : "";
      const label = [field.reportLabel || field.label, phase].filter(Boolean).join(" · ");
      return value ? [{key:field.key, label, text:value}] : [];
    });
    if (key === "variablesQuantitatives") {
      const {methodRows, methodRowFields, quantitativeModes, groupingFields} = window.analysisMethodDesign;
      const treatments = methodRows("quantitativeUse", field => values[field]).flatMap(([name, data]) => {
        const subject = clean(data.subject);
        const mode = optionLabel(quantitativeModes, data.mode);
        if (!subject || !mode) return [];
        const details = methodRowFields.quantitativeUse.slice(1).flatMap(([part, label]) => {
          if (groupingFields.has(part) && data.mode !== "grouped") return [];
          const text = part === "mode" ? mode : clean(data[part]);
          const renderedLabel = part === "analysis" ? "Analyse concernée" : part === "reference" ? "Catégorie de référence" : label;
          return text ? [renderedLabel + " : " + text] : [];
        });
        const inlineLabel = [subject, clean(data.analysis)].filter(Boolean).join(" · ");
        const inlineDetail = clean(data.mode === "grouped" ? data.bounds : data.method);
        return [{key:name, label:subject, text:details.join("\n"), inlineLabel,
          inlineText:inlineDetail ? mode + ". " + inlineDetail : mode}];
      });
      return [...treatments, ...entries];
    }
    if (key === "methodes") {
      const {methodRows, statisticalFields, statisticalTechnique} = window.analysisMethodDesign;
      const plans = window.analysisPlanning?.read(values) ?? [];
      const applied = methodRows("statisticalUse", field => values[field]).flatMap(([name, data]) => {
        const technique = statisticalTechnique(data);
        if (!technique) return [];
        const family = statisticalFields(data);
        const plan = plans.find(item => item.id === data.plannedUseId);
        const parts = [
          ["Analyse prévue liée", plan?.question],
          ["Méthode appliquée", technique],
          [family.inputs, data.inputs],
          [family.estimate ?? "Estimation et incertitude", data.estimate],
          ["Ajustements et références", family.adjustment && data.adjustment],
          ["Diagnostics réalisés", family.diagnostics && data.diagnostics],
          ["Repère de la sortie ou du script", data.source]
        ];
        if (data.decision === "changed") {
          parts.push(["Prévu pour cet écart", clean(data.planned) || plan?.method], ["Motif de l’écart", data.reason]);
          if (!clean(data.reason)) parts.push(["Comparaison au prévu", "Écart au plan signalé."]);
        } else if (data.decision === "same") {
          parts.push(["Comparaison au prévu", "Suivi comme prévu."]);
        } else if (data.decision === "unknown") {
          parts.push(["Comparaison au prévu", "Plan non documenté."]);
        }
        return [{key:name, label:clean(data.subject) || technique, inlineText:clean(data.subject) ? technique : undefined,
          text:parts.filter(([, text]) => text && clean(text)).map(([label, text]) => label + " : " + clean(text)).join("\n")}];
      });
      return [...(window.analysisPlanning?.entries(values) ?? []), ...entries.filter(entry => entry.key.startsWith("planned")), ...applied,
        ...entries.filter(entry => !entry.key.startsWith("planned"))];
    }
    const listKey = key === "mesures" ? "measurementLink" : key === "biais" ? "biasLink" : "";
    if (!listKey) return entries;
    const {methodRows, methodRowFields, biasKinds} = window.analysisMethodDesign;
    for (const [name, data] of methodRows(listKey, field => values[field])) {
      const subject = clean(data.subject);
      const details = methodRowFields[listKey].slice(1).flatMap(([part, label]) => {
        const value = part === "kind" ? (subject && data.kind !== "other" && optionLabel(biasKinds, data.kind)) : clean(data[part]);
        return value ? [label + " : " + value] : [];
      });
      const label = key === "mesures" ? "Modalités de mesure" : "Biais identifié";
      if (subject || details.length) entries.push({key:name, label:subject && details.length ? subject : label,
        text:details.join("\n") || subject});
    }
    return entries;
  }

  const clean = value => String(value ?? "").trim();
  const sentence = value => /[.!?…]$/.test(value) || !value ? value : value + ".";
  const detail = (label, value) => value ? label + "\n" + sentence(value) : "";
  const optionLabel = (options, value) => options.find(([key]) => key === value)?.[1] || "";
  const effectif = (count, label) => count ? label + "\u00a0(n = " + count + ")." : "";

  function contextProse(values) {
    const scientific = scientificContextQuestions.map(({key}) => sentence(clean(values[key]))).filter(Boolean).join(" ");
    return [scientific, clean(values.background), sentence(clean(values.rationale))].filter(Boolean).join("\n\n");
  }

  function compose(key, values = {}) {
    // Une valeur déjà saisie dans une branche masquée reste dans le formulaire.
    // Le texte ne reprend que les champs visibles dans la branche actuelle.
    const v = Object.fromEntries(fields(key, values).map(field => [field.key, clean(values[field.key])]));
    const write = {
      contexte: () => [contextProse(values)],
      objectif: () => [
        sentence(v.question), v.protocolQuestion !== v.question && detail("Question du protocole", v.protocolQuestion),
        detail("Place dans le plan d’analyse", optionLabel(categories, v.category)),
        detail("Critère évalué", v.criterion), detail("Échéance de mesure", v.timepoint),
        detail("Condition de faisabilité étudiée", v.feasibilityCriterion),
        v.group && v.comparator ? "Le groupe « " + v.group + " » est comparé au groupe « " + v.comparator + " »." :
          [detail("Groupe étudié", v.group), detail("Groupe de comparaison", v.comparator)]
      ],
      population: () => [
        detail("Population prévue", v.plannedPopulation), sentence(v.analysedPopulation),
        detail("Source des données", v.dataSource), detail("Période observée", v.period),
        detail("Unité d’analyse", v.unit === "other" ? v.otherUnit : optionLabel(units, v.unit)),
        effectif(v.included, "Effectif retenu"), v.hasExclusions === "no" && "La sélection initiale n’a été suivie d’aucune exclusion.",
        effectif(v.excluded, "Exclusions après sélection initiale"), detail("Motifs d’exclusion", v.exclusionReasons)
      ],
      methodes: () => [
        detail("Méthode prévue", v.plannedMethod), sentence(v.summaryMethod), sentence(v.feasibilityMethod),
        detail("Méthode appliquée", v.method === "other" ? v.otherMethod : optionLabel(methods, v.method)),
        v.adjustment === "no" && "L’analyse n’a pas été ajustée.", detail("Variables d’ajustement", v.covariates),
        v.missingData === "absent" ? "Aucune donnée manquante n’a été relevée." :
          detail("Traitement des données manquantes", v.missingData === "other" ? v.missingDetail :
            [optionLabel(missingMethods, v.missingData), v.missingDetail].filter(Boolean).join(". ")),
        v.deviation === "no" && "L’analyse a suivi le plan prévu.", detail("Écart au plan d’analyse", v.deviationDetail)
      ],
      resultats: () => {
        if (v.resultState === "unavailable") return ["L’analyse n’a pas pu être réalisée.", detail("Motif", v.unavailableReason)];
        const measure = v.measure === "other" ? v.otherMeasure : optionLabel(measures, v.measure);
        const bounds = v.lower && v.upper ? " [" + v.lower + " à " + v.upper + "]" : "";
        const confidence = v.confidence ? " à " + v.confidence + " %" : "";
        const uncertainty = bounds ? "Intervalle de confiance" + confidence + bounds + "." : "";
        return [effectif(v.sampleSize, "Effectif analysé"), sentence(v.finding),
          detail(measure || "Estimation", v.estimate), uncertainty,
          v.interval === "no" && "L’intervalle de confiance est indisponible."];
      },
      comparaisons: () => [
        detail("Population de comparaison", v.populationChange), detail("Critère ou échéance", v.criterionChange),
        detail("Méthode", v.modelChange), detail("Groupes comparés", v.groupChange), sentence(v.otherChange),
        effectif(v.comparisonCount, "Effectif comparé"), sentence(v.comparisonFinding)
      ],
      resume: () => [sentence(v.question), sentence(v.finding), sentence(v.scope)],
      discussion: () => [sentence(v.limitation), sentence(v.impact)],
      conclusion: () => [sentence(v.answer), sentence(v.uncertainty)],
      annexeResultats: () => [sentence(v.detailedResults), detail("Sorties détaillées", v.references)],
      annexes: () => [sentence(v.technicalDetails), detail("Logiciels et versions", v.software),
        detail("Amendement", v.amendment), detail("Références", v.references)]
    };
    return (write[key]?.() || []).flat().filter(Boolean).join("\n\n");
  }

  function sectionForRole(role, appendixGroup) {
    const roles = {context: "contexte", question: "objectif", population: "population", description: "methodes",
      results: "resultats", sensitivity: "comparaisons", limits: "discussion", clinical_summary: "resume",
      clinical: "discussion", appendix: appendixGroup === "results" ? "annexeResultats" : "annexes"};
    return roles[role] || null;
  }

  window.writingGuide = {defaults, fields, compose, sectionForRole, templateDefaults, templateFields, templateText, templateEntries, referencesByKey};
})();

(() => {
  "use strict";

  const rationaleTitle = "Rationnel scientifique";
  const methodPages = [["design", "Design"], ["cadre", "Cadre et calendrier"], ["population", "Participants"],
    ["variables", "Variables"], ["mesures", "Sources et mesures"], ["biais", "Biais"],
    ["tailleEtude", "Taille de l’étude"], ["variablesQuantitatives", "Variables quantitatives"], ["methodes", "Méthodes statistiques"]];
  const formerFieldLocations = {
    design: ["objectif", ["criterion", "timepoint", "feasibilityCriterion", "group", "comparator", "model", "referenceModel", "sensitivitySubject", "legacyComparisonType"]],
    cadre: ["population", ["periodAnchor", "plannedPeriod", "observedPeriod", "extraction", "period"]],
    mesures: ["population", ["plannedDataSource", "dataSource"]]
  };
  const chapterFieldTabs = {
    population: {kinds:[["content", "Population et critères"], ["observed", "Sélection réalisée"]],
      tabFor:field => field.group === "observed" ? "observed" : "content"},
    methodes: {kinds:[["content", "Méthode prévue"], ["applied", "Méthode appliquée"]],
      tabFor:field => field.key.startsWith("planned") ? "content" : "applied"},
    annexes: {kinds:[["content", "Méthodologie"], ["sources", "Sources et code"]],
      tabFor:field => field.key === "technicalDetails" ? "content" : "sources"}
  };
  const chapterContentLabels = {title:"Informations", common:"Références", resultats:"Blocs de résultats",
    contexte:"Contexte scientifique", objectif:"Objectif", design:"Schéma et critères", cadre:"Calendrier et lieux",
    variables:"Rôles et dictionnaire",
    mesures:"Provenance et mesure",
    biais:"Risques et mesures",
    tailleEtude:"Justification et effectifs",
    variablesQuantitatives:"Traitements",
    resume:"Synthèse", discussion:"Limites", conclusion:"Conclusion", annexeResultats:"Sorties et renvois"};
  const objectiveTypeWriting = {
    descriptive:{symbol:"≡", label:"Décrire", example:"Décrire les caractéristiques des patients communs aux quatre modèles, dans l’ensemble et selon le statut CAP."},
    comparative:{symbol:"↔", label:"Comparer", example:"Comparer la fréquence des réadmissions à 30 jours entre les patients des deux groupes."},
    model:{symbol:"ƒ", label:"Modéliser", example:"Modéliser le risque de réadmission à 30 jours chez les patients sortis d’hospitalisation."},
    sensitivity:{symbol:"±", label:"Évaluer la robustesse", example:"Évaluer la robustesse des conclusions de l’analyse principale en limitant l’analyse aux dossiers complets."},
    feasibility:{symbol:"✓", label:"Évaluer la faisabilité", example:"Évaluer la proportion de dossiers comportant les variables nécessaires à l’analyse prévue."},
    preparation:{symbol:"▦", label:"Préparer les données", example:"Constituer la population d’analyse à partir des séjours éligibles et identifier les données à vérifier."}
  };
  const objectiveExample = type => "Ex. " + (objectiveTypeWriting[type]?.example ??
    "Décrire la fréquence d’un événement chez les patients inclus.");
  const commentBlockKey = /^commentBlock[1-9][0-9]*$/;
  const commentStatuses = new Map([["open", "À traiter"], ["inProgress", "En cours"], ["resolved", "Résolu"]]);
  const commentStatusIcons = {open:"○", inProgress:"◐", resolved:"✓"};
  const maxComments = 32;
  const maxCommentPreview = 140;
  const maxCommentText = 3600;
  const legacySections = [
    ["resume", "Résumé", "Résumez la question, la population analysée, le résultat principal et sa portée."],
    ["contexte", rationaleTitle, "Situez la question dans son contexte et expliquez pourquoi cette analyse est nécessaire."],
    ["objectif", "Objectif et critère", "Précisez l’objectif de l’analyse, le critère évalué et l’échéance de mesure."],
    ["population", "Population et sélection", "Indiquez l’effectif analysé, les exclusions et le dénominateur de chaque comparaison."],
    ["methodes", "Groupes et méthodes", "Décrivez les méthodes appliquées, le traitement des données manquantes et les écarts au plan d’analyse."],
    ["resultats", "Résultats", "Présentez les effectifs, les estimations et leur incertitude. Pour chaque tableau ou figure, précisez en une phrase le résultat à retenir."],
    ["discussion", "Limites de l’analyse", "Décrivez les limites qui conditionnent la lecture des résultats."],
    ["conclusion", "Conclusion", "Formulez la réponse à la question d’analyse et ses implications."],
    ["annexes", "Annexes", "Ajoutez les résultats détaillés, les méthodes complémentaires et les références utiles."]
  ].map(([key, label, hint]) => ({key, label, hint, references: []}));
  const contextGroups = [["protocol", "Rubriques du protocole"], ["project", "Rubriques du projet"]];
  const optionalReportSections = new Map([
    ["resume", "Résumé de l’analyse"],
    ["discussion", "Limites de l’analyse"]
  ]);
  const workshopPlan = [
    ["Introduction", [["contexte",rationaleTitle], ["objectif","Objectif"]]],
    ["Méthode", methodPages],
    ["Restitution", [["resultats","Résultats"], ...optionalReportSections, ["conclusion","Conclusion"]]],
    ["Annexes", [["annexeResultats","Résultats détaillés"], ["annexes","Méthodologie et sources"]]],
  ];
  const savedDateFormat = new Intl.DateTimeFormat("fr-FR", {dateStyle:"long", timeStyle:"short"});
  const importDateFormat = new Intl.DateTimeFormat("fr-FR", {dateStyle:"medium", timeStyle:"medium"});
  const maxImageBytes = 4 * 1024 * 1024;
  const maxDocumentBytes = 16 * 1024 * 1024;
  const maxResultBlocks = 24;
  const maxResultTitle = 240;
  const maxResultText = 16000 - maxResultTitle - 1;
  const maxTableCitations = 100;
  const legacyResultContextFields = [
    ["question", "Question propre au résultat", 360, "objectif", ["question"]],
    ["outcome", "Critère propre au résultat", 320, "design", ["criterion", "feasibilityCriterion"]],
    ["timepoint", "Période propre au résultat", 180, "design", ["timepoint"]],
    ["method", "Méthode propre au résultat", 320, "methodes", ["appliedMethod", "method", "otherMethod", "summaryMethod", "feasibilityMethod"]],
    ["population", "Population propre au résultat", 180, "population", ["analysedPopulation"]]
  ];
  const resultRepereFields = [
    ["denominators", "Effectifs et dénominateurs", 180],
    ["missing", "Données manquantes", 180],
    ["estimate", "Estimation et intervalle de confiance", 240],
    ["source", "Source du résultat", 512],
    ["sourceLocator", "Repère dans la source", 512]
  ];
  const resultCoverageLabels = new Map([
    ["present", "Présent"], ["missing", "Manquant"], ["notApplicable", "Non applicable"]
  ]);
  const resultMetadataFields = [
    ...legacyResultContextFields, ...resultRepereFields, ["objectiveRef", "", 9], ["coverage", "", 13],
    ["coverageReason", "", 320], ["reportedCount", "", 16], ["referenceCount", "", 16], ["studyOutputId", "", 72]
  ];
  const resultGroups = new Map([
    ["primary", "Résultats principaux"],
    ["secondary", "Analyses secondaires"],
    ["sensitivity", "Analyses de sensibilité"]
  ]);
  const resultGroupOrder = [...resultGroups.keys()];
  const workspace = () => document.getElementById("workspace");
  let active = null;

  function element(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === "class") node.className = value;
      else if (name === "text") node.textContent = value;
      else node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  }
  function button(label, action, css = "") {
    const control = element("button", {type: "button", class: "ed-button " + css, text: label});
    control.addEventListener("click", action);
    return control;
  }
  function revisionLabel(revision) {
    const minor = revision - 1;
    return revision ? (1 + Math.floor(minor / 10)) + "." + (minor % 10) : "Brouillon";
  }
  window.analysisRevisionLabel = revisionLabel;
  function planSections(report) {
    const sections = new Map((report.reportPlan?.sections ?? legacySections).map(section => [section.key, section]));
    const introductionAndMethods = [["contexte", rationaleTitle], ["objectif", "Objectif"], ...methodPages].map(([key, label]) => {
      const section = sections.get(key);
      sections.delete(key);
      return {references:[], ...section, key, label};
    });
    return [...introductionAndMethods, ...sections.values()];
  }
  function chapterFields(report, key) {
    const fields = report.writingFields?.[key] ?? {};
    const former = formerFieldLocations[key];
    if (!former) return fields;
    // A server launched before this update, or a version in the archive, can still expose the former locations.
    const [from, names] = former;
    const source = report.writingFields?.[from] ?? {};
    const earlier = Object.fromEntries(names.filter(name => Object.hasOwn(source, name)).map(name => [name, source[name]]));
    const reused = Object.keys(earlier).length ? {template:"1", ...earlier, ...fields} : fields;
    return key === "design" ? {...reused, analysisType:source.analysisType ?? ""} : reused;
  }
  const hasStructuredChapter = (report, key) => Boolean(report.studyStructure && window.studyEditor?.hasPage(key));
  function hasEarlierWriting(report, key) {
    return Object.entries(chapterFields(report, key)).some(([name, value]) =>
      !["template", "packId", "populationLayout", "contextLayout"].includes(name) && !name.startsWith("designHidden") && value?.trim()) ||
      Object.keys(report.variableReferences ?? {}).some(target => target.startsWith(key + "."));
  }
  function variableTextEntries(report, key, fields) {
    const guide = window.writingGuide;
    const references = report.variableReferences ?? {};
    if (!Object.keys(references).some(target => target.startsWith(key + "."))) return guide.templateEntries(key, fields);
    const dictionary = window.analysisMethodDesign.dictionary;
    if (key === "mesures" || key === "variablesQuantitatives") {
      fields = {...fields};
      const rowKind = key === "mesures" ? "measurementLink" : "quantitativeUse";
      for (const [name, data] of window.analysisMethodDesign.methodRows(rowKind, field => fields[field])) {
        const items = references[key + "." + name];
        if (items?.length && !data.subject?.trim()) fields[name] = JSON.stringify({...data, subject:items.map(dictionary.label).join(", ")});
      }
    }
    const entries = guide.templateEntries(key, fields);
    const line = (name, label = "Variables référencées") => {
      const items = references[key + "." + name] ?? [];
      if (!items.length) return "";
      return label + " : " + items.map(item => {
        const source = dictionary.packLabel(item);
        return dictionary.label(item) + " [" + dictionary.address(item) + (source ? " · " + source : "") + "]";
      }).join(", ");
    };
    const isDirect = key === "variables" || key === "design" || key === "methodes";
    if (isDirect) {
      for (const field of guide.templateFields(key, fields)) {
        if (!line(field.key) || entries.some(entry => entry.key === field.key)) continue;
        entries.push({key:field.key, label:field.label, text:""});
      }
    }
    for (const entry of entries) {
      let details = [line(entry.key)];
      if (key === "methodes" && entry.key.startsWith("plannedUse")) details = [line(entry.key + ".criterion", "Critère référencé")];
      if (key === "methodes" && entry.key.startsWith("statisticalUse")) {
        const {methodRows, statisticalFields} = window.analysisMethodDesign;
        const data = methodRows("statisticalUse", name => fields[name]).find(([name]) => name === entry.key)?.[1];
        details = [line(entry.key + ".inputs"), statisticalFields(data ?? {})?.adjustment ?
          line(entry.key + ".adjustment", "Variables d’ajustement référencées") : ""];
      }
      entry.text = [entry.text, ...details].filter(Boolean).join("\n");
    }
    return entries;
  }

  function sectionText(report, key) {
    const fields = chapterFields(report, key);
    const usesReferences = Object.keys(report.variableReferences ?? {}).some(target => target.startsWith(key + "."));
    const fromTemplate = fields?.template !== "1" ? "" : usesReferences ?
      variableTextEntries(report, key, fields).map(({label, text}) => label + "\n" + text).join("\n\n") : window.writingGuide.templateText(key, fields);
    const structured = key === "resultats" ? [] : (window.studyEditor?.entries(report, key) ?? [])
      .map(({label, text}) => [label, text].filter(Boolean).join("\n"));
    return [...structured, fromTemplate, report.sections[key]?.trim()].filter(Boolean).join("\n\n");
  }

  function reportSectionEntries(report, key) {
    const fields = chapterFields(report, key);
    const entries = fields.template === "1" ? variableTextEntries(report, key, fields) : [];
    const text = report.sections[key]?.trim();
    if (text) entries.push({key:"freeText", label:key === "design" ? "Texte historique" : "Texte complémentaire du rapport", text});
    return entries;
  }

  function sectionCode(report, key) {
    const fields = report.writingFields?.[key];
    return key === "annexes" && fields?.template === "1" ? fields.code?.trim() || "" : "";
  }
  function hasSectionDraft(report, key) {
    return Boolean(report.sections[key]?.trim() || Object.keys(report.chapterComments?.[key] ?? {}).length ||
      window.studyEditor?.entries(report, key).length ||
      Object.entries(report.writingFields?.[key] ?? {}).some(([field, value]) => field !== "template" && value.trim()));
  }
  function samePieces(left, right) {
    return left.length === right.length && left.every((item, index) => {
      const other = right[index];
      if (item.title !== other.title) return false;
      if (item.source !== other.source || item.sourceLocator !== other.sourceLocator) return false;
      if (JSON.stringify(item.analysisOutput) !== JSON.stringify(other.analysisOutput)) return false;
      if ("data" in item) return item.data === other.data;
      return item.headers === other.headers && item.rows === other.rows &&
        item.importedFrom?.name === other.importedFrom?.name && item.importedFrom?.importedAt === other.importedFrom?.importedAt &&
        JSON.stringify(item.citations ?? []) === JSON.stringify(other.citations ?? []);
    });
  }
  function emptyResult(group = "primary") {
    return {group, title:"", text:"", reperes:{}, tables:[], figures:[]};
  }
  function orderResultBlocks(blocks) {
    return blocks.sort((left, right) => resultGroupOrder.indexOf(left.group) - resultGroupOrder.indexOf(right.group));
  }
  function hasResultReperes(block) {
    return resultMetadataFields.some(([key]) => Boolean(block.reperes[key]));
  }
  function hasResult(block) {
    return Boolean(block.title.trim() || block.text.trim() || hasResultReperes(block) || block.tables.length || block.figures.length);
  }
  function cleanResultReperes(values) {
    const result = {};
    for (const [key, , max] of resultMetadataFields) {
      const value = values?.[key];
      if (typeof value !== "string") continue;
      const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
      if (cleaned) result[key] = cleaned;
    }
    if (!resultCoverageLabels.has(result.coverage)) delete result.coverage;
    if (result.objectiveRef !== "objective") delete result.objectiveRef;
    return result;
  }
  function storedResultReperes(fields, index) {
    try {
      const pair = JSON.parse(fields["blockReperes" + (Math.floor(index / 2) + 1)] || "[]");
      if (Array.isArray(pair)) return cleanResultReperes(pair[index % 2]);
    } catch {}
    return {};
  }
  function resultRecord(value) {
    const separator = value.indexOf("\n");
    return separator === -1 ? {...emptyResult(), text:value} :
      {...emptyResult(), title:value.slice(0, separator), text:value.slice(separator + 1)};
  }
  function storedResults(report) {
    const fields = report.writingFields?.resultats;
    if (!fields?.blockPlan || sectionText(report, "resultats")) return null;
    let plan;
    try { plan = JSON.parse(fields.blockPlan); }
    catch { return null; }
    if (!Array.isArray(plan) || plan.length > maxResultBlocks ||
        !plan.every((counts, i) => Array.isArray(counts) && counts.length === 2 &&
          counts.every(count => Number.isInteger(count) && count >= 0 && count <= 24) &&
          typeof fields["blockText" + (i + 1)] === "string")) return null;
    let groups;
    try { groups = JSON.parse(fields.blockGroups || "[]"); }
    catch { groups = []; }
    if (!Array.isArray(groups)) groups = [];
    let tableStart = 0, figureStart = 0;
    const blocks = plan.map(([tables, figures], i) => {
      const block = {...resultRecord(fields["blockText" + (i + 1)]),
        group:resultGroups.has(groups[i]) ? groups[i] : "primary",
        reperes:storedResultReperes(fields, i),
        tables:report.tables.slice(tableStart, tableStart + tables),
        figures:report.figures.slice(figureStart, figureStart + figures)};
      tableStart += tables;
      figureStart += figures;
      return block;
    });
    return tableStart === report.tables.length && figureStart === report.figures.length ? orderResultBlocks(blocks) : null;
  }
  function legacyResults(report) {
    const fields = report.writingFields?.resultats || {};
    const recovered = Array.from({length:maxResultBlocks}, (_, i) => fields["blockText" + (i + 1)])
      .filter(value => typeof value === "string").map(resultRecord);
    const text = [sectionText(report, "resultats"), ...recovered.map(block => [block.title, block.text].filter(Boolean).join("\n"))]
      .filter(Boolean).join("\n\n");
    if (!text && !report.tables.length && !report.figures.length) return [];
    // The previous editor allowed a long free-text section. Keep all of it.
    const parts = [];
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + maxResultText, text.length);
      if (end < text.length) {
        const paragraph = text.lastIndexOf("\n\n", end - 2);
        if (paragraph > start) end = paragraph + 2;
        else if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      }
      parts.push({...emptyResult(), text:text.slice(start, end)});
      start = end;
    }
    if (!parts.length) parts.push(emptyResult());
    Object.assign(parts[0], {tables:report.tables, figures:report.figures});
    return parts;
  }
  function sameResults(left, right) {
    return left.length === right.length && left.every((block, i) => {
      const previous = right[i];
      return block.group === previous.group && block.title === previous.title && block.text === previous.text &&
        resultMetadataFields.every(([key]) => block.reperes[key] === previous.reperes[key]) &&
        samePieces(block.tables, previous.tables) && samePieces(block.figures, previous.figures);
    });
  }
  function reportPayload(session, draft = session.draft) {
    const {resultBlocks, ...report} = draft;
    if (!Object.hasOwn(session.original, "chapterComments")) delete report.chapterComments;
    if (sameResults(resultBlocks, session.initialResultBlocks)) {
      return {...report, tables:session.original.tables, figures:session.original.figures};
    }
    // Store block order with writing fields, and keep tables and images in their native collections.
    const fields = {blockPlan:JSON.stringify(resultBlocks.map(block => [block.tables.length, block.figures.length]))};
    if (resultBlocks.some(block => block.group !== "primary")) {
      fields.blockGroups = JSON.stringify(resultBlocks.map(block => block.group));
    }
    resultBlocks.forEach((block, i) => { fields["blockText" + (i + 1)] = block.title + "\n" + block.text; });
    // Pairs keep 24 blocks within the existing limits of 40 fields and 16,000 characters per value.
    for (let i = 0; i < resultBlocks.length; i += 2) {
      const pair = resultBlocks.slice(i, i + 2);
      if (pair.some(hasResultReperes)) fields["blockReperes" + (i / 2 + 1)] = JSON.stringify(pair.map(block => block.reperes));
    }
    return {...report, sections:{...report.sections, resultats:""},
      writingFields:{...report.writingFields, resultats:fields},
      tables:resultBlocks.flatMap(block => block.tables), figures:resultBlocks.flatMap(block => block.figures)};
  }
  function hasChanges(session) {
    if (!session?.draft) return false;
    const left = session.draft;
    const right = session.original;
    return left.applyReferencePlan === true || left.title !== right.title || Object.keys(left.sections).some(id => left.sections[id] !== right.sections[id]) ||
      JSON.stringify(left.writingFields) !== JSON.stringify(session.initialWritingFields) ||
      JSON.stringify(left.variableReferences) !== JSON.stringify(right.variableReferences) ||
      JSON.stringify(left.studyStructure) !== JSON.stringify(right.studyStructure) ||
      JSON.stringify(left.chapterComments) !== JSON.stringify(session.initialChapterComments) ||
      !sameResults(left.resultBlocks, session.initialResultBlocks);
  }
  function needsVersion(session) {
    return hasChanges(session) || session.original.contextChanged === true || session.original.planChanged === true ||
      (session.draft.revision === 0 && (
        planSections(session.original).some(({key}) => sectionText(session.draft, key)) ||
        contextGroups.some(([group]) => session.original.reportContext?.[group]?.length)));
  }
  function startDraft(session, report, keepResultView = false) {
    const previousBlocks = keepResultView ? session.draft.resultBlocks : [];
    if (!keepResultView) session.resultView = {states:new WeakMap(), current:null};
    const writingFields = structuredClone(report.writingFields ?? {});
    if (report.revision === 0) {
      for (const {key} of planSections(report)) {
        if (!hasStructuredChapter(report, key) && Object.hasOwn(report.sections, key) && key !== "resultats" && key !== "comparaisons" && key !== "conclusion" &&
            !optionalReportSections.has(key) && !report.sections[key]?.trim()) {
          writingFields[key] = {
            ...window.writingGuide.templateDefaults(key,
              key === "methodes" && Object.hasOwn(report, "appliedReportPlan") ? report.appliedReportPlan : report.reportPlan),
            ...writingFields[key], template:"1"
          };
        }
      }
    }
    session.original = report;
    session.initialWritingFields = structuredClone(writingFields);
    session.initialChapterComments = structuredClone(report.chapterComments ?? {});
    session.initialResultBlocks = storedResults(report) ?? legacyResults(report);
    session.history = null;
    session.draft = {
      title: report.title, revision: report.revision, sections: {...report.sections},
      writingFields, chapterComments:structuredClone(session.initialChapterComments),
      resultBlocks:session.initialResultBlocks.map(block => ({...block,
        tables:block.tables.map(piece => ({...piece})), figures:block.figures.map(piece => ({...piece}))}))
    };
    if (Object.hasOwn(report, "variableReferences")) session.draft.variableReferences = structuredClone(report.variableReferences);
    if (Object.hasOwn(report, "studyStructure")) session.draft.studyStructure = structuredClone(report.studyStructure);
    const view = session.resultView;
    const carryView = (before, after) => {
      if (!before || !after) return;
      const state = view.states.get(before);
      if (state) view.states.set(after, state);
      if (view.current === before) view.current = after;
    };
    previousBlocks.forEach((block, index) => {
      const saved = session.draft.resultBlocks[index];
      if (!saved) return;
      carryView(block, saved);
      for (const kind of ["tables", "figures"]) {
        block[kind].forEach((piece, i) => carryView(piece, saved[kind][i]));
      }
    });
    if (report.contextToken != null) session.draft.contextToken = report.contextToken;
    if (report.planToken != null) session.draft.planToken = report.planToken;
    session.conflict = false;
    session.error = "";
  }
  function statusMessage(session, text, error = false) {
    session.error = error ? text : "";
    session.message = error ? "" : text;
    updateState(session);
  }
  function updateState(session) {
    if (active !== session || !session.refs) return;
    const {state, save, notice, reload, version} = session.refs;
    const dirty = hasChanges(session);
    const contextChanged = !session.history && session.original.contextChanged === true;
    const planChanged = !session.history && session.original.planChanged === true;
    const shownRevision = (session.history || session.draft).revision;
    version.textContent = shownRevision ? "Version " + revisionLabel(shownRevision) : "Brouillon";
    state.textContent = session.history ? "Lecture seule" : session.saving ? "Enregistrement…" : dirty ? "Modifications non enregistrées" : planChanged ? "Plan de référence actualisé" : contextChanged ? "Trame commune actualisée" :
      session.draft.revision ? "Enregistrée" : "";
    state.hidden = !state.textContent;
    save.disabled = session.saving || session.importing || session.busy || session.conflict ||
      Boolean(session.history) || !needsVersion(session) || !session.draft.title.trim();
    const contextNotice = !session.history && session.original.appliedPlanChanged ?
      "Le plan disponible a changé. Le rapport garde son protocole appliqué. Pour en changer, utilisez la page de garde." :
      planChanged ? "Le plan de référence a changé. Relisez les rubriques avant d’enregistrer la nouvelle version." :
      contextChanged ? "La trame commune a changé depuis la dernière version. Enregistrez pour intégrer les rubriques actualisées." : "";
    notice.textContent = session.error || session.message || contextNotice;
    notice.hidden = !notice.textContent;
    notice.classList.toggle("ed-error", Boolean(session.error));
    reload.hidden = !session.conflict;
    for (const control of session.refs.sheet.querySelectorAll("[data-workshop-navigation]")) {
      control.disabled = session.saving || session.importing || session.busy;
    }
  }
  function edit(session, mutation) {
    mutation();
    session.message = "";
    updateState(session);
    session.updateStrobeReview?.();
  }
  function field(label, value, onInput, {area = false, required = false, max = 500, rows = 11, placeholder = ""} = {}) {
    const control = element(area ? "textarea" : "input", {class: "ed-input", maxlength: max});
    if (area) control.rows = rows;
    else control.type = "text";
    control.value = value || "";
    control.required = required;
    if (placeholder) control.placeholder = placeholder;
    control.addEventListener("input", () => onInput(control.value));
    return element("label", {class: "ed-field"}, element("span", {text: label}), control);
  }

  const calendarMonths = new Intl.DateTimeFormat("fr-FR", {month:"long"});
  const calendarDays = new Intl.DateTimeFormat("fr-FR", {dateStyle:"full"});
  const datePattern = "(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4})";
  const singleDatePattern = new RegExp("^" + datePattern + "$");
  const dateRangePattern = new RegExp("^(?:du\\s+)?(" + datePattern + ")\\s*(?:au|à|[–—]|\\s-\\s)\\s*(" + datePattern + ")$", "i");
  let calendarFieldId = 0;

  function calendarDate(year, month, day) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setFullYear(year, month, day);
    return date;
  }
  function parseCalendarDate(value) {
    if (!singleDatePattern.test(value)) return null;
    const parts = value.split(/[-/]/).map(Number);
    const [year, month, day] = value.includes("/") ? parts.reverse() : parts;
    const date = calendarDate(year, month - 1, day);
    return year >= 1 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }
  function parseCalendarSelection(value, range) {
    const match = range && value.match(dateRangePattern);
    if (!match) return [parseCalendarDate(value), null];
    const [first, second] = match.slice(1).map(parseCalendarDate);
    if (!first || !second) return [null, null];
    return first <= second ? [first, second] : [second, first];
  }
  function formatCalendarDate(date) {
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = String(date.getFullYear()).padStart(4, "0");
    return [day, month, year].join("/");
  }
  function dateField(label, control, mode, ...notes) {
    const range = mode === "range";
    const id = "ed-date-" + ++calendarFieldId;
    const title = range ? "Choisir une période" : "Choisir une date";
    const dialog = element("dialog", {id:id + "-dialog", class:"ed-date-dialog", "aria-labelledby":id + "-title"});
    const trigger = button("", openCalendar, "ed-date-trigger");
    trigger.title = title;
    trigger.setAttribute("aria-label", title + " — " + label);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-controls", dialog.id);
    const svgNS = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(svgNS, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.7");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    const outline = document.createElementNS(svgNS, "path");
    outline.setAttribute("d", "M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z");
    icon.append(outline);
    trigger.append(icon);

    let today, monthStart, focused, start, end, savedStart, savedEnd;
    const previous = button("‹", () => moveMonth(-1));
    previous.setAttribute("aria-label", "Mois précédent");
    const next = button("›", () => moveMonth(1));
    next.setAttribute("aria-label", "Mois suivant");
    const month = element("select", {"aria-label":"Mois"});
    for (let index = 0; index < 12; index += 1) {
      month.append(element("option", {value:index, text:calendarMonths.format(calendarDate(2000, index, 1))}));
    }
    const year = element("input", {type:"number", min:1, max:9999, "aria-label":"Année"});
    const grid = element("div", {class:"ed-date-grid", role:"group", "aria-label":"Jours du mois"});
    const summary = element("p", {class:"ed-date-hint", role:"status"});
    const cancel = button("Annuler", () => dialog.close());
    const apply = button("Appliquer", () => {
      dialog.close();
      if (start.getTime() === savedStart?.getTime() && end?.getTime() === savedEnd?.getTime()) return;
      control.value = selectionText();
      control.dispatchEvent(new Event("input", {bubbles:true}));
    }, "ed-primary");
    dialog.append(
      element("h2", {id:id + "-title", text:title}),
      element("div", {class:"ed-date-nav"}, previous, month, year, next),
      grid, summary, element("div", {class:"ed-date-actions"}, cancel, apply)
    );

    function selectionText() {
      const first = formatCalendarDate(start);
      return range ? "du " + first + " au " + formatCalendarDate(end) : first;
    }
    function openCalendar() {
      const now = new Date();
      today = calendarDate(now.getFullYear(), now.getMonth(), now.getDate());
      [savedStart, savedEnd] = parseCalendarSelection(control.value.trim(), range);
      [start, end] = [savedStart, savedEnd];
      showDate(start || today);
      trigger.focus({preventScroll:true});
      dialog.showModal();
      focusDay();
    }
    function showDate(date) {
      if (date.getFullYear() < 1 || date.getFullYear() > 9999) return;
      monthStart = calendarDate(date.getFullYear(), date.getMonth(), 1);
      focused = date;
      renderCalendar();
    }
    function focusDay() {
      grid.querySelector("button[tabindex='0']").focus();
    }
    function moveMonth(offset, day = 1) {
      const target = calendarDate(monthStart.getFullYear(), monthStart.getMonth() + offset, 1);
      const last = calendarDate(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      target.setDate(Math.min(day, last));
      showDate(target);
    }
    function chooseDay(date) {
      if (!range || !start || end) {
        start = date;
        end = null;
      } else {
        [start, end] = date < start ? [date, start] : [start, date];
      }
      showDate(date);
      focusDay();
    }
    function renderCalendar() {
      const y = monthStart.getFullYear();
      const m = monthStart.getMonth();
      month.value = m;
      year.value = y;
      previous.disabled = y === 1 && m === 0;
      next.disabled = y === 9999 && m === 11;
      apply.disabled = !start || (range && !end);
      summary.textContent = !start ? (range ? "Choisissez la date de début." : "Choisissez un jour.") :
        apply.disabled ? "Du " + formatCalendarDate(start) + " · choisissez la date de fin." : selectionText();

      grid.replaceChildren(...["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map(text =>
        element("span", {class:"ed-date-weekday", "aria-hidden":"true", text})));
      const firstDay = 1 - ((monthStart.getDay() + 6) % 7);
      for (let offset = 0; offset < 42; offset += 1) {
        const date = calendarDate(y, m, firstDay + offset);
        const isStart = start?.getTime() === date.getTime();
        const isEnd = end?.getTime() === date.getTime();
        const inRange = Boolean(end && date >= start && date <= end);
        const isToday = today.getTime() === date.getTime();
        const cell = element("div", {class:"ed-date-day"});
        cell.classList.toggle("is-start", isStart);
        cell.classList.toggle("is-end", isEnd);
        cell.classList.toggle("is-range", inRange);
        cell.classList.toggle("is-today", isToday);
        cell.classList.toggle("is-outside", date.getMonth() !== m);
        const day = element("button", {type:"button", text:date.getDate(), "aria-label":calendarDays.format(date),
          "aria-pressed":String(isStart || isEnd || inRange), tabindex:focused.getTime() === date.getTime() ? 0 : -1});
        day.disabled = date.getFullYear() < 1 || date.getFullYear() > 9999;
        if (isToday) day.setAttribute("aria-current", "date");
        day.addEventListener("click", () => chooseDay(date));
        cell.append(day);
        grid.append(cell);
      }
    }

    grid.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const weekday = (focused.getDay() + 6) % 7;
      const offsets = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7, Home:-weekday, End:6 - weekday};
      if (Object.hasOwn(offsets, event.key)) {
        showDate(calendarDate(focused.getFullYear(), focused.getMonth(), focused.getDate() + offsets[event.key]));
      } else if (event.key === "PageUp" || event.key === "PageDown") {
        const direction = event.key === "PageUp" ? -1 : 1;
        moveMonth(direction * (event.shiftKey ? 12 : 1), focused.getDate());
      } else {
        return;
      }
      event.preventDefault();
      focusDay();
    });
    function jumpToMonth() {
      if (year.value && year.validity.valid) showDate(calendarDate(Number(year.value), Number(month.value), 1));
      else year.value = monthStart.getFullYear();
    }
    month.addEventListener("change", jumpToMonth);
    year.addEventListener("change", jumpToMonth);
    year.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      jumpToMonth();
    });
    control.id = id;
    return element("div", {class:"ed-field ed-date-field"},
      element("label", {class:"ed-date-field-caption", for:id, text:label}),
      element("div", {class:"ed-date-entry"}, control, trigger), ...notes, dialog);
  }

  const designedChapters = new Set(["contexte", "objectif", "design", "cadre", "population", "variables", "mesures", "biais", "tailleEtude",
    "variablesQuantitatives", "methodes"]);
  const methodRelations = {
    contexte:[["objectif", "Revoir l’objectif"]],
    design:[["objectif", "Revoir l’objectif"]],
    cadre:[["population", "Revoir les critères de sélection"]],
    population:[["cadre", "Revoir la période et les lieux"]],
    variables:[["mesures", "Documenter les sources et les mesures"], ["design", "Revoir le critère étudié"],
      ["variablesQuantitatives", "Documenter le traitement quantitatif"]],
    mesures:[["variables", "Revoir les définitions des variables"], ["cadre", "Revoir la période et l’extraction"]],
    biais:[["population", "Revoir la sélection réalisée", "observed"], ["mesures", "Revoir les modalités de mesure"]],
    variablesQuantitatives:[["variables", "Revoir les définitions des variables"]],
    methodes:[["variablesQuantitatives", "Revoir le traitement des variables"]]
  };

  const methodLeads = {
    design:"Configurer le schéma, le critère et la comparaison.",
    cadre:"Comparer le calendrier prévu avec celui des données analysées.",
    population:"Définir qui pouvait être inclus et retracer la sélection réalisée.",
    variables:"Définir les variables selon leur rôle dans l’analyse.",
    mesures:"Relier l’origine des données à la façon dont les variables ont été mesurées.",
    biais:"Rapprocher les biais plausibles et les mesures prises pour les limiter.",
    tailleEtude:"Expliquer comment l’effectif a été fixé pour cette analyse.",
    variablesQuantitatives:"Documenter comment chaque variable quantitative a été analysée.",
    methodes:"Préciser chaque analyse prévue, puis consigner la méthode réalisée et ses écarts."
  };

  function methodElement(tag, attributes = {}, ...children) {
    return element(tag, attributes, ...children.filter(child => child != null && child !== false));
  }

  function methodReviewPanel(session, key, tab = "content") {
    const list = element("ul", {class:"ed-method-decisions-list"});
    const node = element("section", {class:"ed-method-decisions", hidden:""}, element("h2", {text:"À préciser"}), list);
    let previous;
    const update = () => {
      const draft = session.draft;
      const chapters = Object.fromEntries([...designedChapters].map(name => [name, chapterFields(draft, name)]));
      const decisions = window.analysisMethodReview?.review(key, {chapters, tab, sections:draft.sections,
        variableReferences:draft.variableReferences, planned:window.analysisPlanning?.read(chapters.methodes),
        references:appliedPlan(session)?.sections}) ?? [];
      const next = JSON.stringify(decisions);
      if (next === previous) return;
      previous = next;
      node.hidden = !decisions.length;
      list.replaceChildren(...decisions.map(({label, detail, field, tab:targetTab}) => {
        const control = button(label, () => {
          session.showChapterTab?.(targetTab || tab);
          const panel = session.form.querySelector(".ed-chapter-panel:not([hidden])");
          const name = CSS.escape(field);
          const target = panel?.querySelector("#ed-" + CSS.escape(field.replaceAll(".", "-")) +
            ', [data-method-field="' + name + '"], [data-design-axis="' + name + '"] input');
          if (!target) return;
          target.closest(".ed-field")?.dispatchEvent(new Event("method-reveal"));
          target.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
          for (let details = target.closest("details"); details; details = details.parentElement?.closest("details")) details.open = true;
          if (field.startsWith("add-")) target.click();
          else target.focus();
        }, "ed-method-link ed-method-jump");
        control.setAttribute("aria-label", label);
        return element("li", {}, control, element("p", {text:detail}));
      }));
    };
    return {node, update};
  }

  function plannedAnalysisSources(session) {
    const draft = session.draft;
    const refs = window.writingGuide.referencesByKey(appliedPlan(session));
    const local = key => chapterFields(draft, key);
    const design = local("design");
    const population = local("population");
    const methods = local("methodes");
    const plannedMissing = window.analysisMethodDesign.presetText("plannedMissing", methods.plannedMissingChoice, methods.plannedMissing);
    const options = pairs => pairs.flatMap(([label, value], index) =>
      value?.trim() && pairs.findIndex(([, earlier]) => earlier === value) === index ? [{label, value}] : []);
    return {
      question:options([["Objectif du rapport", local("objectif").question], ["Question de la fiche d’analyse", refs.analysisObjective]]),
      population:options([["Participants du rapport", population.plannedPopulation], ["Population de l’analyse", refs.analysisPopulation], ["Population prévue au protocole", refs.population]]),
      criterion:options([["Critère dans Design", design.criterion], ["Critère principal du protocole", refs.mainOutcome]]),
      timepoint:options([["Fenêtre de mesure dans Design", design.timepoint], ["Échéance du critère principal du protocole", refs.mainTimepoint]]),
      estimate:options([["Paramètre cible du protocole", refs.estimand]]),
      method:options([["Méthode générale prévue dans le rapport", methods.plannedMethod], ["Méthode de la fiche d’analyse", refs.analysisMethod], ["Méthode principale du protocole", refs.mainAnalysis]]),
      missing:options([["Stratégie générale prévue dans le rapport", plannedMissing], ["Stratégie prévue au protocole", refs.missingStrategy]]),
      output:options([["Sortie prévue dans la fiche d’analyse", refs.analysisExpectedOutputs]])
    };
  }

  function methodReportExcerpt() {
    const excerpt = element("p", {class:"ed-method-preview-text"});
    const expanded = element("p", {class:"ed-method-expanded-text"});
    const more = element("details", {class:"ed-method-more-preview"},
      element("summary", {text:"Lire le passage complet"}), expanded);
    const node = element("div", {class:"ed-method-readback"}, element("h2", {text:"Dans le rapport"}), excerpt, more);
    return {node, update(passage) {
      const limit = 205;
      excerpt.textContent = passage.length > limit ? passage.slice(0, limit).replace(/\s+\S*$/, "") + "…" :
        passage || "Le passage apparaîtra au fil de la rédaction.";
      excerpt.classList.toggle("ed-method-empty-text", !passage);
      more.hidden = passage.length <= limit;
      expanded.textContent = passage;
    }};
  }

  function designReportPreview(id, title) {
    return window.analysisMethodDesign.reportPreview(element, id, title);
  }

  function loadVariablePack(session, packId) {
    const cache = session.variablePacks ??= new Map();
    if (!cache.has(packId)) {
      cache.set(packId, window.api("/api/variable-pack?" + new URLSearchParams({packId})).catch(error => {
        cache.delete(packId);
        throw error;
      }));
    }
    return cache.get(packId);
  }

  function openVariableReference(session, opener, reference) {
    const dictionary = window.analysisMethodDesign.dictionary;
    const content = element("div", {},
      element("p", {class:"ed-variable-provenance", text:dictionary.packLabel(reference)}),
      element("p", {class:"ed-hint", text:dictionary.address(reference)}));
    const status = element("p", {role:"status", class:"ed-hint", text:"Chargement de la fiche…"});
    const dialog = resultDialog(dictionary.label(reference), opener, [content, status], [], {cancelLabel:"Fermer"});
    loadVariablePack(session, reference.packId).then(pack => {
      if (!dialog.open) return;
      const variable = pack.variables.find(item => item.form === reference.form && item.name === reference.name);
      if (!variable) throw Error("Cette variable est introuvable dans le dictionnaire référencé.");
      content.replaceChildren(element("p", {class:"ed-variable-provenance", text:dictionary.packLabel(pack)}), dictionary.record(methodElement, variable));
      status.textContent = "";
    }).catch(error => { if (dialog.open) status.textContent = error.message; });
  }

  function chooseDictionaryVariable(session, opener, packId, add, previousReference) {
    const dictionary = window.analysisMethodDesign.dictionary;
    const search = element("input", {class:"ed-input", type:"search", placeholder:"Libellé, nom technique ou formulaire", autofocus:""});
    const status = element("p", {class:"ed-hint ed-output-status", role:"status", text:"Chargement du dictionnaire…"});
    const source = element("p", {class:"ed-output-execution"});
    const list = element("fieldset", {class:"ed-output-list", "aria-label":"Variables du dictionnaire"});
    const info = element("aside", {class:"ed-output-selection ed-variable-picker-info", "aria-label":"Fiche de la variable"});
    const comparison = previousReference && previousReference.packId !== packId ? element("section", {},
      element("h3", {text:"Référence actuellement utilisée"}),
      element("p", {text:[dictionary.label(previousReference), dictionary.address(previousReference),
        dictionary.packLabel(previousReference)].filter(Boolean).join(" · ")}),
      element("p", {class:"ed-hint", text:"Comparez le champ du dictionnaire actuel avant de confirmer son remplacement."})) : null;
    let pack, selected;
    let indexed = [];
    let limit = 16;
    const more = button("Voir plus de variables", () => {
      const previous = limit;
      limit += 16;
      renderList();
      list.children[previous]?.querySelector("input")?.focus();
    }, "ed-result-quiet");
    more.hidden = true;
    const confirm = button(comparison ? "Remplacer la référence" : "Référencer la variable", () => {
      if (!selected) return;
      try {
        if (add(selected, pack)) dialog.close("referenced");
        else status.textContent = "Cette variable est déjà référencée dans ce champ.";
      } catch (error) { status.textContent = error.message; }
    }, "ed-primary");
    confirm.disabled = true;
    function select(variable) {
      selected = variable;
      confirm.disabled = !selected;
      info.replaceChildren(element("h3", {text:selected ? dictionary.label(selected) : "Définition"}),
        selected ? dictionary.record(methodElement, selected) : element("p", {class:"ed-hint", text:"Choisissez une variable pour voir sa définition."}));
    }
    function renderList() {
      const words = dictionary.search(search.value).split(/\s+/).filter(Boolean);
      const matches = indexed.filter(item => words.every(word => item.search.includes(word)));
      const visible = matches.slice(0, limit);
      if (!visible.some(({variable}) => variable === selected)) select(null);
      list.replaceChildren(...visible.map(({variable, reused}) => {
        const radio = element("input", {type:"radio", name:"ed-dictionary-variable"});
        radio.checked = variable === selected;
        radio.addEventListener("change", () => select(variable));
        return element("label", {class:"ed-output-choice"}, radio, element("span", {},
          element("strong", {text:dictionary.label(variable)}),
          element("small", {text:dictionary.address(variable) + (reused ? " · Déjà référencée dans le rapport" : "")})));
      }));
      more.hidden = matches.length <= limit;
      status.textContent = matches.length ? matches.length + (matches.length === 1 ? " variable" : " variables") : "Aucune variable trouvée.";
    }
    const dialog = resultDialog("Référencer une variable", opener, [comparison, source,
      element("label", {class:"ed-field"}, element("span", {text:"Rechercher dans le dictionnaire"}), search), status,
      element("div", {class:"ed-output-layout"}, element("div", {}, list, more), info)].filter(Boolean), [confirm],
      {wide:true, ...(comparison ? {cancelLabel:"Garder la référence"} : {})});
    select(null);
    search.addEventListener("input", () => { limit = 16; if (pack) renderList(); });
    loadVariablePack(session, packId).then(data => {
      if (!dialog.open || active !== session) return;
      pack = data;
      source.textContent = dictionary.packLabel(pack);
      const id = variable => JSON.stringify([variable.form, variable.name]);
      const used = new Set(Object.values(session.draft.variableReferences ?? {}).flat()
        .filter(reference => reference.packId === pack.id).map(id));
      indexed = pack.variables.map(variable => ({variable, search:dictionary.index(variable), reused:used.has(id(variable))}))
        .sort((a, b) => Number(b.reused) - Number(a.reused));
      renderList();
    }).catch(error => { if (dialog.open) status.textContent = error.message; });
  }

  function methodExecution(session) {
    const status = element("p", {class:"ed-context-hint", role:"status"});
    const output = element("dl", {hidden:""});
    const load = button("Consulter l’exécution et son export pack", async () => {
      load.disabled = true;
      status.textContent = "Recherche de l’exécution…";
      const query = new URLSearchParams({projectId:session.project.id, analysisId:session.analysis.id});
      try {
        const {executions} = await window.api("/api/analysis-outputs?" + query);
        const run = executions.find(run => run.current);
        status.textContent = run ? "Dans le calendrier, saisissez la date d’extraction si elle est connue." : "Aucune exécution courante associée à cette analyse.";
        output.hidden = !run;
        if (run) {
          output.replaceChildren(...[
            ["Exécution courante", run.id], ["Date indiquée dans Protocoles", run.date], ["Export pack associé à l’exécution", run.exportPack]
          ].filter(([, value]) => value).flatMap(([label, value]) => [element("dt", {text:label}), element("dd", {text:value})]));
        }
      } catch (error) {
        output.hidden = true;
        status.textContent = error.message;
      } finally {
        load.disabled = false;
      }
    }, "ed-method-link");
    return element("div", {}, load, output, status);
  }

  function methodWorkspace({key, session, tab, fields, accessory, refreshers, value, setValues}) {
    const remaining = new Set(Object.keys(fields));
    const usesSubsections = Boolean(chapterFieldTabs[key]);
    let previewFields = Object.keys(fields);
    let lastAnswers;
    const showPreview = names => {
      previewFields = names;
      if (lastAnswers) refresh(lastAnswers);
    };
    const variableLinks = session.draft.variableReferences;
    const target = name => key + "." + name;
    const noReferences = [];
    const variableReferences = name => variableLinks?.[target(name)] ?? noReferences;
    const activePackId = () => chapterFields(session.draft, "variables").packId;
    function writeReferences(name, items) {
      if (items.length) variableLinks[target(name)] = items;
      else delete variableLinks[target(name)];
    }
    function addVariableReference(name, variable, pack, {single = false, subject} = {}) {
      const current = variableReferences(name);
      if (current.some(item => item.packId === pack.id && item.form === variable.form && item.name === variable.name)) return false;
      if (!single && current.length >= 24) throw Error("Ce champ contient déjà 24 références.");
      const {form, name:code, label, type} = variable;
      const reference = {packId:pack.id, form, name:code, label, type, packName:pack.name, projectId:pack.projectId, generatedAt:pack.generatedAt};
      writeReferences(name, [...(single ? [] : current), reference]);
      const captions = window.analysisMethodDesign.dictionary;
      const oldLabel = single && current.length ? captions.label(current[0]) : "";
      if (subject && (!subject.value.trim() || subject.value === oldLabel)) {
        const caption = captions.label(variable);
        subject.value = caption.length <= subject.maxLength ? caption : variable.name.slice(0, subject.maxLength);
        subject.dispatchEvent(new Event("input", {bubbles:true}));
      } else setValues({});
      return true;
    }
    function clearVariableReferences(...names) {
      if (!variableLinks) return false;
      const existing = names.filter(name => Object.hasOwn(variableLinks, target(name)));
      for (const name of existing) delete variableLinks[target(name)];
      return existing.length > 0;
    }
    function variableTools(name, options) {
      if (!variableLinks) return null;
      const tools = element("div", {class:"ed-variable-reference-tools"});
      const chips = element("div", {class:"ed-variable-reference-list", role:"group", "aria-label":"Variables référencées"});
      const pick = button("Référencer une variable", () => {
        const packId = activePackId();
        if (packId) chooseDictionaryVariable(session, pick, packId, (variable, pack) => addVariableReference(name, variable, pack, options));
      }, "ed-result-quiet");
      pick.setAttribute("aria-haspopup", "dialog");
      const dictionary = window.analysisMethodDesign.dictionary;
      let shown;
      function sync() {
        const items = variableReferences(name);
        pick.hidden = !activePackId();
        pick.textContent = options?.single && items.length ? "Changer la variable référencée" : "Référencer une variable";
        tools.hidden = pick.hidden && !items.length;
        chips.hidden = !items.length;
        if (shown === items) return;
        shown = items;
        chips.replaceChildren(...items.map(reference => {
          const label = dictionary.label(reference);
          const address = dictionary.address(reference);
          const open = button(label, () => openVariableReference(session, open, reference), "ed-variable-chip-label");
          const source = [address, dictionary.packLabel(reference)].filter(Boolean).join(" · ");
          open.title = source;
          open.setAttribute("aria-label", "Voir la fiche de " + label + " · " + source);
          open.setAttribute("aria-haspopup", "dialog");
          const remove = button("×", () => {
            writeReferences(name, variableReferences(name).filter(item => item !== reference));
            setValues({});
            pick.focus();
          }, "ed-variable-chip-remove");
          remove.setAttribute("aria-label", "Détacher " + label + " · " + address);
          return element("span", {class:"ed-variable-chip"}, open, remove);
        }));
      }
      tools.append(chips, pick);
      refreshers.push(sync);
      sync();
      return tools;
    }
    const slot = (name, classes = "") => {
      if (!remaining.delete(name)) return undefined;
      if (classes) fields[name].classList.add(...classes.split(/\s+/));
      return key === "methodes" && name === "plannedCovariates" && variableLinks ?
        methodElement("div", {class:"ed-variable-subject"}, fields[name], variableTools(name)) : fields[name];
    };
    const link = (page, label, targetTab) => {
      const control = button(label, () => {
        if (targetTab) session.chapterTabs?.set(page, targetTab);
        enterSection(session, page);
      }, "ed-method-link");
      control.setAttribute("data-workshop-navigation", "");
      return control;
    };
    const jump = (name, label) => fields[name] && button(label, () => {
      const target = fields[name];
      target.dispatchEvent(new Event("method-reveal"));
      target.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
      target.closest("details")?.setAttribute("open", "");
      target.querySelector(".ed-input")?.focus();
    }, "ed-method-link ed-method-jump");
    const importPack = request => importVariablePack(session, request, id => setValues({packId:id}));
    const variableLabels = key === "mesures" || key === "variablesQuantitatives" ? Array.from(new Set(
      window.writingGuide.templateEntries("variables", chapterFields(session.draft, "variables"))
        .flatMap(({text}) => text.split("\n").map(line => line.trim()).filter(line => line && line.length <= 250))
    )).slice(0, 120) : [];
    const baseline = appliedPlan(session);
    const references = baseline?.sections?.find(section => section.key === key)?.references?.filter(item => item.value) ?? [];
    const showTab = name => {
      session.showChapterTab?.(name);
      session.form.querySelector("#ed-chapter-" + key + "-tab-" + name)?.focus();
    };
    const primary = window.analysisMethodDesign.layouts[key]({el:methodElement, tab, fields, slot,
      link, jump, showPreview, accessory, parseDate:parseCalendarSelection,
      value, setValues, importPack, variableLabels, onValuesChange:listener => refreshers.push(listener),
      variableTools, variableReferences, addVariableReference, clearVariableReferences,
      hasVariableReferences:Boolean(variableLinks), loadVariablePack:packId => loadVariablePack(session, packId),
      participantFields:key === "tailleEtude" ? chapterFields(session.draft, "population") : undefined,
      plannedProtocol:baseline?.protocol, plannedReference:references.find(item => item.key === "mainAnalysis")?.value,
      sourceOptions:key === "methodes" && tab === "content" ? () => plannedAnalysisSources(session) : undefined,
      isUsed:id => window.analysisMethodDesign.methodRows("statisticalUse", value).some(([, data]) => data.plannedUseId === id),
      designFamily:key === "methodes" ? chapterFields(session.draft, "design").designFamily : undefined,
      showTab,
      designPanelStates:designedChapters.has(key) ? (session.designPanelStates ??= new Map()) : undefined});
    if (remaining.size) {
      primary.append(element("details", {class:"ed-method-other-fields"},
        element("summary", {text:"Autres champs conservés"}), ...Array.from(remaining, name => fields[name])));
    }

    const design = designedChapters.has(key);
    const preview = design ? designReportPreview("ed-" + key + "-" + tab + "-report-preview") : methodReportExcerpt();
    const protocolVersion = baseline?.protocol?.version;
    const referencePanel = references.length ? element("details", {class:"ed-method-rail-detail"},
      element("summary", {text:"Repères du protocole" + (protocolVersion ? " v" + protocolVersion : "") + " et de l’analyse"}),
      element("dl", {}, ...references.flatMap(({label, value}) => [
        element("dt", {text:label}), element("dd", {text:value})
      ]))) : null;
    const review = methodReviewPanel(session, key, tab);
    const rail = methodElement("aside", {class:"ed-method-rail" + (design ? " ed-design-preview-rail" : ""),
      "aria-label":"Rédaction et aperçu du rapport"}, review.node, preview.node, referencePanel,
      key === "cadre" || key === "mesures" ? methodExecution(session) : null,
      methodElement("div", {class:"ed-method-related"},
        tab === "applied" ? jump("sensitivityAnalyses", "Aller à l’analyse de sensibilité") : null,
        ...(methodRelations[key] ?? []).map(args => link(...args))));
    const refresh = answers => {
      lastAnswers = answers;
      review.update();
      const useActiveFields = usesSubsections || key === "variables";
      if (design && key !== "contexte") {
        const entries = reportSectionEntries(session.draft, key);
        const activeEntries = useActiveFields ? entries.filter(entry => previewFields.includes(entry.key) ||
          (tab === "content" && key === "population" && entry.key === "freeText") ||
          (tab === "content" && key === "methodes" && entry.key.startsWith("plannedUse")) ||
          (tab === "applied" && key === "methodes" && (entry.key === "freeText" || entry.key.startsWith("statisticalUse")))) : entries;
        preview.update(activeEntries, entries, key === "variables" ? previewFields[0] : undefined);
        return;
      }
      const forPreview = {...answers};
      if (useActiveFields) {
        for (const {key:name} of window.writingGuide.templateFields(key, answers)) {
          if (!previewFields.includes(name)) forPreview[name] = "";
        }
      }
      const guided = window.writingGuide.templateText(key, forPreview);
      const freeText = tab === "content" ? session.draft.sections[key]?.trim() : "";
      if (key === "contexte") {
        preview.update([
          guided && {label:rationaleTitle, text:guided},
          freeText && {label:"Texte complémentaire du rapport", text:freeText}
        ].filter(Boolean));
      } else preview.update([guided, freeText].filter(Boolean).join("\n\n"));
    };
    refreshers.push(refresh);
    return methodElement("div", {class:"ed-method-layout", "data-method-page":key, "data-method-tab":tab}, primary, rail, preview.dialog);
  }

  function writingFieldsGrid({choices, defaults, values, onChange, groups, layout, chapterTabs, methodKey, methodSession}) {
    let answers = {...values};
    const gridClass = "ed-writing-fields" + (layout ? " ed-" + layout + "-layout" : "");
    const grids = Object.fromEntries((chapterTabs?.kinds ?? [["content"]]).map(([kind]) => [kind, element("div", {class:gridClass})]));
    let copyButton;
    const refreshers = [];
    const refresh = () => refreshers.forEach(update => update(answers));

    function commit(update, focus) {
      answers = {...answers, ...update};
      if (focus) renderFields(focus);
      onChange(answers);
      refresh();
      if (copyButton) copyButton.disabled = Boolean(answers.criterion?.trim());
    }

    function renderFields(focused) {
      for (const grid of Object.values(grids)) grid.replaceChildren();
      copyButton = null;
      const fieldsets = new Map();
      const methodFields = Object.fromEntries(Object.keys(grids).map(tab => [tab, {}]));
      refreshers.length = 0;
      let focusedControl;
      for (const descriptor of choices(answers)) {
        const {key:name, label, type, options, hint, rows, min, max, step, code, group, placeholder, wide, calendar} = descriptor;
        const tab = chapterTabs?.tabFor(descriptor) ?? "content";
        const grid = grids[tab];
        const attrs = {class:"ed-input"};
        const control = element(type === "select" ? "select" : type === "textarea" ? "textarea" : "input", attrs);
        if (methodKey) control.dataset.methodField = name;
        if (type === "select") {
          for (const [value, title] of options) control.append(element("option", {value, text:title}));
        } else if (type === "textarea") {
          control.rows = rows || 3;
          control.maxLength = 16000;
          if (code) {
            control.spellcheck = false;
            control.classList.add("ed-code-input");
          }
        } else {
          control.type = type;
          if (type === "number") {
            if (min != null) control.min = min;
            if (max != null) control.max = max;
            if (step != null) control.step = step;
            if (layout === "population") control.dataset.populationCount = name;
          } else control.maxLength = 16000;
        }
        if (placeholder) control.placeholder = placeholder;
        control.value = answers[name] ?? "";
        const origin = element("small", {class:"ed-writing-origin", text:groups ? "Reprise de la fiche d’analyse" : "D’après le protocole ou la fiche d’analyse"});
        const markOrigin = () => {
          origin.hidden = Boolean(groups && name !== "question") || !defaults[name] || answers[name] !== defaults[name];
        };
        if (groups) control.setAttribute("aria-label", label);
        const labelNode = calendar ? dateField(label, control, calendar, origin) :
          element("label", {class:"ed-field" + (type === "textarea" || wide ? " ed-writing-wide" : "")},
            element("span", {text:label}), control, origin);
        if (hint) labelNode.append(element("small", {class:"ed-writing-field-hint", text:hint}));
        markOrigin();
        control.addEventListener(type === "select" ? "change" : "input", () => {
          if (control.dataset.populationCount) control.setCustomValidity("");
          commit({[name]:control.value}, type === "select" ? name : null);
          if (type !== "select") markOrigin();
        });
        if (methodKey) {
          methodFields[tab][name] = labelNode;
          if (focused === name) focusedControl = control;
          continue;
        }
        if (group && !fieldsets.has(group)) {
          const section = layout === "context" ? element("div", {class:"ed-rationale-fields ed-rationale-" + group}) :
            element("fieldset", {class:`ed-writing-wide ed-${layout}-group ed-${layout}-${group}`},
            element("legend", {text:groups[group].label}));
          if (layout === "population" && groups[group].note) {
            section.append(element("p", {class:"ed-population-reference ed-writing-wide", text:groups[group].note}));
          }
          if (layout === "population" && groups[group].reference) {
            section.append(element("div", {class:"ed-population-reference ed-writing-wide"},
              element("strong", {text:"Repère de la fiche d’analyse"}), element("p", {text:groups[group].reference})));
          }
          grid.append(section);
          fieldsets.set(group, section);
        }
        (group ? fieldsets.get(group) : grid).append(labelNode);
        if (focused === name) control.focus();
      }
      const criterion = fieldsets.get("criterion");
      const reference = groups?.criterion?.reference;
      let criterionNote;
      if ((criterion || methodFields.content.criterion) && reference &&
          !["descriptive", "preparation", "feasibility"].includes(answers.analysisType)) {
        const note = element("div", {class:"ed-objective-reference ed-writing-wide"});
        if (reference.mismatch) {
          note.textContent = "La fiche cite le protocole v" + reference.analysisVersion + ". La version disponible est la v" + reference.version + ".";
        } else {
          copyButton = button("Reprendre le critère principal", () => commit({
            criterion:reference.criterion, timepoint:answers.timepoint?.trim() ? answers.timepoint : reference.timepoint
          }, "criterion"));
          copyButton.disabled = Boolean(answers.criterion?.trim());
          note.append(copyButton, element("span", {text:"Protocole v" + reference.version}));
        }
        criterion?.append(note);
        criterionNote = note;
      }
      if (methodKey) {
        for (const [tab, grid] of Object.entries(grids)) {
          const accessory = methodKey === "design" ? criterionNote :
            methodKey === "population" ? populationReference(tab, groups) : undefined;
          grid.append(methodWorkspace({key:methodKey, session:methodSession, tab, fields:methodFields[tab], accessory,
            refreshers, value:name => answers[name] ?? "",
            setValues:update => commit(update, null)}));
        }
        refresh();
        if (designedChapters.has(methodKey)) focusedControl?.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
        focusedControl?.focus();
      }
    }
    renderFields();
    return {contents:chapterTabs ? grids : grids.content, refresh};
  }
  function renderWritingGuide({key, plan, values, currentText, onChange, onApply}) {
    const guide = window.writingGuide;
    const defaults = guide.defaults(key, plan);
    let answers = {...defaults, ...values};
    if (!guide.fields(key, answers).length) return "";
    const textInReport = () => (typeof currentText === "function" ? currentText() : currentText) || "";
    const proposed = element("p", {class:"ed-prose"});
    const insert = button("Insérer dans le rapport", () => {
      const earlier = textInReport().trim();
      if (earlier === proposed.textContent) return;
      onApply([earlier, proposed.textContent].filter(Boolean).join("\n\n"));
    }, "ed-primary");
    const replace = button("Remplacer le texte", () => onApply(proposed.textContent));
    const output = element("div", {class:"ed-writing-output"}, element("h3", {text:"Texte proposé"}), proposed,
      element("div", {class:"ed-actions"}, insert, replace));
    const layout = key === "contexte" ? "context" : undefined;
    const {contents:controls} = writingFieldsGrid({choices:values => guide.fields(key, values), defaults, values:answers,
      layout,
      onChange:values => {
        answers = values;
        onChange(values);
        preview();
      }});
    function preview() {
      const text = guide.compose(key, answers);
      proposed.textContent = text;
      output.hidden = !text;
      const invalid = [...controls.querySelectorAll('input[type="number"]')].some(input => !input.validity.valid);
      insert.disabled = invalid;
      replace.disabled = invalid;
      replace.hidden = !textInReport().trim();
    }
    preview();
    return element("section", {class:"ed-writing-guide"}, element("h2", {text:"Rédaction guidée"}), controls, output);
  }
  window.renderWritingGuide = renderWritingGuide;

  function designGroups(plan) {
    const refs = window.writingGuide.referencesByKey(plan);
    const version = plan?.protocol?.version;
    const analysisVersion = refs.analysisProtocolVersion;
    const reference = version && refs.mainOutcome ? {
      criterion:refs.mainOutcome.slice(0, 16000), timepoint:(refs.mainTimepoint || "").slice(0, 16000),
      version, analysisVersion, mismatch:Boolean(analysisVersion && analysisVersion !== version)
    } : null;
    return {criterion:{label:"Critère, échéance et comparaisons", reference}};
  }

  function populationGroups(plan) {
    const refs = window.writingGuide.referencesByKey(plan);
    const version = plan?.protocol?.version;
    const analyse = refs.analysisProtocolVersion;
    const note = !version ? "" : analyse && analyse !== version ?
      "La fiche cite le protocole v" + analyse + ". La version disponible est la v" + version + "." : "Protocole v" + version;
    return {
      planned:{label:"Population et unité", note},
      eligibility:{label:"Éligibilité prévue"},
      observed:{label:"Sélection réalisée", reference:refs.analysisPopulation},
    };
  }

  function populationReference(tab, groups) {
    if (tab === "content" && groups.planned.note) {
      return element("p", {class:"ed-population-reference", text:groups.planned.note});
    }
    if (tab === "observed" && groups.observed.reference) {
      return element("div", {class:"ed-population-reference"},
        element("strong", {text:"Repère de la fiche d’analyse"}),
        element("p", {text:groups.observed.reference}));
    }
  }

  function chapterCommentsEditor(session, chapter) {
    const draft = session.draft;
    const usesLegacyStorage = !Object.hasOwn(session.original, "chapterComments");
    if ((usesLegacyStorage && chapter !== "contexte") ||
        (!["title", "common"].includes(chapter) && !Object.hasOwn(session.original.sections, chapter))) {
      return element("p", {class:"ed-hint", text:"Relancez le serveur Analyses puis rechargez la page pour ajouter des commentaires à ce chapitre."});
    }
    const storage = usesLegacyStorage ? draft.writingFields : draft.chapterComments;
    const expandedByChapter = session.expandedComments ??= new Map();
    const expandedComments = expandedByChapter.get(chapter) ?? new Set();
    expandedByChapter.set(chapter, expandedComments);
    const notes = () => storage[chapter] ?? {};
    const wrapper = element("div", {class:"ed-chapter-comments"});
    const list = element("div", {class:"ed-comment-list"});
    const empty = element("p", {class:"ed-comment-empty", text:"Aucun commentaire."});
    const keys = Object.keys(notes()).filter(key => commentBlockKey.test(key));
    const add = button("Ajouter un commentaire", () => {
      if (add.disabled) return;
      let index = 1;
      while (Object.hasOwn(notes(), "commentBlock" + index)) index++;
      const key = "commentBlock" + index;
      const comment = {text:"", status:"open", reply:""};
      write(key, comment);
      expandedComments.add(key);
      appendBlock(key, comment).focus();
      updateList();
    }, "ed-comment-add");
    const summary = element("div", {class:"ed-comment-summary"},
      empty, element("p", {text:"Suivi interne de la rédaction."}));
    wrapper.append(element("div", {class:"ed-comment-toolbar"}, summary, add), list);

    function write(key, comment) {
      edit(session, () => {
        const values = storage[chapter] ??= {};
        values[key] = JSON.stringify(comment);
      });
    }

    function updateList() {
      empty.hidden = list.childElementCount > 0;
      const fields = Object.keys(notes());
      add.disabled = fields.filter(key => commentBlockKey.test(key)).length >= maxComments || (usesLegacyStorage && fields.length >= 40);
      add.title = add.disabled ? "Le nombre maximal de commentaires est atteint." : "";
    }

    function appendBlock(key, comment) {
      const block = element("section", {class:"ed-comment-block", "aria-label":"Commentaire"});
      const update = (name, value) => {
        // Keep escaped JSON below the existing 16,000-character field limit.
        comment[name] = value.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
        write(key, comment);
      };
      const preview = element("p", {class:"ed-comment-preview"});
      const statusBadge = element("span", {class:"ed-comment-status-badge"});
      const commentId = `ed-${chapter}-${key}`;
      const statusOptions = element("div", {class:"ed-comment-status-options", id:commentId + "-status",
        role:"radiogroup", "aria-label":"Statut du commentaire"});
      for (const [value, label] of commentStatuses) {
        const radio = element("input", {type:"radio", name:statusOptions.id, value, "aria-label":label});
        radio.checked = comment.status === value;
        radio.addEventListener("change", () => update("status", value));
        statusOptions.append(element("label", {class:"ed-choice-pill ed-comment-pill", "data-status":value, title:label}, radio,
          element("span", {class:"ed-choice-pill-face"},
            element("span", {class:"ed-choice-pill-icon", "aria-hidden":"true", text:commentStatusIcons[value]}),
            element("span", {class:"ed-choice-pill-label", text:label}))));
      }
      const textField = field("Commentaire", comment.text, value => update("text", value), {area:true, rows:3, max:maxCommentText});
      const textInput = textField.querySelector("textarea");
      const editor = element("div", {class:"ed-comment-editor", id:commentId + "-editor"}, textField,
        field("Réponse", comment.reply, value => update("reply", value), {area:true, rows:2, max:maxCommentText}));

      const remove = commentControl("Supprimer le commentaire", "delete", () => {
        const hasText = [comment.text, comment.reply, comment.title].some(value => typeof value === "string" && value.trim());
        if (hasText && !window.confirm("Supprimer ce commentaire du brouillon ?")) return;
        const neighbour = block.nextElementSibling || block.previousElementSibling;
        edit(session, () => {
          delete storage[chapter][key];
          if (!Object.keys(storage[chapter]).length) delete storage[chapter];
        });
        expandedComments.delete(key);
        block.remove();
        updateList();
        (neighbour?.querySelector(".ed-comment-control:enabled:not([data-action=delete])") || add).focus();
      });
      const collapse = commentControl("Réduire le commentaire", "collapse", () => {
        setExpanded(false);
        expand.focus();
      });
      const expand = commentControl("Développer et modifier le commentaire", "expand", () => {
        setExpanded(true);
        textInput.focus();
      });
      expand.setAttribute("aria-controls", `${editor.id} ${statusOptions.id}`);
      const controls = element("div", {class:"ed-comment-controls", role:"group", "aria-label":"Commandes du commentaire"}, remove, collapse, expand);
      block.append(element("div", {class:"ed-comment-header"}, controls, preview, statusBadge, statusOptions), editor);
      setExpanded(expandedComments.has(key));
      list.append(block);
      return textInput;

      function setExpanded(expanded) {
        if (expanded) expandedComments.add(key);
        else {
          expandedComments.delete(key);
          const summary = comment.text.trim().replace(/\s+/g, " ");
          const characters = Array.from(summary);
          preview.textContent = characters.length > maxCommentPreview
            ? characters.slice(0, maxCommentPreview - 1).join("").trimEnd() + "…"
            : summary || "Commentaire vide";
          statusBadge.textContent = commentStatuses.get(comment.status);
          statusBadge.dataset.status = comment.status;
        }
        preview.hidden = statusBadge.hidden = expanded;
        statusOptions.hidden = editor.hidden = !expanded;
        collapse.disabled = !expanded;
        expand.disabled = expanded;
        expand.setAttribute("aria-expanded", String(expanded));
      }
    }

    function commentControl(label, action, onClick) {
      const control = button("", onClick, "ed-comment-control");
      control.setAttribute("aria-label", label);
      control.title = label;
      control.dataset.action = action;
      return control;
    }

    for (const key of keys) {
      let saved;
      try { saved = JSON.parse(notes()[key]); }
      catch { continue; }
      if (typeof saved?.text !== "string" || typeof saved.reply !== "string") continue;
      appendBlock(key, {...saved, status:commentStatuses.has(saved.status) ? saved.status : "open"});
    }
    updateList();

    return wrapper;
  }

  function singleChapterTab(key, content, label = chapterContentLabels[key] ?? "Rédaction") {
    return {kinds:[["content", label]], contents:{content}};
  }

  function renderChapterTabs(session, key, label, intro, chapter) {
    const selection = session.chapterTabs ??= new Map();
    const previewTools = element("div", {class:"ed-study-preview-tools"});
    const methods = key === "methodes" ? chapterFields(session.draft, key) : {};
    const hasApplied = key === "methodes" && (session.draft.sections.methodes?.trim() || methods.appliedMethod?.trim() ||
      window.analysisMethodDesign.methodRows("statisticalUse", name => methods[name])
        .some(([, data]) => Object.values(data).some(value => value?.trim())));
    const {showTab, nodes:[tabs, ...panels]} = editorTabs("ed-chapter-" + key, {
      ...chapter.contents, comments:chapterCommentsEditor(session, key)
    }, selection.get(key) ?? (key === "methodes" && hasApplied ? "applied" : undefined), {
      kinds:[...chapter.kinds, ["comments", "Commentaires"]], label,
      panelClass:"ed-chapter-panel", onChange:kind => {
        selection.set(key, kind);
        const layout = chapter.contents[kind]?.querySelector?.(".ed-study-layout");
        layout?.studySync?.();
        previewTools.replaceChildren(...(layout?.studyPreviewTrigger ? [layout.studyPreviewTrigger] : []));
      }
    });
    session.showChapterTab = showTab;
    intro.append(element("div", {class:"ed-workshop-intro-tools"}, previewTools,
      element("div", {class:"ed-workshop-tabs"}, tabs)));
    return panels;
  }

  function objectiveChapter(session) {
    return window.analysisMethodDesign.objectiveChapter(session, {
      element, field, edit, singleChapterTab, objectiveExample, objectiveTypeWriting, enterSection,
      review:methodReviewPanel(session, "objectif"), plan:appliedPlan(session)
    });
  }

  async function importVariablePack(session, request, onImport) {
    if (session.saving || session.importing || session.busy) throw Error("Attendez la fin de l’opération en cours.");
    session.importing = true;
    updateState(session);
    try {
      const pack = await request();
      if (active !== session) return null;
      (session.variablePacks ??= new Map()).set(pack.id, Promise.resolve(pack));
      onImport(pack.id);
      return pack;
    } finally {
      session.importing = false;
      updateState(session);
    }
  }

  function visitStudyReference(session, cardId, value) {
    const target = Object.entries(window.studyCards).find(([, cards]) => cards.some(card => card.id === cardId));
    if (!target) return;
    const [section, cards] = target;
    const tab = cards.find(card => card.id === cardId).tab ?? "content";
    session.studyFocus = {section, card:cardId, row:Array.isArray(value) ? value[0] : value, tab};
    (session.chapterTabs ??= new Map()).set(section, tab);
    enterSection(session, section);
  }

  function structuredChapter(session, key, chapter) {
    const structure = window.studyEditor;
    const report = session.draft;
    if (!hasStructuredChapter(report, key)) return chapter;
    const ctl = session.studyFocus;
    const plan = appliedPlan(session);
    const refs = window.writingGuide.referencesByKey(plan);
    const defaults = window.writingGuide.templateDefaults(key, plan);
    const referenceValues = (card, field) => {
      const from = {
        "questions.name":["Fiche d’analyse", refs.analysisObjective],
        "criteria.name":["Critère principal du protocole", refs.mainOutcome],
        "criteria.definition":["Définition prévue", refs.caseDefinition],
        "profile.notes":["Schéma du protocole", defaults.studyDesign],
        "populations.definition":["Population prévue", refs.analysisPopulation || defaults.plannedPopulation],
        "eligibility.rule":["Critères du protocole", defaults.eligibility],
        "sources.name":["Source prévue", defaults.plannedDataSource],
        "analyses.methodDetails":["Méthode prévue", refs.analysisMethod || refs.mainAnalysis],
        "plannedMissing.details":["Règle prévue", defaults.plannedMissing]
      }[card.id + "." + field.key];
      return from?.[1] ? {label:from[0], value:from[1]} : null;
    };
    const variableFor = row => report.variableReferences?.[structure.variableTarget(row._id)]?.[0];
    const appearance = window.analysisMethodDesign;
    const contents = {...chapter.contents};
    const kinds = chapterFieldTabs[key]?.kinds ?? chapter.kinds;
    const hasLegacy = hasEarlierWriting(report, key);
    const noteTab = key === "methodes" ? "applied" : "content";
    for (const [tab] of kinds) {
      const original = chapter.contents[tab];
      let leading;
      const slots = new Map();
      if (key === "resultats") {
        leading = original;
        for (const slot of original.querySelectorAll("[data-linked-output]")) {
          if (!slots.has(slot.dataset.linkedOutput)) slots.set(slot.dataset.linkedOutput, slot);
        }
      }
      if (key === "variables") {
        original?.querySelector(".ed-variable-dictionary")?.remove();
        leading = appearance.variableDictionary({el:element, icon:appearance.designIcon,
          value:name => chapterFields(report, key)[name], hasVariableReferences:true,
          loadVariablePack:id => loadVariablePack(session, id), importPack:request => importVariablePack(session, request, id =>
            edit(session, () => { (report.writingFields.variables ??= {}).packId = id; }))});
        leading.classList.add("ed-study-pack");
      }
      const section = structure.editor({page:key, tab, report, el:element, appearance, leading,
        panelStates:session.designPanelStates ??= new Map(), edit:mutation => edit(session, mutation), referenceValues,
        focus:ctl?.section === key && (ctl.tab ?? "content") === tab ? ctl : null,
        visitReference:(cardId, value) => visitStudyReference(session, cardId, value),
        mountOutput(row, frame) {
          const slot = slots.get(row._id);
          if (!slot) return false;
          slot.replaceChildren(frame);
          return true;
        },
        pickVariable(row, opener, sync) {
          const packId = chapterFields(report, "variables").packId;
          if (!packId) { statusMessage(session, "Importez d’abord un export pack dans le dictionnaire de cette rubrique.", true); return; }
          chooseDictionaryVariable(session, opener, packId, (variable, pack) => {
            const {name, form, label, type} = variable;
            edit(session, () => {
              report.variableReferences[structure.variableTarget(row._id)] = [{name, form, label, type, packId:pack.id,
                packName:pack.name, projectId:pack.projectId, generatedAt:pack.generatedAt}];
              row.dictionary = "linked";
              row.name ||= label || name;
            });
            sync();
            return true;
          }, variableFor(row));
        },
        viewVariable(row, opener) { const item = variableFor(row); if (item) openVariableReference(session, opener, item); },
        outputLinked:(card, id) => card === "outputs" && report.resultBlocks.some(block => block.reperes.studyOutputId === id),
        openOutput:row => openStructuredOutput(session, row)
      });
      if (!section) continue;
      const content = document.createDocumentFragment();
      content.append(section);
      if (key !== "resultats") {
        original?.querySelector(".ed-template-note")?.remove();
        if (hasLegacy && original) content.append(element("details", {class:"ed-study-legacy"},
          element("summary", {text:"Champs de l’ancienne rédaction"}), original));
        if (tab === noteTab && (key !== "objectif" || !hasLegacy)) {
          const label = "Texte complémentaire du rapport";
          const note = field(label, report.sections[key], value => edit(session, () => { report.sections[key] = value; }),
            {area:true, max:100000});
          note.firstElementChild.classList.add("sr-only");
          content.append(element("details", {class:"ed-study-legacy", ...(report.sections[key]?.trim() ? {open:""} : {})},
            element("summary", {text:label}), note));
        }
      }
      contents[tab] = element("div", {class:"ed-study-page"}, content);
    }
    session.studyFocus = null;
    return {kinds, contents};
  }

  function openStructuredOutput(session, output) {
    const report = session.draft;
    let block = report.resultBlocks.find(item => item.reperes.studyOutputId === output._id);
    if (!block) {
      if (report.resultBlocks.length >= maxResultBlocks) { statusMessage(session, "Le rapport atteint la limite de blocs.", true); return; }
      const ctx = window.studyEditor.context(report);
      const analysis = ctx.get("analyses", window.studyOutputAnalysis(output, ctx));
      const question = ctx.get("questions", analysis.question);
      const group = question.intent === "sensitivity" ? "sensitivity" : question.role === "secondary" ? "secondary" : "primary";
      block = {...emptyResult(group), title:(output.name || analysis.name || "Résultat").slice(0,maxResultTitle),
        reperes:cleanResultReperes({studyOutputId:output._id})};
      edit(session, () => { report.resultBlocks.push(block); orderResultBlocks(report.resultBlocks); });
      render(session);
    }
    focusResultBlock(session, report.resultBlocks.indexOf(block));
  }

  function analysisTemplateTabs(session, key) {
    if (key === "objectif") return objectiveChapter(session);
    const draft = session.draft;
    const values = chapterFields(draft, key);
    const hasTemplate = values.template === "1";
    const hasText = Boolean(draft.sections[key]?.trim());
    const keepStructured = key === "contexte" || key === "variables" || key === "mesures" || key === "biais" || key === "tailleEtude" ||
      key === "variablesQuantitatives" || key === "methodes";
    const text = field(hasTemplate || keepStructured ? "Texte complémentaire du rapport" : "Texte de la rubrique", draft.sections[key],
      value => edit(session, () => { draft.sections[key] = value; }), {area:true, max:100000});

    if (!hasTemplate && hasText && !keepStructured) {
      const editor = document.createDocumentFragment();
      editor.append(text, button("Ajouter des champs de la trame", () => {
        // Un ancien rapport garde son texte et ses entrées historiques. La
        // trame commence vide pour éviter de répéter un passage déjà rédigé.
        edit(session, () => { draft.writingFields[key] = {template:"1"}; });
        render(session);
        session.form.querySelector(".ed-chapter-panel:not([hidden]) .ed-writing-fields .ed-input")?.focus();
      }, "ed-subtle"));
      return singleChapterTab(key, editor, "Texte");
    }

    const guide = window.writingGuide;
    const defaults = (key === "mesures" || key === "methodes") && hasText && !hasTemplate ? {} :
      guide.templateDefaults(key, designedChapters.has(key) ? appliedPlan(session) : session.original.reportPlan);
    let answers = hasTemplate ? values : {...defaults, ...values};
    if (key === "methodes") answers = {...answers, analysisType:chapterFields(draft, "objectif").analysisType || answers.analysisType || ""};
    const plan = session.original.reportPlan;
    const layout = key === "design" ? "objective" : key === "population" ? "population" : key === "contexte" ? "context" : undefined;
    const groups = key === "design" ? designGroups(plan) : layout === "population" ? populationGroups(plan) : undefined;
    const chapterTabs = chapterFieldTabs[key];
    if (layout === "population" && !answers.populationLayout) answers = {...answers, populationLayout:"2"};
    if (layout === "context") {
      answers = Object.fromEntries(Object.entries(answers).filter(([name]) => !commentBlockKey.test(name)));
      answers.contextLayout = "2";
    }
    const methodKey = window.analysisMethodDesign.layouts[key] && Object.hasOwn(session.original.sections, key) ? key : undefined;
    const {contents:fields, refresh} = writingFieldsGrid({choices:values => guide.templateFields(key, values), defaults,
      values:answers, groups, layout, chapterTabs, methodKey, methodSession:session,
      onChange:values => edit(session, () => {
        const current = layout === "context" ? draft.writingFields[key] : undefined;
        const saved = {...current, ...values, template:"1"};
        if (key === "design") delete saved.analysisType;
        draft.writingFields[key] = saved;
      })});
    const chapter = chapterTabs ? {kinds:chapterTabs.kinds, contents:{...fields}} : singleChapterTab(key, fields);
    if (!Object.hasOwn(session.original.sections, key)) {
      const notice = element("p", {class:"ed-hint", text:"Relancez le serveur Analyses puis rechargez la page pour modifier ce chapitre."});
      const readOnly = element("fieldset", {class:"ed-chapter-readonly", disabled:""}, chapter.contents.content);
      return singleChapterTab(key, element("div", {}, notice, readOnly));
    }
    if (hasText || (key !== "design" && key !== "contexte")) {
      if (methodKey) text.querySelector("textarea")?.addEventListener("input", refresh);
      const optionalText = element("details", {class:"ed-template-note" + (methodKey ? " ed-method-note" : "")},
        element("summary", {text:key === "design" ? "Texte historique" : "Texte complémentaire du rapport"}), text);
      text.firstElementChild.classList.add("sr-only");
      optionalText.open = key !== "design" && key !== "contexte" && hasText;
      const content = document.createDocumentFragment();
      const tab = key === "methodes" ? "applied" : "content";
      content.append(chapter.contents[tab], optionalText);
      chapter.contents[tab] = content;
    }
    return chapter;
  }

  function reportURL(project, analysis) {
    return "/api/report?" + new URLSearchParams({projectId: project.id, analysisId: analysis.id});
  }
  function editablePublications(report) {
    return (report.published || []).filter(item => typeof item.editUrl === "string" && item.editUrl.startsWith("/api/published-report?"));
  }
  function openPublished(session, item) {
    if (session.saving || session.importing || session.busy) return;
    const returnToAnalysis = () => {
      document.title = session.draft.title + " · Analyses";
      render(session);
      session.refs.heading.focus();
    };
    window.openPublishedEditor({item, project:session.project, analysis:session.analysis,
      plan:session.original.reportPlan, publications:editablePublications(session.original),
      openPublication:other => openPublished(session, other), returnToAnalysis});
  }
  async function openReport(project, analysis) {
    if (!window.editorCanLeave()) return;
    window.publishedEditorDidLeave?.();
    const session = {project, analysis, url: reportURL(project, analysis), section: "title", mode: "edit", addedSections: new Set(),
      busy: false, saving: false, importing: false, message: "", error: "", refs: null};
    active = session;
    workspace().replaceChildren(element("p", {class:"ed-loading", role:"status", text:"Ouverture du rapport…"}));
    try {
      const report = await window.api(session.url);
      if (active !== session) return;
      startDraft(session, report);
      const first = planSections(report).find(({key}) => report.sections[key]?.trim() ||
        (key === "resultats" && (session.draft.resultBlocks.some(hasResult) || hasSectionDraft(session.draft, "comparaisons"))))?.key;
      session.section = first === "comparaisons" ? "resultats" : first || (report.revision === 0 ? "contexte" : "objectif");
      render(session);
    } catch (error) {
      if (active !== session) return;
      workspace().replaceChildren(element("div", {class:"ed-load-error"},
        element("p", {role:"alert", text: error.message || "Le rapport est indisponible."}),
        button("Réessayer", () => openReport(project, analysis)), button("Retour aux projets", () => window.showHome())));
    }
  }
  function canLeave() {
    if (active?.saving || active?.importing) return false;
    return !hasChanges(active) || window.confirm("Quitter le rapport et abandonner les modifications non enregistrées ?");
  }
  window.editorCanLeave = () => canLeave() && window.publishedEditorCanLeave?.() !== false;
  window.editorDidLeave = () => { active = null; window.publishedEditorDidLeave?.(); };
  window.openReport = openReport;
  window.addEventListener("beforeunload", event => {
    if (hasChanges(active) || active?.saving || active?.importing) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  function validatePopulationCounts(session) {
    const values = session.draft.writingFields.population;
    if (values?.populationLayout !== "2") return true;
    const invalid = window.writingGuide.templateFields("population", values).find(({key, type}) => {
      if (type !== "number" || !values[key]?.trim()) return false;
      const value = Number(values[key]);
      return !Number.isSafeInteger(value) || value < 0;
    });
    if (!invalid) return true;
    if (session.section !== "population" || session.mode !== "edit") enterSection(session, "population");
    session.showChapterTab?.("observed");
    const control = [...session.form.querySelectorAll("[data-population-count]")].find(input => input.dataset.populationCount === invalid.key);
    if (control) {
      control.dispatchEvent(new Event("design-window-reveal", {bubbles:true}));
      control.setCustomValidity("Saisissez un effectif entier, positif ou nul.");
      control.reportValidity();
      control.focus();
    }
    return false;
  }
  async function saveReport(session) {
    if (active !== session || session.saving || session.importing || session.conflict) return;
    if (!validatePopulationCounts(session)) return;
    const submitted = reportPayload(session);
    if (session.original.writingFields === undefined) {
      submitted.sections = Object.fromEntries(Object.keys(submitted.sections).map(key => {
        const code = sectionCode(submitted, key);
        return [key, [sectionText(submitted, key), code && "Code ou script de l’analyse\n" + code].filter(Boolean).join("\n\n")];
      }));
      delete submitted.writingFields;
    }
    const body = JSON.stringify(submitted);
    if (new Blob([body]).size > maxDocumentBytes) {
      statusMessage(session, "Le rapport dépasse 16 Mio. Retirez une pièce ou réduisez la taille des figures.", true);
      return;
    }
    session.saving = true;
    session.form.disabled = true;
    updateState(session);
    try {
      const saved = await window.api(session.url, {method: "PUT",
        headers: {"Content-Type":"application/json"}, body});
      if (active !== session) return;
      startDraft(session, saved, true);
      session.message = "Version " + revisionLabel(saved.revision) + " enregistrée.";
      render(session);
    } catch (error) {
      if (active !== session) return;
      session.conflict = error.status === 409;
      statusMessage(session, session.conflict ? (error.message || "Le rapport a changé depuis son ouverture.") + " Votre brouillon est conservé. Vous pouvez l’exporter avant de recharger." :
        (error.message || "Échec de l’enregistrement.") + " Votre brouillon est conservé.", true);
    } finally {
      if (active === session) {
        session.saving = false;
        session.form.disabled = false;
        updateState(session);
      }
    }
  }
  async function reloadReport(session) {
    if (session.saving || session.importing || session.busy) return;
    if (!window.confirm("Remplacer votre brouillon par la dernière version enregistrée ?")) return;
    session.busy = true;
    session.form.disabled = true;
    try {
      const saved = await window.api(session.url);
      if (active !== session) return;
      startDraft(session, saved);
      session.message = "Dernière version chargée.";
      render(session);
    } catch (error) {
      if (active === session) statusMessage(session, error.message || "Impossible de recharger la version enregistrée.", true);
    } finally {
      if (active === session) { session.busy = false; session.form.disabled = false; }
    }
  }

  function delimiterFor(text) {
    const counts = new Map([[",",0], [";",0], ["\t",0]]);
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted) {
        if (c === "\r" || c === "\n") break;
        if (counts.has(c)) counts.set(c, counts.get(c) + 1);
      }
    }
    return [...counts].sort((a,b) => b[1] - a[1])[0][0];
  }
  function parseCSV(source) {
    const text = source.replace(/^\uFEFF/, "").replace(/^(?:\r\n|\n|\r)+/, "");
    if (!text.trim()) throw Error("Le fichier CSV est vide.");
    const separator = delimiterFor(text);
    const matrix = [];
    let row = [], cell = "", quoted = false, closed = false, touched = false;
    function finishCell() {
      if (cell.length > 20000) throw Error("Une cellule dépasse 20 000 caractères.");
      row.push(cell); cell = ""; closed = false;
      if (row.length > 200) throw Error("Un tableau peut contenir 200 colonnes au maximum.");
    }
    function finishRow() {
      if (touched || cell.length || row.length) { finishCell(); matrix.push(row); }
      row = []; touched = false;
      if (matrix.length > 5001) throw Error("Un tableau peut contenir 5 000 lignes de données au maximum.");
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') { cell += c; continue; }
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
        continue;
      }
      if (c === separator) { finishCell(); touched = true; }
      else if (c === "\n" || c === "\r") {
        finishRow();
        if (c === "\r" && text[i + 1] === "\n") i++;
      } else if (closed) {
        if (c !== " ") throw Error("Le CSV contient un caractère inattendu après un guillemet fermant.");
      } else if (c === '"') {
        if (cell) throw Error("Un guillemet est mal placé dans le CSV.");
        quoted = true; touched = true;
      } else { cell += c; touched = true; }
    }
    if (quoted) throw Error("Un champ entre guillemets n’est pas fermé dans le CSV.");
    finishRow();
    const [headers, ...rows] = matrix;
    if (!headers?.some(header => header.trim())) throw Error("La première ligne doit contenir les en-têtes des colonnes.");
    const bad = rows.findIndex(item => item.length !== headers.length);
    if (bad !== -1) throw Error("La ligne de données " + (bad + 1) + " ne contient pas le même nombre de colonnes que l’en-tête.");
    return {headers, rows};
  }
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(Error("Lecture de l’image impossible."));
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
  }
  function fileLabel(name) {
    return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 500);
  }

  async function readResultTable(file) {
    if (file.size > maxDocumentBytes) throw Error("Ce fichier dépasse 16 Mio.");
    let source;
    try { source = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer()); }
    catch { throw Error("Le CSV ou TSV doit être enregistré au format UTF-8."); }
    if (source.includes("\0")) throw Error("Le tableau contient un caractère nul.");
    return {...parseCSV(source), importedFrom:{name:file.name.slice(0, 500), importedAt:new Date().toISOString()}};
  }

  function citedValue(table, {row, column}) {
    return table.rows[row]?.[column]?.trim() ?? "";
  }

  function usableCitation(value) {
    return value && !/[\n\r\0]/.test(value);
  }

  function blockCitations(block) {
    return block.tables.flatMap((table, index) => (table.citations ?? []).map(link => ({
      ...link, link, table, index, value:citedValue(table, link)
    }))).sort((left, right) => left.start - right.start);
  }

  function replaceResultText(block, start, end, replacement) {
    const shift = replacement.length - (end - start);
    for (const table of block.tables) {
      if (!table.citations?.length) continue;
      table.citations = table.citations.flatMap(link => {
        if (link.start + citedValue(table, link).length <= start) return [link];
        return link.start >= end ? [{...link, start:link.start + shift}] : [];
      });
    }
    block.text = block.text.slice(0, start) + replacement + block.text.slice(end);
  }

  function editResultText(block, value, selection) {
    if (value === block.text) return;
    if (selection) {
      const [start, end] = selection;
      const suffix = block.text.length - end;
      const after = value.length - suffix;
      if (after >= start && value.startsWith(block.text.slice(0, start)) && value.endsWith(block.text.slice(end))) {
        replaceResultText(block, start, end, value.slice(start, after));
        return;
      }
    }
    let start = 0;
    while (start < Math.min(block.text.length, value.length) && block.text[start] === value[start]) start++;
    let oldEnd = block.text.length, newEnd = value.length;
    while (oldEnd > start && newEnd > start && block.text[oldEnd - 1] === value[newEnd - 1]) { oldEnd--; newEnd--; }
    replaceResultText(block, start, oldEnd, value.slice(start, newEnd));
  }

  function matchingCell(before, after, {row, column}) {
    function unique(items, key) {
      if (!key) return -1;
      const index = items.indexOf(key);
      return index === items.lastIndexOf(key) ? index : -1;
    }
    const header = before.headers[column].trim();
    const oldHeaders = before.headers.map(value => value.trim());
    const newHeaders = after.headers.map(value => value.trim());
    const newColumn = unique(newHeaders, header);
    if (unique(oldHeaders, header) !== column || newColumn < 0) return null;
    const keyColumn = unique(newHeaders, oldHeaders[0]);
    const key = before.rows[row][0].trim();
    let newRow = -1;
    if (unique(oldHeaders, oldHeaders[0]) === 0 && keyColumn >= 0 &&
        unique(before.rows.map(values => values[0].trim()), key) === row) {
      newRow = unique(after.rows.map(values => values[keyColumn].trim()), key);
    }
    // A single-row table has no row key if its first column is the number being replaced.
    if (newRow < 0 && column === 0 && before.rows.length === 1 && after.rows.length === 1) newRow = 0;
    if (newRow < 0) return null;
    const value = citedValue(after, {row:newRow, column:newColumn});
    return usableCitation(value) ? {row:newRow, column:newColumn, value} : null;
  }

  function compareResultTable(block, table, candidate) {
    const comparisons = blockCitations(block).filter(citation => citation.table === table)
      .map(citation => ({...citation, next:matchingCell(table, candidate, citation)}));
    if (comparisons.some(({next}) => !next)) return {comparisons};
    const nextTable = {...table, ...candidate, citations:[]};
    if (candidate.analysisOutput) nextTable.importedFrom = undefined;
    else if (table.analysisOutput) Object.assign(nextTable, {analysisOutput:undefined, source:undefined, sourceLocator:undefined});
    const nextBlock = {...block, tables:block.tables.map(item => item === table ? nextTable : {...item})};
    let cursor = 0;
    let text = "";
    const byLink = new Map(comparisons.map(citation => [citation.link, citation.next]));
    nextBlock.tables.forEach(piece => { piece.citations = []; });
    for (const citation of blockCitations(block)) {
      const {value, row, column} = byLink.get(citation.link) ?? citation;
      text += block.text.slice(cursor, citation.start);
      nextBlock.tables[citation.index].citations.push({start:text.length, row, column});
      text += value;
      cursor = citation.start + citation.value.length;
    }
    nextBlock.text = text + block.text.slice(cursor);
    return {comparisons, nextBlock};
  }

  function checkResultPieceCount(blocks, kind) {
    if (blocks.reduce((count, result) => count + result[kind].length, 0) >= 24) {
      throw Error("Le rapport contient déjà 24 " + (kind === "tables" ? "tableaux." : "graphiques."));
    }
  }

  function addResultPiece(session, block, kind, piece, dialog) {
    const blocks = session.draft.resultBlocks;
    const existing = blocks.includes(block);
    checkResultPieceCount(blocks, kind);
    const updated = {...block, [kind]:[...block[kind], piece]};
    const resultBlocks = existing ? blocks.map(result => result === block ? updated : result) : [...blocks, updated];
    const draft = {...session.draft, resultBlocks};
    if (new Blob([JSON.stringify(reportPayload(session, draft))]).size > maxDocumentBytes) {
      throw Error("Cette pièce porterait le rapport au-delà de 16 Mio.");
    }
    if (!existing) blocks.push(block);
    block[kind] = updated[kind];
    const view = session.resultView.states.get(block) ?? {};
    Object.assign(view, {tab:kind, folded:false});
    session.resultView.states.set(block, view);
    session.message = kind === "tables" ? "Tableau ajouté au bloc." : "Graphique ajouté au bloc.";
    session.error = "";
    dialog?.close("selected");
    render(session);
    if (dialog) session.form.querySelector(`#ed-result-block-${blocks.indexOf(block) + 1}-${kind}-${block[kind].length}`)?.focus();
  }

  async function importPiece(session, block, kind, file) {
    if (!file || active !== session || session.saving || session.importing ||
        !session.draft.resultBlocks.includes(block)) return;
    session.importing = true;
    session.form.disabled = true;
    statusMessage(session, "Lecture du fichier…");
    try {
      checkResultPieceCount(session.draft.resultBlocks, kind);
      let piece;
      if (kind === "tables") {
        piece = {title:fileLabel(file.name), ...await readResultTable(file)};
        if (!session.original.resultCellCitations) delete piece.importedFrom;
      } else {
        if (file.size > maxImageBytes) throw Error("Une figure peut peser 4 Mio au maximum.");
        const b = new Uint8Array(await file.slice(0,8).arrayBuffer());
        const png = [137,80,78,71,13,10,26,10].every((v,i) => b[i] === v);
        const jpeg = b[0] === 255 && b[1] === 216 && b[2] === 255;
        if (!png && !jpeg) throw Error("Sélectionnez une image PNG ou JPEG.");
        const data = await readImage(new Blob([file], {type:png ? "image/png" : "image/jpeg"}));
        const probe = new Image();
        await new Promise((resolve,reject) => {
          probe.onload = resolve; probe.onerror = () => reject(Error("Le fichier image est illisible.")); probe.src = data;
        });
        piece = {title: fileLabel(file.name), data};
      }
      if (active !== session) return;
      addResultPiece(session, block, kind, piece);
    } catch (error) { if (active === session) statusMessage(session, error.message, true); }
    finally {
      if (active === session) { session.importing = false; session.form.disabled = false; updateState(session); }
    }
  }

  function tableView(piece, limit, {interactive = false, label = "Valeurs du tableau", cellId, highlight} = {}) {
    const table = element("table", {class:"ed-data-table"});
    table.append(element("thead", {}, element("tr", {}, ...piece.headers.map(value => element("th", {scope:"col", text:value})))));
    const body = element("tbody");
    piece.rows.slice(0, limit).forEach((row, rowIndex) => {
      const tr = element("tr");
      row.forEach((value, column) => {
        const cell = element("td", {text:value});
        const id = cellId?.(rowIndex, column);
        if (id) cell.id = id;
        if (highlight?.row === rowIndex && highlight.column === column) cell.dataset.citedCell = "";
        tr.append(cell);
      });
      body.append(tr);
    });
    table.append(body);
    const scroll = element("div", {class:"ed-scroll", tabindex:"0", role:"region", "aria-label":piece.title || label}, table);
    if (interactive) {
      const open = () => {
        if (scroll.closest("fieldset")?.disabled) return;
        openResultViewer(table, piece.title.trim() || label, scroll);
      };
      scroll.classList.add("ed-table-open");
      scroll.title = "Agrandir le tableau";
      scroll.setAttribute("aria-haspopup", "dialog");
      scroll.setAttribute("aria-keyshortcuts", "Enter");
      scroll.setAttribute("aria-description", "Appuyez sur Entrée pour agrandir le tableau.");
      table.addEventListener("click", () => {
        if (window.getSelection()?.isCollapsed !== false) open();
      });
      scroll.addEventListener("keydown", event => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        open();
      });
    }
    return scroll;
  }
  function safeImage(data) {
    return typeof data === "string" && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(data);
  }
  function openResultViewer(source, title, opener, reference = "") {
    const figure = source.tagName === "IMG";
    const dialog = element("dialog", {class:"ed-result-viewer", "aria-label":title});
    const content = element("div", {
      class:"ed-result-viewer-content " + (figure ? "ed-result-viewer-figure" : "ed-result-viewer-table"),
      tabindex:"0", role:"region", "aria-label":title
    }, source.cloneNode(true));
    const close = button("Fermer", () => dialog.close());
    close.setAttribute("autofocus", "");
    const steps = [10, 15, 20, 25, 33, 50, 67, 80, 100, 125, 150, 200, 250, 300, 400];
    let zoom = 100;
    const lower = button("−", () => setZoom(steps.findLast(step => step < zoom)));
    const higher = button("+", () => setZoom(steps.find(step => step > zoom)));
    lower.setAttribute("aria-label", "Zoom arrière");
    higher.setAttribute("aria-label", "Zoom avant");
    const level = element("output", {class:"ed-result-viewer-level", "aria-label":"Niveau de zoom", text:"100 %"});
    const controls = element("div", {class:"ed-result-viewer-zoom"}, lower, level, higher);
    const actions = element("div", {class:"ed-result-viewer-actions"}, controls, close);
    function setZoom(next) {
      const ratio = next / zoom;
      const top = content.scrollTop * ratio, left = content.scrollLeft * ratio;
      zoom = next;
      content.style.setProperty("--ed-result-view-scale", String(zoom / 100));
      level.textContent = zoom + " %";
      lower.disabled = zoom <= steps[0];
      higher.disabled = zoom >= steps.at(-1);
      content.scrollTop = top;
      content.scrollLeft = left;
    }
    if (figure) {
      const fit = button("Voir en entier", () => {
        const fitted = content.clientHeight * source.naturalWidth / (content.offsetWidth * source.naturalHeight);
        if (!Number.isFinite(fitted) || fitted <= 0) return;
        setZoom(Math.max(1, Math.min(100, Math.floor(fitted * 100))));
        content.scrollTop = 0;
        content.scrollLeft = 0;
      });
      actions.insertBefore(fit, close);
    }
    const description = element("div", {class:"ed-citation-viewer-title"}, element("h2", {text:title}));
    if (reference) description.append(element("p", {text:reference}));
    dialog.append(element("header", {}, description, actions), content);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      opener.focus({preventScroll:true});
    }, {once:true});
    opener.closest(".ed-shell").append(dialog);
    dialog.showModal();
    content.querySelector("[data-cited-cell]")?.scrollIntoView({block:"center", inline:"center"});
  }

  function citationLocation(table, {row, column}) {
    const rowLabel = table.rows[row][0].trim();
    const columnLabel = table.headers[column].trim();
    return "Ligne " + (row + 1) + (rowLabel ? " (« " + rowLabel + " »)" : "") +
      ", colonne " + (column + 1) + (columnLabel ? " (« " + columnLabel + " »)" : "");
  }

  function tableVersion(table) {
    if (table.analysisOutput) return outputProvenance(table.analysisOutput);
    const source = table.importedFrom;
    return source ? source.name + " · importé le " + importDateFormat.format(new Date(source.importedAt)) : "Import antérieur · date indisponible";
  }

  function outputProvenance(output) {
    return [output.producerAnalysisId + "/" + output.producerExecutionId, output.producerDate,
      "Export pack " + (output.producerExportPack || "non renseigné")].filter(Boolean).join(" · ");
  }

  function citationButton(citation, label) {
    const {table, value} = citation;
    const title = label + (table.title.trim() ? " · " + table.title.trim() : "");
    const control = button(value, () => {
      const source = tableView(table, table.rows.length, {highlight:citation}).firstElementChild;
      openResultViewer(source, title, control, citationLocation(table, citation) + " · " + tableVersion(table));
    }, "ed-citation-link");
    control.setAttribute("aria-haspopup", "dialog");
    control.setAttribute("aria-label", value + " · voir la cellule dans " + title + " · " + citationLocation(table, citation));
    return control;
  }

  function resultDialog(title, opener, contents, actions, {wide = false, cancelLabel = "Annuler"} = {}) {
    const titleId = wide ? "ed-analysis-outputs-title" : "ed-result-dialog-title";
    const dialog = element("dialog", {class:"ed-result-read-dialog ed-design-preview-dialog " +
      (wide ? "ed-output-dialog" : "ed-citation-dialog"), "aria-labelledby":titleId});
    const cancel = button(cancelLabel, () => dialog.close());
    const body = element("div", {class:"ed-design-preview-dialog-body"}, ...contents,
      element("div", {class:"ed-citation-actions"}, cancel, ...actions));
    dialog.append(element("div", {class:"ed-design-preview-window"},
      element("header", {class:"ed-design-preview-dialog-head"}, element("h2", {id:titleId, text:title})), body));
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (opener.isConnected && !dialog.returnValue) opener.focus({preventScroll:true});
    }, {once:true});
    opener.closest(".ed-shell").append(dialog);
    dialog.showModal();
    return dialog;
  }

  function insertTableValue(session, entry, control, opener, update) {
    const block = entry.item;
    const tables = entry.pieces.filter(piece => piece.kind === "tables");
    const start = control.selectionStart, end = control.selectionEnd;
    const table = element("select", {class:"ed-input"}, ...tables.map((piece, index) =>
      element("option", {value:index, text:resultEntryLabel(piece)})));
    const row = element("select", {class:"ed-input"});
    const column = element("select", {class:"ed-input"});
    const preview = element("p", {class:"ed-citation-value-preview", role:"status"});
    const piece = () => tables[Number(table.value)].item;
    const address = () => ({row:Number(row.value), column:Number(column.value)});
    const insert = button("Insérer", () => {
      const selected = piece();
      const link = address();
      const value = citedValue(selected, link);
      edit(session, () => {
        replaceResultText(block, start, end, value);
        selected.citations = [...(selected.citations ?? []), {start, ...link}];
      });
      control.value = block.text;
      update();
      dialog.close("inserted");
      control.focus();
      control.setSelectionRange(start + value.length, start + value.length);
    }, "ed-primary");
    function updatePreview() {
      const value = citedValue(piece(), address());
      const overLimit = block.text.length - (end - start) + value.length > maxResultText;
      const tooMany = (piece().citations?.length ?? 0) >= maxTableCitations;
      insert.disabled = !usableCitation(value) || overLimit || tooMany;
      preview.textContent = overLimit ? "Cette valeur dépasse la place disponible dans le texte." :
        tooMany ? "Ce tableau contient déjà 100 valeurs liées." :
        usableCitation(value) ? "Valeur à insérer · " + value : "Sélectionnez une cellule renseignée sur une seule ligne.";
    }
    function showTable() {
      row.replaceChildren(...piece().rows.map((values, index) =>
        element("option", {value:index, text:(index + 1) + " · " + values[0].trim().slice(0, 120)})));
      column.replaceChildren(...piece().headers.map((label, index) =>
        element("option", {value:index, text:(index + 1) + " · " + label.trim().slice(0, 120)})));
      row.disabled = !piece().rows.length;
      updatePreview();
    }
    table.addEventListener("change", showTable);
    row.addEventListener("change", updatePreview);
    column.addEventListener("change", updatePreview);
    showTable();
    const named = (label, control) => element("label", {class:"ed-field"}, element("span", {text:label}), control);
    const dialog = resultDialog("Insérer une valeur depuis un tableau", opener,
      [named("Tableau source", table), element("div", {class:"ed-citation-picker"}, named("Ligne de données", row), named("Colonne", column)), preview], [insert]);
  }
  function imageView(piece, {interactive = false, label = "Figure importée"} = {}) {
    if (!safeImage(piece.data)) return element("p", {text:"Figure indisponible."});
    const image = element("img", {class:"ed-figure", src:piece.data, alt:piece.title || label});
    if (!interactive) return image;
    const enlarge = button("", () => openResultViewer(image, piece.title.trim() || label, enlarge), "ed-figure-open");
    enlarge.append(image);
    enlarge.title = "Agrandir le graphique";
    enlarge.setAttribute("aria-haspopup", "dialog");
    enlarge.setAttribute("aria-label", "Agrandir · " + (piece.title.trim() || label));
    return enlarge;
  }
  function importControl(session, block, kind, inMenu) {
    const table = kind === "tables";
    const input = element("input", {type:"file", accept:table ? ".csv,.tsv,text/csv,text/tab-separated-values" : ".png,.jpg,.jpeg,image/png,image/jpeg", hidden:""});
    const label = table ? "Importer un tableau" : "Importer un graphique";
    const description = label + (table ? " CSV ou TSV" : " PNG ou JPEG");
    const control = button(inMenu ? label : "Importer", () => input.click(), inMenu ? "ed-result-menu-command" : "ed-result-quiet");
    control.setAttribute("aria-label", description);
    control.title = description;
    if (!inMenu) control.prepend(element("span", {class:"ed-result-plus", "aria-hidden":"true", text:"+"}));
    input.addEventListener("change", () => {
      const [file] = input.files;
      input.value = "";
      void importPiece(session, block, kind, file);
    });
    return {control, input};
  }

  async function replaceTableFromFile(session, block, entry, file, opener) {
    if (!file || active !== session || session.saving || session.importing || session.busy) return;
    session.importing = true;
    session.form.disabled = true;
    statusMessage(session, "Lecture du tableau…");
    let candidate;
    try {
      candidate = await readResultTable(file);
    } catch (error) {
      statusMessage(session, error.message, true);
    } finally {
      if (active === session) {
        session.importing = false;
        session.form.disabled = false;
      }
    }
    if (active !== session || !candidate || !opener.isConnected) { updateState(session); return; }
    statusMessage(session, "");
    compareTableVersions(session, block, entry, candidate, opener);
  }

  function compareTableVersions(session, block, entry, candidate, opener) {
    const {comparisons, nextBlock} = compareResultTable(block, entry.item, candidate);
    const issue = !nextBlock ? "Certaines cellules sont introuvables ou ambiguës. Vérifiez les en-têtes et les libellés de la première colonne avant de réimporter." :
      nextBlock.text.length > maxResultText ? "Les nouvelles valeurs dépassent la longueur disponible dans le texte." : "";
    const draft = nextBlock && {...session.draft,
      resultBlocks:session.draft.resultBlocks.map(item => item === block ? nextBlock : item)};
    const overLimit = !issue && new Blob([JSON.stringify(reportPayload(session, draft))]).size > maxDocumentBytes;
    const notice = issue || (overLimit ? "Le remplacement porterait le rapport au-delà de 16 Mio." : "");
    const summary = comparisons.length ? tableView({headers:["Cellule actuelle", "Valeur actuelle", "Nouvelle valeur"], rows:
      comparisons.map(citation => {
        const {next} = citation;
        const moved = next && (next.row !== citation.row || next.column !== citation.column);
        const proposed = next ? next.value + (moved ? "\nLigne " + (next.row + 1) + ", colonne " + (next.column + 1) : "") : "À vérifier";
        return [citationLocation(entry.item, citation), citation.value, proposed];
      })},
    comparisons.length, {label:"Comparaison des valeurs liées"}) : element("p", {text:"Ce tableau ne contient aucune valeur liée dans le texte."});
    const versions = element("dl", {class:"ed-citation-versions"},
      element("dt", {text:"Tableau actuel"}), element("dd", {text:tableVersion(entry.item)}),
      element("dt", {text:"Nouveau tableau"}), element("dd", {text:[candidate.title, tableVersion(candidate)].filter(Boolean).join(" · ")}));
    const apply = button("Appliquer le remplacement", () => {
      dialog.close("replaced");
      edit(session, () => {
        block.text = nextBlock.text;
        for (const [index, table] of block.tables.entries()) Object.assign(table, nextBlock.tables[index]);
      });
      session.message = "Tableau remplacé. Enregistrez la nouvelle version pour la soumettre à relecture.";
      render(session);
      session.form.querySelector("#" + entry.id + " summary")?.focus({preventScroll:true});
    }, "ed-primary");
    const detach = entry.item.analysisOutput && !candidate.analysisOutput ?
      " L’import d’un fichier retire la référence à la sortie de Protocoles. Renseignez la source du nouveau fichier dans le bloc." : "";
    const dialog = resultDialog("Comparer les versions du tableau", opener,
      [element("p", {class:"ed-citation-file-title", text:resultEntryLabel(entry)}), versions, summary,
        element("p", {class:notice ? "ed-error" : "ed-hint", text:notice || "Les valeurs liées seront actualisées dans le texte. Après enregistrement, la nouvelle version devra être relue." + detach})],
      notice ? [] : [apply]);
  }

  function openAnalysisOutputs(session, opener, block = null, replacement = null) {
    const title = replacement ? "Remplacer depuis les sorties de l’analyse" : "Ajouter depuis les sorties de l’analyse";
    const blocks = session.draft.resultBlocks;
    const search = element("input", {type:"search", class:"ed-input", placeholder:"Rechercher par titre ou référence", autofocus:""});
    const choices = element("fieldset", {class:"ed-output-list", "aria-label":"Sorties disponibles"});
    const selection = element("aside", {class:"ed-output-selection", "aria-label":"Provenance de la pièce"});
    const execution = element("p", {class:"ed-output-execution"});
    const status = element("p", {class:"ed-hint ed-output-status", role:"status", text:"Chargement des sorties…"});
    const current = session.resultView.current;
    const initialBlock = block ?? blocks.find(item => item === current || item.tables.includes(current) || item.figures.includes(current));
    const destination = element("select", {class:"ed-input"}, ...blocks.map((item, index) => element("option", {
      value:index, text:resultGroups.get(item.group) + " · " + (item.title.trim() || "Bloc " + (index + 1))
    })));
    if (initialBlock) destination.value = String(blocks.indexOf(initialBlock));
    const targetField = replacement ? "" : blocks.length ? element("label", {class:"ed-field ed-output-target"},
      element("span", {text:"Bloc de destination"}), destination) : element("p", {class:"ed-hint", text:"La pièce sera ajoutée à un nouveau bloc de résultats."});
    const abort = new AbortController();
    const query = new URLSearchParams({projectId:session.project.id, analysisId:session.analysis.id});
    let run, selected;
    let pending = false;
    const targetBlock = () => blocks[Number(destination.value)];
    const apply = button(replacement ? "Comparer les tableaux" : "Ajouter au bloc", async () => {
      if (!selected || pending || !dialog.open) return;
      pending = true;
      updateSelection();
      const object = selected;
      const target = targetBlock();
      const request = new URLSearchParams(query);
      request.set("executionId", run.id);
      request.set("objectId", object.id);
      try {
        const {kind, piece} = await window.api("/api/analysis-outputs?" + request, {signal:abort.signal});
        if (!dialog.open || active !== session) return;
        if (kind !== object.kind || piece?.analysisOutput?.id !== object.id || piece.analysisOutput.executionId !== run.id) {
          throw Error("Cette sortie a changé. Rouvrez le sélecteur pour actualiser la liste.");
        }
        if (replacement) {
          dialog.close("selected");
          compareTableVersions(session, block, replacement, piece, opener);
        } else {
          const result = target ?? {...emptyResult(), title:piece.title.slice(0, maxResultTitle)};
          addResultPiece(session, result, kind, piece, dialog);
        }
      } catch (error) {
        if (dialog.open && active === session) status.textContent = error.message;
      } finally {
        pending = false;
        if (dialog.open && active === session) updateSelection();
      }
    }, "ed-primary");
    apply.disabled = true;

    function updateSelection() {
      search.disabled = choices.disabled = destination.disabled = pending;
      const target = targetBlock();
      const duplicate = selected && target?.[selected.kind].some(item => item.analysisOutput?.id === selected.id &&
        (!replacement || item !== replacement.item));
      apply.disabled = !selected || pending || duplicate;
      selection.replaceChildren(element("h3", {text:"Provenance"}), selected ? element("dl", {},
        element("dt", {text:"Pièce"}), element("dd", {text:selected.reference || selected.id}),
        element("dt", {text:"Calcul source"}), element("dd", {text:outputProvenance(selected)}),
        duplicate ? element("dd", {class:"ed-hint", text:"Cette sortie figure déjà dans le bloc de destination."}) : "") :
        element("p", {class:"ed-hint", text:"Sélectionnez une pièce pour vérifier sa source."}));
    }

    function showChoices() {
      const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
      const words = normalize(search.value.trim()).split(/\s+/);
      const items = (run?.items ?? []).filter(item => (!replacement || item.kind === "tables") &&
        words.every(word => normalize([item.title, item.reference, item.id, item.kind === "tables" ? "tableau" : "graphique"].join(" ")).includes(word)));
      if (!items.includes(selected)) selected = null;
      choices.replaceChildren(...items.map(item => {
        const input = element("input", {type:"radio", name:"ed-analysis-output"});
        input.checked = item === selected;
        input.addEventListener("change", () => { selected = item; updateSelection(); });
        const label = (item.kind === "tables" ? "Tableau" : "Graphique") + (item.number ? " " + item.number : "");
        return element("label", {class:"ed-output-choice"}, input, element("span", {},
          element("small", {text:label}), element("strong", {text:item.title})));
      }));
      status.textContent = items.length ? items.length + (items.length === 1 ? " pièce disponible" : " pièces disponibles") :
        run?.items.length && search.value.trim() ? "Aucune sortie ne correspond à la recherche." :
          "Aucune pièce compatible n’est déclarée. L’import de fichiers reste disponible dans les blocs.";
      updateSelection();
    }

    const dialog = resultDialog(title, opener, [execution,
      element("label", {class:"ed-field"}, element("span", {text:"Rechercher une sortie"}), search),
      status, element("div", {class:"ed-output-layout"}, choices, selection), targetField], [apply], {wide:true});
    dialog.addEventListener("close", () => abort.abort(), {once:true});
    search.addEventListener("input", () => { if (run) showChoices(); });
    destination.addEventListener("change", updateSelection);
    updateSelection();
    window.api("/api/analysis-outputs?" + query, {signal:abort.signal}).then(({executions, linked}) => {
      if (!dialog.open || active !== session) return;
      run = executions.find(item => item.current);
      if (!run) {
        status.textContent = linked ? "Cette analyse n’a pas encore de production déclarée." : "Cette analyse est indépendante de Protocoles.";
        return;
      }
      execution.textContent = ["Exécution " + run.id, run.date, run.version && "Rapport " + run.version,
        "Export pack " + (run.exportPack || "non renseigné")].filter(Boolean).join(" · ");
      showChoices();
    }).catch(error => {
      if (dialog.open && active === session) status.textContent = error.message;
    });
  }

  function resultEntries(session) {
    const counts = {tables:0, figures:0};
    const states = session.resultView.states;
    function entry(item, id, label, type) {
      if (!states.has(item)) states.set(item, {folded:false});
      return {item, id, label, type, state:states.get(item), links:[], branches:[]};
    }
    return session.draft.resultBlocks.map((block, index) => {
      const id = "ed-result-block-" + (index + 1);
      const section = entry(block, id, "Bloc de résultats " + (index + 1), "bloc");
      section.state.outline ??= index === 0;
      section.pieces = ["tables", "figures"].flatMap(kind => {
        const table = kind === "tables";
        return block[kind].map((piece, index) => ({
          ...entry(piece, id + "-" + kind + "-" + (index + 1),
            (table ? "Tableau " : "Figure ") + (++counts[kind]), table ? "tableau" : "graphique"),
          kind, index
        }));
      });
      return section;
    });
  }

  function resultEntryLabel(entry) {
    const title = entry.item.title.trim();
    if (entry.type === "bloc") return title || entry.label;
    return title ? entry.label + " · " + title : entry.label;
  }

  function updateResultLinks(entry) {
    const label = resultEntryLabel(entry);
    for (const link of entry.links) {
      link.firstElementChild.textContent = label;
      link.title = label;
    }
    for (const {control, children} of entry.branches) {
      const open = entry.state.outline;
      control.setAttribute("aria-expanded", String(open));
      control.setAttribute("aria-label", (open ? "Masquer" : "Afficher") + " les pièces de « " + label + " »");
      children.hidden = !open;
    }
  }

  function selectResult(session, entry) {
    if (session.resultView.current === entry.item) return;
    session.resultView.current = entry.item;
    for (const node of session.form.querySelectorAll("[data-result-current]")) node.removeAttribute("data-result-current");
    for (const link of session.refs.sheet.querySelectorAll(".ed-result-outline-link[aria-current]")) link.removeAttribute("aria-current");
    entry.target.setAttribute("data-result-current", "");
    for (const link of entry.links) link.setAttribute("aria-current", "location");
  }

  function setResultFold(entry, folded) {
    entry.state.folded = folded;
    entry.content.hidden = folded;
    entry.control.setAttribute("aria-expanded", String(!folded));
    const label = folded ? "Déplier" : "Replier";
    if (entry.kind) entry.control.textContent = label;
    entry.control.setAttribute("aria-label", label + " le " + entry.type);
    if (entry.summary) entry.summary.hidden = !folded;
  }

  function resultFoldControl(entry, onToggle) {
    entry.control = button("", () => {
      setResultFold(entry, !entry.state.folded);
      onToggle?.();
    }, entry.kind ? "ed-result-menu-command" : "ed-result-icon ed-result-block-toggle");
    if (!entry.kind) entry.control.append(element("span", {class:"ed-result-chevron", "aria-hidden":"true"}));
    entry.control.setAttribute("aria-controls", entry.content.id);
    setResultFold(entry, entry.state.folded);
    return entry.control;
  }

  function resultMenu(label, commands, caption = "⋯") {
    const triggerClass = caption === "⋯" ? "ed-result-icon" : "ed-button ed-result-quiet ed-result-group-trigger";
    const trigger = element("summary", {class:triggerClass + " ed-result-menu-trigger", "aria-label":label, text:caption});
    const actions = element("div", {class:"ed-result-menu-actions"}, ...commands);
    const menu = element("details", {class:"ed-result-menu"}, trigger, actions);
    function close() {
      menu.open = false;
      trigger.focus({preventScroll:true});
    }
    trigger.addEventListener("click", event => {
      if (trigger.closest("fieldset")?.disabled) event.preventDefault();
    });
    actions.addEventListener("click", event => {
      if (event.target.closest("button")) close();
    }, {capture:true});
    menu.addEventListener("keydown", event => {
      if (event.key !== "Escape" || !menu.open) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    return menu;
  }

  document.addEventListener("click", event => {
    for (const menu of active?.form?.querySelectorAll(".ed-result-menu[open]") ?? []) {
      if (!menu.contains(event.target)) menu.open = false;
    }
  });

  function pieceSourceEditor(session, entry) {
    const piece = entry.item;
    const summary = element("summary", {text:"Source et repère"});
    function updateSummary() {
      summary.textContent = piece.source && piece.sourceLocator ? "Source et repère renseignés" :
        piece.source || piece.sourceLocator ? "Source ou repère à compléter" : "Source et repère";
    }
    const fields = [
      ["source", "Source de la pièce", "Référence ou URL"],
      ["sourceLocator", "Repère dans la source", "Table, page, cellule ou objet"]
    ].map(([key, label, placeholder]) => field(label, piece[key], value => {
      edit(session, () => {
        const cleanValue = value.trim();
        if (cleanValue) piece[key] = cleanValue;
        else delete piece[key];
      });
      updateSummary();
    }, {max:512, placeholder}));
    const details = element("details", {class:"ed-result-piece-source"}, summary,
      element("div", {class:"ed-result-reperes-fields"}, ...fields));
    details.open = entry.state.sourceOpen ?? false;
    details.addEventListener("toggle", () => { entry.state.sourceOpen = details.open; });
    updateSummary();
    return details;
  }

  function resultPiece(session, block, entry) {
    const {item:piece, kind, index, label} = entry;
    const table = kind === "tables";
    const content = table ? tableView(piece, piece.rows.length, {interactive:true, label}) : imageView(piece, {interactive:true, label});
    const figure = table ? null : content.querySelector("img");
    entry.content = element("div", {id:entry.id + "-content", class:"ed-result-piece-content"}, content, pieceSourceEditor(session, entry));
    const caption = field("Légende", piece.title, value => edit(session, () => {
      piece.title = value;
      if (table) content.setAttribute("aria-label", value || label);
      else if (figure) {
        figure.alt = value || label;
        content.setAttribute("aria-label", "Agrandir · " + (value.trim() || label));
      }
      updateResultLinks(entry);
    }), {placeholder:"Ajouter une légende"});
    caption.firstElementChild.classList.add("sr-only");
    const input = table && session.original.resultCellCitations ?
      element("input", {type:"file", accept:".csv,.tsv,text/csv,text/tab-separated-values", hidden:""}) : null;
    const reimport = input ? [button("Réimporter le tableau…", () => input.click(), "ed-result-menu-command")] : [];
    if (table && session.original.analysisOutputPicker && session.original.sourceId) {
      const replace = button("Remplacer depuis les sorties de l’analyse", () =>
        openAnalysisOutputs(session, menu.querySelector("summary"), block, entry), "ed-result-menu-command");
      replace.setAttribute("aria-haspopup", "dialog");
      reimport.push(replace);
    }
    const menu = resultMenu("Options · " + label, [resultFoldControl(entry), ...reimport, button("Retirer", () => {
          const warning = piece.citations?.length ? " Les valeurs resteront dans le texte et leurs liens seront retirés." : "";
          if (!window.confirm("Retirer " + label.toLowerCase() + " du bloc ?" + warning)) return;
          edit(session, () => { block[kind].splice(index, 1); });
          render(session);
          focusResultBlock(session, session.draft.resultBlocks.indexOf(block));
        }, "ed-result-menu-command ed-result-danger")]);
    input?.addEventListener("change", () => {
      const [file] = input.files;
      input.value = "";
      void replaceTableFromFile(session, block, entry, file, menu.querySelector("summary"));
    });
    const pieceNode = element("div", {id:entry.id, class:"ed-piece", role:"group", "aria-label":label, tabindex:"-1"},
      element("div", {class:"ed-result-piece-header"}, element("strong", {text:label}), caption, menu), entry.content, input || "");
    entry.target = pieceNode;
    if (session.resultView.current === piece) pieceNode.setAttribute("data-result-current", "");
    pieceNode.addEventListener("focusin", () => selectResult(session, entry));
    return pieceNode;
  }

  function focusResultBlock(session, index, selector = "input") {
    session.showChapterTab?.("content");
    session.form.querySelectorAll(".ed-result-block-header")[index]?.querySelector(selector)?.focus();
  }

  const resultTabKinds = [["text", "Texte"], ["tables", "Tableau"], ["figures", "Graphique"]];
  function editorTabs(id, contents, initial, {onChange, focusPanel = false, tools = {}, counts = {},
    kinds = resultTabKinds, label = "Type de résultat", panelClass = "ed-result-tab-panel"} = {}) {
    const tabs = element("div", {class:"ed-result-tabs", role:"tablist", "aria-label":label});
    const views = kinds.filter(([kind]) => contents[kind]).map(([kind, label]) => {
      const tabId = id + "-tab-" + kind;
      const panel = element("div", {id:tabId + "-panel", class:panelClass, role:"tabpanel",
        "aria-labelledby":tabId}, contents[kind]);
      if (focusPanel) panel.tabIndex = 0;
      const tab = button(label, () => {
        showTab(kind);
        tab.focus();
      }, "ed-result-tab");
      tab.id = tabId;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panel.id);
      const count = counts[kind];
      if (count) {
        tab.setAttribute("aria-label", label + " (" + count + ")");
        tab.append(element("span", {class:"ed-result-tab-count", "aria-hidden":"true", text:count}));
      }
      tabs.append(tab);
      return {kind, tab, panel, tool:tools[kind]};
    });

    function showTab(kind) {
      if (!views.some(view => view.kind === kind)) return;
      for (const view of views) {
        const selected = view.kind === kind;
        view.tab.setAttribute("aria-selected", String(selected));
        view.tab.tabIndex = selected ? 0 : -1;
        view.panel.hidden = !selected;
        if (view.tool) view.tool.hidden = !selected;
      }
      onChange?.(kind);
    }
    showTab(views.find(view => view.kind === initial)?.kind ?? views[0].kind);

    tabs.addEventListener("keydown", event => {
      const index = views.findIndex(view => view.tab === event.target);
      if (index === -1 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const nextIndex = {
        ArrowLeft:(index + views.length - 1) % views.length,
        ArrowRight:(index + 1) % views.length,
        Home:0, End:views.length - 1
      }[event.key];
      if (!Number.isInteger(nextIndex)) return;
      event.preventDefault();
      const {kind, tab} = views[nextIndex];
      showTab(kind);
      tab.focus();
    });
    const controls = Object.values(tools);
    const bar = controls.length ? element("div", {class:"ed-result-tab-bar"}, tabs, ...controls) : tabs;
    return {showTab, nodes:[bar, ...views.map(view => view.panel)]};
  }

  function resultSourceHref(value) {
    if (!/^https?:\/\/[^\s]+$/i.test(value || "")) return null;
    try { return new URL(value).hostname ? value : null; }
    catch { return null; }
  }

  function retainedResultContext(report, reperes) {
    const normalized = value => value?.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
    return legacyResultContextFields.filter(([key, , , section, fields]) => {
      const local = normalized(reperes[key]);
      if (!local || (key === "question" && reperes.objectiveRef === "objective")) return false;
      const prepared = chapterFields(report, section);
      const references = [report.sections[section], ...fields.map(field => prepared[field])];
      return !references.some(value => normalized(value) === local);
    });
  }

  function repeatedResultFields(reperes, output) {
    const pairs = {source:output?.sourceUrl, coverage:output?.status};
    if (output?.status === "present") Object.assign(pairs, {
      sourceLocator:output.evidence, estimate:output.estimate, denominators:output.denominator});
    if (["missing", "notApplicable"].includes(output?.status)) pairs.coverageReason = output.reason;
    return new Set(Object.entries(pairs).filter(([key, value]) =>
      value != null && String(value).trim() && String(value).trim() === reperes[key]?.trim()).map(([key]) => key));
  }

  function resultReperesEditor(session, entry) {
    const block = entry.item;
    const linkedOutputs = session.draft.studyStructure?.outputs ?? [];
    const linked = linkedOutputs.find(output => output._id === block.reperes.studyOutputId);
    const repeated = repeatedResultFields(block.reperes, linked);
    const source = element("a", {class:"ed-result-source-link", target:"_blank", rel:"noopener noreferrer",
      text:"Ouvrir la source"});
    const overview = element("span", {class:"ed-result-reperes-overview", "aria-hidden":"true"});
    function updateOverview() {
      const {coverage, denominators, estimate, missing, source} = block.reperes;
      const detail = [denominators, estimate].filter(Boolean).join(" · ") || missing || source;
      overview.textContent = [resultCoverageLabels.get(coverage), detail].filter(Boolean).join(" · ");
      overview.hidden = !overview.textContent;
    }
    function updateSource() {
      const href = resultSourceHref(block.reperes.source);
      if (href) source.setAttribute("href", href);
      else source.removeAttribute("href");
      source.hidden = !href;
    }
    function setReperes(update) {
      edit(session, () => { block.reperes = cleanResultReperes({...block.reperes, ...update}); });
      updateOverview();
      updateSource();
    }
    const sourcePlaceholders = {source:"Référence, fichier ou URL", sourceLocator:"Ex. Tableau 2, ligne « Total »"};
    const fields = resultRepereFields.filter(([key]) => !linked || key === "missing" || (block.reperes[key] && !repeated.has(key)))
      .map(([key, label, max]) => {
      const long = key === "estimate";
      const control = field(label, block.reperes[key], value => setReperes({[key]:value}),
        {max, area:long, rows:2, placeholder:sourcePlaceholders[key]});
      if (long) control.classList.add("ed-result-repere-wide");
      return key === "source" ? element("div", {class:"ed-result-source-field"}, control, source) : control;
    });
    const retained = retainedResultContext(session.draft, block.reperes);
    const previousDetails = retained.length ? element("details", {class:"ed-result-counts ed-result-repere-wide"},
      element("summary", {text:"Précisions déjà saisies pour ce résultat"}),
      element("div", {class:"ed-result-reperes-fields"}, ...retained.map(([key, label, max]) =>
        field(label, block.reperes[key], value => setReperes({[key]:value}), {max, area:true, rows:2})))) : "";
    const reason = field("Motif", block.reperes.coverageReason, value => setReperes({coverageReason:value}),
      {max:320, placeholder:"Pourquoi le résultat manque ou ne s’applique pas"});
    reason.hidden = !["missing", "notApplicable"].includes(block.reperes.coverage);
    const coverage = element("select", {class:"ed-input"},
      element("option", {value:"", text:"À vérifier"}),
      ...Array.from(resultCoverageLabels, ([value, text]) => element("option", {value, text})));
    coverage.value = block.reperes.coverage ?? "";
    coverage.addEventListener("change", () => {
      setReperes({coverage:coverage.value});
      reason.hidden = !["missing", "notApplicable"].includes(coverage.value);
    });
    const coverageField = element("label", {class:"ed-field"}, element("span", {text:"Couverture du résultat"}), coverage);
    const availableOutputs = linkedOutputs.filter(output => output._id === block.reperes.studyOutputId ||
      !session.draft.resultBlocks.some(other => other.reperes.studyOutputId === output._id));
    const studyOutput = availableOutputs.length || block.reperes.studyOutputId ? element("select", {class:"ed-input", "data-study-output":""},
      element("option", {value:"", text:"Aucune sortie structurée associée"}),
      ...availableOutputs.map(output => element("option", {value:output._id, text:output.name || "Sortie à nommer"}))) : null;
    if (studyOutput) {
      const current = block.reperes.studyOutputId;
      if (current && !availableOutputs.some(output => output._id === current)) {
        studyOutput.append(element("option", {value:current, text:"Référence à revoir"}));
      }
      studyOutput.value = current || "";
      studyOutput.addEventListener("change", () => {
        setReperes({studyOutputId:studyOutput.value});
        render(session);
        document.getElementById(entry.id)?.querySelector("[data-study-output]")?.focus();
      });
    }
    const outputField = studyOutput ? element("label", {class:"ed-field"},
      element("span", {text:"Sortie structurée associée"}), studyOutput) : "";
    const counts = [
      ["reportedCount", "Effectif cité dans le texte"],
      ["referenceCount", "Même effectif dans la sortie"]
    ].map(([key, label]) => {
      const control = field(label, block.reperes[key], value => setReperes({[key]:value}), {max:16});
      control.lastElementChild.inputMode = "numeric";
      return control;
    });
    const compare = element("details", {class:"ed-result-counts ed-result-repere-wide"},
      element("summary", {text:"Vérifier un effectif"}),
      element("p", {class:"ed-hint", text:"Comparez le même effectif pour la même population et la même unité. Indiquez la ligne ou la cellule dans le repère de la source."}),
      element("div", {class:"ed-result-reperes-fields"}, ...counts));
    compare.open = entry.state.countsOpen ?? Boolean(block.reperes.reportedCount || block.reperes.referenceCount);
    compare.addEventListener("toggle", () => { entry.state.countsOpen = compare.open; });
    updateOverview();
    updateSource();
    const details = element("details", {class:"ed-result-reperes-editor"},
      element("summary", {}, element("span", {text:"Précisions du résultat"}), overview,
        element("span", {class:"ed-result-chevron", "aria-hidden":"true"})),
      element("div", {class:"ed-result-reperes-fields"}, outputField, ...fields,
        !linked || (block.reperes.coverage && !repeated.has("coverage")) ? coverageField : "",
        !linked || (block.reperes.coverageReason && !repeated.has("coverageReason")) ? reason : "",
        !linked || block.reperes.reportedCount || block.reperes.referenceCount ? compare : "", previousDetails));
    details.open = entry.state.reperesOpen ?? false;
    details.addEventListener("toggle", () => { entry.state.reperesOpen = details.open; });
    return details;
  }

  function resultBlockContent(session, entry) {
    const block = entry.item;
    const citations = element("div", {class:"ed-result-citations"});
    const tableEntries = entry.pieces.filter(piece => piece.kind === "tables");
    function refreshCitations() {
      const links = blockCitations(block);
      citations.hidden = !links.length;
      citations.replaceChildren(element("span", {text:"Valeurs liées"}),
        ...links.map(link => citationButton(link, tableEntries[link.index].label)));
    }
    let beforeInput;
    const text = field("Texte du résultat", block.text, value => {
      edit(session, () => editResultText(block, value, beforeInput));
      beforeInput = undefined;
      refreshCitations();
    },
      {area:true, rows:4, max:maxResultText, placeholder:"Décrivez le résultat en citant les effectifs ou l’incertitude utile."});
    const control = text.lastElementChild;
    control.addEventListener("beforeinput", () => { beforeInput = [control.selectionStart, control.selectionEnd]; });
    text.firstElementChild.classList.add("sr-only");
    const contents = {text:document.createDocumentFragment()};
    contents.text.append(text);
    if (tableEntries.length && session.original.resultCellCitations) {
      const insert = button("Insérer une valeur depuis un tableau", () =>
        insertTableValue(session, entry, control, insert, refreshCitations), "ed-result-quiet");
      insert.setAttribute("aria-haspopup", "dialog");
      refreshCitations();
      contents.text.append(element("div", {class:"ed-result-citation-tools"}, insert, citations));
    }
    if (tableEntries.length && !session.original.resultCellCitations) {
      contents.text.append(element("p", {class:"ed-hint", text:"Relancez le serveur Analyses pour insérer des valeurs liées."}));
    }
    if (block.reperes.studyOutputId) contents.text.append(element("div", {class:"ed-result-linked-output",
      "data-linked-output":block.reperes.studyOutputId}));
    contents.text.append(resultReperesEditor(session, entry));
    const tools = {}, counts = {};
    const menuImports = [], inputs = [];
    for (const kind of ["tables", "figures"]) {
      counts[kind] = block[kind].length;
      const inMenu = !counts[kind];
      const {control, input} = importControl(session, block, kind, inMenu);
      inputs.push(input);
      if (inMenu) menuImports.push(control);
      else {
        contents[kind] = document.createDocumentFragment();
        tools[kind] = element("div", {class:"ed-result-tab-tools"}, control);
      }
    }
    for (const piece of entry.pieces) contents[piece.kind].append(resultPiece(session, block, piece));
    const {showTab, nodes} = editorTabs(entry.id, contents, entry.state.tab ?? "text", {
      onChange:kind => { entry.state.tab = kind; }, tools, counts
    });
    entry.showTab = showTab;
    return {body:element("div", {id:entry.id + "-content", class:"ed-result-block-body"}, ...nodes, ...inputs), menuImports};
  }

  function resultsEditor(session, results) {
    const blocks = session.draft.resultBlocks;
    function addBlock(group) {
      const block = emptyResult(group);
      edit(session, () => {
        blocks.push(block);
        orderResultBlocks(blocks);
      });
      render(session);
      focusResultBlock(session, blocks.indexOf(block));
    }
    const add = button("Ajouter un bloc", () => addBlock("primary"), "ed-result-add");
    add.prepend(element("span", {class:"ed-result-plus", "aria-hidden":"true", text:"+"}));
    add.disabled = blocks.length >= maxResultBlocks;
    const options = [...resultGroups].slice(1).map(([group, label]) => {
      const control = button(label, () => addBlock(group), "ed-result-menu-command");
      control.disabled = add.disabled;
      return control;
    });
    const guidance = "Résultat secondaire ou de sensibilité";
    const addGroup = resultMenu(guidance, options, guidance);
    const fromOutputs = button("Ajouter depuis les sorties de l’analyse", () => openAnalysisOutputs(session, fromOutputs), "ed-result-quiet");
    fromOutputs.setAttribute("aria-haspopup", "dialog");
    const linked = Boolean(session.original.sourceId);
    const outputsEnabled = session.original.analysisOutputPicker && linked;
    const toolbar = element("div", {class:"ed-results-toolbar"}, outputsEnabled ? fromOutputs : "", addGroup, add);
    const area = element("div", {class:"ed-results-blocks"}, toolbar);
    if (linked && !outputsEnabled) {
      area.append(element("p", {class:"ed-hint", text:"Relancez le serveur Analyses pour accéder aux sorties de Protocoles."}));
    }
    if (!blocks.length && !results.legacy) {
      area.append(element("p", {class:"ed-hint", text:"Ajoutez un bloc pour présenter un résultat et ses pièces."}));
    }
    results.updateBulk = () => { bulk.textContent = results.entries.every(entry => entry.state.folded) ? "Tout déplier" : "Tout replier"; };
    const bulk = button("", () => {
      const fold = results.entries.some(entry => !entry.state.folded);
      for (const entry of results.entries) {
        setResultFold(entry, fold);
        if (!fold) for (const piece of entry.pieces) setResultFold(piece, false);
      }
      results.updateBulk();
      if (fold) bulk.scrollIntoView?.({block:"nearest"});
    }, "ed-result-quiet");
    if (blocks.length) toolbar.prepend(bulk);
    results.updateBulk();
    const groups = new Map();
    for (const [index, entry] of results.entries.entries()) {
      const block = entry.item;
      const section = element("section", {id:entry.id, class:"ed-result-block", "aria-label":resultEntryLabel(entry), tabindex:"-1"});
      entry.target = section;
      if (session.resultView.current === block) section.setAttribute("data-result-current", "");
      section.addEventListener("focusin", event => {
        if (!event.target.closest(".ed-piece")) selectResult(session, entry);
      });
      const title = field("Titre du bloc", block.title, value => edit(session, () => {
        block.title = value;
        section.setAttribute("aria-label", resultEntryLabel(entry));
        updateResultLinks(entry);
      }), {max:maxResultTitle, placeholder:"Titre du bloc"});
      title.firstElementChild.classList.add("sr-only");
      const moves = [[-1, "Monter le bloc"], [1, "Descendre le bloc"]].map(([step, label]) => {
        const next = index + step;
        const control = button(label, () => {
          edit(session, () => { [blocks[index], blocks[next]] = [blocks[next], blocks[index]]; });
          render(session);
          focusResultBlock(session, next, ".ed-result-menu-trigger");
        }, "ed-result-menu-command");
        control.disabled = blocks[next]?.group !== block.group;
        return control;
      });
      const placements = [...resultGroups].filter(([group]) => group !== block.group).map(([group, label]) =>
        button("Déplacer vers « " + label + " »", () => {
          edit(session, () => {
            blocks.splice(index, 1);
            block.group = group;
            blocks.push(block);
            orderResultBlocks(blocks);
          });
          render(session);
          focusResultBlock(session, blocks.indexOf(block), ".ed-result-menu-trigger");
        }, "ed-result-menu-command"));
      const remove = button("Retirer le bloc", () => {
        if (hasResult(block) && !window.confirm("Retirer ce bloc et ses pièces du rapport ?")) return;
        edit(session, () => { blocks.splice(index, 1); });
        render(session);
        if (blocks.length) focusResultBlock(session, Math.min(index, blocks.length - 1));
        else session.form.querySelector(".ed-result-add")?.focus();
      }, "ed-result-menu-command ed-result-danger");
      const {body, menuImports} = resultBlockContent(session, entry);
      if (outputsEnabled) {
        const fromBlock = button("Ajouter depuis les sorties de l’analyse", () =>
          openAnalysisOutputs(session, fromBlock.closest("details").querySelector("summary"), block), "ed-result-menu-command");
        fromBlock.setAttribute("aria-haspopup", "dialog");
        menuImports.unshift(fromBlock);
      }
      entry.content = body;
      const counts = [[block.tables.length, "tableau", "tableaux"], [block.figures.length, "figure", "figures"]]
        .filter(([count]) => count > 0).map(([count, singular, plural]) => count + " " + (count === 1 ? singular : plural));
      if (counts.length) entry.summary = element("small", {class:"ed-result-block-summary", text:counts.join(" · ")});
      const fold = resultFoldControl(entry, results.updateBulk);
      const menu = resultMenu("Options du bloc", [...menuImports, ...moves, ...placements, remove]);
      const preview = button("Lire ce résultat", () => openResultReadback(session, entry, preview), "ed-result-read-button");
      preview.setAttribute("aria-haspopup", "dialog");
      preview.append(element("span", {"aria-hidden":"true", text:"↗"}));
      const header = element("header", {class:"ed-result-block-header"}, title);
      if (entry.summary) header.append(entry.summary);
      header.append(element("div", {class:"ed-result-block-actions"}, preview, fold, menu));
      const ctx = window.studyEditor?.context(session.draft);
      const output = ctx?.get("outputs", block.reperes.studyOutputId);
      const analysis = output?._id && ctx.get("analyses", window.studyOutputAnalysis(output, ctx));
      if (analysis?._id) {
        const method = button(analysis.name || "Fiche d’analyse", () => visitStudyReference(session, "analyses", analysis._id), "ed-method-link");
        header.append(element("p", {class:"ed-result-analysis"}, "Analyse · ", method));
      }
      section.append(header, entry.content);
      if (!groups.has(block.group)) {
        const id = "ed-result-" + block.group;
        const group = element("section", {class:"ed-result-group", "aria-labelledby":id},
          element("h2", {id, class:"ed-result-group-title", text:resultGroups.get(block.group)}));
        groups.set(block.group, group);
        area.append(group);
      }
      groups.get(block.group).append(section);
    }
    if (results.legacy) {
      area.append(element("section", {id:"ed-result-legacy", class:"ed-result-group", tabindex:"-1", "aria-labelledby":"ed-result-legacy-title"},
        element("h2", {id:"ed-result-legacy-title", class:"ed-result-group-title", text:"Analyses complémentaires"}),
        analysisTemplateTabs(session, "comparaisons").contents.content));
    }
    return area;
  }

  function referenceText(session) {
    const report = session.history || session.original;
    return [report.projectShortId || session.project.shortId, report.shortId || session.analysis.shortId].filter(Boolean).join(" / ");
  }
  function appliedPlan(session) {
    const report = session.history || session.original;
    if (!session.history && session.draft.applyReferencePlan) return report.reportPlan;
    return "appliedReportPlan" in report ? report.appliedReportPlan : report.reportPlan;
  }
  function protocolReferences(session) {
    const report = session.history || session.original;
    const protocol = appliedPlan(session)?.protocol;
    const result = [];
    const reference = protocol?.reference || session.project.protocolId;
    if (reference) result.push(["Référence institutionnelle", reference]);
    const version = [protocol?.acronym, protocol?.version && "version " + protocol.version, protocol?.date].filter(Boolean);
    if (version.length) result.push(["Protocole appliqué", version.join(" · ")]);
    else if (report.reportPlan?.protocol?.version) result.push(["Protocole appliqué", "Version non documentée"]);
    if (report.sourceId) result.push(["Analyse dans Protocoles", report.sourceId]);
    return result;
  }
  function commonContext(report, editing = false, heading = "h2") {
    const fragment = document.createDocumentFragment();
    for (const [group, label] of contextGroups) {
      const rows = (report.reportContext?.[group] || []).filter(row => row.value?.trim());
      if (!rows.length && !editing) continue;
      const section = element("section", {class:"ed-common-group"}, element(heading, {text:label}));
      const protocolUnavailable = editing && group === "protocol" && report.protocolUnavailable;
      if (protocolUnavailable) {
        const message = rows.length ? "Le catalogue de Protocoles est indisponible. Ces valeurs proviennent de la dernière version enregistrée." :
          "Le catalogue de Protocoles est indisponible. Aucune valeur du protocole n’a encore été enregistrée dans ce rapport.";
        section.append(element("p", {class:"ed-hint", text:message}));
      }
      if (rows.length) {
        const list = element("dl", {});
        for (const row of rows) {
          list.append(element("dt", {text:row.label}), element("dd", {text:row.value}));
        }
        section.append(list);
      } else if (!protocolUnavailable) {
        section.append(element("p", {class:"ed-hint", text:group === "protocol" ?
          "Aucune rubrique de protocole renseignée dans la trame." : "Aucune rubrique de projet renseignée dans la trame."}));
      }
      fragment.append(section);
    }
    return fragment;
  }
  function versionText(session) {
    const shown = session.history || session.original;
    if (!shown.revision) return "Brouillon";
    const version = "Version " + revisionLabel(shown.revision);
    if (!session.history && needsVersion(session)) return "Brouillon · depuis la " + version.toLowerCase();
    return version + (shown.review ? " · Relu pour diffusion" : " · À relire");
  }
  function savedTime(session) {
    const {savedAt} = session.history || session.original;
    if (!savedAt) return null;
    const instant = new Date(savedAt);
    if (!Number.isFinite(instant.getTime())) return null;
    return element("time", {datetime:savedAt, text:savedDateFormat.format(instant)});
  }
  function versionPicker(session) {
    const latest = session.original.revision;
    const dirty = needsVersion(session);
    if (!latest || (latest === 1 && !dirty)) return null;
    const select = element("select", {});
    const current = dirty ? "Brouillon en cours" : "Version " + revisionLabel(latest) + " (actuelle)";
    select.append(element("option", {value:"", text:current}));
    for (let revision = dirty ? latest : latest - 1; revision >= 1; revision--) {
      select.append(element("option", {value:revision, text:"Version " + revisionLabel(revision)}));
    }
    select.value = session.history ? String(session.history.revision) : "";
    select.addEventListener("change", async () => {
      if (session.busy) return;
      session.busy = true;
      session.form.disabled = true;
      updateState(session);
      try {
        const report = select.value ? await window.api(session.url + "&revision=" + select.value) : null;
        if (active !== session) return;
        session.history = report;
        session.message = "";
        session.error = "";
        render(session);
        session.refs.sheet.querySelector(".ed-versions select")?.focus();
      } catch (error) {
        if (active !== session) return;
        select.value = session.history ? String(session.history.revision) : "";
        statusMessage(session, error.message || "Impossible de charger cette version.", true);
      } finally {
        if (active === session) {
          session.busy = false;
          session.form.disabled = false;
          updateState(session);
        }
      }
    });
    return element("label", {class:"ed-versions"}, element("span", {text:"Version à afficher"}), select);
  }
  function renderedResultSource(value) {
    const href = resultSourceHref(value);
    return href ? element("a", {href, target:"_blank", rel:"noopener noreferrer", text:value}) : value;
  }

  function resultCaption(piece, label) {
    const caption = element("figcaption", {text:label + (piece.title ? ". " + piece.title : "")});
    if (piece.source || piece.sourceLocator) {
      caption.append(element("br"), "Source · ", renderedResultSource(piece.source || piece.sourceLocator));
      if (piece.source && piece.sourceLocator) caption.append(" · ", piece.sourceLocator);
    }
    return caption;
  }

  function reportResultBlock(block, parts, resultFields, {heading = "h3", repeated = new Set()} = {}) {
    const title = block.title.trim();
    const result = element("section", {class:"ed-result-report-block"});
    if (title) result.append(element(heading, {text:title}));
    result.append(...parts.text);
    if (hasResultReperes(block)) {
      const notes = element("dl", {class:"ed-result-reperes", "aria-label":"Précisions du résultat"});
      for (const [key, label] of resultFields) {
        const content = key === "source" ? renderedResultSource(block.reperes[key]) : block.reperes[key];
        notes.append(element("dt", {text:label}), element("dd", {}, content));
      }
      const {coverage, coverageReason} = block.reperes;
      const reason = coverageReason && coverage !== "present" && !repeated.has("coverageReason") ? coverageReason : "";
      if (resultCoverageLabels.has(coverage) && (!repeated.has("coverage") || reason)) {
        notes.append(element("dt", {text:repeated.has("coverage") ? "Motif antérieur" : "Couverture"}),
          element("dd", {text:[repeated.has("coverage") ? "" : resultCoverageLabels.get(coverage), reason].filter(Boolean).join(" · ")}));
      }
      if (notes.childNodes.length) result.append(notes);
    }
    result.append(...parts.tables, ...parts.figures);
    return result;
  }

  function resultReading(report, block, nextLabel, {interactive = false, heading = "h3"} = {}) {
    const study = window.studyEditor?.context(report);
    const linked = study?.get("outputs", block.reperes.studyOutputId);
    const repeated = repeatedResultFields(block.reperes, linked);
    const resultFields = [...retainedResultContext(report, block.reperes), ...resultRepereFields]
      .filter(([key]) => block.reperes[key] && !repeated.has(key));
    const labels = block.tables.map((_, index) => nextLabel("tables", index));
    const citations = blockCitations(block);
    const cellId = (index, {row, column}) => "result-cell-" + labels[index].split(" ").at(-1) + "-" + row + "-" + column;
    let offset = 0;
    const paragraphs = block.text.trim().split(/\n\s*\n/).filter(Boolean).map(text => {
      const start = block.text.indexOf(text, offset);
      const end = start + text.length;
      const paragraph = element("p", {class:"ed-prose"});
      let cursor = start;
      for (const citation of citations) {
        if (citation.start < start || citation.start + citation.value.length > end) continue;
        paragraph.append(block.text.slice(cursor, citation.start), interactive ? citationButton(citation, labels[citation.index]) :
          element("a", {class:"ed-citation-link", href:"#" + cellId(citation.index, citation), text:citation.value}));
        cursor = citation.start + citation.value.length;
      }
      offset = end;
      paragraph.append(block.text.slice(cursor, end));
      return paragraph;
    });
    const parts = {
      text:paragraphs,
      tables:block.tables.map((piece, index) => {
        const label = labels[index];
        const addresses = new Set((piece.citations ?? []).map(cell => cellId(index, cell)));
        const anchor = !interactive && addresses.size ? (row, column) => {
          const id = cellId(index, {row, column});
          return addresses.has(id) ? id : "";
        } : undefined;
        return element("figure", {}, resultCaption(piece, label), tableView(piece, piece.rows.length, {interactive, label, cellId:anchor}));
      }),
      figures:block.figures.map((piece, index) => {
        const label = nextLabel("figures", index);
        return element("figure", {}, imageView(piece, {interactive, label}), resultCaption(piece, label));
      })
    };
    if (linked?._id) {
      const analysis = study.get("analyses", window.studyOutputAnalysis(linked, study));
      const question = study.get("questions", analysis.question);
      const name = analysis.name || question.name;
      if (name) parts.text.unshift(element("p", {class:"ed-prose", text:"Analyse associée · " + name}));
      const details = window.studyEditor.entries(report, "resultats").find(entry => entry.key === "outputs-" + linked._id)?.details ?? [];
      const rows = details.filter(({key, value}) => key !== "analysis" &&
        (key !== "finding" || !block.text.includes(value)));
      if (rows.length) parts.text.push(element("dl", {class:"ed-result-reperes", "aria-label":"Sortie associée"},
        ...rows.flatMap(({key, label, value}) => [element("dt", {text:label}),
          element("dd", {}, key === "sourceUrl" ? renderedResultSource(value) : value)])));
    }
    const node = reportResultBlock(block, parts, resultFields, {heading});
    const hasText = Boolean(parts.text.length || resultFields.length || block.reperes.coverage || !(parts.tables.length || parts.figures.length));
    return {node, parts, hasText};
  }

  function openResultReadback(session, entry, opener) {
    const id = entry.id + "-reading";
    const title = element("h2", {id, text:"Dans le rapport"});
    const close = element("button", {type:"button", class:"ed-design-preview-close", "aria-label":"Fermer l’aperçu", text:"×"});
    const pieces = {tables:[], figures:[]};
    for (const piece of entry.pieces) pieces[piece.kind].push(piece.label);
    const passage = hasResult(entry.item)
      ? resultReading(session.draft, entry.item, (kind, index) => pieces[kind][index], {interactive:true}).node
      : element("p", {class:"ed-design-preview-empty", text:"Le résultat apparaîtra au fil de la rédaction."});
    const body = element("div", {class:"ed-design-preview-dialog-body ed-report ed-result-readback", tabindex:"0",
      role:"region", "aria-label":"Résultat dans le rapport"}, passage);
    const dialog = element("dialog", {class:"ed-design-preview-dialog ed-result-read-dialog", "aria-labelledby":id},
      element("div", {class:"ed-design-preview-window"},
        element("header", {class:"ed-design-preview-dialog-head"}, title, close), body));
    close.addEventListener("click", () => dialog.close());
    let downOnBackdrop;
    dialog.addEventListener("pointerdown", event => { downOnBackdrop = event.target === dialog; });
    dialog.addEventListener("click", event => {
      if (event.target === dialog && downOnBackdrop) dialog.close();
      downOnBackdrop = false;
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      opener.focus({preventScroll:true});
    }, {once:true});
    session.refs.sheet.append(dialog);
    dialog.showModal();
    close.focus({preventScroll:true});
  }

  function resultReadingControls(session, results, groups, legacy) {
    const filters = [["all", "Par résultat"], ["text", "Texte"], ["tables", "Tableaux"], ["figures", "Graphiques"]].filter(([kind]) =>
      kind === "all" || (kind === "text" ? legacy || results.some(result => result.hasText) :
        results.some(({parts}) => parts[kind].length)));
    if (!filters.some(([kind]) => kind === "tables" || kind === "figures")) return null;
    const controls = filters.map(([kind, label]) => [kind, button(label, () => select(kind), "ed-result-reading-filter")]);
    function select(kind) {
      session.previewResultTab = kind;
      for (const [value, control] of controls) control.setAttribute("aria-pressed", String(value === kind));
      for (const {node, parts, hasText} of results) {
        node.hidden = kind === "text" ? !hasText : kind !== "all" && !parts[kind].length;
        for (const [part, elements] of Object.entries(parts)) {
          for (const item of elements) item.hidden = kind !== "all" && part !== kind;
        }
      }
      for (const group of groups.values()) {
        group.hidden = !group.querySelector(".ed-result-report-block:not([hidden])");
      }
      if (legacy) legacy.hidden = kind !== "all" && kind !== "text";
    }
    select(filters.some(([kind]) => kind === session.previewResultTab) ? session.previewResultTab : "all");
    return element("div", {class:"ed-result-reading-filters", role:"group", "aria-label":"Affichage des résultats"},
      ...controls.map(([, control]) => control));
  }

  function reportArticle(session, {interactiveResults = false} = {}) {
    const d = session.history || session.draft;
    const report = session.history || session.original;
    const reportTitle = d.title.trim() || "Rapport sans titre";
    const protocolTitle = appliedPlan(session)?.protocol?.title;
    const article = element("article", {class:"ed-report"});
    const cover = element("header", {class:"ed-report-cover"},
      element("p", {class:"ed-report-type", text:"Rapport d’analyse"}),
      element("h1", {text:protocolTitle || reportTitle}),
      protocolTitle === reportTitle ? "" : element("p", {class:"ed-report-project", text:protocolTitle ? reportTitle : session.project.title}),
      element("p", {class:"ed-report-meta", text:[referenceText(session), versionText(session)].filter(Boolean).join("  ·  ")}));
    const saved = savedTime(session);
    if (saved) {
      const label = !session.history && needsVersion(session) ? "Dernière version enregistrée le " : "Version enregistrée le ";
      cover.append(element("p", {class:"ed-report-meta"}, label, saved));
    }
    const review = (session.history || !needsVersion(session)) && report.review;
    if (review) {
      const date = savedDateFormat.format(new Date(review.reviewedAt));
      cover.append(element("p", {class:"ed-report-meta", text:"Relecture · " + review.reviewer + " · " + date}));
    }
    for (const [label, value] of protocolReferences(session)) {
      cover.append(element("p", {class:"ed-report-meta", text:label + " · " + value}));
    }
    article.append(cover);
    const content = document.createDocumentFragment();
    const entries = [];
    const planned = Boolean(report.reportPlan);
    const context = session.history ? (report.appliedReportContext || report.reportContext) :
      d.applyReferencePlan || !report.appliedReportContext ? report.reportContext :
        {...report.reportContext, protocol:report.appliedReportContext.protocol};
    for (const {key, label} of planSections(report)) {
      if (key === "comparaisons") continue;
      const common = key === "contexte" ? commonContext({...report, reportContext:context}, false, planned ? "h3" : "h2") : null;
      if (common && !planned) content.append(common);
      const blocks = key === "resultats" ? (d.resultBlocks ?? storedResults(d) ?? legacyResults(d)).filter(hasResult) : [];
      const linkedKeys = new Set(blocks.map(block => "outputs-" + block.reperes.studyOutputId));
      const text = key === "resultats" ? (window.studyEditor?.entries(d,key) ?? []).filter(entry => !linkedKeys.has(entry.key))
        .map(({label,text}) => [label,text].filter(Boolean).join("\n")).join("\n\n") : sectionText(d, key);
      const code = sectionCode(d, key);
      const comparisons = key === "resultats" ? sectionText(d, "comparaisons") : "";
      if (!text && !code && !blocks.length && !comparisons && !(planned && common?.childNodes.length)) continue;
      const id = "report-part-" + key;
      const title = key === "resultats" ? "Résultats" : optionalReportSections.get(key) ?? label;
      const section = element("section", {id}, element("h2", {text:title}));
      for (const para of text.split(/\n\s*\n/).filter(Boolean)) section.append(element("p", {class:"ed-prose", text:para}));
      if (code) section.append(element("h3", {text:"Code associé"}), element("pre", {class:"ed-report-code"}, element("code", {text:code})));
      if (common && planned) section.append(common);
      const counts = {tables:0, figures:0};
      const nextLabel = kind => (kind === "tables" ? "Tableau " : "Figure ") + (++counts[kind]);
      const groups = new Map();
      const results = [];
      for (const block of blocks) {
        const reading = resultReading(d, block, nextLabel, {interactive:interactiveResults,
          heading:block.group === "primary" ? "h3" : "h4"});
        if (block.group !== "primary" && !groups.has(block.group)) {
          const group = element("section", {class:"ed-result-report-group"},
            element("h3", {text:resultGroups.get(block.group)}));
          groups.set(block.group, group);
          section.append(group);
        }
        (groups.get(block.group) ?? section).append(reading.node);
        results.push(reading);
      }
      let legacy;
      if (comparisons) {
        const paragraphs = comparisons.split(/\n\s*\n/).filter(Boolean)
          .map(para => element("p", {class:"ed-prose", text:para}));
        legacy = element("section", {id:"report-part-comparaisons", class:"ed-result-report-group"},
          element("h3", {text:"Analyses complémentaires"}), ...paragraphs);
        section.append(legacy);
      }
      if (key === "resultats" && interactiveResults) {
        const controls = resultReadingControls(session, results, groups, legacy);
        if (controls) section.firstElementChild.after(controls);
      }
      content.append(section);
      entries.push(element("li", {}, element("a", {href:"#" + id, text:title})));
    }
    if (planned && entries.length >= 4) article.append(element("nav", {class:"ed-toc", "aria-label":"Sommaire du rapport"},
      element("h2", {text:"Sommaire"}), element("ol", {}, ...entries)));
    article.append(content);
    return article;
  }

  const reportTags = new Set("article section header footer nav div h1 h2 h3 h4 h5 h6 p a span strong b em i sup sub code pre ul ol li dl dt dd br hr table caption colgroup col thead tbody tfoot tr th td figure figcaption img details summary blockquote".split(" "));

  function copyReportContent(source) {
    if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent);
    if (source.nodeType !== Node.ELEMENT_NODE || !reportTags.has(source.localName)) return null;
    const tag = source.localName;
    const copy = element(tag);
    const id = source.getAttribute("id");
    if (id && /^[\w.:-]{1,160}$/.test(id)) copy.id = id;
    if (tag === "img") {
      const image = source.getAttribute("src") || "";
      if (!/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(image)) return null;
      copy.src = image;
      copy.alt = source.getAttribute("alt") || "";
    }
    if (tag === "a") {
      const link = source.getAttribute("href");
      if (link && /^#[\w.:-]{1,160}$/.test(link)) copy.setAttribute("href", link);
      else if (/^https:\/\//i.test(link || "") && resultSourceHref(link)) {
        copy.setAttribute("href", link);
        copy.setAttribute("target", "_blank");
        copy.setAttribute("rel", "noopener noreferrer");
      }
    }
    if (tag === "th" || tag === "td") {
      for (const attribute of ["colspan", "rowspan"]) {
        const span = Number(source.getAttribute(attribute));
        if (Number.isInteger(span) && span > 1 && span <= 200) copy.setAttribute(attribute, span);
      }
    }
    if (tag === "details") copy.open = true;
    for (const child of source.childNodes) {
      const value = copyReportContent(child);
      if (value) copy.append(value);
    }
    return copy;
  }

  async function getPublishedReportArticle(url) {
    if (typeof url !== "string" || !/^\/api\/(?:publication|published-preview)\?/.test(url)) {
      throw new Error("Adresse du rapport source invalide.");
    }
    const response = await fetch(url, {cache:"no-store", redirect:"error"});
    if (!response.ok || !response.headers.get("Content-Type")?.includes("text/html")) {
      throw new Error("Le rapport source est indisponible.");
    }
    const template = element("template");
    template.innerHTML = await response.text();
    const main = template.content.querySelector("main");
    if (!main?.textContent.trim()) throw new Error("Le rapport source ne contient pas de document lisible.");
    const article = element("article", {class:"ed-report"});
    for (const child of main.childNodes) {
      const value = copyReportContent(child);
      if (value) article.append(value);
    }
    return article;
  }
  window.getPublishedReportArticle = getPublishedReportArticle;

  window.getAnalysisReportArticle = async (project, analysis, {workshop, previewUrl}) => workshop ?
    reportArticle({project, analysis, original:workshop, draft:workshop, history:workshop}) :
    getPublishedReportArticle(previewUrl);

  const documentCSS = `
    :root {color-scheme:light} * {box-sizing:border-box}
    body {margin:0 auto;padding:2rem;max-width:850px;color:#253b37;font:16px/1.6 system-ui,sans-serif;background:#fff}
    .ed-report-cover {padding-bottom:1.3rem;margin-bottom:2rem;border-bottom:1px solid #bccfc5}
    .ed-report-type,.ed-report-meta,figcaption {font:600 .8rem/1.5 system-ui,sans-serif;color:#40685a}
    .ed-report-type {letter-spacing:.09em;text-transform:uppercase}
    h1,h2 {line-height:1.22;overflow-wrap:anywhere} h1 {font-size:2.3em;margin:.6rem 0}
    h2 {font-size:1.3em;margin:2rem 0 .6rem} p {overflow-wrap:anywhere}
    .ed-prose {white-space:pre-wrap} .ed-report-project {margin:.5rem 0}
    pre {white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f6f3;padding:.75rem;font-size:.8em}
    .ed-common-group dl {margin:.5rem 0}.ed-common-group dt {font-weight:650;break-after:avoid}
    .ed-common-group h3 {font-size:1.05em}.ed-toc a {color:#245e50}
    .ed-common-group dd {margin:.2rem 0 1rem;white-space:pre-wrap;overflow-wrap:anywhere}
    .ed-result-reperes {display:grid;grid-template-columns:minmax(0,36%) minmax(0,1fr);gap:.3rem .9rem;margin:.55rem 0 1rem;padding:.1rem 0 .1rem .85rem;border-inline-start:2px solid #bccfc5;font-size:.875em}
    .ed-result-reperes dt {color:#40685a;font-weight:650;break-after:avoid}
    .ed-result-reperes dd {margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.ed-result-reperes a {color:#245e50}
    @media(max-width:540px){.ed-result-reperes {grid-template-columns:1fr;gap:.1rem}.ed-result-reperes dd:not(:last-child) {margin-bottom:.45rem}}
    table {width:100%;border-collapse:collapse;font-size:.85em}
    th,td {padding:.4rem .55rem;border-bottom:1px solid #d8e1da;vertical-align:top;text-align:left;overflow-wrap:anywhere;white-space:pre-wrap}
    th {background:#eaf3ed} figure {margin:1rem 0} figcaption {margin:.35rem 0}
    .ed-citation-link {color:#245e50;text-underline-offset:.15em} td:target {background:#dfefe6;outline:1px solid #497769;outline-offset:-1px}
    img {display:block;max-width:100%;height:auto} .ed-scroll {overflow:auto}
    @page {size:148mm 210mm;margin:14mm} @media print {body {padding:0;font-size:10pt;max-width:none}
    h2,h3,figcaption,thead {break-after:avoid} tr,img {break-inside:avoid}
    img {max-height:145mm;object-fit:contain} .ed-scroll {overflow:visible} table {font-size:8pt;table-layout:fixed}
    thead {display:table-header-group} th,td {padding:1.2mm} }
  `;
  function exportAnalysisHTML(article, basename) {
    const title = article.querySelector("h1")?.textContent.trim();
    const doc = document.implementation.createHTMLDocument(title || "Rapport");
    doc.documentElement.lang = "fr";
    doc.head.prepend(element("meta", {charset:"utf-8"}));
    doc.head.append(element("meta", {name:"viewport", content:"width=device-width, initial-scale=1"}),
      element("style", {text:documentCSS + (window.projectReportDocumentCSS || "")}));
    doc.body.append(article.cloneNode(true));
    const blob = new Blob(["<!doctype html>\n", doc.documentElement.outerHTML], {type:"text/html;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const file = element("a", {href:url, download:basename + ".html"});
    document.body.append(file); file.click(); file.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  const strobeItems = [
    [4, "Design", "design", "Repérez les caractéristiques essentielles du schéma.",
      ["studyDesign"]],
    [5, "Cadre et calendrier", "cadre", "Vérifiez les lieux et les dates des phases pertinentes."],
    [6, "Participants · Méthode de sélection", "population", "",
      ["plannedPopulation", "eligibility", "selection", "unit", "otherUnit"]],
    [7, "Variables", "variables", "Vérifiez la définition des variables d’intérêt selon leur rôle."],
    [8, "Sources et mesures", "mesures", "Pour les variables d’intérêt, vérifiez la source, la méthode et, s’il y a lieu, la comparabilité entre groupes."],
    [9, "Biais", "biais", "Vérifiez les mesures effectivement prises pour limiter les biais."],
    [10, "Taille de l’étude", "tailleEtude", "Vérifiez la justification de la taille d’étude."],
    [11, "Variables quantitatives", "variablesQuantitatives",
      "Vérifiez le traitement appliqué. Si des catégories ont été utilisées, vérifiez leurs bornes et leur justification."],
    [12, "Méthodes statistiques", "methodes",
      "Vérifiez les méthodes appliquées, les ajustements, les données manquantes et, selon l’étude, les sous-groupes, le schéma et les analyses de sensibilité."],
    [13, "Participants · Sélection réalisée", "population", "Vérifiez les effectifs par étape, les motifs d’exclusion et l’utilité d’un diagramme.",
      ["analysedPopulation", "initialCount", "analysedCount", "hasExclusions", "excludedCount", "exclusionReasons", "included", "excluded"]]
  ];
  const strobeParticipantAdvice = {
    cohort:"Vérifiez l’éligibilité, la sélection, les modalités de suivi et, si pertinent, l’appariement.",
    caseControl:"Vérifiez l’éligibilité, l’identification des cas, le choix des témoins et, si pertinent, l’appariement.",
    crossSectional:"Vérifiez l’éligibilité, la source des participants et la méthode de sélection."
  };

  function strobeReview(session) {
    const key = "analyses-strobe-v1:" + session.url;
    const persisted = () => {
      try { return JSON.parse(window.localStorage.getItem(key)) ?? {}; }
      catch { return {}; }
    };
    const memory = session.strobeReadings ??= persisted();
    const list = element("ul", {class:"ed-strobe-items", role:"list"});
    const notice = element("p", {class:"ed-hint"});
    const preview = designReportPreview("ed-strobe-preview", "Passage à relire");
    const panel = element("details", {class:"ed-strobe-review"},
      element("summary", {text:"Relire avec STROBE"}), notice, list, preview.dialog);
    let previous;
    let render = 0;
    const secure = Boolean(window.crypto?.subtle);
    const stamp = async text => secure ? Array.from(new Uint8Array(
      await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
    byte => byte.toString(16).padStart(2, "0")).join("") : text;

    session.updateStrobeReview = async () => {
      if (!panel.isConnected) return;
      const report = session.history || session.draft;
      const family = chapterFields(report, "design").designFamily;
      const applicable = !family || Object.hasOwn(strobeParticipantAdvice, family);
      const traces = applicable ? strobeItems.map(([number, label, section, tip, fields]) => {
        const all = reportSectionEntries(report, section);
        const exact = fields ? all.filter(entry => fields.includes(entry.key) || entry.key === "freeText") :
          number === 8 ? all.filter(entry => entry.key !== "plannedDataSource") :
          number === 12 ? all.filter(entry => !entry.key.startsWith("planned")) : all;
        return {number, label, entries:exact, tip:number === 6 ?
          strobeParticipantAdvice[family] || "Vérifiez l’éligibilité et la méthode de sélection." : tip};
      }) : [];
      const snapshot = JSON.stringify([family, traces]);
      if (snapshot === previous) return;
      previous = snapshot;
      const request = ++render;
      const signatures = await Promise.all(traces.map(({entries}) => entries.length ? stamp(JSON.stringify([family, entries])) : ""));
      if (!panel.isConnected || request !== render) return;
      notice.textContent = applicable ?
        (family ? "" : "Vérifiez que cette grille correspond au schéma de l’étude. ") +
          (secure ? "Vos confirmations s’enregistrent dans ce navigateur pour les passages relus." : "Vos confirmations restent disponibles pendant cette ouverture du rapport.") :
        "Cette grille couvre les cohortes, les études cas-témoins et les études transversales.";
      list.replaceChildren(...traces.map(({number, label, tip, entries}, index) => {
        const signature = signatures[index];
        const saved = Array.isArray(memory[number]) ? memory[number] : [];
        const open = button("Voir le passage", () => {
          preview.update(entries);
          preview.show(open);
        }, "ed-subtle");
        open.setAttribute("aria-haspopup", "dialog");
        open.setAttribute("aria-controls", preview.dialog.id);
        open.setAttribute("aria-label", "Voir le passage STROBE " + number + " · " + label);
        const checkbox = element("input", {type:"checkbox"});
        checkbox.checked = saved.includes(signature);
        checkbox.setAttribute("aria-label", "Passage relu pour l’item STROBE " + number + " · " + label);
        const review = element("label", {class:"ed-strobe-confirmation"}, checkbox, "Passage relu");
        checkbox.addEventListener("change", () => {
          if (secure) Object.assign(memory, persisted());
          const readings = Array.isArray(memory[number]) ? memory[number] : [];
          memory[number] = checkbox.checked ? [...readings.filter(value => value !== signature), signature].slice(-12) :
            readings.filter(value => value !== signature);
          if (secure) {
            try { window.localStorage.setItem(key, JSON.stringify(memory)); }
            catch { notice.textContent = "Vos confirmations restent disponibles pendant cette ouverture du rapport."; }
          }
        });
        return element("li", {}, element("h3", {text:number + " · " + label}), element("p", {text:tip}),
          signature ? element("div", {class:"ed-strobe-actions"}, open, review,
            !checkbox.checked && saved.length ? element("small", {class:"ed-hint", text:"Ce passage a changé depuis sa dernière relecture."}) : "") :
            element("small", {class:"ed-hint", text:"Aucun passage rédigé."}));
      }));
    };
    panel.addEventListener("toggle", () => {
      if (panel.open) void session.updateStrobeReview();
    });
    return panel;
  }

  async function checkReport(session, panel) {
    panel.hidden = false;
    const heading = element("h2", {tabindex:"-1", text:"Vérifier le rapport"});
    const status = element("p", {role:"status", text:"Vérification en cours…"});
    panel.replaceChildren(heading, status);
    heading.focus();
    const shown = session.history || session.original;
    try {
      const {issues:serverIssues} = await window.api("/api/report-verification", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify(session.history || reportPayload(session))});
      const issues = [...serverIssues, ...(window.studyEditor?.issues(session.history || session.draft) ?? [])];
      if (!status.isConnected || active !== session || shown !== (session.history || session.original)) return;
      status.textContent = issues.length ? "Points à examiner avant diffusion" : "Aucun écart détecté par les contrôles structurés.";
      if (issues.length) {
        const list = element("ul", {class:"ed-review-issues"});
        for (const {section, level, message, block, card, row, field, tab} of issues) {
          const link = session.history ? "" : button("Ouvrir la rubrique", () => {
            if (card) {
              session.studyFocus = {section, card, row, field, tab};
              (session.chapterTabs ??= new Map()).set(section, tab ?? "content");
            } else if (section === "population" || section === "methodes") {
              (session.chapterTabs ??= new Map()).set(section, section === "population" ? "observed" : "applied");
            }
            enterSection(session, section);
            if (Number.isInteger(block)) focusResultBlock(session, block);
          }, "ed-subtle");
          list.append(element("li", {}, element("p", {class:level === "error" ? "ed-review-error" : "", text:message}),
            link));
        }
        panel.append(list);
      }
      panel.append(strobeReview(session));
      panel.append(element("p", {class:"ed-hint", text:"Relisez les affirmations et les nombres libres à partir de leurs sources."}));
      if (!session.history && session.original.appliedPlanChanged && !session.draft.applyReferencePlan) {
        panel.append(element("p", {class:"ed-hint", text:"Les résultats restent rattachés au protocole appliqué affiché sur la couverture."}));
      }
      if (shown.revision && (session.history || !needsVersion(session))) {
        if (!shown.review && !issues.some(issue => issue.level === "error")) addReviewControls(session, panel, shown);
      } else {
        panel.append(element("p", {class:"ed-hint", text:"Enregistrez cette version avant de consigner la relecture. L’export du brouillon reste disponible."}));
      }
    } catch (error) {
      if (status.isConnected) status.textContent = error.message || "La vérification est indisponible.";
    }
  }

  function addReviewControls(session, panel, report) {
    const reviewer = element("input", {class:"ed-input", maxlength:160, autocomplete:"name"});
    const verified = element("input", {type:"checkbox"});
    const status = element("p", {role:"status", class:"ed-review-error"});
    const submit = button("Consigner la relecture", async () => {
      if (session.busy || session.saving || !reviewer.value.trim() || !verified.checked) return;
      submit.disabled = true;
      session.busy = true;
      updateState(session);
      try {
        const saved = await window.api(session.url.replace("/api/report?", "/api/report-review?"), {
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({revision:report.revision, reviewer:reviewer.value.trim(), verified:true})});
        if (active !== session) return;
        if (session.history === report) session.history = saved;
        if (session.original.revision === saved.revision) {
          Object.assign(session.original, {review:saved.review, reviewStatus:saved.reviewStatus});
        }
        session.message = "Relecture consignée pour la version " + revisionLabel(saved.revision) + ".";
        render(session);
      } catch (error) {
        if (panel.isConnected) status.textContent = error.message || "La relecture n’a pas pu être consignée.";
      } finally {
        if (active === session) { session.busy = false; updateState(session); }
        if (panel.isConnected) update();
      }
    }, "ed-primary");
    function update() {
      submit.disabled = session.busy || !reviewer.value.trim() || !verified.checked;
    }
    reviewer.addEventListener("input", update);
    verified.addEventListener("change", update);
    update();
    panel.append(element("div", {class:"ed-review-controls"}, element("label", {}, "Nom du relecteur", reviewer),
      element("label", {}, verified, " J’ai comparé cette version à ses sources et la juge prête pour diffusion."), submit, status));
  }

  function filenameForReport(session) {
    const shown = session.history || session.draft;
    const suffix = (!session.history && needsVersion(session)) || !shown.revision ? "-rapport-brouillon" :
      "-rapport-v" + revisionLabel(shown.revision);
    const identity = referenceText(session) || protocolReferences(session).map(([, value]) => value).join("-") || shown.title;
    return identity.replace(/[^a-zA-Z0-9_.-]+/g,"-") + suffix;
  }
  function printAnalysisArticle(article) {
    document.querySelector("body > .ed-print-only")?.remove();
    const copy = article.cloneNode(true);
    copy.classList.add("ed-print-only");
    document.body.append(copy);
    window.addEventListener("afterprint", () => copy.remove(), {once:true});
    window.print();
  }
  window.exportAnalysisHTML = exportAnalysisHTML;
  window.printAnalysisArticle = printAnalysisArticle;
  function openPublication(item, link) {
    const title = [item.title || "Rapport de Protocoles", item.version].filter(Boolean).join(" · ");
    const dialog = element("dialog", {class:"ed-publication-reader", "aria-labelledby":"publication-title"});
    const close = element("button", {type:"button", class:"quiet-button", autofocus:"", text:"Retour au brouillon"});
    close.addEventListener("click", () => dialog.close());
    dialog.append(element("header", {}, element("h2", {id:"publication-title", text:title}), close),
      element("iframe", {title, src:item.url, sandbox:"", referrerpolicy:"no-referrer"}));
    link.after(dialog);
    dialog.addEventListener("close", () => {
      dialog.remove();
      link.focus();
    }, {once:true});
    dialog.showModal();
  }
  function publications(session) {
    const items = Array.isArray(session.original.published) ? session.original.published : [];
    const area = element("div", {class:"ed-publications"});
    for (const item of items) {
      if (typeof item.url !== "string" || !/^\/api\/(?:publication|published-preview)\?/.test(item.url)) continue;
      const row = element("div", {class:"ed-publication-entry"});
      const link = element("a", {href:item.url, "aria-haspopup":"dialog",
        text:"Lire le rapport de Protocoles" + (item.version ? " · " + item.version : "") + (item.title ? " · " + item.title : "")});
      link.addEventListener("click", event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openPublication(item, link);
      });
      row.append(link);
      if (typeof item.editUrl === "string" && item.editUrl.startsWith("/api/published-report?") && window.openPublishedEditor) {
        row.append(button("Modifier ce rapport", () => openPublished(session, item), "ed-edit-publication"));
      }
      area.append(row);
    }
    return area;
  }

  function workshopGroups(session) {
    const names = new Map(planSections(session.original)
      .filter(({key}) => {
        if (key === "comparaisons") return false;
        if (!optionalReportSections.has(key) && key !== "conclusion") return true;
        return key === session.section || session.addedSections.has(key) || hasSectionDraft(session.draft, key);
      })
      .map(({key,label}) => [key,label]));
    const groups = workshopPlan.map(([name, items]) => [name, items.filter(([key]) => names.delete(key))]);
    if (names.size) groups.push(["Autres rubriques", [...names]]);
    const auxiliary = [["title","Page de garde"]];
    if (session.original.reportContext != null) auxiliary.push(["common","Trame commune"]);
    return [...groups.filter(([, items]) => items.length), ["", auxiliary]];
  }

  function enterSection(session, key) {
    if (session.saving || session.importing || session.busy) return;
    if (session.refs.planDialog.open) session.refs.planDialog.close();
    session.history = null;
    if (optionalReportSections.has(key)) session.addedSections.add(key);
    if (key !== session.section) session.designPanelStates?.clear();
    session.section = key;
    session.mode = "edit";
    render(session);
    window.scrollTo(0, 0);
    session.refs.heading.focus({preventScroll:true});
  }

  function sectionButton(session, key, label, className) {
    const control = button(label, () => enterSection(session, key), className);
    control.setAttribute("data-workshop-navigation", "");
    return control;
  }

  function resultOutline(session, results, mobile) {
    const list = element("ul", {class:"ed-result-outline", role:"list", "aria-label":"Blocs de résultats"});
    let group = "primary";
    for (const block of results.entries) {
      if (block.item.group !== group) {
        group = block.item.group;
        list.append(element("li", {class:"ed-result-outline-group", text:resultGroups.get(group)}));
      }
      function link(entry) {
        const control = button("", () => {
          if (session.refs.planDialog.open) session.refs.planDialog.close();
          session.showChapterTab?.("content");
          setResultFold(block, false);
          if (entry.kind) block.showTab(entry.kind);
          setResultFold(entry, false);
          block.state.outline = true;
          updateResultLinks(block);
          results.updateBulk();
          selectResult(session, entry);
          entry.target.focus({preventScroll:true});
          entry.target.scrollIntoView?.({block:"start", inline:"nearest"});
        }, "ed-result-outline-link");
        control.append(element("span", {class:"ed-result-outline-caption"}));
        control.setAttribute("data-workshop-navigation", "");
        if (session.resultView.current === entry.item) control.setAttribute("aria-current", "location");
        entry.links.push(control);
        updateResultLinks(entry);
        return control;
      }
      const row = element("div", {class:"ed-result-outline-row"}, link(block));
      const item = element("li", {class:"ed-result-outline-block"}, row);
      if (block.pieces.length) {
        const id = block.id + (mobile ? "-mobile" : "-desktop") + "-outline";
        const children = element("ul", {id, class:"ed-result-outline-children", role:"list"},
          ...block.pieces.map(piece => element("li", {}, link(piece))));
        const control = button("", () => {
          block.state.outline = !block.state.outline;
          updateResultLinks(block);
        }, "ed-result-outline-toggle");
        control.setAttribute("aria-controls", id);
        control.setAttribute("data-workshop-navigation", "");
        block.branches.push({control, children});
        updateResultLinks(block);
        row.append(control);
        item.append(children);
      }
      list.append(item);
    }
    if (results.legacy) {
      const control = button("Analyses complémentaires", () => {
        if (session.refs.planDialog.open) session.refs.planDialog.close();
        session.showChapterTab?.("content");
        const target = session.form.querySelector("#ed-result-legacy");
        target.focus({preventScroll:true});
        target.scrollIntoView?.({block:"start"});
      }, "ed-result-outline-link");
      control.setAttribute("data-workshop-navigation", "");
      list.append(element("li", {}, control));
    }
    return list;
  }

  function workshopNavigation(session, groups, results, mobile = false) {
    const nav = element("nav", {"aria-label":mobile ? "Rubriques du rapport" : "Plan du rapport",
      class:mobile ? "ed-workshop-plan ed-dialog-plan" : "ed-nav ed-workshop-plan"});
    if (!mobile) nav.append(workshopBrand(" ed-workshop-plan-brand"), element("h2", {class:"ed-plan-title", text:"Plan du rapport"}));
    for (const [name, items] of groups) {
      const group = element("div", {class:"ed-plan-group" + (name ? "" : " ed-plan-utility")});
      if (name) group.append(element("h3", {class:"ed-plan-group-title", text:name}));
      for (const [key, label] of items) {
        const control = sectionButton(session, key, label, "ed-nav-item");
        if (key === session.section) control.setAttribute("aria-current", "page");
        group.append(control);
        if (key === "resultats" && results && (results.entries.length || results.legacy)) group.append(resultOutline(session, results, mobile));
      }
      if (name === "Restitution") {
        const missing = [...optionalReportSections].filter(([key]) =>
          !items.some(([item]) => item === key) && planSections(session.original).some(section => section.key === key));
        if (missing.length) {
          group.append(element("details", {class:"ed-plan-add"},
            element("summary", {text:"Ajouter une rubrique"}),
            ...missing.map(([key, label]) => sectionButton(session, key, label, "ed-plan-add-item"))));
        }
      }
      nav.append(group);
    }
    return nav;
  }

  function sectionWorkspace(primary, side) {
    return element("div", {class:"ed-section-workspace"},
      element("div", {class:"ed-section-primary"}, primary),
      element("div", {class:"ed-section-side"}, side));
  }

  function workshopBrand(className = "") {
    return element("div", {class:"ed-workshop-brand" + className}, element("span", {class:"ed-brand-mark", "aria-hidden":"true"},
      element("span"), element("span"), element("span")), "Analyses");
  }

  function render(session) {
    if (active !== session) return;
    session.showChapterTab = null;
    const d = session.draft;
    const results = session.section === "resultats" && session.mode === "edit" ?
      {entries:resultEntries(session), legacy:hasSectionDraft(d, "comparaisons")} : null;
    if (results && session.studyFocus?.card === "outputs") {
      const target = results.entries.find(entry => entry.item.reperes.studyOutputId === session.studyFocus.row);
      if (target) {
        target.state.folded = false;
        target.state.tab = "text";
        session.resultView.current = target.item;
      }
    }
    const planScroll = session.refs?.nav.querySelector(".ed-result-outline") && session.refs.nav.scrollTop;
    const designed = session.mode === "edit" && (designedChapters.has(session.section) || session.section === "resultats");
    const shell = element("div", {class:"ed-shell ed-workshop" + (designed ? " ed-designed-chapter" : "")});
    const status = element("small", {class:"ed-status", role:"status"});
    const version = element("span", {class:"ed-version"});
    const groups = workshopGroups(session);
    const nav = workshopNavigation(session, groups, results);
    const planDialog = element("dialog", {id:"ed-workshop-plan-dialog", class:"ed-plan-dialog", "aria-labelledby":"ed-workshop-plan-title"});
    const closePlan = button("Fermer", () => planDialog.close());
    planDialog.append(element("div", {class:"ed-plan-dialog-head"}, element("h2", {id:"ed-workshop-plan-title", text:"Plan du rapport"}), closePlan),
      workshopNavigation(session, groups, results, true));
    const openPlan = button("Plan", () => {
      planDialog.showModal();
      planDialog.querySelector('[aria-current="page"]')?.focus();
    }, "ed-mobile-plan-trigger");
    openPlan.setAttribute("aria-haspopup", "dialog");
    openPlan.setAttribute("aria-controls", planDialog.id);
    openPlan.setAttribute("data-workshop-navigation", "");
    const content = element("div", {class:"ed-content ed-workshop-main"});
    const save = button("Enregistrer", () => saveReport(session), "ed-primary");
    const view = button(session.mode === "edit" ? "Aperçu du rapport" : "Reprendre la rédaction", () => {
      if (session.saving || session.importing || session.busy) return;
      if (session.mode === "edit" && !validatePopulationCounts(session)) return;
      session.history = null;
      session.mode = session.mode === "edit" ? "read" : "edit";
      render(session);
      window.scrollTo(0, 0);
      session.refs.heading.focus({preventScroll:true});
    });
    const actions = element("div", {class:"ed-actions ed-workshop-actions"}, view, save);
    const [sourceReport] = editablePublications(session.original);
    if (sourceReport && window.openPublishedEditor) {
      actions.prepend(button("Rapport existant", () => openPublished(session, sourceReport)));
    }
    actions.prepend(element("div", {class:"ed-workshop-state"}, version, status));
    const crumbs = element("nav", {class:"ed-breadcrumb", "aria-label":"Fil d’Ariane"},
      button("‹ Projets", () => window.showHome(), "ed-back"));
    const projectCode = session.original.projectShortId || session.project.shortId;
    const projectLabel = [projectCode, session.project.acronym].filter(Boolean).join(" · ") || session.project.title;
    const analysisCode = session.original.shortId || session.analysis.shortId || session.analysis.sourceId;
    crumbs.append(element("span", {"aria-hidden":"true", text:"/"}),
      element("span", {class:"ed-breadcrumb-project", title:[projectCode,session.project.title].filter(Boolean).join(" · "), text:projectLabel}),
      element("span", {"aria-hidden":"true", text:"/"}), element("strong", {"aria-current":"page", text:analysisCode || "Analyse"}));
    const head = element("header", {class:"ed-bar ed-workshop-bar"}, workshopBrand(), crumbs, openPlan, actions);
    const notice = element("p", {role:"status", "aria-live":"polite", class:"ed-notice"});
    const reload = button("Recharger la version enregistrée", () => reloadReport(session));
    const fieldset = element("fieldset", {class:"ed-pane"});
    const heading = element("h1", {class:"ed-page-title", tabindex:"-1"});
    const intro = element("div", {class:"ed-workshop-intro"},
      element("div", {class:"ed-workshop-title"}, heading));
    fieldset.append(intro);
    if (session.mode === "edit") {
      const key = session.section;
      const current = planSections(session.original).find(section => section.key === key);
      const groupLabel = groups.find(([, items]) => items.some(([item]) => item === key))?.[0];
      if (groupLabel) heading.before(element("p", {class:"ed-study-context", text:groupLabel}));
      heading.textContent = current ? optionalReportSections.get(current.key) ?? current.label :
        key === "common" ? "Trame commune" : "Page de garde";
      let chapter;
      if (current) {
        if (key === "resultats") {
          heading.textContent = "Résultats";
          fieldset.classList.add("ed-results-pane");
          intro.firstElementChild.append(element("p", {class:"ed-method-lead",
            text:"Présentez chaque résultat avec son texte, ses tableaux et ses graphiques."}));
          chapter = singleChapterTab(key, resultsEditor(session, results));
        } else if (hasStructuredChapter(d, key) && !hasEarlierWriting(d, key)) chapter = singleChapterTab(key);
        else chapter = analysisTemplateTabs(session, key);
      } else if (key === "common") {
        const references = document.createDocumentFragment();
        references.append(element("p", {class:"ed-hint", text:"Le projet définit les rubriques reprises dans ses rapports. L’enregistrement en conserve les valeurs dans cette version."}),
          element("div", {class:"ed-workshop-common"}, commonContext(session.original, true)));
        chapter = singleChapterTab(key, references);
      } else {
        const info = element("dl", {class:"ed-info"},
          element("dt", {text:"Projet"}), element("dd", {text:session.project.title}));
        const references = [["Code du projet", projectCode], ["Code de l’analyse", analysisCode], ...protocolReferences(session)];
        for (const [label, value] of references) {
          if (value) info.append(element("dt", {text:label}), element("dd", {text:value}));
        }
        const saved = savedTime(session);
        if (saved) info.append(element("dt", {text:"Dernier enregistrement"}), element("dd", {}, saved));
        const primary = document.createDocumentFragment();
        primary.append(field("Titre du rapport", d.title, value => edit(session, () => { d.title = value; }), {required:true}), info);
        if (session.original.appliedPlanChanged) {
          const selectPlan = element("input", {type:"checkbox"});
          selectPlan.checked = d.applyReferencePlan === true;
          selectPlan.addEventListener("change", () => {
            edit(session, () => { d.applyReferencePlan = selectPlan.checked; });
            render(session);
            session.refs.sheet.querySelector(".ed-apply-plan input")?.focus();
          });
          const latest = session.original.reportPlan?.protocol?.version;
          const prior = appliedPlan({...session, draft:{}});
          const priorRefs = window.writingGuide.referencesByKey(prior);
          const newerRefs = window.writingGuide.referencesByKey(session.original.reportPlan);
          const allRefs = [...(prior?.sections ?? []), ...(session.original.reportPlan?.sections ?? [])]
            .flatMap(section => section.references ?? []);
          const changedRefs = [...new Map(allRefs.map(ref => [ref.key, ref])).values()]
            .filter(({key}) => newerRefs[key] !== priorRefs[key]);
          if (changedRefs.length) primary.append(element("details", {class:"ed-study-model"},
            element("summary", {text:"Comparer les repères du plan appliqué et du plan disponible"}),
            ...changedRefs.map(({key,label}) => element("div", {}, element("h3", {text:label}),
              element("p", {text:"Appliqué · " + (priorRefs[key] || "Non documenté")}),
              element("p", {text:"Disponible · " + (newerRefs[key] || "Non documenté")})))));
          primary.append(element("label", {class:"ed-apply-plan"}, selectPlan,
            latest ? " J’ai vérifié que cette révision applique le plan disponible (protocole v" + latest + ")." :
              " J’ai vérifié que cette révision applique le plan de référence disponible."));
        }
        const sourceReports = publications(session);
        const cover = document.createDocumentFragment();
        cover.append(sourceReports.childElementCount ? sectionWorkspace(primary,
          element("section", {}, element("h2", {text:"Rapports existants"}), sourceReports)) : primary);
        if (!session.original.reportPlan) cover.append(element("p", {class:"ed-hint", text:"Relancez le serveur Analyses puis rechargez la page pour activer le plan de référence et la modification des rapports publiés."}));
        chapter = singleChapterTab(key, cover);
      }
      if (designed || window.analysisMethodDesign.layouts[key]) {
        fieldset.classList.add("ed-method-pane");
        if (methodLeads[key]) intro.firstElementChild.append(element("p", {class:"ed-method-lead", text:methodLeads[key]}));
      }
      fieldset.append(...renderChapterTabs(session, key, heading.textContent, intro, structuredChapter(session, key, chapter)));
    } else {
      heading.textContent = "Aperçu du rapport";
      const reviewPanel = element("section", {class:"ed-review-panel", hidden:""});
      fieldset.append(element("div", {class:"ed-preview-toolbar"}, element("div", {class:"ed-actions"},
        button("Vérifier le rapport", () => checkReport(session, reviewPanel)),
        button("Exporter en HTML", () => exportAnalysisHTML(reportArticle(session), filenameForReport(session))),
        button("Exporter en Word", () => {
          try { window.exportReportDocx(reportArticle(session), filenameForReport(session)); }
          catch (error) { statusMessage(session, error.message || "Impossible de générer le fichier Word.", true); }
        }),
        button("Imprimer / PDF", () => printAnalysisArticle(reportArticle(session))))));
      fieldset.append(reviewPanel);
      const versions = versionPicker(session);
      if (versions) fieldset.append(versions);
      fieldset.append(reportArticle(session, {interactiveResults:true}));
    }
    content.append(notice, reload, fieldset);
    if (session.mode === "edit") {
      const order = groups.flatMap(([, items]) => items);
      const index = order.findIndex(([key]) => key === session.section);
      const neighbours = element("nav", {class:"ed-workshop-neighbours", "aria-label":"Parcourir les rubriques"});
      const previous = order[index - 1];
      const next = order[index + 1];
      if (previous) neighbours.append(sectionButton(session, previous[0], "‹ " + previous[1], "ed-neighbour-previous"));
      if (next) neighbours.append(sectionButton(session, next[0], next[1] + " ›", "ed-neighbour-next"));
      content.append(element("footer", {class:"ed-workshop-footer"}, neighbours));
    }
    shell.append(head, nav, content, planDialog);
    workspace().replaceChildren(shell);
    session.form = fieldset;
    session.refs = {sheet:shell, nav, heading, state:status, version, save, notice, reload, planDialog};
    if (results && planScroll) nav.scrollTop = planScroll;
    updateState(session);
  }
})();

(() => {
  "use strict";

  const ns = {
    word: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    rel: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    packageRel: "http://schemas.openxmlformats.org/package/2006/relationships",
    drawing: "http://schemas.openxmlformats.org/drawingml/2006/main",
    anchor: "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    picture: "http://schemas.openxmlformats.org/drawingml/2006/picture",
  };
  const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const encoder = new TextEncoder();
  const pageWidth = 11906;
  const pageMargin = 1134;
  const contentWidth = pageWidth - 2 * pageMargin;
  const omitted = new Set(["SCRIPT", "STYLE", "TEMPLATE", "IFRAME", "NOSCRIPT", "OBJECT", "EMBED", "BUTTON", "INPUT", "SELECT", "TEXTAREA"]);

  function xml(value) {
    return String(value ?? "").replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
      .replace(/[&<>"']/g, character => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;"})[character]);
  }

  const crcTable = Uint32Array.from({length: 256}, (_, index) => {
    let crc = index;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    return crc;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }

  // The package contains XML and already-compressed images. ZIP stored entries
  // allow a self-contained export without a runtime dependency or network call.
  function archive(files) {
    const local = [];
    const directory = [];
    let offset = 0;
    let directoryLength = 0;
    for (const [path, content] of files) {
      const name = encoder.encode(path);
      const data = typeof content === "string" ? encoder.encode(content) : content;
      const crc = crc32(data);
      const header = new Uint8Array(30 + name.length);
      const loc = new DataView(header.buffer);
      loc.setUint32(0, 0x04034b50, true);
      loc.setUint16(4, 20, true);
      loc.setUint16(12, 33, true);
      loc.setUint32(14, crc, true);
      loc.setUint32(18, data.length, true);
      loc.setUint32(22, data.length, true);
      loc.setUint16(26, name.length, true);
      header.set(name, 30);
      local.push(header, data);

      const record = new Uint8Array(46 + name.length);
      const central = new DataView(record.buffer);
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(14, 33, true);
      central.setUint32(16, crc, true);
      central.setUint32(20, data.length, true);
      central.setUint32(24, data.length, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);
      record.set(name, 46);
      directory.push(record);
      offset += header.length + data.length;
      directoryLength += record.length;
    }
    if (files.length > 65535 || offset + directoryLength > 0xffffffff) {
      throw Error("Le rapport dépasse la taille d’un document Word.");
    }
    const end = new Uint8Array(22);
    const footer = new DataView(end.buffer);
    footer.setUint32(0, 0x06054b50, true);
    footer.setUint16(8, files.length, true);
    footer.setUint16(10, files.length, true);
    footer.setUint32(12, directoryLength, true);
    footer.setUint32(16, offset, true);
    return new Blob([...local, ...directory, end], {type:mime});
  }

  function relationships(values) {
    return xmlHeader + `<Relationships xmlns="${ns.packageRel}">${values.map(({id, type, target, external}) =>
      `<Relationship Id="${id}" Type="${ns.rel}/${type}" Target="${xml(target)}"${external ? ' TargetMode="External"' : ''}/>`).join("")}</Relationships>`;
  }

  function styles() {
    const headingStyles = [32, 27, 24, 22, 21, 20].map((size, index) => {
      const level = index + 1;
      return `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${level <= 2 ? 330 : 220}" w:after="110"/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:color w:val="253B37"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
    });
    return xmlHeader + `<w:styles xmlns:w="${ns.word}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Aptos" w:hAnsi="Aptos"/><w:color w:val="253B37"/><w:sz w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="150" w:line="290" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      headingStyles.join("") +
      '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:color w:val="40685A"/><w:sz w:val="27"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:keepLines/><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="40685A"/><w:sz w:val="19"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Texte du tableau"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="30" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style></w:styles>';
  }

  function imageDimensions(bytes, png) {
    const data = new DataView(bytes.buffer);
    if (png) {
      const signature = [137, 80, 78, 71, 13, 10, 26, 10];
      if (bytes.length >= 24 && signature.every((byte, index) => bytes[index] === byte)) {
        return [data.getUint32(16), data.getUint32(20)];
      }
      return [];
    }
    if (bytes[0] !== 255 || bytes[1] !== 216) return [];
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset++] !== 255) return [];
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 217 || marker === 218 || offset + 2 > bytes.length) return [];
      if (marker === 1 || marker >= 208 && marker <= 215) continue;
      const length = data.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) return [];
      const frame = marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker);
      if (frame && length >= 7) return [data.getUint16(offset + 5), data.getUint16(offset + 3)];
      offset += length;
    }
    return [];
  }

  function paragraph(content, style = "", properties = "") {
    const formatting = (style ? `<w:pStyle w:val="${style}"/>` : "") + properties;
    return `<w:p>${formatting ? `<w:pPr>${formatting}</w:pPr>` : ""}${content}</w:p>`;
  }

  function run(value, properties = "", preserve = false) {
    const content = preserve ? String(value).split(/\r\n?|\n/) : [String(value).replace(/[ \t\r\n\f]+/g, " ")];
    const lines = content.map(line => `<w:t xml:space="preserve">${xml(line)}</w:t>`).join("<w:br/>");
    return `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ""}${lines}</w:r>`;
  }

  function hidden(node) {
    return omitted.has(node.tagName) || node.hasAttribute("hidden");
  }

  function documentContent(article) {
    const assets = [];
    const relations = [{id:"rId1", type:"styles", target:"styles.xml"}];
    const cellTargets = new Set(Array.from(article.querySelectorAll('a[href^="#"]'), link => link.getAttribute("href").slice(1)));
    const cellBookmarks = new Map(Array.from(article.querySelectorAll("td[id]")).filter(cell => cellTargets.has(cell.id))
      .map((cell, index) => [cell.id, {id:index + 1, name:"result_cell_" + (index + 1)}]));
    const relation = (type, target, external = false) => {
      if (external) {
        const existing = relations.find(item => item.type === type && item.target === target);
        if (existing) return existing.id;
      }
      const id = `rId${relations.length + 1}`;
      relations.push({id, type, target, external});
      return id;
    };

    function image(node, width = contentWidth) {
      const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(node.getAttribute("src") || "");
      const alt = node.getAttribute("alt") || "Figure";
      const fallback = () => run(`[${alt}]`);
      if (!match) return fallback();
      const png = match[1].toLowerCase() === "png";
      let bytes;
      try { bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0)); }
      catch { return fallback(); }
      const [widthPx, heightPx] = imageDimensions(bytes, png);
      if (!widthPx || !heightPx) return fallback();
      const n = assets.length + 1;
      const target = `media/image${n}.${png ? "png" : "jpg"}`;
      assets.push([`word/${target}`, bytes]);
      const id = relation("image", target);
      // Keep native size up to the available width and about three quarters of A4.
      const scale = Math.min(9525, width * 635 / widthPx, 7820000 / heightPx);
      const cx = Math.max(1, Math.round(widthPx * scale));
      const cy = Math.max(1, Math.round(heightPx * scale));
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Image ${n}" descr="${xml(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="${ns.picture}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Image ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }

    function inline(node, properties = "", preserve = false, width = contentWidth) {
      if (node.nodeType === 3) return node.nodeValue ? run(node.nodeValue, properties, preserve) : "";
      if (node.nodeType !== 1 || hidden(node)) return "";
      const tag = node.tagName;
      if (tag === "BR") return "<w:r><w:br/></w:r>";
      if (tag === "IMG") return image(node, width);
      if (["B", "STRONG"].includes(tag)) properties += "<w:b/>";
      if (["I", "EM"].includes(tag)) properties += "<w:i/>";
      if (tag === "SUB" || tag === "SUP") properties += `<w:vertAlign w:val="${tag === "SUB" ? "subscript" : "superscript"}"/>`;
      if (tag === "CODE") properties += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>';
      const href = tag === "A" ? node.getAttribute("href") : "";
      const bookmark = href?.startsWith("#") && cellBookmarks.get(href.slice(1));
      const linkStyle = '<w:color w:val="166B60"/><w:u w:val="single"/>';
      if (bookmark) {
        return `<w:hyperlink w:anchor="${bookmark.name}">${childrenInline(node, properties + linkStyle, preserve, width)}</w:hyperlink>`;
      }
      if (href && /^https?:\/\/[^\s]{1,2048}$/i.test(href)) {
        const link = relation("hyperlink", href, true);
        return `<w:hyperlink r:id="${link}">${childrenInline(node, properties + linkStyle, preserve, width)}</w:hyperlink>`;
      }
      return childrenInline(node, properties, preserve, width);
    }

    function childrenInline(node, properties, preserve, width) {
      return Array.from(node.childNodes, child => inline(child, properties, preserve, width)).join("");
    }

    function table(node) {
      const rows = Array.from(node.rows, row => {
        return Array.from(row.cells).map(cell => ({cell, span: Math.min(1000, cell.colSpan || 1)}));
      });
      const columns = Math.max(0, ...rows.map(row => row.reduce((sum, {span}) => sum + span, 0)));
      if (!columns) return "";
      const width = Math.floor(contentWidth / columns);
      const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map(side =>
        `<w:${side} w:val="single" w:sz="4" w:color="D5E1DB"/>`).join("");
      const grid = `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(columns)}</w:tblGrid>`;
      const body = rows.map((row, index) => {
        if (!row.length) return "";
        const header = node.rows[index].parentElement?.tagName === "THEAD";
        const cells = row.map(({cell, span}) => {
          const shade = cell.tagName === "TH" ? '<w:shd w:fill="EAF3ED"/>' : "";
          const merge = span > 1 ? `<w:gridSpan w:val="${span}"/>` : "";
          const props = `<w:tcPr><w:tcW w:w="${width * span}" w:type="dxa"/>${merge}${shade}</w:tcPr>`;
          const labels = cell.tagName === "TH" ? "<w:b/>" : "";
          let content = childrenInline(cell, labels, false, width * span - 100);
          const bookmark = cellBookmarks.get(cell.id);
          if (bookmark) content = `<w:bookmarkStart w:id="${bookmark.id}" w:name="${bookmark.name}"/>${content}<w:bookmarkEnd w:id="${bookmark.id}"/>`;
          return `<w:tc>${props}${paragraph(content, "TableText")}</w:tc>`;
        }).join("");
        return `<w:tr><w:trPr><w:cantSplit/>${header ? "<w:tblHeader/>" : ""}</w:trPr>${cells}</w:tr>`;
      }).join("");
      const caption = node.caption ? paragraph(childrenInline(node.caption), "Caption", "<w:keepNext/>") : "";
      return `${caption}<w:tbl><w:tblPr><w:tblW w:w="${contentWidth}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>${grid}${body}</w:tbl>`;
    }

    function list(node, depth) {
      const ordered = node.tagName === "OL";
      const start = Number(node.getAttribute("start")) || 1;
      return Array.from(node.children).filter(child => child.tagName === "LI" && !hidden(child)).map((child, index) => {
        const marker = ordered ? `${start + index}. ` : "•  ";
        const content = Array.from(child.childNodes).filter(item => !["OL", "UL"].includes(item.tagName))
          .map(item => inline(item)).join("");
        const sublists = Array.from(child.children).filter(item => ["OL", "UL"].includes(item.tagName));
        return paragraph(run(marker) + content, "", `<w:ind w:left="${Math.min(depth, 6) * 360}" w:hanging="220"/>`) +
          sublists.map(item => list(item, depth + 1)).join("");
      }).join("");
    }

    function block(node) {
      if (node.nodeType === 3) return node.nodeValue.trim() ? paragraph(inline(node)) : "";
      if (node.nodeType !== 1 && node.nodeType !== 11) return "";
      if (node.nodeType === 1 && hidden(node)) return "";
      const tag = node.tagName;
      if (/^H[1-6]$/.test(tag)) return paragraph(childrenInline(node), `Heading${tag[1]}`);
      if (tag === "P") {
        const style = node.classList.contains("analysis-title") ? "Subtitle" : "";
        return paragraph(childrenInline(node, "", node.classList.contains("ed-prose")), style);
      }
      if (tag === "PRE") return paragraph(run(node.textContent,
        '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/>', true));
      if (tag === "DT") return paragraph(childrenInline(node, "<w:b/>"), "", "<w:keepNext/>");
      if (["DD", "BLOCKQUOTE"].includes(tag)) return paragraph(childrenInline(node), "", '<w:ind w:left="260"/>');
      if (["FIGCAPTION", "CAPTION"].includes(tag)) return paragraph(childrenInline(node), "Caption");
      if (tag === "TABLE") return table(node);
      if (["OL", "UL"].includes(tag)) return list(node, 1);
      if (tag === "IMG") return paragraph(image(node));
      if (tag === "NAV" || tag === "HR") return "";
      if (["A", "SPAN", "B", "STRONG", "I", "EM", "SMALL", "CODE"].includes(tag)) return paragraph(inline(node));
      const pageBreak = node.nodeType === 1 && node.getAttribute("data-report-break") === "page" ?
        paragraph('<w:r><w:br w:type="page"/></w:r>') : "";
      return pageBreak + Array.from(node.childNodes, block).join("");
    }

    const content = block(article);
    const page = `<w:sectPr><w:pgSz w:w="${pageWidth}" w:h="16838"/><w:pgMar w:top="${pageMargin}" w:right="${pageMargin}" w:bottom="${pageMargin}" w:left="${pageMargin}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
    const word = `${xmlHeader}<w:document xmlns:w="${ns.word}" xmlns:r="${ns.rel}" xmlns:wp="${ns.anchor}" xmlns:a="${ns.drawing}" xmlns:pic="${ns.picture}"><w:body>${content}${page}</w:body></w:document>`;
    return {word, relations, assets};
  }

  function buildReportDocx(article) {
    const {word, relations, assets} = documentContent(article);
    const contentTypes = `${xmlHeader}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${mime}.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
    return archive([
      ["[Content_Types].xml", contentTypes],
      ["_rels/.rels", relationships([{id:"rId1", type:"officeDocument", target:"word/document.xml"}])],
      ["word/document.xml", word],
      ["word/_rels/document.xml.rels", relationships(relations)],
      ["word/styles.xml", styles()],
      ...assets,
    ]);
  }

  function exportReportDocx(article, filename = "rapport.docx") {
    const blob = buildReportDocx(article);
    const url = URL.createObjectURL(blob);
    const name = String(filename).replace(/\.docx$/i, "").trim().replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-");
    const download = document.createElement("a");
    download.href = url;
    download.download = `${name || "rapport"}.docx`;
    document.body.append(download);
    download.click();
    download.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  window.buildReportDocx = buildReportDocx;
  window.exportReportDocx = exportReportDocx;
})();

(() => {
  const ids = Array.from({length:8}, (_, index) => "plannedUse" + (index + 1));
  const priorities = {
    primary:"Principale", secondary:"Secondaire", sensitivity:"Sensibilité", exploratory:"Exploratoire"
  };
  const fields = {
    question:{label:"Question d’analyse", max:260},
    priority:{label:"Place dans le plan"},
    population:{label:"Population et unité d’analyse"},
    criterion:{label:"Critère ou variable d’intérêt"},
    timepoint:{label:"Point de départ et fenêtre de mesure", hint:"Pour une mesure unique, indiquez le moment du recueil."},
    estimate:{label:"Quantité à estimer et dénominateur", hint:"Selon la question, précisez la mesure attendue, le dénominateur ou le groupe de référence."},
    method:{label:"Méthode statistique prévue"},
    missing:{label:"Traitement prévu des données manquantes"},
    output:{label:"Sortie attendue", hint:"Précisez le tableau, la figure ou le résultat textuel à produire."},
    remaining:{label:"Décisions à préciser"},
    rationale:{label:"Motif ou conclusion de la décision"}
  };
  const fieldKeys = Object.keys(fields);
  const required = fieldKeys.slice(0, 9);
  const textLimit = 760;
  const clean = value => typeof value === "string" ? value.trim() : "";
  const inputText = value => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uD800-\uDFFF]/gu, "");

  function readRow(values, id) {
    const raw = typeof values === "function" ? values(id) : values?.[id];
    let decoded;
    try { decoded = JSON.parse(raw); } catch { decoded = null; }
    const row = Object.fromEntries(fieldKeys.map(key => [key, typeof decoded?.[key] === "string" ? decoded[key] : ""]));
    if (!Object.hasOwn(priorities, row.priority)) row.priority = "";
    row.status = decoded?.status === "confirmed" ? "confirmed" : "";
    return row;
  }

  const hasContent = row => fieldKeys.some(key => clean(row[key]));

  function read(values) {
    return ids.map(id => ({id, ...readRow(values, id)})).filter(hasContent);
  }

  function entries(values) {
    return read(values).flatMap(row => {
      const question = clean(row.question);
      const priority = priorities[row.priority];
      const details = fieldKeys.slice(2).filter(key => key !== "remaining").flatMap(key => clean(row[key]) ?
        [fields[key].label + " : " + clean(row[key])] : []);
      if (!question && !priority && !details.length) return [];
      const label = priority ? "Analyse prévue · " + priority.toLowerCase() : "Analyse prévue";
      return [{key:row.id, label, text:[question, ...details].filter(Boolean).join("\n") || priority,
        inlineText:question || clean(row.estimate) || clean(row.method) || undefined}];
    });
  }

  function editor(ctx) {
    const {el, value, setValues} = ctx;
    const list = el("div", {class:"ed-stat-cards ed-planned-list"});
    const add = el("button", {type:"button", id:"ed-add-plannedUse", class:"ed-button ed-primary", text:"Ajouter une analyse prévue"});
    const cards = new Map();
    let sources = ctx.sourceOptions?.() ?? {};
    const used = id => Boolean(ctx.isUsed?.(id));
    const references = id => ctx.variableReferences?.(id + ".criterion") ?? [];
    const referenceKey = id => JSON.stringify(references(id).map(row => [row.packId, row.form, row.name]));

    function syncAdd() {
      add.disabled = cards.size === ids.length;
    }

    function appendCard(id, data, open) {
      const index = ids.indexOf(id);
      const title = el("span", {class:"ed-stat-card-name"});
      const badge = el("span", {class:"ed-stat-card-status"});
      const summary = el("summary", {}, title, " ", badge);
      const card = el("details", {class:"ed-stat-card ed-planned-card", "data-row-index":index + 1}, summary);
      card.open = open;
      const controls = {};
      const outputPreview = el("dl", {class:"ed-planned-output-content"});
      const output = el("details", {class:"ed-planned-output"},
        el("summary", {text:"Voir la structure de la sortie"}), outputPreview);
      const feedback = el("p", {class:"ed-context-hint ed-planned-current", role:"status"});
      const confirm = el("button", {type:"button", class:"ed-button", text:"Confirmer les choix"});
      const remove = el("button", {type:"button", class:"ed-button ed-subtle", text:"Retirer l’analyse"});
      const inUse = el("p", {class:"ed-context-hint", text:"Cette fiche est liée à une méthode appliquée."});
      let previousReference = referenceKey(id);

      function save() {
        setValues({[id]:hasContent(data) || references(id).length ? JSON.stringify(data) : ""});
      }

      function update(part, next) {
        if (clean(data[part]) !== clean(next)) data.status = "";
        data[part] = next;
        feedback.textContent = "";
        sync();
        save();
      }

      function sourcePicker(part, input) {
        const maxLength = fields[part].max ?? textLimit;
        let options = [];
        let signature;
        const selectId = input.id + "-source";
        const select = el("select", {id:selectId, class:"ed-input"});
        const selected = el("p", {class:"ed-context-hint"});
        const copy = el("button", {type:"button", class:"ed-button ed-subtle", text:"Reprendre ce repère"});
        const picker = el("details", {class:"ed-planned-source"}, el("summary", {text:"Reprendre un repère"}),
          el("div", {class:"ed-field"}, el("label", {for:selectId, text:"Repère pour « " + fields[part].label + " »"}), select),
          selected, copy);
        function syncSource() {
          options = (sources[part] ?? []).filter(option => clean(option?.label) &&
            clean(option?.value) && inputText(option.value).length <= maxLength);
          const next = JSON.stringify(options);
          if (next !== signature) {
            const chosen = select.value;
            select.replaceChildren(el("option", {value:"", text:"Choisir un repère"}),
              ...options.map(({label, value}) => el("option", {value, text:label})));
            select.value = options.some(item => item.value === chosen) ? chosen : "";
            signature = next;
          }
          picker.hidden = !options.length;
          const option = options.find(item => item.value === select.value);
          selected.textContent = option?.value ?? "";
          selected.hidden = !option;
          copy.disabled = !option || clean(data[part]) === clean(option.value);
          copy.textContent = clean(data[part]) ? "Remplacer par ce repère" : "Reprendre ce repère";
        }
        select.addEventListener("change", syncSource);
        copy.addEventListener("click", () => {
          const option = options.find(item => item.value === select.value);
          if (!option) return;
          input.value = inputText(option.value);
          update(part, input.value);
          picker.open = false;
          input.focus();
        });
        controls[part].syncSource = syncSource;
        syncSource();
        return picker;
      }

      function field(part) {
        const {label, max, hint} = fields[part];
        const controlId = "ed-" + id + "-" + part;
        const attrs = {class:"ed-input", id:controlId};
        const input = part === "priority" ? el("select", attrs,
          el("option", {value:"", text:"Choisir une place"}),
          ...Object.entries(priorities).map(([value, text]) => el("option", {value, text}))) :
          el(max ? "input" : "textarea", {...attrs, ...(max ? {type:"text"} : {rows:2}), maxlength:max ?? textLimit});
        input.value = data[part];
        input.addEventListener(part === "priority" ? "change" : "input", () => update(part, inputText(input.value)));
        controls[part] = {input};
        if (hint) input.setAttribute("aria-describedby", controlId + "-hint");
        return el("div", {class:"ed-field ed-stat-field", "data-part":part},
          el("label", {for:controlId, text:label}), input,
          hint ? el("small", {class:"ed-writing-field-hint", id:controlId + "-hint", text:hint}) : null,
          part === "criterion" ? ctx.variableTools?.(id + ".criterion", {single:true, subject:input}) : null,
          sourcePicker(part, input));
      }

      function sync() {
        const confirmed = data.status === "confirmed";
        title.textContent = [clean(data.question) || "Question à renseigner", priorities[data.priority]].filter(Boolean).join(" · ");
        badge.textContent = confirmed ? "Choix confirmés" : "À préciser";
        badge.dataset.pending = String(!confirmed);
        confirm.textContent = confirmed ? "Rouvrir les décisions" : "Confirmer les choix";
        remove.disabled = used(id);
        inUse.hidden = !remove.disabled;
        for (const {syncSource} of Object.values(controls)) syncSource?.();

        output.hidden = !clean(data.output);
        if (output.hidden) output.open = false;
        outputPreview.replaceChildren(...["output", "population", "criterion", "timepoint", "estimate"].flatMap(part => {
          const text = clean(data[part]) || (part === "criterion" ? references(id).map(item => item.label || item.name).join(", ") : "");
          return text ? [el("dt", {text:fields[part].label}), el("dd", {text})] : [];
        }));
      }

      confirm.addEventListener("click", () => {
        if (data.status === "confirmed") {
          data.status = "";
          feedback.textContent = "Les décisions sont à préciser.";
        } else {
          const incomplete = required.find(part => !clean(data[part]) && !(part === "criterion" && references(id).length));
          if (incomplete || clean(data.remaining)) {
            feedback.textContent = incomplete ? "Champ à renseigner pour confirmer les choix · " + fields[incomplete].label :
              "Réglez les décisions restantes et retirez-les de ce champ avant de confirmer.";
            controls[incomplete || "remaining"].input.focus();
            return;
          }
          data.status = "confirmed";
          feedback.textContent = "Choix confirmés pour cette version de la fiche.";
        }
        sync();
        save();
      });

      remove.addEventListener("click", () => {
        if (used(id)) return;
        cards.delete(id);
        card.remove();
        const removed = ctx.clearVariableReferences?.(id + ".criterion");
        if (value(id) || removed) setValues({[id]:""});
        syncAdd();
        add.focus();
      });

      card.append(el("div", {class:"ed-stat-card-body"},
        el("div", {class:"ed-stat-fields"}, ...fieldKeys.slice(0, 2).map(field)),
        el("div", {class:"ed-stat-fields"}, ...fieldKeys.slice(2, 9).map(field)), output,
        el("div", {class:"ed-stat-fields"}, ...fieldKeys.slice(9).map(field)),
        el("div", {class:"ed-planned-actions"}, confirm, remove), feedback, inUse));
      sync();
      const next = ids.slice(index + 1).find(other => cards.has(other));
      list.insertBefore(card, cards.get(next)?.card ?? null);
      cards.set(id, {card, refresh() {
        const currentReference = referenceKey(id);
        const changed = previousReference !== currentReference;
        previousReference = currentReference;
        if (changed && data.status) {
          data.status = "";
          feedback.textContent = "Le critère a changé. Les choix sont à confirmer de nouveau.";
          sync();
          save();
        } else if (changed || remove.disabled !== used(id)) sync();
        else for (const {syncSource} of Object.values(controls)) syncSource?.();
      }});
      syncAdd();
      return controls.question.input;
    }

    for (const id of ids) {
      const row = readRow(value, id);
      if (hasContent(row) || references(id).length || used(id)) appendCard(id, row, row.status !== "confirmed");
    }
    add.addEventListener("click", () => {
      const next = ids.find(id => !cards.has(id));
      if (next) appendCard(next, readRow(value, next), true).focus();
    });
    ctx.onValuesChange?.(() => {
      sources = ctx.sourceOptions?.() ?? {};
      for (const {refresh} of cards.values()) refresh();
    });
    return el("div", {class:"ed-planned-editor"}, add, list);
  }

  window.analysisPlanning = {read, entries, editor};
})();

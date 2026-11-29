(() => {
  "use strict";

  const pages = () => window.studyCards ?? {};
  const descriptors = () => Object.values(pages()).flat();
  const present = value => Array.isArray(value) ? value.length > 0 : Boolean(value?.trim());
  const variableTarget = id => "study.variables." + id;

  function context(report) {
    const rows = id => report.studyStructure?.[id] ?? [];
    const one = id => rows(id)[0] ?? {};
    const get = (id, rowId) => rows(id).find(row => row._id === rowId) ?? {};
    const questions = rows("questions");
    const legacy = page => report.writingFields?.[page] ?? {};
    const profile = one("profile");
    const types = {descriptive:"describe", comparative:"compare", preparation:"prepare"};
    const earlierIntent = legacy("objectif").analysisType;
    return {rows, one, get, legacy, profile,
      family:profile.family || legacy("design").designFamily,
      intent:(questions.find(row => row.role === "primary") ?? questions[0])?.intent || types[earlierIntent] ||
        (["feasibility", "sensitivity"].includes(earlierIntent) ? earlierIntent : undefined),
      intents:questions.map(row => row.intent).filter(Boolean),
      scale:one("criteria").scale,
      variable:id => report.variableReferences?.[variableTarget(id)]?.[0]};
  }

  const applies = (descriptor, ...args) => !descriptor.when || descriptor.when(...args);

  function choices(field, row, ctx) {
    if (field.type === "ref") {
      const target = descriptors().find(card => card.id === field.target);
      if (!target || !applies(target, ctx)) return [];
      return ctx.rows(field.target).filter(item => item._id !== row._id || !field.excludeSelf)
        .map(item => [item._id, item.name || item.title || "Fiche à nommer"]);
    }
    return typeof field.options === "function" ? field.options(row, ctx) : field.options ?? [];
  }

  function obsoleteChoice(field, row, ctx) {
    const value = row[field.key];
    if (!["ref", "select", "multi"].includes(field.type) || !present(value)) return false;
    const options = new Map(choices(field, row, ctx));
    return (Array.isArray(value) ? value : [value]).some(code => !options.has(code));
  }

  function displayValue(field, row, ctx) {
    if (field.type === "dictionary") {
      const reference = ctx.variable(row._id);
      return reference ? [reference.label || reference.name, [reference.form, reference.name].filter(Boolean).join(" / "),
        [reference.packName, reference.packId.slice(0, 10)].filter(Boolean).join(" · ")].filter(Boolean).join(" · ") : "";
    }
    const value = row[field.key];
    if (!present(value)) return "";
    if (["ref", "select", "multi"].includes(field.type)) {
      const options = new Map(choices(field, row, ctx));
      return (Array.isArray(value) ? value : [value]).map(item => options.get(item)).filter(Boolean).join(", ");
    }
    return value;
  }

  function entries(report, page) {
    const ctx = context(report);
    return (pages()[page] ?? []).filter(card => applies(card, ctx)).flatMap(card => ctx.rows(card.id).flatMap(row => {
      if (card.publish === false || (typeof card.publish === "function" && !card.publish(row, ctx))) return [];
      const fields = card.fields.filter(field => !field.internal && applies(field, row, ctx));
      const details = fields.flatMap(field => {
        const value = displayValue(field, row, ctx);
        return value && field.key !== "name" ? [{key:field.key, label:field.label, value}] : [];
      });
      const name = fields.some(field => field.key === "name") ? row.name : "";
      return details.length || (name && (card.publishName || card.id === "questions")) ? [{key:card.id + "-" + row._id,
        label:[card.label, name].filter(Boolean).join(" · "),
        text:details.map(({label, value}) => label + " : " + value).join("\n"), details}]: [];
    }));
  }

  function issues(report) {
    const ctx = context(report);
    return Object.entries(pages()).flatMap(([section, cards]) => cards.filter(card => applies(card, ctx)).flatMap(card =>
      ctx.rows(card.id).flatMap(row => {
        if (!Object.entries(row).some(([key, value]) => key !== "_id" && present(value))) return [];
        return card.fields.filter(field => applies(field, row, ctx)).flatMap(field => {
          const shown = displayValue(field, row, ctx);
          const required = typeof field.required === "function" ? field.required(row, ctx) : field.required;
          const reason = obsoleteChoice(field, row, ctx) ? "Choix antérieur à revoir pour cette branche" :
            required && !shown ? "Décision à préciser" : "";
          return reason ? [{section, card:card.id, row:row._id, field:field.key, label:field.label, tab:card.tab,
            message:reason + " · " + [card.label, row.name, field.label].filter(Boolean).join(" / "), level:"warning"}] : [];
        });
      })));
  }

  function editor({page, tab, report, el, appearance, panelStates, edit, leading, pickVariable, viewVariable, openOutput, outputLinked,
    mountOutput, referenceValues, visitReference, focus}) {
    const cards = (pages()[page] ?? []).filter(card => (card.tab ?? "content") === tab);
    if (!cards.length) return null;
    const h = (tag, attrs, ...children) => el(tag, attrs, ...children.filter(child => child != null && child !== false));
    const buildButton = (label, run, css = "ed-subtle") => {
      const control = h("button", {class:"ed-button " + css, type:"button", text:label});
      control.addEventListener("click", run);
      return control;
    };
    const root = h("div", {class:"ed-study-layout", "data-study-page":page});
    const body = h("div", {class:"ed-study-body ed-design-primary"});
    const primary = leading ? h("div", {class:"ed-study-primary"}, leading, body) : body;
    const preview = appearance.reportPreview(h, `ed-study-preview-${page}-${tab}`, "Dans le rapport", {paper:true});
    const trigger = buildButton("Aperçu de la rubrique", () => preview.show(trigger), "ed-subtle ed-study-preview-trigger");
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-controls", preview.dialog.id);
    trigger.setAttribute("aria-expanded", "false");
    root.studyPreviewTrigger = trigger;
    root.studyPrimary = primary;
    const sequenceKind = page === "cadre" ? "cadre" : page === "tailleEtude" ? "taille" : "population";
    const timeline = h("ol", {class:"ed-study-sequence ed-study-sequence-" + sequenceKind,
      "aria-label":page === "cadre" ? "Frise des fenêtres" : page === "tailleEtude" ? "Effectifs de la sélection" : "Étapes de la sélection", hidden:""});
    root.append(primary, h("aside", {class:"ed-study-rail ed-study-preview-pane", "aria-label":"Dans le rapport"}, preview.node), preview.dialog);
    let syncCards = [];
    const getContext = () => context(report);
    root.studySync = sync;

    function sync() {
      const ctx = getContext();
      for (const update of syncCards) update(ctx);
      const passage = entries(report, page);
      preview.update(passage.slice(0, 2), passage);
      const sequence = page === "cadre" ? ctx.rows("windows") : page === "tailleEtude" ? ctx.rows("sampleCounts") :
        page === "population" && tab === "observed" ? ctx.rows("flow") : [];
      timeline.hidden = !sequence.length;
      if (sequence.length) timeline.replaceChildren(...sequence.map(row => page === "cadre" ? windowLine(row, ctx) : countLine(row, ctx)));
    }

    function cardValue(cardId, key, row, ctx) {
      const field = descriptors().find(card => card.id === cardId)?.fields.find(field => field.key === key);
      return field && applies(field, row, ctx) ? displayValue(field, row, ctx) : "";
    }

    function windowLine(row, ctx) {
      const interval = (start, end) => present(start) && present(end) ? start + " → " + end :
        present(start) ? start : present(end) ? "Fin · " + end : "";
      let planned = "", observed = "", contextLabel = "";
      if (row.mode === "civil") {
        planned = interval(row.plannedStart, row.plannedEnd);
        observed = interval(row.observedStart, row.observedEnd);
      } else if (row.mode === "relative" || row.mode === "event") {
        const anchor = row.anchor === "other" ? row.customAnchor : cardValue("windows", "anchor", row, ctx);
        contextLabel = [anchor && "Repère · " + anchor, cardValue("windows", "unit", row, ctx)].filter(Boolean).join(" · ");
        planned = row.mode === "relative" ? interval(row.start, row.end) : [row.start, row.eventEnd].filter(present).join(" · ");
        observed = row.mode === "relative" ? interval(row.observedOffsetStart, row.observedOffsetEnd) :
          [row.observedOffsetStart, row.observedEventEnd].filter(present).join(" · ");
      } else if (row.mode === "extraction") {
        observed = [row.extractedOn && "Extraction · " + row.extractedOn, row.pack && "Export · " + row.pack,
          row.coverageEnd && "Couverture jusqu’au " + row.coverageEnd, row.executionDate && "Calcul · " + row.executionDate].filter(Boolean).join(" · ");
      }
      const missing = row.mode === "na" ? "Sans objet" : "Non renseigné";
      return h("li", {}, h("div", {}, h("strong", {text:row.name || "Fenêtre à nommer"}),
        contextLabel ? h("small", {text:contextLabel}) : null), h("dl", {},
        h("div", {}, h("dt", {text:"Prévu"}), h("dd", {text:planned || (row.mode === "extraction" ? "Sans objet" : missing)})),
        h("div", {}, h("dt", {text:"Observé"}), h("dd", {text:observed || missing}))));
    }

    function countLine(row, ctx) {
      const linked = ctx.get("flow", row.step);
      const source = linked._id ? linked : row;
      const card = linked._id || page === "population" ? "flow" : "sampleCounts";
      const unit = cardValue(card, "unit", source, ctx);
      const scope = ["population", "group", "window"].map(key => cardValue(card, key, source, ctx)).filter(Boolean);
      const count = source.countStatus === "na" ? "Sans objet" : source.countStatus === "undocumented" ? "Non documenté" :
        source.count || "Non renseigné";
      const label = /^[0-9]{1,15}$/.test(count) ? Number(count).toLocaleString("fr-FR") : count;
      return h("li", {}, h("div", {}, h("strong", {text:row.name || source.name || "Effectif à nommer"}),
        unit ? h("small", {text:"Unité · " + unit}) : null, scope.length ? h("small", {text:scope.join(" · ")}) : null),
        h("strong", {class:"ed-study-sequence-count", text:label}));
    }

    function methodPairs(card, row, ctx) {
      if (card.id === "analyses") return ctx.rows("applied").filter(applied => applied.analysis === row._id)
        .map(applied => [row, applied]);
      if (card.id !== "applied") return [];
      const plan = ctx.get("analyses", row.analysis);
      return plan._id ? [[plan, row]] : [];
    }

    function methodComparison(plan, applied, ctx, card) {
      const status = cardValue("applied", "status", applied, ctx);
      const planned = plan.planStatus === "unavailable" ? "Plan indisponible" :
        [cardValue("analyses", "methodOther", plan, ctx) || cardValue("analyses", "method", plan, ctx),
          cardValue("analyses", "methodDetails", plan, ctx)].filter(Boolean).join(" · ") ||
          (applied.status === "noPlan" ? "Plan indisponible" : "Non renseigné");
      const actual = applied.status === "notDone" ? status :
        [cardValue("applied", "method", applied, ctx), cardValue("applied", "details", applied, ctx)].filter(Boolean).join(" · ") || "Non renseigné";
      const reason = cardValue("applied", "reason", applied, ctx) || cardValue("applied", "execution", applied, ctx) ||
        (["changed", "added", "notDone"].includes(applied.status) ? "Motif à documenter" : "");
      const other = card.id === "analyses" ? ["applied", applied, "Voir la méthode appliquée"] : ["analyses", plan, "Voir la fiche d’analyse"];
      const outputs = ctx.rows("outputs").filter(output => window.studyOutputAnalysis(output, ctx) === plan._id);
      const links = visitReference ? [
        buildButton(other[2], () => visitReference(other[0], other[1]._id), "ed-method-link"),
        ...outputs.map(output => buildButton(outputs.length === 1 ? "Voir le résultat associé" : "Voir · " + (output.name || "Sortie à nommer"),
          () => visitReference("outputs", output._id), "ed-method-link"))
      ] : [];
      return h("div", {}, h("dl", {class:"ed-study-method-comparison", "aria-label":applied.name || plan.name || "Comparaison des méthodes"},
        ...[["Prévu", planned], ["Appliqué", actual], ["Motif ou repère", reason]].filter(([, value]) => value).map(([label, value]) =>
          h("div", {}, h("dt", {text:label}), h("dd", {text:value})))),
        links.length ? h("div", {class:"ed-study-actions"}, ...links) : null);
    }

    function relatedReading(card, row, ctx) {
      if (card.id !== "risks") return methodPairs(card, row, ctx).map(([plan, applied]) => methodComparison(plan, applied, ctx, card));
      return ctx.rows("mitigations").filter(measure => measure.risk === row._id).map(measure => {
        const risk = cardValue("risks", "mechanism", row, ctx) || cardValue("risks", "kind", row, ctx) || row.name;
        const action = cardValue("mitigations", "actual", measure, ctx) || cardValue("mitigations", "plan", measure, ctx) || measure.name;
        const label = ["applied", "both", "different"].includes(measure.state) ? "Mesure appliquée" :
          measure.state === "planned" ? "Mesure prévue" : "Mesure documentée";
        return h("div", {}, h("dl", {class:"ed-study-method-comparison"},
          ...[["Risque de biais", risk], [label, action]].filter(([, value]) => value).map(([name, value]) =>
            h("div", {}, h("dt", {text:name}), h("dd", {text:value})))),
          visitReference ? buildButton("Voir la mesure associée", () => visitReference("mitigations", measure._id), "ed-method-link") : null);
      });
    }

    function write(card, row, field, value) {
      edit(() => {
        const items = report.studyStructure[card.id] ??= [];
        if (!items.includes(row)) items.push(row);
        if (present(value)) row[field.key] = value;
        else delete row[field.key];
        if (card.id === "outputs" && field.key === "expected" && value) {
          const expected = getContext().get("expectedOutputs", value);
          for (const key of ["kind", "format", "name"]) if (!row[key] && expected[key]) row[key] = expected[key];
        }
        if (!card.repeat && Object.keys(row).length === 1) delete report.studyStructure[card.id];
      });
      sync();
    }

    function expectedOutputs() {
      const pending = getContext().rows("expectedOutputs").filter(row => present(row.name) &&
        !getContext().rows("outputs").some(output => output.expected === row._id));
      if (!pending.length) return null;
      const select = h("select", {class:"ed-input"}, h("option", {value:"", text:"Choisir une sortie attendue"}),
        ...pending.map(row => h("option", {value:row._id, text:row.name})));
      const apply = buildButton("Créer la sortie", () => {
        const expected = pending.find(row => row._id === select.value);
        if (!expected) return;
        const item = {_id:crypto.randomUUID(), origin:"expected", expected:expected._id};
        for (const key of ["kind", "format", "name"]) if (expected[key]) item[key] = expected[key];
        edit(() => (report.studyStructure.outputs ??= []).push(item));
        draw("outputs", item._id);
      });
      apply.disabled = true;
      select.addEventListener("change", () => { apply.disabled = !select.value; });
      return h("details", {class:"ed-study-model"}, h("summary", {text:"Reprendre une sortie attendue"}),
        h("label", {class:"ed-field"}, h("span", {text:"Sortie prévue"}), select), apply);
    }

    function renderField(card, row, field) {
      const id = `study-${page}-${card.id}-${row._id}-${field.key}`;
      const type = field.type;
      const wrapper = h("div", {class:"ed-study-field", "data-study-field":field.key});
      const previous = h("small", {class:"ed-study-warning", hidden:""});
      const help = h("small", {class:"ed-context-hint", id:id + "-help", text:field.help ?? "", ...(field.help ? {} : {hidden:""})});
      const changed = value => write(card, row, field, value);
      let input;
      let update;

      if (type === "dictionary") {
        const caption = h("span", {class:"ed-study-reference"});
        const pick = buildButton("Référencer une variable", () => pickVariable?.(row, pick, () => sync()));
        const inspect = buildButton("Voir la fiche du dictionnaire", () => viewVariable?.(row, inspect));
        update = ctx => {
          caption.textContent = displayValue(field, row, ctx) || "Aucune variable référencée";
          inspect.hidden = !ctx.variable(row._id);
        };
        wrapper.append(h("strong", {text:field.label}), caption, h("div", {class:"ed-study-actions"}, pick, inspect));
      } else if (type === "select" || type === "multi" || type === "ref") {
        const combined = type === "multi" || field.multiple;
        const options = choices(field, row, getContext());
        if ((type === "multi" || (type === "select" && options.length > 0 && (options.length <= 6 || field.key === "intent"))) &&
            typeof field.options !== "function") {
          const tiles = h("div", {class:"ed-design-options"});
          const group = h("fieldset", {class:"ed-study-options ed-design-axis ed-method-choice"},
            h("legend", {class:"ed-design-axis-legend", text:field.label}), tiles);
          const iconNames = {describe:"crossSectional", association:"model", causal:"compare", predict:"model", diagnostic:"target",
            agreement:"compare", sensitivity:"variant", feasibility:"verify", prepare:"reference", beforeAfter:"clock"};
          const inputs = options.map(([code, label]) => {
            const control = h("input", {id:id + "-" + code, type:combined ? "checkbox" : "radio", name:id, value:code});
            control.addEventListener("change", () => changed(combined ? inputs.filter(item => item.checked).map(item => item.value) : control.value));
            const pictogram = ["intent", "family"].includes(field.key) ? appearance.designIcon(iconNames[code] ?? code, 17) : null;
            tiles.append(h("label", {class:"ed-design-option"}, control,
              h("span", {class:"ed-design-option-face"}, pictogram, h("span", {text:label}))));
            return control;
          });
          const clear = !combined && buildButton("Effacer le choix", () => { changed(""); inputs[0]?.focus(); }, "ed-subtle ed-study-clear");
          if (clear) {
            clear.setAttribute("aria-label", `Effacer le choix « ${field.label} »`);
            tiles.append(clear);
          }
          input = inputs[0];
          if (field.help) group.setAttribute("aria-describedby", help.id);
          update = () => {
            for (const control of inputs) control.checked = combined ? (row[field.key] ?? []).includes(control.value) : row[field.key] === control.value;
            if (clear) clear.hidden = !present(row[field.key]);
          };
          wrapper.append(group);
        } else {
          input = h("select", {class:"ed-input", id, ...(combined ? {multiple:"", size:"4"} : {})});
          input.addEventListener("change", () => changed(combined ? [...input.selectedOptions].map(option => option.value) : input.value));
          let rendered;
          update = ctx => {
            const next = choices(field, row, ctx);
            const signature = JSON.stringify(next);
            if (signature !== rendered) {
              input.replaceChildren(...(!combined ? [h("option", {value:"", text:type === "ref" ? "Sélectionner une fiche" : "Choisir"})] : []),
                ...next.map(([value, label]) => h("option", {value, text:label})));
              rendered = signature;
            }
            const current = row[field.key] ?? "";
            for (const item of input.options) item.selected = combined ? current.includes(item.value) : current === item.value;
          };
          wrapper.append(h("label", {for:id, text:field.label}), input);
        }
      } else {
        input = h(type === "area" ? "textarea" : "input", {class:"ed-input", id,
          ...(type === "area" ? {rows:"3", maxlength:"16000"} : {type:type === "number" ? "number" : type === "date" ? "date" : type === "url" ? "url" : "text",
            ...(type === "number" ? {step:"any"} : {maxlength:"16000"})})});
        if (field.placeholder) input.placeholder = field.placeholder;
        input.value = row[field.key] ?? "";
        input.addEventListener("input", () => changed(input.value));
        update = () => { if (input.value !== (row[field.key] ?? "")) input.value = row[field.key] ?? ""; };
        wrapper.append(h("label", {for:id, text:field.label}), input);
      }
      if (input && field.help && !input.matches("input[type=radio], input[type=checkbox]")) input.setAttribute("aria-describedby", help.id);
      wrapper.append(help, previous);
      if (type === "ref" && visitReference) {
        wrapper.append(buildButton("Ouvrir les fiches de référence", () => visitReference(field.target, row[field.key]), "ed-method-link"));
      }
      const reuse = referenceValues?.(card, field);
      if (reuse?.value && input && ["text", "area", "url"].includes(type)) {
        const use = buildButton("Reprendre · " + reuse.label, () => {
          if (!present(row[field.key])) { input.value = reuse.value; changed(reuse.value); input.focus(); }
        });
        const existingUpdate = update;
        update = ctx => { existingUpdate(ctx); use.hidden = present(row[field.key]); };
        wrapper.append(use);
      }
      return {wrapper, update(ctx) {
        wrapper.hidden = !applies(field, row, ctx);
        if (wrapper.hidden) return;
        update(ctx);
        const obsolete = obsoleteChoice(field, row, ctx);
        previous.hidden = !obsolete;
        previous.textContent = obsolete ? "Choix antérieur conservé. Sélectionnez une option pour cette branche." : "";
      }};
    }

    function used(card, row) {
      return outputLinked?.(card.id, row._id) || descriptors().some(target => target.fields.some(field => field.type === "ref" &&
        field.target === card.id && getContext().rows(target.id).some(item => item !== row &&
          (Array.isArray(item[field.key]) ? item[field.key].includes(row._id) : item[field.key] === row._id))));
    }

    function draw(focusCard, focusRow) {
      syncCards = [];
      body.replaceChildren();
      if (page === "cadre" || page === "tailleEtude" || (page === "population" && tab === "observed")) body.append(timeline);
      if (page === "resultats" && tab === "content") {
        const planned = expectedOutputs();
        if (planned) body.append(planned);
      }
      for (const [index, card] of cards.entries()) {
        const content = [];
        const separateRows = [];
        const current = getContext().rows(card.id);
        const initialQuestion = card.id === "questions" && !current.length ? {_id:"question-initial"} : null;
        const rows = card.repeat ? (initialQuestion ? [initialQuestion] : current) : [current[0] ?? {_id:card.id}];
        const updates = [];
        const add = card.repeat && buildButton(card.id === "outputs" ? "Ajouter une sortie" : "Ajouter · " + (card.addLabel || card.label), () => {
          if (getContext().rows(card.id).length >= 120) return;
          const row = !getContext().rows(card.id).length && initialQuestion ? initialQuestion : {_id:crypto.randomUUID()};
          edit(() => (report.studyStructure[card.id] ??= []).push(row));
          draw(card.id, row._id);
        }, index === 0 ? "ed-primary" : "ed-subtle");
        if (add) { add.disabled = rows.length >= 120; content.push(add); }
        for (const row of rows) {
          const fields = card.fields.map(field => renderField(card, row, field));
          const values = h("div", {class:"ed-study-fields"}, ...fields.map(field => field.wrapper));
          let frame = values;
          if (card.repeat) {
            const linkedOutput = card.id === "outputs" && outputLinked?.(card.id, row._id);
            const summaryText = () => linkedOutput ? "Données et source" : row.name || card.itemLabel || "Fiche à renseigner";
            const summary = h("summary", {text:summaryText()});
            const hasRelatedReading = ["analyses", "applied", "risks"].includes(card.id);
            const comparison = hasRelatedReading ? h("div", {class:"ed-study-method-pairs", hidden:""}) : null;
            frame = h("details", {class:"ed-study-row", "data-study-row":row._id}, summary, comparison, values);
            frame.open = focusRow === row._id || !present(row.name) || rows.length === 1;
            const remove = !linkedOutput && buildButton("Retirer cette fiche", () => {
              if (used(card, row)) return;
              if (Object.keys(row).length > 1 && !window.confirm("Retirer cette fiche du brouillon ?")) return;
              edit(() => {
                const remaining = (report.studyStructure[card.id] ?? []).filter(item => item !== row);
                if (remaining.length) report.studyStructure[card.id] = remaining;
                else delete report.studyStructure[card.id];
                if (card.id === "variables" && report.variableReferences) delete report.variableReferences[variableTarget(row._id)];
              });
              draw(card.id);
            });
            const open = card.id === "outputs" && !linkedOutput && openOutput && buildButton("Ouvrir ou créer le bloc de résultat", () => openOutput(row));
            if (open || remove) frame.append(h("div", {class:"ed-study-actions"}, open, remove));
            updates.push(ctx => {
              summary.textContent = summaryText();
              if (remove) {
                remove.disabled = used(card, row);
                remove.title = remove.disabled ? "Détachez d’abord les références à cette fiche." : "";
              }
              if (comparison) {
                const reading = relatedReading(card, row, ctx);
                comparison.hidden = !reading.length;
                comparison.replaceChildren(...reading);
              }
            });
          }
          if (!(card.id === "outputs" && mountOutput?.(row, frame))) {
            content.push(frame);
            separateRows.push(row);
          }
          updates.push(ctx => fields.forEach(field => field.update(ctx)));
        }
        const recap = () => entries(report, page).filter(entry => separateRows.some(row => entry.key === card.id + "-" + row._id));
        const summaries = () => {
          const ctx = getContext();
          return recap().slice(0, 4).flatMap(entry => {
            const row = rows.find(row => entry.key === card.id + "-" + row._id);
            const title = (card.repeat && row?.name) || entry.text.split("\n")[0] || entry.label;
            return [h("p", {class:"ed-design-brief-value ed-design-brief-excerpt", text:title}),
              ...relatedReading(card, row, ctx)];
          });
        };
        const group = appearance.designWindow({el:h, icon:appearance.designIcon, designPanelStates:panelStates,
          onValuesChange:listener => updates.push(listener)}, {
          key:`study-${page}-${tab}-${card.id}`, title:card.id === "outputs" ? "Sorties à rattacher" : card.label,
          heading:"h2", required:true, compact:true,
          className:`ed-study-card ${index === 0 ? "ed-design-stage" : "ed-design-secondary"}`,
          iconName:card.id === "questions" ? "target" : card.id === "profile" ? "cohort" : undefined,
          body:content, isFilled:() => card.id !== "profile" && recap().length > 0,
          summary:summaries
        });
        group.dataset.studyCard = card.id;
        body.append(group);
        syncCards.push(ctx => {
          group.hidden = !applies(card, ctx);
          if (!group.hidden) updates.forEach(update => update(ctx));
        });
      }
      sync();
      if (focusCard) queueMicrotask(() => {
        if (!root.isConnected) return;
        const card = body.querySelector(`[data-study-card="${CSS.escape(focusCard)}"]`);
        card?.dispatchEvent(new Event("design-window-reveal"));
        const selector = focusRow && `[data-study-row="${CSS.escape(focusRow)}"]`;
        const scope = selector ? card?.querySelector(selector) ?? root.closest(".ed-study-page")?.querySelector(selector) : card;
        const field = focus?.field && scope?.querySelector(`[data-study-field="${CSS.escape(focus.field)}"]`);
        if (scope && !card?.contains(scope)) {
          for (let details = scope.parentElement?.closest("details"); details; details = details.parentElement?.closest("details")) details.open = true;
        }
        if (scope?.matches("details")) scope.open = true;
        (field?.querySelector("input,select,textarea,button") ?? scope?.querySelector(".ed-study-field:not([hidden]) :is(input,select,textarea,button)"))?.focus();
      });
    }

    draw(focus?.card, focus?.row);
    return root;
  }

  window.studyEditor = {context, choices, displayValue, entries, issues, editor, variableTarget,
    hasPage:page => Boolean(pages()[page]?.length)};
})();

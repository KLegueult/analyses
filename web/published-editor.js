(() => {
  "use strict";

  const workspace = document.getElementById("workspace");
  const dateFormat = new Intl.DateTimeFormat("fr-FR", {dateStyle:"long", timeStyle:"short"});
  let active;

  function element(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === "text") node.textContent = value;
      else node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  }

  function button(label, action, css = "") {
    const control = element("button", {type:"button", class:"ed-button " + css, text:label});
    control.addEventListener("click", action);
    return control;
  }

  function localURL(value, path) {
    if (typeof value !== "string" || !value.startsWith(path + "?")) return "";
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin && url.pathname === path ? url.pathname + url.search : "";
  }

  function canLeave() {
    if (["save", "review"].includes(active?.busy)) return false;
    return !active?.changes.size || window.confirm("Quitter le rapport et abandonner les modifications non enregistrées ?");
  }

  function leave() {
    active?.request?.abort();
    active = null;
  }

  function openWorkshopReport(session) {
    if (!canLeave()) return;
    leave();
    session.returnToAnalysis();
  }

  function reportSelection(session) {
    if (typeof session.openPublication !== "function") return null;
    const publications = (session.publications || []).filter(item => localURL(item.editUrl, "/api/published-report"));
    if (publications.length < 2) return null;
    const choices = element("div", {class:"published-choices", role:"group", "aria-label":"Rapports de l’analyse"});
    for (const item of publications) {
      const current = localURL(item.editUrl, "/api/published-report") === session.url;
      const control = button(item.title, () => {
        if (!current) session.openPublication(item);
      }, "ed-nav-item");
      if (current) control.setAttribute("aria-current", "true");
      choices.append(control);
    }
    return choices;
  }

  function sourceLink(doc) {
    const previewURL = localURL(doc.previewUrl, "/api/published-preview");
    if (!previewURL) return null;
    const url = new URL(previewURL, window.location.origin);
    url.searchParams.set("revision", "0");
    return element("a", {class:"ed-button", href:url.pathname + url.search, target:"_blank", rel:"noopener noreferrer",
      text:"Rapport source"});
  }

  function versionLabel(doc) {
    const version = doc.report.version || doc.sourceVersion;
    return doc.localRevision ? "Version " + version + " · révision locale " + doc.localRevision :
      "Rapport source · version " + version;
  }

  function update(session) {
    if (active !== session || !session.latest || !session.refs) return;
    const {status, save, notice, pane, select, reload, back} = session.refs;
    const history = Boolean(session.history);
    const hasChanges = session.changes.size > 0;
    status.textContent = ["save", "review"].includes(session.busy) ? "Enregistrement…" : session.busy ? "Chargement…" :
      history ? "Lecture seule" : hasChanges ? "Modifications non enregistrées" :
      session.latest.reviewStatus === "reviewed" ? "Relecture enregistrée" :
      session.latest.localRevision ? "À relire" : "";
    notice.textContent = session.error || session.notice || "";
    notice.classList.toggle("ed-error", Boolean(session.error));
    notice.setAttribute("role", session.error ? "alert" : "status");
    notice.hidden = !notice.textContent;
    save.disabled = Boolean(session.busy || session.conflict || history || !hasChanges);
    back.disabled = ["save", "review"].includes(session.busy);
    pane.disabled = Boolean(session.busy);
    pane.setAttribute("aria-busy", String(Boolean(session.busy)));
    if (select) select.disabled = Boolean(session.busy);
    reload.hidden = !session.conflict;
    reload.disabled = Boolean(session.busy);
  }

  function validateDraft(session) {
    const groups = [{id:"cover", fields:session.latest.fields}, ...session.latest.sections];
    for (const group of groups) {
      const invalid = group.fields.find(field => field.required && session.changes.has(field.id) &&
        !session.changes.get(field.id).trim());
      if (!invalid) continue;
      session.section = group.id;
      session.mode = "edit";
      session.error = "Renseignez le champ « " + invalid.label + " ».";
      render(session);
      session.refs.pane.querySelector("[aria-invalid=true]")?.focus();
      return false;
    }
    return true;
  }

  async function request(session, action, revision = null) {
    if (session.busy) return;
    const controller = new AbortController();
    session.request = controller;
    session.busy = action;
    session.notice = "";
    session.error = "";
    if (session.latest) update(session);
    else render(session);
    const save = action === "save";
    const reviewing = action === "review";
    const history = action === "history";
    const url = history ? session.url + "&" + new URLSearchParams({revision}) :
      reviewing ? session.url.replace("/api/published-report?", "/api/published-review?") : session.url;
    const settings = {signal:controller.signal};
    if (save) {
      settings.method = "PUT";
      settings.body = JSON.stringify({revision:session.latest.revision,
        changes:Array.from(session.changes, ([id, value]) => ({id, value}))});
    }
    if (reviewing) {
      settings.method = "POST";
      settings.body = JSON.stringify({revision:session.latest.revision, reviewer:session.reviewer.trim(),
        verified:session.reviewConfirmed});
    }
    const timeout = window.setTimeout(() => controller.abort(), 20000);

    try {
      const report = await window.api(url, settings);
      if (active !== session) return;
      if (!report.report || !Array.isArray(report.fields) || !Array.isArray(report.sections)) {
        throw new Error("La structure du rapport est indisponible.");
      }
      if (history) session.history = report;
      else {
        if (!session.latest) {
          const populated = report.sections.find(section =>
            section.fields.some(field => field.value.trim()) || section.tables.length);
          session.section = populated?.id || "cover";
        }
        if (action === "load") {
          session.guideValues.clear();
          session.openGuides.clear();
        }
        session.reviewer = "";
        session.reviewConfirmed = false;
        session.latest = report;
        session.history = null;
        session.changes.clear();
        session.conflict = false;
        document.title = report.report.title + " · Analyses";
        if (save) session.notice = "Révision locale " + report.localRevision + " enregistrée. À relire.";
        if (reviewing) session.notice = "Relecture enregistrée pour la révision locale " + report.localRevision + ".";
      }
    } catch (error) {
      if (active !== session) return;
      if ((save || reviewing) && error.status === 409) session.conflict = true;
      session.error = controller.signal.aborted ? (save || reviewing ? "Enregistrement non confirmé par le serveur." : "Le serveur n’a pas répondu.") :
        error.message || "Le rapport est indisponible.";
      if (save) session.error += " Vos modifications sont encore dans le brouillon.";
    } finally {
      window.clearTimeout(timeout);
      if (active === session) {
        session.busy = "";
        session.request = null;
        render(session);
        if (history) session.refs.select?.focus({preventScroll:true});
        else if ((save || reviewing) && session.notice) session.refs.notice?.focus({preventScroll:true});
        else if (!save) session.refs.heading?.focus({preventScroll:true});
      }
    }
  }

  function editField(session, field, historical) {
    const multiline = field.kind === "multiline";
    const attributes = {class:"ed-input", maxlength:multiline ? "30000" : "1000", "data-field-id":field.id};
    const control = element(multiline ? "textarea" : "input", attributes);
    if (multiline) control.rows = Math.min(10, Math.max(3, field.value.split("\n").length + 1));
    else control.type = "text";
    control.value = !historical && session.changes.has(field.id) ? session.changes.get(field.id) : field.value;
    control.readOnly = historical;
    control.required = field.required;
    if (field.required && !control.value.trim()) control.setAttribute("aria-invalid", "true");
    control.addEventListener("input", () => {
      if (control.value === field.value) session.changes.delete(field.id);
      else session.changes.set(field.id, control.value);
      control.toggleAttribute("data-edited", session.changes.has(field.id));
      if (field.required && !control.value.trim()) control.setAttribute("aria-invalid", "true");
      else control.removeAttribute("aria-invalid");
      if (!session.conflict) session.error = "";
      session.notice = "";
      update(session);
    });
    control.toggleAttribute("data-edited", !historical && session.changes.has(field.id));
    return element("label", {class:"ed-field"}, element("span", {text:field.label}), control);
  }

  function writingGuide(session, doc, entry, field, control) {
    const appendixGroup = /^A\.\s/.test(entry.chapter || "") ? "results" : undefined;
    const key = window.writingGuide?.sectionForRole?.(entry.role, appendixGroup);
    if (!key || typeof window.renderWritingGuide !== "function") return null;
    const guideId = "writing-guide-" + entry.id;
    const opened = session.openGuides.has(field.id);
    const toggle = button(opened ? "Fermer l’aide à la rédaction" : "Aide à la rédaction", () => {
      if (opened) session.openGuides.delete(field.id);
      else session.openGuides.add(field.id);
      render(session);
      if (opened) session.refs.pane.querySelector("[aria-controls='" + guideId + "']")?.focus();
      else session.refs.pane.querySelector("#" + guideId + " input, #" + guideId + " select, #" + guideId + " textarea")?.focus();
    });
    toggle.setAttribute("aria-expanded", String(opened));
    toggle.setAttribute("aria-controls", guideId);
    const panel = element("div", {id:guideId, class:"published-guide-panel"});
    panel.hidden = !opened;
    const area = element("section", {class:"published-guide", "aria-label":"Aide à la rédaction de « " + field.label + " »"}, toggle, panel);
    if (!opened) return area;
    const version = session.plan?.protocol?.version;
    const source = doc.referenceProtocol;
    const matched = version && version === source?.version &&
      (!source.scientificPlanVersion || source.scientificPlanVersion === version);
    panel.append(window.renderWritingGuide({
      key, plan:matched ? session.plan : null, values:session.guideValues.get(field.id), currentText:() => control.value,
      onChange:values => session.guideValues.set(field.id, values),
      onApply:text => {
        control.value = text;
        control.dispatchEvent(new Event("input", {bubbles:true}));
        session.openGuides.delete(field.id);
        render(session);
        session.refs.pane.querySelector("[aria-controls='" + guideId + "']")
          ?.closest(".published-guide")?.previousElementSibling?.querySelector("textarea")?.focus();
      }
    }));
    return area;
  }

  function tableDetails(table) {
    const title = "Tableau " + table.number + " · " + table.title;
    const summary = element("summary", {text:title});
    const details = element("details", {class:"ed-piece"}, summary);
    details.addEventListener("toggle", () => {
      if (!details.open || details.children.length > 1) return;
      const text = value => value.replace(/\*\*([^*]+)\*\*/g, "$1");
      const tr = element("tr");
      for (const heading of table.headers) tr.append(element("th", {scope:"col", text:text(heading)}));
      const body = element("tbody");
      const numeric = new Set(table.numericColumns);
      const missing = new Set(table.missingRows);
      table.rows.forEach((row, index) => {
        const entry = element("tr");
        if (missing.has(index)) entry.className = "published-missing-row";
        row.forEach((cell, column) => {
          const td = column ? element("td", {text:text(cell)}) : element("th", {scope:"row", text:text(cell)});
          if (numeric.has(column)) td.className = "published-number";
          entry.append(td);
        });
        body.append(entry);
      });
      const node = element("table", {class:"ed-data-table"},
        element("caption", {class:"sr-only", text:title}), element("thead", {}, tr), body);
      details.append(element("div", {class:"ed-scroll", role:"region", tabindex:"0", "aria-label":title}, node));
    });
    return details;
  }

  function showSection(session, id) {
    if (session.busy) return;
    session.section = id;
    session.mode = "edit";
    render(session);
    session.refs.heading.focus();
  }

  function planNavigation(session, doc, entries) {
    const back = button("‹ Projets", () => window.showHome(), "ed-back");
    const nav = element("nav", {class:"ed-nav published-nav", "aria-label":"Plan du rapport"});
    const codes = [session.project.shortId, session.analysis.shortId].filter(Boolean).join(" / ");
    const project = session.project.acronym || session.project.title;
    nav.append(back, element("div", {class:"ed-nav-heading"},
      element("span", {class:"ed-overline", text:"Rapport de " + project}),
      element("strong", {text:doc.report.title}), element("small", {text:codes})));
    const narrowSelect = element("select", {class:"published-section-select", "aria-label":"Rubrique du rapport"});
    const list = element("div", {class:"published-plan"},
      element("p", {class:"ed-nav-label", text:"Plan du rapport"}));
    let chapter = "";
    for (const entry of entries) {
      if (entry.chapter && chapter !== entry.chapter) {
        list.append(element("p", {class:"published-chapter", text:entry.chapter}));
      }
      chapter = entry.chapter;
      const option = element("option", {value:entry.id, text:entry.title});
      narrowSelect.append(option);
      const control = button(entry.title, () => showSection(session, entry.id), "ed-nav-item" + (chapter ? " published-subsection" : ""));
      if (session.mode === "edit" && entry.id === session.section) control.setAttribute("aria-current", "page");
      list.append(control);
    }
    narrowSelect.value = session.section;
    narrowSelect.addEventListener("change", () => showSection(session, narrowSelect.value));
    const choices = reportSelection(session);
    if (choices) nav.append(choices);
    if (typeof session.returnToAnalysis === "function") {
      nav.append(button("Rapport de l’atelier", () => openWorkshopReport(session), "ed-nav-item published-workshop-report"));
    }
    nav.append(narrowSelect, list);
    return {nav, back};
  }

  function versionSelect(session) {
    const newest = session.latest.latestLocalRevision;
    if (!newest) return null;
    const select = element("select", {});
    select.append(element("option", {value:"", text:versionLabel(session.latest) + " (actuelle)"}));
    for (let revision = newest - 1; revision > 0; revision--) {
      select.append(element("option", {value:revision, text:"Révision locale " + revision}));
    }
    select.append(element("option", {value:"0", text:"Rapport source · version " + session.latest.sourceVersion}));
    select.value = session.history ? String(session.history.localRevision) : "";
    select.addEventListener("change", () => {
      if (select.value === "") {
        session.history = null;
        render(session);
        session.refs.select?.focus({preventScroll:true});
      } else request(session, "history", select.value);
    });
    return select;
  }

  function coverDetails(session, doc) {
    const reference = doc.referenceProtocol || {};
    const version = reference.version || doc.protocolVersion;
    const rows = [["Protocole de référence", reference.title || doc.protocolTitle || session.project.title],
      ["Référence du protocole", reference.reference], ["Version du protocole", version],
      ["Version du plan scientifique", reference.scientificPlanVersion !== version && reference.scientificPlanVersion],
      ["Plan du rapport", doc.referencePlan],
      ["Version du rapport source", doc.sourceVersion], ["Exécution source", doc.sourceExecutionId],
      ["Référence du rapport", doc.report.reference]];
    if (doc.savedAt) {
      const date = new Date(doc.savedAt);
      if (Number.isFinite(date.getTime())) rows.push(["Enregistré le", dateFormat.format(date)]);
    }
    const detail = element("dl", {class:"ed-info"});
    for (const [label, value] of rows) {
      if (value) detail.append(element("dt", {text:label}), element("dd", {text:value}));
    }
    return detail;
  }

  function verificationPanel(session, doc) {
    const panel = element("section", {id:"published-report-verification", class:"published-verification", tabindex:"-1"});
    panel.hidden = !session.verificationOpen;
    if (!doc.localRevision) {
      panel.append(element("p", {text:"Le rapport source conserve son statut d’origine."}));
      return panel;
    }
    const findings = doc.verification || [];
    if (doc.review) {
      const reviewedAt = new Date(doc.review.reviewedAt);
      const date = Number.isFinite(reviewedAt.getTime()) ? " · " + dateFormat.format(reviewedAt) : "";
      panel.append(element("p", {text:"Relecture de la révision " + doc.localRevision + " enregistrée par " + doc.review.reviewer + date + "."}));
    } else {
      panel.append(element("p", {text:"Révision locale " + doc.localRevision + " à relire avant diffusion."}));
    }
    if (findings.length) {
      panel.append(element("p", {text:"Comparez ces passages au rapport source et aux résultats calculés."}));
      const list = element("ul");
      for (const finding of findings) {
        const entry = doc.sections.find(section => section.id === finding.sectionId);
        const link = button((entry?.title || "Page de garde") + " · " + finding.label, () => {
          showSection(session, finding.sectionId);
          [...session.refs.pane.querySelectorAll("[data-field-id]")].find(
            control => control.dataset.fieldId === finding.fieldId)?.focus();
        });
        const explanation = finding.kind === "numeric-context" ? "Formulation chiffrée modifiée." :
          "Source : " + (finding.sourceNumbers.join(", ") || "aucune valeur dans ce champ") +
          " · Révision : " + (finding.revisedNumbers.join(", ") || "aucune valeur dans ce champ");
        const item = element("li", {}, link, element("p", {class:"ed-hint", text:explanation}));
        if (finding.numbersToSource?.length) item.append(element("p", {class:"ed-hint",
          text:"Valeurs à documenter : " + finding.numbersToSource.join(", ")}));
        list.append(item);
      }
      panel.append(list);
    } else {
      panel.append(element("p", {class:"ed-hint", text:"Aucun passage chiffré modifié repéré. Vérifiez les formulations et leurs sources lors de la relecture."}));
    }
    if (doc.review || session.history) return panel;
    if (session.changes.size) {
      panel.append(element("p", {text:"Enregistrez les modifications pour vérifier la nouvelle révision."}));
      return panel;
    }
    const reviewer = element("input", {type:"text", class:"ed-input", maxlength:"120", autocomplete:"name"});
    reviewer.value = session.reviewer;
    const confirmed = element("input", {type:"checkbox"});
    confirmed.checked = session.reviewConfirmed;
    const save = button("Enregistrer la relecture", () => {
      if (!save.disabled) request(session, "review");
    }, "ed-primary");
    function updateReview() {
      save.disabled = Boolean(!session.reviewer.trim() || !session.reviewConfirmed || session.conflict);
    }
    reviewer.addEventListener("input", () => { session.reviewer = reviewer.value; updateReview(); });
    confirmed.addEventListener("change", () => { session.reviewConfirmed = confirmed.checked; updateReview(); });
    panel.append(element("label", {class:"ed-field"}, element("span", {text:"Personne ayant relu le rapport"}), reviewer),
      element("label", {class:"published-verification-confirmation"}, confirmed,
        "J’ai vérifié la concordance des résultats et des sources pour cette révision."), save);
    updateReview();
    return panel;
  }

  function preview(session, doc, heading) {
    const area = element("section", {class:"published-preview"});
    const previewURL = localURL(doc.previewUrl, "/api/published-preview");
    const downloadURL = localURL(doc.downloadUrl, "/api/published-preview");
    const actions = element("div", {class:"ed-actions"});
    const panel = verificationPanel(session, doc);
    const verify = button("Vérifier le rapport", () => {
      session.verificationOpen = !session.verificationOpen;
      panel.hidden = !session.verificationOpen;
      verify.setAttribute("aria-expanded", String(session.verificationOpen));
      if (session.verificationOpen) panel.focus();
    });
    verify.setAttribute("aria-controls", panel.id);
    verify.setAttribute("aria-expanded", String(session.verificationOpen));
    actions.append(verify);
    if (previewURL) {
      actions.append(element("a", {class:"ed-button", href:previewURL, target:"_blank", rel:"noopener noreferrer",
        text:"Ouvrir pour imprimer"}));
    }
    if (downloadURL) {
      actions.append(element("a", {class:"ed-button", href:downloadURL, download:"", text:"Télécharger le HTML"}));
    }
    if (previewURL) {
      const word = button("Exporter en Word", async () => {
        word.disabled = true;
        try {
          const article = await window.getPublishedReportArticle(previewURL);
          if (active !== session) return;
          const name = [session.project.shortId, session.analysis.shortId, doc.report.id, doc.report.version].filter(Boolean).join("-");
          window.exportReportDocx(article, name);
        } catch (error) {
          if (active !== session) return;
          session.error = error.message || "Impossible de générer le fichier Word.";
          update(session);
        } finally { word.disabled = false; }
      });
      actions.append(word);
    }
    area.append(element("div", {class:"ed-preview-toolbar"}, heading, actions), panel);
    if (!session.history && session.changes.size) {
      area.append(element("p", {class:"ed-hint", text:"L’aperçu présente la version enregistrée. Enregistrez le brouillon pour afficher les modifications."}));
    }
    if (previewURL) area.append(element("iframe", {src:previewURL, sandbox:"", referrerpolicy:"no-referrer",
      title:"Rapport d’analyse · " + versionLabel(doc)}));
    else area.append(element("p", {role:"status", text:"L’aperçu du rapport est indisponible."}));
    return area;
  }

  function render(session) {
    if (active !== session) return;
    if (!session.latest) {
      const back = button("‹ Projets", () => window.showHome());
      const message = element("p", {role:session.error ? "alert" : "status", tabindex:"-1",
        text:session.error || "Chargement du rapport publié…"});
      const area = element("div", {class:session.error ? "ed-load-error" : "ed-loading"}, message, back);
      if (session.error) area.append(button("Réessayer", () => request(session, "load")));
      const choices = reportSelection(session);
      if (choices) area.append(choices);
      if (typeof session.returnToAnalysis === "function") {
        area.append(button("Rapport de l’atelier", () => openWorkshopReport(session)));
      }
      workspace.replaceChildren(area);
      session.refs = {heading:message};
      return;
    }
    const doc = session.history || session.latest;
    const cover = {id:"cover", title:"Page de garde", tables:[], fields:doc.fields};
    const entries = [cover, ...doc.sections];
    const entry = entries.find(item => item.id === session.section) || cover;
    session.section = entry.id;
    const {nav, back} = planNavigation(session, doc, entries);
    const saved = button("Enregistrer", () => {
      if (!saved.disabled && validateDraft(session)) request(session, "save");
    }, "ed-primary");
    const toggleView = button(session.mode === "edit" ? "Aperçu du rapport" : "Retour aux rubriques", () => {
      if (session.busy) return;
      session.mode = session.mode === "edit" ? "preview" : "edit";
      render(session);
      session.refs.heading.focus();
    });
    const status = element("small", {class:"ed-status"});
    const version = element("span", {class:"ed-version", text:versionLabel(doc)});
    const actions = element("div", {class:"ed-actions"}, toggleView, saved);
    const original = sourceLink(doc);
    if (original) actions.prepend(original);
    const bar = element("header", {class:"ed-bar"},
      element("div", {}, element("p", {class:"ed-overline", text:"Rédaction du rapport publié"}), version, status),
      actions);
    const notice = element("p", {class:"ed-notice", tabindex:"-1"});
    const reload = button("Recharger la version enregistrée", () => {
      if (!session.changes.size || window.confirm("Abandonner le brouillon et recharger la version enregistrée ?")) {
        request(session, "load");
      }
    });
    const select = versionSelect(session);
    const controls = element("div", {class:"published-controls"}, notice, reload);
    if (select) controls.append(element("label", {class:"ed-versions"}, element("span", {text:"Version à afficher"}), select));
    const heading = element("h1", {class:"ed-page-title", tabindex:"-1", text:session.mode === "preview" ? "Aperçu du rapport" : entry.title});
    const pane = element("fieldset", {class:"ed-pane"});
    if (session.mode === "preview") {
      pane.append(preview(session, doc, heading));
    } else {
      pane.append(heading);
      if (entry.id === "cover") pane.append(coverDetails(session, doc));
      const guideField = session.history ? null : entry.fields.find(field => field.kind === "multiline" &&
        /^\/sections\/\d+\/blocks\/\d+\/text$/.test(field.id) && field.value.trim());
      for (const field of entry.fields) {
        const editor = editField(session, field, Boolean(session.history));
        pane.append(editor);
        if (field !== guideField) continue;
        const guide = writingGuide(session, doc, entry, field, editor.querySelector("textarea"));
        if (guide) pane.append(guide);
      }
      if (entry.tables.length) {
        const tables = element("section", {class:"ed-pieces"},
          element("h2", {text:"Résultats calculés"}));
        entry.tables.forEach(table => tables.append(tableDetails(table)));
        pane.append(tables);
      }
    }
    const navScroll = session.refs?.nav?.scrollTop || 0;
    workspace.replaceChildren(element("div", {class:"ed-shell published-editor"},
      nav, element("div", {class:"ed-content"}, bar, controls, pane)));
    nav.scrollTop = navScroll;
    session.refs = {heading, status, notice, save:saved, reload, select, pane, back, nav};
    update(session);
  }

  window.openPublishedEditor = options => {
    const url = localURL(options.item.editUrl, "/api/published-report");
    if (!url || !canLeave()) return;
    leave();
    const session = {...options, url, section:"cover", mode:"edit", changes:new Map(),
      guideValues:new Map(), openGuides:new Set(), busy:"", verificationOpen:false,
      reviewer:"", reviewConfirmed:false};
    active = session;
    document.title = options.item.title + " · Analyses";
    render(session);
    request(session, "load");
    window.scrollTo(0, 0);
  };

  window.publishedEditorCanLeave = canLeave;
  window.publishedEditorDidLeave = leave;
  window.addEventListener("beforeunload", event => {
    if (["save", "review"].includes(active?.busy) || active?.changes.size) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
})();

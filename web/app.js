(() => {
  'use strict';

  const workspace = document.getElementById('workspace');
  const dialog = document.getElementById('project-dialog');
  const form = document.getElementById('project-form');
  const fields = document.getElementById('form-fields');
  const errorBox = document.getElementById('form-error');
  const submit = document.getElementById('form-submit');
  const icons = {
    link: '<path d="m10 13 4-4m-5 6-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 8a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-2 2" transform="translate(.2 -1) scale(.95)"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    order: '<path d="M3 6h13M3 11h9M3 16h5m12-9v13m-3-3 3 3 3-3"/>',
    right: '<path d="m9 6 6 6-6 6"/>'
  };
  const options = [
    {id: 'all', title: 'Tous les projets', label: 'Tous'},
    {id: 'linked', title: 'Liés à Protocoles', label: 'Liés'},
    {id: 'local', title: 'Indépendants', label: 'Indépendants'}
  ];
  const dateFormat = new Intl.DateTimeFormat('fr-FR', {day: 'numeric', month: 'short', year: 'numeric'});
  const fullDateFormat = new Intl.DateTimeFormat('fr-FR', {dateStyle: 'long', timeStyle: 'short'});
  let data;
  let currentFilter = 'all';
  let query = '';
  let selectedProjectId = null;
  let formContext = null;
  let busy = false;
  let loadId = 0;

  function icon(name, size = 16) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size
      + '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + icons[name] + '</svg>';
  }

  const entities = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').trim();
  const recentFirst = (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || String(a.id).localeCompare(String(b.id), 'fr', {numeric: true});
  const countLabel = (value, word) => value + ' ' + word + (value > 1 ? 's' : '');

  function dateLabel(raw, short = true) {
    const date = new Date(raw);
    if (!raw || Number.isNaN(date.getTime())) return '';
    const full = fullDateFormat.format(date);
    return '<time datetime="' + escape(raw) + '" title="' + escape(full) + '">'
      + escape(short ? dateFormat.format(date) : full) + '</time>';
  }

  async function api(path, settings = {}) {
    const headers = new Headers(settings.headers);
    if (settings.body != null && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    let response;
    try {
      response = await fetch(path, {...settings, cache: 'no-store', headers});
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      throw new Error('Le serveur local est inaccessible. Vérifiez que le lanceur Analyses est ouvert.');
    }
    const content = await response.text();
    let result;
    try { result = content ? JSON.parse(content) : {}; }
    catch { result = null; }
    if (!response.ok || result === null) {
      const hint = response.ok ? 'Réponse illisible du serveur local.' : 'La demande a échoué (HTTP ' + response.status + ').';
      const error = new Error(result?.error || result?.message || hint);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function projectMatchesFilter(project, filter) {
    if (filter === 'linked') return Boolean(project.protocolKey);
    if (filter === 'local') return !project.protocolKey;
    return true;
  }

  function filteredProjects() {
    const term = normalize(query);
    const code = query.trim();
    const exactShort = /^[PA]\d{3,}$/.test(code) && data.projects.some(project => project.shortId);
    const exactSource = /^a\d{3,}$/.test(code) && data.projects.some(project =>
      project.analyses.some(item => item.sourceId === code || item.id === code));
    return data.projects.flatMap(project => {
      if (!projectMatchesFilter(project, currentFilter)) return [];
      const projectCodes = [project.shortId, ...(project.shortAliases || [])];
      const projectText = [project.title, project.acronym, project.id, project.protocolId, project.protocolKey, ...projectCodes].join(' ');
      if (!term || (exactShort ? projectCodes.includes(code) : !exactSource && normalize(projectText).includes(term))) return [project];
      const analyses = project.analyses.filter(item => {
        const codes = [item.shortId, ...(item.shortAliases || [])];
        if (exactShort) return codes.includes(code);
        if (exactSource) return item.sourceId === code || item.id === code;
        return normalize([project.shortId, ...codes, item.title, item.id, item.sourceId].join(' ')).includes(term);
      });
      return analyses.length ? [{...project, analyses}] : [];
    });
  }

  function renderProject(project) {
    const id = escape(project.id);
    const linkAction = project.protocolKey || !data.catalogAvailable ? '' :
      '<button class="row-action" data-action="link" data-project="' + id + '" title="Relier ce projet par identifiant">' + icon('link', 14) + 'Relier</button>';
    const identifiers = project.protocolKey ? 'Lié à Protocoles' + (project.protocolId ? ' · Réf. institutionnelle ' + escape(project.protocolId) : '') : 'Projet indépendant';
    const projectDate = dateLabel(project.updatedAt);
    const sourceProject = data.projects.find(item => item.id === project.id);
    const total = sourceProject.analyses.length;
    const rows = project.analyses.map(item => {
      const sourceRef = item.sourceId ? 'Réf. Protocoles ' + item.sourceId : '';
      const displayId = item.shortId || item.sourceId || item.id;
      const referenceTitle = [item.shortId && 'Code atelier ' + item.shortId, sourceRef, 'Identifiant technique ' + item.id,
        ...(item.shortAliases || []).map(code => 'Ancien code ' + code)].filter(Boolean).join(' · ');
      return '<li class="analysis-row"><button class="analysis-link" data-action="open" data-project="' + id + '" data-analysis="' + escape(item.id) + '">'
        + '<span class="analysis-id" title="' + escape(referenceTitle) + '">' + escape(displayId) + '</span>'
        + '<span class="analysis-caption"><span class="analysis-name">' + escape(item.title) + '</span>'
        + (sourceRef ? '<small class="source-reference">' + escape(sourceRef) + '</small>' : '') + '</span>'
        + dateLabel(item.updatedAt) + icon('right', 15) + '</button></li>';
    }).join('');
    const filtered = project.analyses.length < total ? '<span class="analysis-match-count">'
      + countLabel(project.analyses.length, 'analyse') + ' sur ' + total + '</span>' : '';
    const projectReport = sourceProject.analyses.some(item => item.revision || item.sourceId)
      ? '<button class="row-action" data-action="project-report" data-project="' + id + '">Rapport de projet</button>' : '';
    const identity = [project.shortId, project.acronym].filter(Boolean).map(escape).join(' · ');
    return '<header class="detail-header home-panel">'
      + '<p class="project-identifiers">' + (identity ? '<strong class="short-code">' + identity + '</strong>' : '')
      + '<span title="' + escape(project.protocolKey || project.id) + '">' + identifiers + '</span>'
      + (project.shortAliases?.length ? '<span>Anciens codes ' + escape(project.shortAliases.join(', ')) + '</span>' : '') + '</p>'
      + '<h1>' + escape(project.title) + '</h1><div class="project-overview-footer">'
      + '<dl class="project-summary"><div class="project-summary-total"><dt>Analyses</dt><dd>' + total + '</dd></div>'
      + (projectDate ? '<div class="project-summary-date"><dt>Dernière modification</dt><dd>' + projectDate + '</dd></div>' : '') + '</dl>'
      + '<div class="project-actions">' + linkAction + '<button class="row-action" data-action="template" data-project="' + id + '">Trame du projet</button>' + projectReport
      + '<button class="primary-button" data-action="analysis" data-project="' + id + '">'
      + icon('plus', 14) + 'Nouvelle analyse</button></div></div></header>'
      + '<section class="analysis-panel home-panel" aria-labelledby="analyses-title">'
      + '<div class="analysis-toolbar"><h2 id="analyses-title">Analyses</h2>' + filtered
      + (project.analyses.length > 1 ? '<span class="sort-label" title="Tri par dernière modification décroissante">'
        + icon('order', 15) + 'Les plus récentes d’abord</span>' : '') + '</div>'
      + (rows ? '<ul class="analysis-list">' + rows + '</ul>' : '<p class="empty-project">Aucune analyse dans ce projet.</p>')
      + '</section>';
  }

  function renderList() {
    const projects = filteredProjects();
    const selected = projects.find(project => project.id === selectedProjectId) || projects[0];
    const detail = document.getElementById('project-detail');
    const analysesCount = projects.reduce((count, p) => count + p.analyses.length, 0);
    document.getElementById('scope-count').textContent = countLabel(projects.length, 'projet') + ' · ' + countLabel(analysesCount, 'analyse');
    document.getElementById('project-list').innerHTML = projects.map(project => {
      const current = project === selected ? ' aria-current="true"' : '';
      const title = escape(project.title);
      const count = countLabel(project.analyses.length, 'analyse');
      const code = project.shortId ? '<span class="short-code">' + escape(project.shortId) + '</span>' : '';
      const acronym = project.acronym ? '<span class="project-nav-acronym">' + escape(project.acronym) + '</span>' : '';
      const heading = acronym ? '<span class="project-nav-identity">' + code + acronym + '</span>' : code;
      const caption = acronym && normalize(project.title) === normalize(project.acronym) ? '' : title;
      return '<button class="project-nav-item" data-action="select-project" data-project="' + escape(project.id)
        + '" title="' + title + '" aria-controls="project-detail"' + current + '>'
        + '<span class="project-nav-title">' + heading + caption + '</span><span class="project-nav-count" aria-hidden="true">'
        + project.analyses.length + '</span><span class="sr-only">' + count + '</span></button>';
    }).join('');
    if (selected) {
      detail.innerHTML = renderProject(selected);
    } else if (data.projects.length) {
      detail.innerHTML = '<div class="empty-view"><h1>Aucun projet correspondant</h1><button class="quiet-button" data-action="reset">Afficher tous les projets</button></div>';
    } else {
      detail.innerHTML = '<div class="empty-view"><h1>Aucun projet pour le moment</h1><button class="primary-button" data-action="project">' + icon('plus') + 'Créer le premier projet</button></div>';
    }
    workspace.querySelectorAll('.library-filters [data-filter]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.filter === currentFilter));
    });
  }

  function renderHome() {
    const projectFilters = options.map(option => {
      const count = data.projects.filter(project => projectMatchesFilter(project, option.id)).length;
      return '<button data-filter="' + option.id + '" aria-label="' + option.title + ' (' + count + ')" title="' + option.title
        + '" aria-pressed="' + (currentFilter === option.id) + '">' + option.label + '<span class="count">' + count + '</span></button>';
    }).join('');
    workspace.innerHTML = '<div class="home-shell"><aside class="home-sidebar" aria-label="Bibliothèque de projets">'
      + '<div class="sidebar-heading"><h2>Projets</h2><button class="quiet-button sidebar-create" data-action="project">'
      + icon('plus', 14) + 'Nouveau projet</button></div>'
      + '<label class="search-box">' + icon('search') + '<span class="sr-only">Rechercher un projet, une analyse, un acronyme ou un identifiant</span>'
      + '<input type="search" id="home-search" placeholder="Projet, analyse, acronyme…" value="' + escape(query) + '"></label>'
      + '<div class="library-filters" role="group" aria-label="Filtrer les projets">' + projectFilters + '</div>'
      + '<p id="scope-count" aria-live="polite"></p><nav class="project-nav" id="project-list" aria-label="Liste des projets"></nav></aside>'
      + '<div class="home-content">' + (data.catalogAvailable ? '' : '<p class="service-message" role="status">Catalogue de Protocoles indisponible. Vos rapports locaux restent accessibles.</p>')
      + (data.projects.length && !data.projects.some(project => project.shortId)
        ? '<p class="service-message" role="status">Le serveur ouvert utilise la version précédente. Arrêtez le lanceur puis rouvrez Lancer-Analyses.command pour accéder aux codes courts et aux trames.</p>' : '')
      + '<section id="project-detail" aria-label="Projet sélectionné"></section></div></div>';
    document.getElementById('home-search').addEventListener('input', event => {
      query = event.target.value;
      renderList();
    });
    renderList();
  }

  function openEditor(project, analysis) {
    ++loadId;
    selectedProjectId = project.id;
    document.getElementById('nav-home').removeAttribute('aria-current');
    document.title = analysis.title + ' · Analyses';
    window.openReport(project, analysis);
    window.scrollTo(0, 0);
  }

  async function loadLegacyAcronyms(workspaceData) {
    // Un lanceur déjà ouvert expose les acronymes dans la trame du projet.
    if (!workspaceData.catalogAvailable) return;
    const linked = workspaceData.projects.filter(project =>
      project.protocolKey && project.shortId && project.acronym === undefined);
    await Promise.allSettled(linked.map(async project => {
      const template = await api('/api/project-template?' + new URLSearchParams({projectId: project.id}));
      project.acronym = template.protocolFields?.acronym || '';
    }));
  }

  async function showHome() {
    if (window.editorCanLeave && !window.editorCanLeave()) return false;
    window.editorDidLeave?.();
    const request = ++loadId;
    document.title = 'Analyses · Projets';
    document.getElementById('nav-home').setAttribute('aria-current', 'page');
    workspace.innerHTML = '<p class="load-message" role="status">Chargement des projets…</p>';
    try {
      const updated = await api('/api/workspace');
      await loadLegacyAcronyms(updated);
      if (request !== loadId) return false;
      updated.projects.sort(recentFirst);
      updated.projects.forEach(project => project.analyses.sort(recentFirst));
      data = updated;
      if (!updated.projects.some(project => project.id === selectedProjectId)) {
        selectedProjectId = updated.projects[0]?.id || null;
      }
      renderHome();
      window.scrollTo(0, 0);
      return true;
    } catch (err) {
      if (request !== loadId) return false;
      workspace.innerHTML = '<div class="home-content"><h1>Projets et analyses</h1><p role="alert">' + escape(err.message)
        + '</p><button class="quiet-button" data-action="reload">Réessayer</button></div>';
      return false;
    }
  }

  function renderProtocolSelect(required) {
    if (!data.catalogAvailable || !data.catalog.length) {
      return '<small>' + (data.catalogAvailable ? 'Aucun protocole disponible pour le rattachement.' : 'Le catalogue de Protocoles est indisponible.') + '</small>';
    }
    const entries = [...data.catalog].sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    const choices = entries.map(project => {
      const row = data.projects.find(item => item.protocolKey === project.id);
      const identifiers = [project.shortId || row?.shortId, project.title, project.protocolId ? 'Réf. ' + project.protocolId : 'Protocoles ' + project.id];
      return '<option value="' + escape(project.id) + '">' + escape(identifiers.filter(Boolean).join(' · ')) + '</option>';
    }).join('');
    return '<label>Protocole associé' + (required ? '' : ' (facultatif)') + '<select name="protocolKey"' + (required ? ' required' : '') + '>'
      + '<option value="">' + (required ? 'Choisir un identifiant' : 'Projet indépendant') + '</option>' + choices + '</select></label>';
  }

  function templateFields(template, project) {
    const unavailable = Boolean(project.protocolKey) && template.protocolAvailable === false;
    const groups = [
      {title: 'Champs du protocole', schema: template.protocolSchema, inherited: true,
        hint: unavailable ? 'Le protocole lié est temporairement inaccessible.' :
          project.protocolKey ? 'Valeurs du protocole lié, consultables en lecture seule.' : 'Les valeurs seront disponibles après rattachement à un protocole.'},
      {title: 'Champs communs du projet', schema: template.projectSchema, inherited: false,
        hint: 'Une valeur saisie reste disponible pour les autres analyses, même si vous décochez sa rubrique.'}
    ];
    const sections = groups.map(group => {
      const rows = group.schema.map(field => {
        const key = escape(field.key);
        const label = escape(field.label);
        const selected = template.selected.includes(field.key) ? ' checked' : '';
        const value = (group.inherited ? template.protocolFields : template.values)[field.key] || '';
        const source = '<p class="template-source' + (value ? '' : ' missing') + '">' + escape(value || (unavailable ? 'Indisponible' : 'Non renseigné')) + '</p>';
        const input = group.inherited
          ? (value.length > 320 ? '<details><summary>Lire la valeur du protocole</summary>' + source + '</details>' : source)
          : '<textarea name="project-value-' + key + '" data-field="' + key + '" aria-label="Valeur commune · ' + label
            + '" rows="2" maxlength="16000">' + escape(value) + '</textarea>';
        return '<div class="template-row"><label class="template-inclusion"><input type="checkbox" name="selected" value="' + key
          + '"' + selected + '><span>' + label + '</span></label>' + input + '</div>';
      }).join('');
      return '<fieldset class="template-group"><legend>' + group.title + '</legend><p class="template-hint">' + group.hint
        + '</p>' + rows + '</fieldset>';
    }).join('');
    const examples = template.analysisSchema.map(item => '<li>' + escape(item.label) + '</li>').join('');
    const chooseAnalysis = project.analyses.length
      ? '<div class="template-editor-actions"><select aria-label="Choisir une analyse pour la rédaction" name="analysisToOpen">'
        + project.analyses.map(item => '<option value="' + escape(item.id) + '">'
          + escape([item.shortId || item.sourceId || item.id, item.title].join(' · ')) + '</option>').join('')
        + '</select><button type="button" class="quiet-button" data-edit-analysis>Ouvrir le rédacteur</button></div>'
      : '<button class="quiet-button" type="button" data-edit-analysis>Créer une analyse</button>';
    return '<p class="template-instructions">Cochez les rubriques communes à inclure dans les rapports de ce projet.</p>' + sections
      + '<section class="template-analysis"><h3>Rubriques propres à chaque analyse</h3>'
      + '<p class="template-hint">Ces rubriques se renseignent dans le rédacteur de chaque analyse.</p><ul>' + examples + '</ul>' + chooseAnalysis + '</section>';
  }

  function openTemplate(project) {
    const reader = document.createElement('dialog');
    reader.className = 'template-dialog';
    reader.setAttribute('aria-labelledby', 'template-title');
    reader.innerHTML = '<form><header class="template-heading"><div><h2 id="template-title">Trame du projet</h2><p>'
      + escape([project.shortId, project.title].filter(Boolean).join(' · ')) + '</p></div>'
      + '<button class="dialog-close" type="button" data-dismiss aria-label="Fermer">×</button></header>'
      + '<div class="template-body"><div class="template-fields" aria-busy="true"><p role="status">Chargement de la trame…</p></div></div>'
      + '<footer class="template-footer"><p class="template-error" role="alert" hidden></p>'
      + '<button type="button" class="quiet-button" data-reload hidden>Recharger la trame</button>'
      + '<button type="button" class="quiet-button" data-dismiss>Fermer</button>'
      + '<button class="primary-button" type="submit" disabled>Enregistrer la trame</button></footer></form>';
    const templateForm = reader.querySelector('form');
    const area = reader.querySelector('.template-fields');
    const note = reader.querySelector('.template-error');
    const saveButton = reader.querySelector('[type=submit]');
    const reloadButton = reader.querySelector('[data-reload]');
    const url = '/api/project-template?' + new URLSearchParams({projectId: project.id});
    let template = null;
    let dirty = false;
    let saving = false;

    function showError(message) {
      note.textContent = message;
      note.hidden = false;
    }
    function allowDiscard() {
      return !dirty || window.confirm('Abandonner les modifications de la trame du projet ?');
    }
    async function load() {
      saveButton.disabled = true;
      reloadButton.hidden = true;
      note.hidden = true;
      area.setAttribute('aria-busy', 'true');
      area.inert = true;
      try {
        const saved = await api(url);
        if (!reader.open) return;
        if (!Number.isInteger(saved.revision) || !saved.protocolFields || !saved.values
            || ![saved.selected, saved.projectSchema, saved.protocolSchema, saved.analysisSchema].every(Array.isArray)) {
          throw new Error('Le serveur a renvoyé une trame dans un format inconnu.');
        }
        area.innerHTML = templateFields(saved, project);
        template = saved;
        dirty = false;
      } catch (error) {
        if (!reader.open) return;
        if (!template) area.replaceChildren();
        if (error.status === 404) {
          showError('La trame est indisponible sur ce serveur. Si le lanceur était déjà ouvert lors de la mise à jour, arrêtez-le puis relancez Lancer-Analyses.command.');
        } else {
          showError(error.message || 'Impossible de charger la trame du projet.');
        }
        reloadButton.hidden = false;
      } finally {
        area.removeAttribute('aria-busy');
        area.inert = false;
      }
    }
    templateForm.addEventListener('input', event => {
      if (!event.target.matches('textarea[data-field], input[name=selected]')) return;
      dirty = true;
      saveButton.disabled = !template || saving || !reloadButton.hidden;
    });
    area.addEventListener('click', event => {
      if (!event.target.closest('[data-edit-analysis]') || saving || !allowDiscard()) return;
      const analysis = project.analyses.find(item => item.id === templateForm.elements.analysisToOpen?.value);
      reader.close();
      if (analysis) openEditor(project, analysis);
      else openForm('analysis', project);
    });
    templateForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving || !template || saveButton.disabled) return;
      const selected = Array.from(area.querySelectorAll('[name=selected]:checked'), node => node.value);
      const values = Object.fromEntries(Array.from(area.querySelectorAll('textarea[data-field]'), node => [node.dataset.field, node.value]));
      saving = true;
      saveButton.disabled = true;
      area.inert = true;
      note.hidden = true;
      reader.querySelectorAll('[data-dismiss]').forEach(control => { control.disabled = true; });
      try {
        await api(url, {method: 'PUT', body: JSON.stringify({revision: template.revision, selected, values})});
        dirty = false;
        reader.close();
        await showHome();
        workspace.querySelector('[data-action=template]')?.focus({preventScroll: true});
      } catch (error) {
        const conflict = error.status === 409;
        showError(conflict ? 'Une autre version de la trame a été enregistrée. Vos modifications sont encore affichées. Rechargez la trame pour reprendre la dernière version.' : error.message);
        reloadButton.hidden = !conflict;
        saveButton.disabled = conflict;
      } finally {
        saving = false;
        area.inert = false;
        reader.querySelectorAll('[data-dismiss]').forEach(control => { control.disabled = false; });
      }
    });
    reader.querySelectorAll('[data-dismiss]').forEach(control => control.addEventListener('click', () => {
      if (!saving && allowDiscard()) reader.close();
    }));
    reader.addEventListener('cancel', event => { if (saving || !allowDiscard()) event.preventDefault(); });
    reader.addEventListener('close', () => reader.remove(), {once: true});
    reloadButton.addEventListener('click', () => { if (allowDiscard()) load(); });
    document.body.append(reader);
    reader.showModal();
    load();
  }

  function openForm(mode, project) {
    if (dialog.open) return;
    formContext = {mode, project};
    const isLink = mode === 'link';
    const isProject = mode === 'project';
    const title = isLink ? 'Relier à Protocoles' : isProject ? 'Nouveau projet' : 'Nouvelle analyse';
    document.getElementById('form-title').textContent = title;
    const context = project ? '<p class="form-identity">' + escape([project.shortId || project.id, project.title].join(' · ')) + '</p>' : '';
    const name = isLink ? '' : '<label>' + (isProject ? 'Nom du projet' : 'Titre de l’analyse')
      + '<input type="text" name="title" maxlength="500" required autocomplete="off"></label>';
    fields.innerHTML = context + name + (isProject || isLink ? renderProtocolSelect(isLink) : '');
    errorBox.hidden = true;
    submit.disabled = isLink && (!data.catalogAvailable || !data.catalog.length);
    submit.textContent = isLink ? 'Relier le projet' : isProject ? 'Créer le projet' : 'Créer et rédiger';
    dialog.showModal();
    (fields.querySelector('input, select') || dialog.querySelector('.dialog-close')).focus();
  }

  async function submitForm(event) {
    event.preventDefault();
    if (!formContext || busy) return;
    const {mode, project} = formContext;
    const values = new FormData(form);
    const title = String(values.get('title') || '').trim();
    const protocolKey = String(values.get('protocolKey') || '');
    if ((mode === 'analysis' || mode === 'project') && !title) {
      const input = fields.querySelector('[name=title]');
      input.value = '';
      input.reportValidity();
      return;
    }
    const route = {project: '/api/projects', link: '/api/link', analysis: '/api/analyses'}[mode];
    let body;
    if (mode === 'project') body = {title, protocolKey};
    if (mode === 'link') body = {projectId: project.id, protocolKey};
    if (mode === 'analysis') body = {projectId: project.id, title};
    errorBox.hidden = true;
    submit.disabled = true;
    busy = true;
    try {
      const result = await api(route, {method: 'POST', body: JSON.stringify(body)});
      dialog.close();
      query = '';
      currentFilter = 'all';
      selectedProjectId = mode === 'project' ? result.id : project.id;
      if (!await showHome()) return;
      if (mode === 'analysis') {
        const parent = data.projects.find(item => item.id === project.id);
        const analysis = parent?.analyses.find(item => item.id === result.id);
        if (analysis) openEditor(parent, analysis);
      } else {
        const newId = result.id || project?.id;
        const action = [...workspace.querySelectorAll('[data-action=analysis]')].find(node => node.dataset.project === newId);
        action?.focus();
      }
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }

  workspace.addEventListener('click', event => {
    if (!event.target.closest('.home-shell, .home-content')) return;
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.filter) {
      currentFilter = button.dataset.filter;
      renderList();
      return;
    }
    const action = button.dataset.action;
    if (action === 'reload') { showHome(); return; }
    if (action === 'reset') {
      query = ''; currentFilter = 'all'; renderHome();
      document.getElementById('home-search').focus();
      return;
    }
    const project = data.projects.find(item => item.id === button.dataset.project);
    if (action === 'select-project' && project) {
      selectedProjectId = project.id;
      renderList();
      workspace.querySelector('.project-nav-item[aria-current]')?.focus({preventScroll: true});
      const detailTop = document.getElementById('project-detail').getBoundingClientRect().top;
      const headerBottom = document.querySelector('.app-header').getBoundingClientRect().bottom;
      if (detailTop < headerBottom || detailTop >= window.innerHeight) {
        window.scrollTo(0, window.scrollY + detailTop - headerBottom);
      }
    } else if (action === 'template' && project) {
      openTemplate(project);
    } else if (action === 'project-report' && project) {
      window.openProjectReport(project);
    } else if (action === 'project' || ((action === 'link' || action === 'analysis') && project)) {
      openForm(action, project);
    } else if (action === 'open' && project) {
      const analysis = project.analyses.find(item => item.id === button.dataset.analysis);
      if (analysis) openEditor(project, analysis);
    }
  });

  dialog.querySelectorAll('.dialog-close, .dialog-cancel').forEach(button => {
    button.addEventListener('click', () => { if (!busy) dialog.close(); });
  });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { formContext = null; });
  form.addEventListener('submit', submitForm);
  document.getElementById('nav-home').addEventListener('click', showHome);
  document.getElementById('brand-home').addEventListener('click', showHome);
  window.api = api;
  window.showHome = showHome;
  showHome();
})();

(() => {
  "use strict";

  const reviewDateFormat = new Intl.DateTimeFormat("fr-FR", {dateStyle:"medium", timeZone:"Europe/Paris"});

  function node(tag, attributes = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.append(...children);
    return element;
  }

  function control(label, action, primary = false) {
    const button = node("button", {type:"button", class:primary ? "primary-button" : "quiet-button"}, label);
    button.addEventListener("click", action);
    return button;
  }

  function headingBelow(heading) {
    const level = Math.min(6, Number(heading.tagName.slice(1)) + 2);
    const replacement = node("h" + level);
    for (const attribute of heading.attributes) replacement.setAttribute(attribute.name, attribute.value);
    replacement.append(...heading.childNodes);
    heading.replaceWith(replacement);
  }

  function chapterContent(article, prefix) {
    const part = article.cloneNode(true);
    part.classList.remove("ed-report");
    const anchors = new Map();
    const identified = [...part.querySelectorAll("[id]")];
    if (part.id) identified.unshift(part);
    for (const [index, element] of identified.entries()) {
      const id = prefix + "-section-" + (index + 1);
      if (!anchors.has(element.id)) anchors.set(element.id, id);
      element.id = id;
    }
    for (const link of part.querySelectorAll('a[href^="#"]')) {
      const target = anchors.get(link.getAttribute("href").slice(1));
      if (target) link.setAttribute("href", "#" + target);
      else link.removeAttribute("href");
    }
    for (const element of part.querySelectorAll("[aria-labelledby], [aria-describedby]")) {
      for (const attr of ["aria-labelledby", "aria-describedby"]) {
        if (!element.hasAttribute(attr)) continue;
        const references = element.getAttribute(attr).split(/\s+/).map(id => anchors.get(id)).filter(Boolean);
        if (references.length) element.setAttribute(attr, references.join(" "));
        else element.removeAttribute(attr);
      }
    }
    for (const heading of part.querySelectorAll("h1,h2,h3,h4,h5")) headingBelow(heading);
    return part;
  }

  function projectArticle(project, reports) {
    const cover = node("header", {class:"ed-report-cover"},
      node("p", {class:"ed-report-type"}, "Rapport de projet"),
      node("h1", {}, project.title));
    const identity = [project.shortId, project.acronym].filter(Boolean).join(" · ");
    if (identity) cover.append(node("p", {class:"ed-report-meta"}, identity));
    cover.append(node("p", {class:"ed-report-meta"}, "Compilation à relire"));
    const toc = node("ol");
    const documentReport = node("article", {class:"ed-report project-report"}, cover,
      node("section", {class:"ed-toc", "aria-labelledby":"project-report-sources"},
        node("h2", {id:"project-report-sources"}, "Rapports et versions inclus"), toc));
    reports.forEach(({analysis, article, source}, index) => {
      const id = "project-analysis-" + (index + 1);
      const title = [analysis.shortId || analysis.sourceId, analysis.title].filter(Boolean).join(" · ");
      const titleId = id + "-title";
      const provenance = projectReportProvenance(source);
      toc.append(node("li", {}, node("a", {href:"#" + id}, title), node("br"),
        node("span", {class:"project-report-source-meta"}, provenance)));
      documentReport.append(node("section", {id, class:"project-report-chapter", "aria-labelledby":titleId},
        node("h2", {id:titleId, class:"project-report-chapter-title"}, title),
        node("p", {class:"project-report-source-meta"}, provenance), chapterContent(article, id)));
    });
    return documentReport;
  }

  function projectReportStatus(status) {
    return {reviewed:"Relu", pending:"À relire", draft:"Brouillon", source:"Original de Protocoles"}[status] || "Statut non renseigné";
  }

  function projectReportProvenance(source) {
    return [source.title, source.version, source.label, source.reference,
      source.execution && "Exécution " + source.execution,
      source.protocol && "Protocole " + source.protocol,
      source.plan && "Plan d’analyse " + source.plan,
      source.reviewer && "Relu par " + source.reviewer + (source.reviewedOn ? " le " + source.reviewedOn : "")].filter(Boolean).join(" · ");
  }

  function workshopVersion(revision) {
    return "Atelier v" + window.analysisRevisionLabel(revision);
  }

  function reviewDate(value) {
    const date = new Date(value);
    return value && Number.isFinite(date.getTime()) ? reviewDateFormat.format(date) : "";
  }

  async function projectReportSources(project, analysis) {
    const address = new URLSearchParams({projectId:project.id, analysisId:analysis.id});
    const url = "/api/report?" + address;
    const current = await window.api(url + "&versions=1");
    const notices = [...(current.published || [])].reverse().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const sources = await Promise.all(notices.map(async notice => {
      let published = null;
      if (notice.editUrl) {
        try { published = await window.api(notice.editUrl); }
        catch (problem) {
          // A legacy publication can have HTML without an editable structured source.
          if (![400, 404, 422].includes(problem.status)) throw problem;
        }
      }
      const revisions = [];
      for (let revision = published?.latestLocalRevision || 0; revision > 0; revision--) {
        const selectedStatus = published.localRevision === revision ? " · " + projectReportStatus(published.reviewStatus) : "";
        revisions.push({revision, label:"Révision locale " + revision + selectedStatus});
      }
      revisions.push({revision:0, label:"Original · v" + (published?.sourceVersion || notice.version)});
      return {notice, published, title:notice.title, revisions,
        preferred:published?.reviewStatus === "reviewed" ? published.localRevision : 0};
    }));
    if (current.revision > 0) {
      const revisions = (current.revisions?.length ? current.revisions :
        [{revision:current.revision, reviewStatus:current.reviewStatus}])
        .map(saved => ({revision:saved.revision,
          label:workshopVersion(saved.revision) + " · " + projectReportStatus(saved.reviewStatus || "draft"),
          status:saved.reviewStatus}));
      sources.push({url, title:"Rapport de l’atelier", revisions,
        preferred:revisions.find(saved => saved.status === "reviewed")?.revision ?? revisions[0].revision});
    }
    return sources;
  }

  async function projectReportVersion(source, revision) {
    if (source.url) {
      const workshop = await window.api(source.url + "&revision=" + revision);
      const status = workshop.reviewStatus || "draft";
      const applied = workshop.appliedReportPlan === undefined ? workshop.reportPlan : workshop.appliedReportPlan;
      return {workshop, title:workshop.title, version:workshopVersion(revision),
        label:projectReportStatus(status), reference:[workshop.projectShortId, workshop.shortId].filter(Boolean).join(" · "),
        protocol:applied?.protocol?.version,
        reviewer:workshop.review?.reviewer, reviewedOn:reviewDate(workshop.review?.reviewedAt)};
    }
    const {notice, published} = source;
    const report = !published ? null : published.localRevision === revision ? published :
      await window.api(notice.editUrl + "&revision=" + revision);
    const status = report?.reviewStatus || (revision ? "pending" : "source");
    const version = report?.sourceVersion || notice.version;
    return {previewUrl:report?.previewUrl || notice.url,
      title:report?.report?.title || notice.title,
      version:revision ? "Révision locale " + revision + " · source v" + version : "Version " + version,
      label:status === "source" ? report?.sourceStatus || projectReportStatus(status) : projectReportStatus(status),
      reference:report?.report?.reference || notice.reference || notice.id,
      execution:report?.sourceExecutionId || notice.executionId,
      protocol:report?.referenceProtocol?.version, plan:report?.referenceProtocol?.scientificPlanVersion,
      reviewer:report?.review?.reviewer,
      reviewedOn:reviewDate(report?.review?.reviewedAt)};
  }

  function openProjectReport(project) {
    const previous = document.activeElement;
    const dialog = node("dialog", {class:"template-dialog project-report-dialog", "aria-labelledby":"project-report-title"});
    const heading = node("h2", {id:"project-report-title"}, "Rapport de projet");
    const close = node("button", {type:"button", class:"dialog-close", "aria-label":"Fermer"}, "×");
    const selection = node("fieldset", {class:"project-report-selection"}, node("legend", {}, "Analyses et versions à inclure"));
    const list = node("ul", {class:"project-report-options"});
    const candidates = project.analyses.map(analysis => {
      const input = node("input", {type:"checkbox"});
      input.disabled = !(analysis.revision > 0 || analysis.sourceId);
      const title = [analysis.shortId || analysis.sourceId, analysis.title].filter(Boolean).join(" · ");
      const label = node("label", {class:"project-report-inclusion"}, input, node("span", {}, title));
      const documentSelect = node("select", {"aria-label":"Rapport · " + title});
      const versionSelect = node("select", {"aria-label":"Version · " + title});
      const selectors = node("div", {class:"project-report-source-selectors", hidden:""},
        node("label", {}, node("span", {}, "Rapport"), documentSelect),
        node("label", {}, node("span", {}, "Version"), versionSelect));
      const status = node("p", {role:"status", class:"project-report-source-meta", hidden:""});
      const retry = control("Réessayer", () => candidate.sources ? chooseVersion(candidate) : loadSources(candidate));
      retry.hidden = true;
      const details = node("div", {class:"project-report-source", hidden:""}, selectors, status, retry);
      const candidate = {analysis, input, label, documentSelect, versionSelect, selectors, details, status, retry,
        sources:null, choice:null, request:0, loading:false};
      if (input.disabled) label.append(node("small", {class:"project-report-unavailable"}, "Rapport à rédiger"));
      list.append(node("li", {}, label, details));
      input.addEventListener("change", () => setIncluded(candidate, input.checked));
      documentSelect.addEventListener("change", () => chooseDocument(candidate));
      versionSelect.addEventListener("change", () => chooseVersion(candidate));
      return candidate;
    });
    const selectable = () => candidates.filter(({input}) => !input.disabled);
    const toggleAll = selectable().length > 1 ? control("Tout sélectionner", () => {
      const eligible = selectable();
      const select = !eligible.every(({input}) => input.checked);
      for (const candidate of eligible) setIncluded(candidate, select);
      clearStatus();
    }) : null;
    if (toggleAll) selection.append(toggleAll);
    selection.append(candidates.length ? list : node("p", {}, "Ce projet ne comporte aucune analyse."));
    const noReports = node("p", {}, "Aucun rapport enregistré dans ce projet.");
    if (candidates.length) selection.append(noReports);

    const preview = node("div", {class:"project-report-preview", hidden:""});
    const busy = node("p", {class:"project-report-status", role:"status", hidden:""});
    const error = node("p", {class:"project-report-error", role:"alert", hidden:""});
    const footer = node("footer", {class:"template-footer"});
    const body = node("div", {class:"template-body"}, selection, preview, busy, error);
    let current = null;
    let composing = false;
    let exporting = false;
    const filename = [project.shortId, project.acronym, "rapport-projet"].filter(Boolean).join("-");
    const compose = control("Composer le rapport", renderPreview, true);
    const edit = control("Modifier la sélection", () => {
      current = null;
      preview.replaceChildren();
      showSelection();
      updateSelection();
      selection.querySelector("input:checked")?.focus();
    });
    footer.append(compose);
    dialog.append(node("div", {class:"project-report-layout"},
      node("header", {class:"template-heading"}, node("div", {}, heading,
        node("p", {}, [project.shortId, project.acronym || project.title].filter(Boolean).join(" · "))), close),
      body, footer));

    function clearStatus() {
      busy.hidden = true;
      error.hidden = true;
    }

    function describeCandidate(candidate, message, failed = false) {
      candidate.status.textContent = message;
      candidate.status.hidden = !message;
      candidate.retry.hidden = !failed;
    }

    function setIncluded(candidate, included) {
      candidate.input.checked = included;
      candidate.details.hidden = !included;
      if (included && !candidate.sources && !candidate.loading) loadSources(candidate);
      clearStatus();
      updateSelection();
    }

    async function loadSources(candidate) {
      candidate.loading = true;
      candidate.choice = null;
      describeCandidate(candidate, "Recherche des rapports enregistrés…");
      updateSelection();
      try {
        const sources = await projectReportSources(project, candidate.analysis);
        if (!dialog.open) return;
        if (!sources.length) {
          setIncluded(candidate, false);
          candidate.input.disabled = true;
          candidate.label.append(node("small", {class:"project-report-unavailable"}, "Aucun rapport enregistré"));
          return;
        }
        candidate.sources = sources;
        candidate.documentSelect.replaceChildren(...sources.map((source, index) =>
          node("option", {value:index}, source.title)));
        const reviewed = sources.findIndex(source => source.published?.reviewStatus === "reviewed");
        if (reviewed >= 0) candidate.documentSelect.selectedIndex = reviewed;
        candidate.selectors.hidden = false;
        await chooseDocument(candidate);
      } catch (problem) {
        if (dialog.open) describeCandidate(candidate, problem.message || "Rapports indisponibles.", true);
      } finally {
        candidate.loading = false;
        updateSelection();
      }
    }

    function chooseDocument(candidate) {
      const source = candidate.sources?.[candidate.documentSelect.selectedIndex];
      if (!source) return;
      candidate.versionSelect.replaceChildren(...source.revisions.map(({revision, label}) =>
        node("option", {value:revision}, label)));
      candidate.versionSelect.value = String(source.preferred);
      return chooseVersion(candidate);
    }

    async function chooseVersion(candidate) {
      const source = candidate.sources?.[candidate.documentSelect.selectedIndex];
      if (!source || candidate.versionSelect.selectedIndex < 0) return;
      const request = ++candidate.request;
      candidate.choice = null;
      clearStatus();
      describeCandidate(candidate, "Lecture de la version sélectionnée…");
      updateSelection();
      try {
        const choice = await projectReportVersion(source, Number(candidate.versionSelect.value));
        if (dialog.open && request === candidate.request) {
          candidate.choice = choice;
          describeCandidate(candidate, projectReportProvenance(choice));
        }
      } catch (problem) {
        if (dialog.open && request === candidate.request) describeCandidate(candidate, problem.message || "Version indisponible.", true);
      } finally {
        updateSelection();
      }
    }

    function updateSelection() {
      const eligible = selectable();
      const chosen = eligible.filter(({input}) => input.checked);
      compose.disabled = composing || !chosen.length || chosen.some(({choice}) => !choice);
      noReports.hidden = eligible.length > 0;
      if (toggleAll) {
        toggleAll.hidden = eligible.length < 2;
        toggleAll.textContent = chosen.length === eligible.length ? "Tout désélectionner" : "Tout sélectionner";
      }
    }

    function showSelection() {
      clearStatus();
      footer.replaceChildren(compose);
      selection.hidden = false;
      preview.hidden = true;
      dialog.classList.remove("project-report-previewing");
    }

    async function exportWith(action) {
      if (!current || exporting) return;
      clearStatus();
      exporting = true;
      const buttons = [...footer.querySelectorAll("button")];
      for (const button of buttons) button.disabled = true;
      try {
        await action(current, filename);
      } catch (problem) {
        error.textContent = problem.message || "L’export du rapport a échoué.";
        error.hidden = false;
      } finally {
        exporting = false;
        for (const button of buttons) button.disabled = false;
      }
    }

    async function renderPreview() {
      if (composing) return;
      const chosen = selectable().filter(({input}) => input.checked);
      if (!chosen.length || chosen.some(({choice}) => !choice)) return;
      clearStatus();
      composing = true;
      selection.disabled = true;
      updateSelection();
      busy.textContent = "Préparation du rapport…";
      busy.hidden = false;
      try {
        const loaded = await Promise.allSettled(chosen.map(async ({analysis, choice}) =>
          ({analysis, source:choice, article:await window.getAnalysisReportArticle(project, analysis, choice)})));
        if (!dialog.open) return;
        const unavailable = loaded.flatMap((result, index) => result.status === "rejected" ?
          [chosen[index].analysis.shortId || chosen[index].analysis.title] : []);
        if (unavailable.length) throw new Error("Rapports indisponibles · " + unavailable.join(", ") + ". Modifiez la sélection pour continuer.");
        current = projectArticle(project, loaded.map(result => result.value));
        preview.replaceChildren(current);
        selection.hidden = true;
        preview.hidden = false;
        dialog.classList.add("project-report-previewing");
        footer.replaceChildren(edit,
          control("HTML", () => exportWith(window.exportAnalysisHTML)),
          control("Word", () => exportWith(window.exportReportDocx)),
          control("Imprimer / PDF", () => exportWith(window.printAnalysisArticle), true));
        body.scrollTop = 0;
        current.setAttribute("tabindex", "-1");
        current.focus();
      } catch (problem) {
        error.textContent = problem.message || "Le rapport de projet est indisponible.";
        error.hidden = false;
      } finally {
        composing = false;
        selection.disabled = false;
        busy.hidden = true;
        updateSelection();
      }
    }

    selection.addEventListener("change", () => {
      clearStatus();
      updateSelection();
    });
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      dialog.remove();
      previous?.focus();
    }, {once:true});
    updateSelection();
    document.body.append(dialog);
    dialog.showModal();
    (selection.querySelector("input:enabled") || close).focus();
  }

  window.openProjectReport = openProjectReport;
  window.projectReportDocumentCSS = `
    .project-report-source-meta {font-size:.83em;line-height:1.5;margin:.1em 0 .65em;color:#40685a;overflow-wrap:anywhere}
    .project-report-chapter {border-top:1px solid #bccfc5;margin-top:2rem;padding-top:.75rem}
    .project-report-chapter .project-report-chapter-title {font-size:1.45em;line-height:1.25}
    .project-report-chapter a {overflow-wrap:anywhere}
    .project-report-chapter img {max-width:100%;height:auto}
    @media print {.project-report-chapter {break-before:page;border:0;margin:0;padding:0}}
  `;
})();

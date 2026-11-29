const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {resolve} = require("node:path");
const {runInNewContext} = require("node:vm");

const window = new EventTarget();
const sandbox = {window, document:new EventTarget(), TextEncoder, TextDecoder};
for (const script of ["editor.js", "method-review.js"]) {
  runInNewContext(readFileSync(resolve(__dirname, "../web", script), "utf8"), sandbox);
}

const {review} = window.analysisMethodReview;
const keys = (chapter, chapters, context = {}) => Array.from(review(chapter, {chapters, ...context}), item => item.field);
const row = JSON.stringify;

assert.deepEqual(keys("contexte", {}), ["clinicalProblem"]);
assert.deepEqual(keys("contexte", {contexte:{clinicalProblem:"Prise en charge variable."}}), ["rationale"]);
assert.deepEqual(keys("contexte", {contexte:{background:"Contexte historique", rationale:"Question."}}), []);
assert.deepEqual(keys("objectif", {objectif:{question:"Comparer la fréquence des réadmissions."}}), ["analysisType"]);
assert.deepEqual(keys("objectif", {}, {sections:{objectif:"Objectif rédigé en texte libre."}}), []);

const design = {designFamily:"cohort", designCollection:"retrospective"};
assert.deepEqual(keys("design", {design, objectif:{analysisType:"feasibility"}}), ["feasibilityCriterion"]);
assert.deepEqual(keys("design", {design, objectif:{analysisType:"sensitivity"}}), ["sensitivitySubject"]);
assert.deepEqual(keys("design", {design, objectif:{analysisType:"descriptive"}}), []);
assert.deepEqual(keys("design", {design:{...design, criterion:"Événement", group:"Exposé"}, objectif:{analysisType:"comparative"}}), ["comparator"]);
const event = {...design, designOutcomeScale:"event", criterion:"Événement"};
assert.deepEqual(keys("design", {design:event}), ["timepoint"]);
assert.deepEqual(keys("design", {design:{...event, designHiddenTiming:"1"}}), []);
assert.deepEqual(keys("design", {design:{studyDesign:"Cohorte historique en texte."}}), []);

assert.deepEqual(keys("cadre", {cadre:{observedPeriod:"2025", observedPhase:"collection"}}), ["periodAnchorChoice"]);
assert.deepEqual(keys("cadre", {cadre:{observedPeriod:"2025", periodAnchor:"Admission"}}), ["observedPhase"]);
assert.deepEqual(keys("cadre", {cadre:{period:"2025", periodAnchor:"Admission"}}), []);
for (const periodAnchorChoice of ["admission", "inclusion", "intervention", "discharge", "measurement"]) {
  assert.deepEqual(keys("cadre", {cadre:{observedPeriod:"2025", periodAnchorChoice}}), ["observedPhase"]);
}
assert.deepEqual(keys("cadre", {cadre:{observedPeriod:"2025", observedPhase:"collection", periodAnchorChoice:"other"}}), ["periodAnchor"]);
assert.deepEqual(keys("cadre", {cadre:{observedPeriod:"2025", observedPhase:"collection", periodAnchorChoice:"other", periodAnchor:"Première prescription"}}), []);
assert.deepEqual(keys("cadre", {cadre:{observedPeriod:"2025", observedPhase:"collection", periodAnchorChoice:"unknown"}}), ["periodAnchorChoice"]);

const population = {populationLayout:"2", eligibility:"Critères", initialCount:"0", hasExclusions:"yes"};
assert.deepEqual(keys("population", {population, design}, {tab:"observed"}), ["excludedCount", "exclusionReasons", "analysedCount"]);
assert.deepEqual(keys("population", {population:{...population, hasExclusions:"no", analysedCount:"0"}, design}), ["selection"]);
assert.match(review("population", {chapters:{population, design:{designFamily:"caseControl"}}})[0].detail, /cas et les témoins/);
assert.deepEqual(keys("population", {population:{included:"50", hasExclusions:"yes"}}, {sections:{population:"Sélection déjà décrite."}}), []);

const variableReferences = {"variables.outcomes":[{name:"duree", type:"numeric"}]};
assert.deepEqual(keys("variables", {}, {variableReferences}), ["outcomes"]);
assert.deepEqual(keys("variables", {variables:{outcomes:"Durée [duree · suivi]"}}), ["outcomes"]);
assert.deepEqual(keys("variables", {variables:{outcomes:"Durée mesurée en jours."}}, {variableReferences}), []);
assert.deepEqual(keys("variables", {}, {variableReferences, sections:{variables:"Définition historique."}}), []);
assert.deepEqual(keys("mesures", {}, {variableReferences}), ["add-measurementLink"]);
assert.deepEqual(keys("mesures", {mesures:{measurementLink1:row({subject:"Critère", source:"Dossiers"})}}), ["measurementLink1.method"]);
assert.deepEqual(keys("mesures", {mesures:{measurementLink1:row({subject:"Critère", method:"Date de sortie"})}}), ["measurementLink1.source"]);
assert.deepEqual(keys("mesures", {}, {references:[{references:[{key:"dataSources", value:"Registre prévu"}]}]}), ["dataSource"]);

assert.deepEqual(keys("biais", {biais:{biasLink1:row({subject:"Sélection"})}}), ["biasLink1.method"]);
assert.deepEqual(keys("biais", {biais:{bias:"Aucun biais notable identifié."}}), []);
assert.deepEqual(keys("biais", {population:{hasExclusions:"yes", exclusionReasons:"Absence de suivi"}}), ["bias"]);
assert.deepEqual(keys("tailleEtude", {objectif:{analysisType:"preparation"}}), []);
assert.deepEqual(keys("tailleEtude", {objectif:{analysisType:"preparation"}, population:{initialCount:"88"}}), ["sizeRationale"]);
assert.deepEqual(keys("tailleEtude", {tailleEtude:{sizeRationale:"Tous les dossiers éligibles sur la période."}}), []);

assert.deepEqual(keys("variablesQuantitatives", {}, {variableReferences}), ["add-quantitativeUse"]);
assert.deepEqual(keys("variablesQuantitatives", {variablesQuantitatives:{cutoffs:"Seuils antérieurs."}}, {variableReferences}), []);
assert.deepEqual(keys("variablesQuantitatives", {variablesQuantitatives:{quantitativeUse1:row({subject:"Âge", mode:"grouped"})}}),
  ["quantitativeUse1.bounds", "quantitativeUse1.reason"]);
assert.deepEqual(keys("variablesQuantitatives", {variablesQuantitatives:{quantitativeUse1:row({subject:"Âge", mode:"continuous"})}}), []);
assert.deepEqual(keys("variablesQuantitatives", {variablesQuantitatives:{quantitativeUse1:row({subject:"Âge", mode:"transformed"})}}),
  ["quantitativeUse1.method"]);

const methods = {statisticalUse1:row({family:"model", technique:"logistic", decision:"changed"}), plannedMissing:"Cas complets"};
const plan = {id:"plannedUse1", question:"Décrire les réadmissions", remaining:"Choix sur les dossiers incomplets"};
assert.deepEqual(keys("methodes", {methodes:methods}, {planned:[plan], tab:"content"}),
  ["plannedUse1.remaining", "statisticalUse1.reason", "appliedMissing"]);
assert.deepEqual(keys("methodes", {methodes:{...methods, appliedMissing:"Cas complets"}}, {planned:[{...plan, status:"confirmed"}]}), ["statisticalUse1.reason"]);
assert.deepEqual(keys("methodes", {methodes:{statisticalUse1:row({family:"specific", custom:"Règle appliquée"})}}), []);
assert.deepEqual(keys("methodes", {}, {sections:{methodes:"Méthode décrite dans la version antérieure."}}), []);
assert.deepEqual(keys("resultats", {}), []);
assert.equal(review("variables", {chapters:{variables:{outcomes:"[x]", exposures:"[x]", confounders:"[x]", diagnosticCriteria:"[x]"}}}).length, 3);

console.log("Vérification des décisions de rédaction réussie.");

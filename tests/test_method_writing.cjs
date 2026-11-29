const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {resolve} = require("node:path");
const {runInNewContext} = require("node:vm");

const editor = new EventTarget();
const context = {window:editor, document:new EventTarget(), TextEncoder, TextDecoder};
for (const script of ["method-planning.js", "editor.js"]) {
  runInNewContext(readFileSync(resolve(__dirname, "../web", script), "utf8"), context);
}

const {templateText, templateEntries} = editor.writingGuide;
const dictionary = editor.analysisMethodDesign.dictionary;
const variable = {form:"suivi", name:"score", label:"Score révisé", type:"numeric", origin:"derived",
  formula:'=if([age] > 18, "A", "B")', choices:[["01", "Observé"]], exportColumns:["score___01"]};
assert.match(dictionary.index(variable), /score revise.*suivi.*score___01/);
const csv = dictionary.csv({variables:[variable], id:"instantané-fictif", projectId:"1", generatedAt:"2026-11-26"});
assert.match(csv, /"score___01";"01 = Observé";"'=if\(\[age\] > 18, ""A"", ""B""\)"/);
assert.equal(dictionary.address(variable), "suivi / score");
assert.equal(dictionary.packLabel({name:"score", packName:"Pack fictif", packId:"identifiant-fictif"}), "Pack fictif · Dictionnaire identifian");
const period = "01/01/2024 au 31/03/2024";
assert.equal(templateText("cadre", {observedPeriod:period}), "Période observée\n" + period);
assert.equal(templateText("cadre", {observedPeriod:period, observedPhase:"recruitment"}),
  "Période observée · Recrutement\n" + period);
assert.equal(templateText("cadre", {observedPhase:"recruitment"}), "");

const source = {
  dataSource:"Provenance générale",
  measurementLink1:JSON.stringify({subject:"Critère principal", source:"Registre", method:"Lecture à 30 jours", comparison:"Même méthode"}),
  measurementLink2:"{",
  measurementLink3:JSON.stringify({subject:"Autre critère"})
};
assert.equal(templateText("mesures", source), [
  "Sources utilisées\nProvenance générale",
  "Critère principal\nSource utilisée : Registre\nInstrument, procédure et moment : Lecture à 30 jours\nDifférences entre groupes, si pertinentes : Même méthode",
  "Modalités de mesure\nAutre critère"
].join("\n\n"));
assert.equal(templateText("biais", {
  bias:"Biais antérieur",
  biasLink1:JSON.stringify({subject:"Biais de sélection", method:"Vérification des exclusions"})
}), "Sources possibles de biais\nBiais antérieur\n\nBiais de sélection\nMesure effectivement prise : Vérification des exclusions");

const population = templateEntries("population", {populationLayout:"2", eligibility:"Critères", initialCount:"100",
  analysedCount:"90", hasExclusions:"no", excludedCount:"10"});
assert.equal(Array.from(population, entry => entry.key).join(","), "eligibility,initialCount,analysedCount,hasExclusions");

const use = {
  subject:"Âge",
  unit:"ans",
  bounds:"< 65 ans ou ≥ 65 ans",
  reference:"< 65 ans",
  reason:"Bornes définies a priori dans le plan."
};
const quantitative = {
  quantitativeHandling:"Le traitement général reste lisible.",
  cutoffs:"Les anciens seuils restent lisibles.",
  quantitativeUse1:JSON.stringify({...use, mode:"continuous", analysis:"Principale", method:"Effet par augmentation de 10 ans."}),
  quantitativeUse2:JSON.stringify({...use, mode:"grouped", analysis:"Sensibilité"}),
  quantitativeUse3:JSON.stringify({subject:"Variable encore sans traitement"}),
  quantitativeUse4:JSON.stringify({mode:"transformed", method:"Texte encore sans variable"})
};
const quantEntries = templateEntries("variablesQuantitatives", quantitative);
assert.equal(Array.from(quantEntries, entry => entry.key).join(","), "quantitativeUse1,quantitativeUse2,quantitativeHandling,cutoffs");
assert.match(quantEntries[0].text, /Conservée en continu.*Principale.*augmentation de 10 ans/s);
assert.equal(quantEntries[0].inlineLabel, "Âge · Principale");
assert.doesNotMatch(quantEntries[0].text, /Bornes définies|Catégorie de référence/);
assert.match(quantEntries[1].text, /Regroupée en catégories.*Sensibilité.*Catégorie de référence.*a priori/s);
assert.equal(templateText("variablesQuantitatives", {cutoffs:"Seuils antérieurs."}),
  "Seuils, catégories et justification\nSeuils antérieurs.");

const method = {
  subject:"Analyse principale", family:"model", technique:"logistic",
  estimate:"Rapport des cotes et IC à 95 %.", adjustment:"Ajustement sur l’âge.",
  decision:"changed", planned:"Modèle brut.", reason:"Analyse ajustée pour documenter la confusion."
};
const methodEntries = templateEntries("methodes", {plannedMethod:"Modèle brut.",
  appliedMethod:"Texte historique.", statisticalUse1:JSON.stringify(method),
  statisticalUse2:JSON.stringify({...method, subject:"Analyse de suivi", family:"survival", technique:"kaplan", decision:"same"}),
  statisticalUse3:JSON.stringify({...method, technique:""})
});
assert.equal(Array.from(methodEntries, entry => entry.key).join(","), "plannedMethod,statisticalUse1,statisticalUse2,appliedMethod");
assert.match(methodEntries[1].text, /Régression logistique.*Ajustement sur l’âge.*Prévu pour cet écart.*Motif de l’écart/s);
assert.match(methodEntries[2].text, /Kaplan–Meier.*Suivi comme prévu/s);
assert.doesNotMatch(methodEntries[2].text, /Ajustement sur l’âge|Modèle brut|documenter la confusion/);
assert.match(templateText("methodes", {statisticalUse1:JSON.stringify({family:"specific", custom:"Règle de faisabilité"})}),
  /Règle de faisabilité/);

const linked = templateEntries("methodes", {
  plannedUse1:JSON.stringify({question:"Fréquence à J30 ?", priority:"primary", method:"Estimation brute", output:"Tableau de suivi", remaining:"Question interne"}),
  plannedUse2:JSON.stringify({remaining:"Décision interne isolée"}), plannedUse3:"{", plannedUse9:JSON.stringify({question:"Hors limite"}),
  statisticalUse1:JSON.stringify({...method, plannedUseId:"plannedUse1", planned:""})
});
assert.equal(Array.from(linked, entry => entry.key).join(","), "plannedUse1,statisticalUse1");
assert.match(linked[0].text, /Fréquence à J30.*Estimation brute.*Tableau de suivi/s);
assert.doesNotMatch(linked[0].text, /Question interne/);
assert.match(linked[1].text, /Analyse prévue liée.*Fréquence à J30.*Prévu pour cet écart.*Estimation brute.*Motif de l’écart/s);

function entryPassage(chapter, values, key) {
  const entry = templateEntries(chapter, values).find(item => item.key === key);
  assert.ok(entry, `Entrée ${chapter}.${key} attendue`);
  return `${entry.label}\n${entry.text}`;
}

assert.match(entryPassage("cadre", {periodAnchorChoice:"admission"}, "periodAnchor"), /\bAdmission\b/);
assert.match(entryPassage("cadre", {periodAnchorChoice:"admission", periodAnchor:"Date du premier séjour"}, "periodAnchor"),
  /Admission.*Date du premier séjour/s);
assert.equal(templateText("cadre", {periodAnchorChoice:"other", periodAnchor:"Date opératoire"}),
  templateText("cadre", {periodAnchor:"Date opératoire"}));

assert.match(entryPassage("population", {populationLayout:"2", selectionChoice:"consecutive",
  selection:"Depuis l’ouverture du registre"}, "selection"), /Inclusions consécutives.*Depuis l’ouverture du registre/s);

for (const [chapter, key, choice, label, detail] of [
  ["mesures", "dataSource", "care", "Dossier de soins", "Entrepôt fictif des séjours"],
  ["tailleEtude", "sizeRationale", "precision", "Calcul de précision", "Demi-largeur cible de cinq points"],
  ["variables", "diagnosticCriteria", "code", "Code diagnostique", "Code défini dans l’annexe"],
]) {
  const preset = {[key + "Choice"]:choice};
  assert.equal(templateEntries(chapter, preset).length, 0, `Le choix seul ne produit pas de passage pour ${chapter}`);
  assert.match(entryPassage(chapter, {...preset, [key]:detail}, key), new RegExp(`${label}.*${detail}`, "s"));
}

for (const [key, other] of [["plannedMissing", "appliedMissing"], ["appliedMissing", "plannedMissing"]]) {
  const values = {[key + "Choice"]:"complete", [key]:"Variables du modèle", [other]:"Texte de l’autre volet"};
  assert.match(entryPassage("methodes", values, key), /Analyse en cas complets.*Variables du modèle/s);
  assert.doesNotMatch(entryPassage("methodes", values, other), /Analyse en cas complets|Variables du modèle/);
}

assert.match(entryPassage("biais", {biasLink1:JSON.stringify({kind:"selection", subject:"Séjours non appariés",
  method:"Relecture des exclusions"})}, "biasLink1"), /Type de biais\s*:\s*Sélection.*Relecture des exclusions/s);
assert.equal(templateEntries("biais", {biasLink1:JSON.stringify({kind:"selection"})}).length, 0);

const rationale = {contextLayout:"2", rationaleChoice:"frequency"};
assert.equal(templateText("contexte", rationale), "");
assert.equal(templateEntries("contexte", rationale).length, 0);
console.log("method passages verified");

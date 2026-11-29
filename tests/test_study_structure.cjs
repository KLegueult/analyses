const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {resolve} = require("node:path");
const {runInNewContext} = require("node:vm");

const window = {};
for (const name of ["study-amont.js", "study-aval.js", "study-editor.js"]) {
  runInNewContext(readFileSync(resolve(__dirname, "../web", name), "utf8"), {window});
}
const {context, choices, entries, issues} = window.studyEditor;
const cards = Object.values(window.studyCards).flat();
assert.equal(cards.length, new Set(cards.map(card => card.id)).size);
for (const card of cards) {
  assert.equal(card.fields.length, new Set(card.fields.map(field => field.key)).size, card.id);
  for (const field of card.fields) if (field.target) assert(cards.some(other => other.id === field.target), field.target);
}
for (const page of ["contexte", "objectif", "design", "cadre", "population", "variables", "mesures", "biais", "tailleEtude",
  "variablesQuantitatives", "methodes", "resultats", "resume", "conclusion", "discussion", "annexeResultats", "annexes"]) {
  assert(window.studyEditor.hasPage(page), page);
  assert.equal(entries({}, page).length, 0, page);
}

const study = {studyStructure:{
  profile:[{_id:"profile", family:"cohort", timing:"retrospective"}],
  cohortDesign:[{_id:"cohortDesign", capture:"Suivi dans les mouvements de séjour"}],
  questions:[{_id:"q1", name:"Estimer la fréquence à J30", intent:"describe"}],
  criteria:[{_id:"c1", name:"Réadmission", scale:"binary"}],
  analyses:[{_id:"a1", name:"Fréquence sur les séjours", question:"q1", criterion:"c1", quantity:"proportion", method:"summary", remaining:"Note interne"}],
  outputs:[{_id:"o1", name:"Résultat", status:"missing", estimate:"37", reason:"Information absente de la source"}]
}};
const codes = (card, field, row) => Array.from(choices(cards.find(item => item.id === card).fields.find(item => item.key === field),
  row, context(study)), choice => choice[0]);
const analysis = study.studyStructure.analyses[0];
assert(codes("analyses", "quantity", analysis).includes("proportion"));
assert(!codes("analyses", "quantity", analysis).includes("hazardRatio"));
assert(entries(study,"design").some(entry => entry.text.includes("mouvements de séjour")));
study.studyStructure.profile[0].family = "crossSectional";
assert(!entries(study,"design").some(entry => entry.text.includes("mouvements de séjour")));
study.studyStructure.profile[0].family = "cohort";
assert(entries(study,"design").some(entry => entry.text.includes("mouvements de séjour")));
assert(!entries(study,"methodes").some(entry => entry.text.includes("Note interne")));
assert(!entries(study,"resultats").some(entry => entry.text.includes("37")));
assert(entries(study,"resultats").some(entry => entry.text.includes("Information absente")));

study.studyStructure.profile[0].family = "caseControl";
study.studyStructure.profile[0].dependency = ["individualMatching", "cluster"];
study.studyStructure.questions[0].intent = "association";
analysis.quantity = "oddsRatio";
assert(codes("analyses", "method", analysis).includes("conditionalLogistic"));
assert(!codes("analyses", "quantity", analysis).includes("riskRatio"));
analysis.method = "outdated";
assert(issues(study).some(issue => issue.card === "analyses" && issue.field === "method"));
assert(!entries(study,"methodes").some(entry => entry.text.includes("outdated")));
study.studyStructure.profile[0].dependency = ["cluster", "outdated"];
assert(issues(study).some(issue => issue.card === "profile" && issue.field === "dependency"));
study.studyStructure.questions[0].intent = "diagnostic";
assert(!codes("analyses", "quantity", analysis).includes("agreement"));
study.studyStructure.questions[0].intent = "agreement";
analysis.quantity = "agreement";
assert(codes("analyses", "quantity", analysis).includes("agreement"));
assert(!codes("analyses", "quantity", analysis).includes("accuracy"));
assert(codes("analyses", "method", analysis).includes("kappa"));
study.studyStructure.criteria[0].scale = "continuous";
assert(codes("analyses", "method", analysis).includes("icc"));

const condition = (id, key, row, report) => cards.find(card => card.id === id).fields.find(field => field.key === key).when(row, context(report));
const definition = {construction:"source", definition:"Même définition", variable:"v1"};
study.studyStructure.variables = [{_id:"v1", definition:"Même définition", sources:["s1"]}];
assert(!condition("criteria", "definition", definition, study));
assert(condition("criteria", "definition", {...definition, definition:"Précision propre"}, study));
study.studyStructure.variableSources = [{_id:"vs1", variable:"v1", sources:["s1"]}];
assert(!condition("variables", "sources", study.studyStructure.variables[0], study));
assert(condition("variables", "sources", {...study.studyStructure.variables[0], sources:["s2"]}, study));
study.studyStructure.applied = [{_id:"ap1", analysis:"a1"}];
study.studyStructure.expectedOutputs = [{_id:"exp1", analysis:"a1"}];
for (const link of [{applied:"ap1"}, {expected:"exp1"}]) {
  assert.equal(window.studyOutputAnalysis(link, context(study)), "a1");
  assert(!condition("outputs", "analysis", {...link, analysis:"a1"}, study));
  assert(condition("outputs", "analysis", {...link, analysis:"previous"}, study));
}

const documentFile = process.argv[2];
if (documentFile) {
  const reports = JSON.parse(readFileSync(documentFile, "utf8"));
  assert.equal(reports.length, 10);
  for (const report of reports) {
    const ctx = context(report);
    const outputs = ctx.rows("outputs");
    assert(ctx.one("questions").name);
    assert(outputs.length && outputs.every(row => row.sourceUrl || row.execution || row.reason), report.title);
    for (const key of ["objectif","design","population","methodes","resultats"]) assert(entries(report,key).length, `${report.title} : ${key}`);
    const excluded = issues(report).filter(issue => issue.message.startsWith("Choix antérieur"));
    assert.equal(excluded.length, 0, `${report.title} : ${excluded.map(item => item.message).join(" · ")}`);
  }
}
console.log(`Arborescence vérifiée · ${cards.length} fenêtres`);

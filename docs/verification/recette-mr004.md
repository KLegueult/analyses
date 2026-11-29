# Recette de l’éditeur sur dix études MR-004

Vérification du 27 novembre 2026. Les dix publications originales déclarent le recours à la MR-004. Les dossiers reprennent des éléments de méthode et des résultats agrégés publiés. Les passages qui étayent cette déclaration, les effectifs, les repères des résultats et les caractéristiques de chaque étude figurent dans le [corpus de recette](../../tests/fixtures/mr004-corpus.json).

## Corpus et points vérifiés

| Analyse | Étude et schéma | Point de contrôle | Publication |
|---|---|---|---|
| A001 | RENHO, transversale rétrospective | Deux fréquences sur le même cadre, 470/2 024 passages et 409/1 514 résidents. Les deux unités et dénominateurs restent distincts. | [Drug Safety](https://link.springer.com/article/10.1007/s40264-025-01556-3) |
| A002 | IRU, cohorte prospective en soins courants | Critère composite à une heure, origine du suivi et fenêtre secondaire à J7. | [Critical Care](https://link.springer.com/article/10.1186/s13054-025-05430-7) |
| A003 | EPOCA, avant-après chez les mêmes personnes | Nombre d’hospitalisations sur deux périodes de durée égale, comparaison appariée par Wilcoxon. | [JMIR](https://www.jmir.org/2025/1/e64989/) |
| A004 | Aspergillose après greffe, cas-témoins appariés | Appariement individuel et centres simultanés, pseudo-date des témoins et rapport de cotes ajusté. | [The Lancet Microbe](https://doi.org/10.1016/j.lanmic.2025.101272) |
| A005 | Dengue à La Réunion, exactitude diagnostique | Test index, référence RT-PCR, stade de vérification et sorties distinctes de sensibilité et de spécificité. | [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0295260) |
| A006 | ODIASP, accord entre méthodes de mesure | Deux segmentations de la même image, coefficient de corrélation intraclasse avant et après correction et repère de Bland–Altman. | [JCSM](https://onlinelibrary.wiley.com/doi/full/10.1002/jcsm.70023) |
| A007 | Carcinome hépatocellulaire, prédiction pronostique | Critère composite de survie sans récidive, cohortes de développement et de validation externe distinctes. | [Liver Cancer](https://karger.com/lic/article/doi/10.1159/000550554/943892/Machine-Learning-Models-for-Disease-Free-Survival) |
| A008 | GLYCOGER, faisabilité d’une mesure répétée | Poursuite de la mesure et seuil d’activité du capteur comme critères distincts. | [BMC Geriatrics](https://link.springer.com/article/10.1186/s12877-026-07333-w) |
| A009 | OncOMOP, validation d’indicateurs automatisés | Règles multisources, population de référence et sous-échantillon de validation, résultats par règle. | [BMC Medical Informatics and Decision Making](https://link.springer.com/article/10.1186/s12911-025-03163-9) |
| A010 | Mucormycose, émulation d’essai cible sur cohorte | Stratégies observées, repère de départ, période de grâce, censure et pondération. | [Antimicrobial Agents and Chemotherapy](https://journals.asm.org/doi/10.1128/aac.01523-25) |

## Corrections issues de l’intégration

- L’objectif **Évaluer l’accord entre mesures** ouvre ses variables de mesure, les fiches d’accord, les méthodes ICC ou kappa et les sorties d’accord. L’exactitude diagnostique conserve ses champs de test index et de référence. La validation d’un algorithme de construction d’indicateurs dispose de sa propre famille de méthodes.
- Les dépendances peuvent se cumuler. Une régression logistique conditionnelle devient disponible pour l’appariement individuel, tandis que la structure par centre reste documentable. Le comptage avant-après ouvre le test de Wilcoxon apparié.
- Une émulation d’essai cible relève de la branche observationnelle. Les fenêtres d’éligibilité, de grâce et d’observation peuvent être distinctes, et la méthode de clonage, censure et pondération s’affiche pour l’analyse correspondante.
- Les critères restent accessibles pour les études de faisabilité et de préparation des données. Les étapes de sélection distinguent l’inclusion et, en diagnostic, la disponibilité du test index et de la référence.
- La méthode appliquée peut être reliée à une analyse dont le plan est indisponible. Le rapport rend cette information explicite et garde la provenance de la méthode appliquée.

## Contrôles et limites

La recette a rechargé dix rapports et quinze blocs de résultats associés, à travers trente révisions. Elle a vérifié une sauvegarde depuis un client historique et la relecture des instantanés. Les dix rapports ont été ouverts dans le navigateur interne. Leur branche de design, leur méthode appliquée, le statut du plan et les quinze associations entre résultats et analyses ont été vérifiés dans l’aperçu. L’export HTML et l’export Word d’A010 ont été produits depuis l’éditeur puis relus pour vérifier ces références.

Sur des données fictives, le navigateur a vérifié la conservation des choix lors d’un changement de branche, l’enregistrement et la restitution du motif d’une méthode modifiée, le détachement puis le rattachement d’un bloc et l’import d’un ZIP REDCap avec deux variables homonymes. La référence au formulaire choisi et à la version du dictionnaire a été relue après sauvegarde. La stabilité de cette référence lors du remplacement du dictionnaire est couverte par les tests du stockage. Le débordement causé par un libellé long dans **Méthodes statistiques** a été reproduit, corrigé puis vérifié à 390 px.

Les dossiers restent des transcriptions ciblées des publications. Les plans et amendements indisponibles restent signalés comme tels. La pagination de l’impression A5 reste à vérifier.

## Rejouer

Depuis le dossier Analyses, utiliser une nouvelle base SQLite et un dossier de protocoles vide. Le script refuse d’écrire dans une base existante.

```sh
essai="$(mktemp -d)"
mkdir "$essai/protocoles"
python3 -B tests/mr004_trial.py --database "$essai/analyses.sqlite3"
node tests/test_study_structure.cjs
python3 -B serve.py --port 4285 --database "$essai/analyses.sqlite3" --protocoles "$essai/protocoles"
```

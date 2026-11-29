# Atelier de rédaction des rapports d’analyse statistique

Ce dossier contient l’atelier **Analyses**. Il permet de rédiger et de relire une restitution autonome pour chaque analyse d’un projet. La [charte d’interface](DESIGN.md) consigne le rendu validé et sert de référence à Impeccable pour l’accueil et l’éditeur.

## Choisir le point de départ

| Besoin | Point d’entrée |
| --- | --- |
| Ouvrir l’atelier | Sur macOS, utiliser [Lancer-Analyses.command](Lancer-Analyses.command). Sous Windows, suivre les [instructions de démarrage](docs/regles/developpement.md#lancer-latelier-sous-windows). |
| Modifier la palette ou la typographie communes | Suivre la [charte d’interface](DESIGN.md#palette-et-hiérarchie) et utiliser les variables de [style.css](web/style.css). |
| Modifier l’accueil ou le rapport de projet | [app.js](web/app.js) et [style.css](web/style.css). |
| Modifier le brouillon ou son aperçu | [editor.js](web/editor.js) pour les champs et la composition du rapport, [editor.css](web/editor.css) pour la présentation. Les repères et rubriques du plan viennent aussi de [report_plan.py](serveur/report_plan.py). |
| Modifier l’éditeur d’un rapport publié | [published-editor.js](web/published-editor.js), [published-editor.css](web/published-editor.css) et [published_editing.py](serveur/published_editing.py). |
| Suivre un problème de sauvegarde ou de vérification | Partir de la requête de l’écran vers [serve.py](serveur/serve.py), puis [store.py](serveur/store.py) ou [report_verification.py](serveur/report_verification.py). Les rubriques de trame sont définies dans [report_template.py](serveur/report_template.py). |
| Rédiger, relire ou reprendre les références d’un rapport | [Règles de rédaction](docs/regles/redaction.md). |
| Développer, préserver la compatibilité ou tester | [Règles de développement](docs/regles/developpement.md). |
| Rejouer les dix cas méthodologiques | [Recette MR-004](docs/verification/recette-mr004.md). |

## Organisation et règles locales

- [serveur/](serveur/) contient le service Python et le stockage. [serve.py](serve.py) est le point d’entrée utilisé par le lanceur.
- [web/](web/) contient l’interface. Lire la [charte](DESIGN.md) et le [guide des composants](docs/design/composants.md) avant de modifier le rendu.
- [tests/](tests/) contient les tests et leurs jeux de données. Vérifier les changements sur une base d’essai séparée. Préserver les clés enregistrées et l’accès aux anciens brouillons.
- Le serveur lit le catalogue de `../Protocoles` et conserve les brouillons et leurs versions dans `donnees/analyses.sqlite3`.

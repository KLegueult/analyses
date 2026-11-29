# Développement et vérification de l’éditeur

## Lancer l’atelier sous Windows

1. Installer [Python 3.14](https://www.python.org/downloads/windows/). Le lanceur accepte Python à partir de la version 3.13.
2. Dans PowerShell, depuis le dossier `Analyses`, installer la base des fuseaux horaires utilisée pour dater les révisions de rapports publiés.

   ```powershell
   py -3 -m pip install -r requirements-windows.txt
   ```

   Si la commande `py` est absente, remplacer `py -3` par `python`.
3. Double-cliquer sur [Lancer-Analyses.cmd](../../Lancer-Analyses.cmd), puis ouvrir [Analyses](http://127.0.0.1:4183/) dans le navigateur. Garder la fenêtre du serveur ouverte pendant l’utilisation.

Pour les analyses rattachées, placer les dossiers `Analyses` et `Protocoles` côte à côte. Analyses charge le moteur depuis `../Protocoles/scripts/`. Au besoin, l’option `--protocoles` du lanceur permet de désigner un autre dossier de données contenant le sous-dossier `protocoles`. Utiliser des fichiers et dossiers ordinaires pour les publications et les figures. Le lecteur rejette les liens symboliques et les jonctions dans leurs chemins.

## Modifier une rubrique de l’éditeur

- Les dispositions des rubriques de méthode, la carte **Contexte et justification** et celle de l’**Objectif** sont définies dans `analysisMethodDesign` dans [editor.js](../../web/editor.js). Réutiliser les champs de la trame et les commandes communes des cartes repliables. Pour la présentation, suivre la [charte d’interface](../../DESIGN.md).
- Lorsqu’un champ alimente le rapport, vérifier la composition de la rubrique dans `writingGuide`. Pour **Design**, les choix du schéma et les précisions forment un même passage. L’aperçu de la rubrique et le rapport reprennent les mêmes entrées structurées.

## Sauvegarde et compatibilité

- Un enregistrement crée une révision en cas de modification. Les versions antérieures se consultent en lecture seule. Les contrôles de révision, de trame et de plan signalent les conflits avant l’enregistrement. Recharger, vérifier les changements et reprendre le brouillon en cas de conflit.
- Conserver les clés enregistrées et l’accès aux écrits historiques quand une rubrique est déplacée ou renommée. Les champs structurés sont dans `writingFields`. La migration existante couvre notamment les anciens champs d’objectif ou de population repris dans **Design**, **Cadre et calendrier** et **Sources et mesures**. Les périodes et l’extraction restent des chaînes de texte. Les commentaires par chapitre sont conservés dans `chapterComments`, avec reprise des anciens commentaires du rationnel. Ils servent à la relecture dans l’éditeur.
- Le repli des cartes de **Rationnel scientifique**, **Objectif** et **Design** est un état de session recalculé à chaque changement de rubrique. Le retrait de la fenêtre de mesure écarte l’échéance du rapport. À l’enregistrement du brouillon, il est conservé dans `writingFields.design.designHiddenTiming`. **Rétablir** rouvre la fenêtre avec la valeur saisie. Dans **Design**, le texte libre d’un rapport déjà structuré reste consultable sous **Texte historique**.
- Un rapport publié peut être révisé dans son éditeur textuel. La première modification enregistre une copie locale de la source et les révisions sont enregistrées séparément. Les tableaux et figures de la publication d’origine se consultent en lecture seule. La relecture porte sur une révision identifiée. Cet éditeur utilise le moteur installé dans `../Protocoles/scripts/`. Le paramètre `--protocoles` indique où lire les données.

## Vérifier une modification de l’éditeur

Depuis la racine d’Analyses, lancer les tests sur données fictives.

```sh
python3 -B -m unittest discover -s tests -p 'test_*.py'
node --test tests/*.cjs
```

Sous Windows, utiliser `py -3` à la place de `python3` et passer le motif Node entre guillemets avec `node --test "tests/*.cjs"`.

Pour vérifier un écran, démarrer une instance d’essai avec son propre dossier de protocoles et sa propre base SQLite. Choisir un port libre distinct du port habituel `4183`. L’exemple utilise `4283`.

```sh
essai="$(mktemp -d)" &&
mkdir "$essai/protocoles" &&
python3 -B serve.py --port 4283 --protocoles "$essai/protocoles" --database "$essai/analyses.sqlite3"
```

Ouvrir l’adresse annoncée dans le navigateur interne. Si le port est déjà utilisé, en choisir un autre. Créer un projet et une analyse fictifs pour reproduire le geste concerné. Pour une modification de saisie, enregistrer, recharger et vérifier la valeur. Pour une modification de présentation, vérifier les vues concernées dans l’éditeur et, selon le changement, dans l’aperçu, le HTML autonome et l’impression A5. Pour les rapports publiés, utiliser les entrées fictives de [test_published_editing.py](../../tests/test_published_editing.py).

Pour vérifier le repli, ouvrir une rubrique avec des fenêtres vides, partiellement renseignées et complètes. Développer une fenêtre, enregistrer dans la rubrique, puis revenir après avoir ouvert un autre chapitre. Vérifier le retrait et le rétablissement de la fenêtre de mesure dans l’aperçu. Arrêter l’instance d’essai avec `Ctrl+C`.

# Design de l’atelier Analyses

La version validée le 27 novembre 2026 sert de référence aux prochaines retouches de l’accueil et de l’éditeur de brouillon.

## Palette et hiérarchie

- Utiliser un fond métal brossé en argent clair ou en graphite selon le réglage système. Le grain horizontal discret et les reflets obliques couvrent le fond de l’accueil et l’espace de rédaction, y compris sur écran étroit. Les cartes, le plan et l’aperçu reposent sur des surfaces unies.
- Utiliser le rouge pour la marque, les titres de projet, d’analyse et de rubrique, ainsi que les liens d’action. Les boutons principaux associent un fond rouge et un libellé clair. Les onglets et pastilles sélectionnés combinent un libellé rouge et un fond teinté. Les pastilles sélectionnées ont aussi une bordure d’accent. Le texte saisi et les passages du rapport restent de couleur neutre. Les couleurs de statut s’accompagnent d’un symbole ou d’un libellé.
- Utiliser Inter pour l’interface et les champs, et Charter ou sa police de remplacement à empattements pour les titres de rubrique et les passages de l’aperçu. Afficher en tête de rubrique le groupe du plan et un seul titre. Le titre du rapport apparaît sur la couverture et se modifie sur la **Page de garde**.
- Reprendre les variables communes de [style.css](web/style.css). `--canvas` et `--canvas-texture` définissent le fond, `--surface` les cartes, `--nav` le plan et `--accent`, `--accent-fill` et `--accent-ring` le rouge du texte, des boutons et du focus. Les feuilles de l’éditeur reprennent ces variables pour garder la même palette dans les rubriques.

## Navigation et chapitres

- À l’accueil, afficher la bibliothèque de projets à côté de la fiche du projet sélectionné et de ses analyses. Les identifiants courts facilitent le repérage. Ouvrir chaque analyse dans son propre éditeur.
- Dans le brouillon, garder la barre supérieure et le plan latéral visibles au défilement. Le plan regroupe **Introduction**, **Méthode**, **Restitution** et **Annexes** et distingue la rubrique active. Sur écran étroit, le bouton **Plan** ouvre le même plan en dialogue.
- Placer les onglets près du titre, les onglets de contenu en premier et **Commentaires** en dernier sur chaque page. Marquer l’onglet actif par une surface et un libellé accentué. Les chapitres peuvent avoir des onglets propres à leur contenu, comme **Population et critères** et **Sélection réalisée** pour **Participants**.
- Afficher **Dans le rapport** à droite sur écran large, sur une surface unie. Aligner le texte à gauche. **Lire le passage** ouvre l’aperçu de la rubrique en détail. Sur écran étroit, **Aperçu de la rubrique** donne accès au même passage depuis l’en-tête. La barre supérieure donne accès au rapport complet.

Les règles de chaque rubrique et les conventions des fiches, des commentaires et des résultats sont dans le [guide des composants](docs/design/composants.md).

## Accessibilité et vérification du rendu

- Garder des libellés accessibles pour les commandes à symbole et les champs. Rendre le focus visible. Les onglets répondent aux flèches gauche et droite ainsi qu’à Début et Fin. Le calendrier accepte les flèches pour les jours et Page précédente ou suivante pour les mois.
- Utiliser des dialogues nommés, fermables au clavier. Au retour d’un dialogue, rendre la commande d’origine accessible au focus. Préserver les zones tactiles des onglets et des commandes compactes.
- Après une retouche, vérifier le chapitre à largeur normale et étroite, en thème clair et sombre. Pour une modification d’un bloc de résultats, vérifier l’aperçu et l’impression. L’impression reprend tous les résultats et leurs pièces, quel que soit le filtre actif.

Le 27 novembre 2026, le rendu a été vérifié dans le navigateur interne sur un projet fictif. Le contrôle a couvert l’accueil, la rubrique **Design**, une pastille sélectionnée et l’aperçu de la rubrique. L’éditeur a été vérifié à 1 280 et 390 pixels, avec la palette claire et la palette sombre forcée dans la copie d’essai. Les contrastes contrôlés atteignent au moins 4,5:1 pour le texte et 3:1 pour les bordures de champ. L’impression reste à vérifier pour cette version.

Les styles du brouillon et des composants partagés se trouvent dans [editor.css](web/editor.css). Ceux de l’éditeur de rapport publié se trouvent dans [published-editor.css](web/published-editor.css). Le comportement des chapitres est dans [editor.js](web/editor.js).

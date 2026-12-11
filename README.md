# Authorization Design Studio – POC

Squelette SAP CAP (Node.js) du POC. Le cadrage est dans le projet « Authorization Design Studio » (`cadrage-architecture.md`, décisions D1 à D17).

## Démarrage

```bash
npm install
# 1. Référentiel SAP (exports IAM Information System, en anglais) + scoping d'un environnement
node scripts/import.js --reset --dir <dossier des exports> --release <release SAP> \
     --scope "<My Selected Scope>.pdf" --env DEV --dossier WAGA
# 2. (optionnel) données de démonstration : usage, profils, maître/dérivés, utilisateurs fictifs, SoD d'exemple
node scripts/seed-demo.js
# 3. Serveur + interface
npm start            # http://localhost:4004  (interfaces : /personas.html, /index.html)
npm test
# 4. (optionnel) version statique consultable sans serveur, dans dist/
node scripts/export-static.js
```

## Contenu

| Dossier | Rôle |
|---------|------|
| `db/library.cds` | Bibliothèque partagée : référentiel SAP par release (templates, catalogues, apps / variantes IAM, restrictions, scope items, catégories de prix, règles SoD) |
| `db/dossier.cds` | Données d'un dossier client : environnements, scoping qualifié, profils, rôles (maître / dérivés), restrictions, utilisateurs, état par système |
| `srv/services.cds` | `LibraryService` (lecture seule), `DesignService` (dossier), `AnalysisService` (fonctions) |
| `srv/analysis-service.js` | Recherche multi-objets, graphe en colonnes par système, licences FUE et SoD, conception par les apps, proposition de profils depuis le scoping et les templates |
| `scripts/import.js` | Import des 5 exports IAM (reconnus par leurs en-têtes) et du PDF de scoping |
| `scripts/seed-demo.js` | Jeu de démonstration (fictif) |
| `app/index.html` | Interface de démonstration : schéma par système, recherche, détail utilisateur / app |
| `app/personas.html` | **Priorité** : import des personas et des règles SoD, validation des templates, rôles proposés par persona |
| `srv/persona-service.js` | `PersonaService` (`/personas`) : imports, rapprochement persona → template, proposition, rapport |
| `srv/lib/persona-engine.js` | Fonctions pures du moteur personas (lecture des fichiers, rapprochement, découpage, nommage, licence, déclencheurs, SoD) |
| `exemples/` | Fichiers d'exemple fictifs : personas (.xlsx, .txt), règles SoD (.xlsx) |

## Fonctions d'analyse (`/analysis`)

- `search(q, types, top)` : recherche sur code et libellé (profils, rôles, catalogues, apps, templates, scope items, utilisateurs).
- `graph(roots, environment)` : graphe Profils → Rôles → Catalogues → Apps, limité aux chemins des racines (`TYPE:ID`, séparées par des virgules) ; éléments non déployés marqués pour DEV / TEST / PROD.
- `userAnalysis(user)` / `licenseSummary()` : catégorie FUE, catalogues déclencheurs, conflits SoD.
- `catalogOptionsForApp(app)` : catalogues possibles pour une app, une recommandation par variante d'autorisation (du moins cher au plus cher, avec effets de bord).
- `proposeProfiles(environment, minCoverage)` / `applyProposal(template, environment, profileName)` : templates candidats à partir des scope items `USED`, épuration et découpage en rôles granulaires (jamais de fusion ; un rôle au contenu identique est partagé).

## Proposition de rôles par persona (`/personas.html`)

Un persona est un regroupement **hors SAP** : il relie les utilisateurs (matrice utilisateurs) aux rôles proposés. Il n'est jamais exporté ; seuls les rôles Z* sont créés dans SAP.

1. **Personas** : Excel (`Persona`, `Description`, `Template`, `Country`) ou texte (`Persona` ou `Persona;SAP_BR_…`), aperçu puis import. Exemples : `exemples/personas-exemple.xlsx` / `.txt`.
2. **Règles SoD** : Excel (`Rule ID`, `Description`, `Risk Level`, `Business Catalog A/B` ou `IAM App A/B`). Exemple : `exemples/regles-sod-exemple.xlsx`.
3. **Templates** : sans template fourni, l'outil propose les 3 plus proches (lexique français → anglais, score et mots rapprochés affichés) ; le consultant valide, choisit un autre template ou rejette.
4. **Proposition** : catalogues des templates validés, épurés, découpés en rôles zone × palier de prix, nommés `ZU_BR_…` / `ZR_BR_…` / `ZS_BR_…`. Un rôle au contenu identique est partagé entre personas, jamais fusionné. Rapport par persona : rôles et catalogues, licence FUE, catalogues déclencheurs avec alternative moins chère, analyse SoD (uniquement si des règles sont importées).

## Limites connues du POC

- Mono-tenant (cible : 1 dossier client = 1 tenant). Un second dossier = une seconde base (`db/ads.sqlite`).
- PUPM : prévu dans le modèle (`pupmUserType`), calcul non implémenté.
- Exports « Business Role Templates » reçus en français : tolérés provisoirement par l'import, à refaire en anglais.
- Règles de découpage des rôles (zone fonctionnelle × palier de prix) et partie de l'ID après le préfixe ZU_ / ZR_ / ZS_ : propositions à valider.
- Pas d'authentification (à ajouter : XSUAA / IAS et rôles applicatifs).

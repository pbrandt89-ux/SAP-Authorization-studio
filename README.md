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
npm start            # http://localhost:4004  (interface : /index.html)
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

## Fonctions d'analyse (`/analysis`)

- `search(q, types, top)` : recherche sur code et libellé (profils, rôles, catalogues, apps, templates, scope items, utilisateurs).
- `graph(roots, environment)` : graphe Profils → Rôles → Catalogues → Apps, limité aux chemins des racines (`TYPE:ID`, séparées par des virgules) ; éléments non déployés marqués pour DEV / TEST / PROD.
- `userAnalysis(user)` / `licenseSummary()` : catégorie FUE, catalogues déclencheurs, conflits SoD.
- `catalogOptionsForApp(app)` : catalogues possibles pour une app, une recommandation par variante d'autorisation (du moins cher au plus cher, avec effets de bord).
- `proposeProfiles(environment, minCoverage)` / `applyProposal(template, environment, profileName)` : templates candidats à partir des scope items `USED`, épuration et découpage en rôles granulaires (jamais de fusion ; un rôle au contenu identique est partagé).

## Limites connues du POC

- Mono-tenant (cible : 1 dossier client = 1 tenant). Un second dossier = une seconde base (`db/ads.sqlite`).
- PUPM : prévu dans le modèle (`pupmUserType`), calcul non implémenté.
- Exports « Business Role Templates » reçus en français : tolérés provisoirement par l'import, à refaire en anglais.
- Règles de découpage des rôles (zone fonctionnelle × palier de prix) et convention de nommage `Z_*` : propositions à valider.
- Pas d'authentification (à ajouter : XSUAA / IAS et rôles applicatifs).

# Modèle de licences (FUE et PUPM)

_Copie du document du projet claude.ai (v0.3 du 07/12/2026), complétée par la présentation de gouvernance du 11/12/2026._

## Constat
- **FUE** (Full Use Equivalent), contrats existants : catégorie de prix par catalogue, pondération en FUE. Ratios : Étendue / Advanced **1:1**, Central / Core **1:5**, Self-Service **1:30**, Développeur **2:1**. Digital Access (accès indirects) hors FUE. C'est la colonne « Price Category » des exports IAM.
- **PUPM** (Per User Per Month), nouveaux contrats : licence nommée par type d'utilisateur, prix par utilisateur et par mois, par paliers. Modèle imbriqué : Self-Service ⊂ Opérationnel ⊂ FIN Base / SCM Base ⊂ FIN Premium / SCM Premium ; Combo Base = FIN Base + SCM Base ; Développeur à part.
- Dans les deux modèles, **le type d'un utilisateur dépend des catalogues reçus via ses rôles** : un seul catalogue cher suffit à faire monter le niveau.

## Décisions
- Le modèle de licence est un **paramètre du dossier client** (FUE ou PUPM).
- Dossier pilote WAGA : **FUE**. Un second client sous **PUPM** servira à tester ce modèle (exports à recevoir).
- FUE d'abord, PUPM ensuite, sur le même moteur.

## Calcul
### FUE
- Catégorie d'un rôle ou d'un utilisateur = la plus haute de ses catalogues (Advanced > Core > Self Service).
- Pondérations paramétrables par dossier (défaut 1 / 0,2 / 1/30 ; Développeur 2 à rattacher à la bonne catégorie de catalogue).
- Individual Pricing (Add on), Development Support, Test : hors total FUE, affichés à part ; l'Add-on peut faire l'objet d'un rôle dédié (acquis Copilot).

### PUPM
- Correspondance catalogue → type d'utilisateur (bibliothèque par release), source à identifier (export IAM du client PUPM, Service Use Description SAP, ou saisie).
- Type d'utilisateur = **combinaison** et non simple maximum → moteur de règles paramétrable (types, niveaux, domaines, combinaisons).
- Grille tarifaire par dossier (prix par type, paliers, minimums).

## Fonctions attendues
- Niveau de licence par rôle et par persona ; **catalogues déclencheurs** (License Drivers) avec le rôle qui les porte et l'alternative moins chère (variante d'app ou catalogue en lecture seule).
- Simulation avant / après une modification de rôle.
- Option : chiffrage FUE ↔ PUPM d'un même dossier.

## Questions ouvertes
1. Pondération FUE du contrat WAGA.
2. Catégorie de catalogue correspondant au ratio Développeur 2:1.
3. L'export IAM d'un tenant PUPM contient-il le type d'utilisateur par catalogue ?
4. Types PUPM souscrits par le second client.

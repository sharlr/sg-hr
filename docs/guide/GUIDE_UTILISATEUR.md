# Super Gestion - HR — Guide de l'utilisateur

> **Version du guide :** décembre 2026 — application **Super Gestion - HR**
> **Public :** responsables RH, gestionnaires RH, planificateurs, contrôleurs terrain, responsables paie, recruteurs, managers, auditeurs et administrateurs.
> Les captures d'écran proviennent du **tenant DÉMO** : toutes les personnes, sociétés et montants sont **fictifs**.

---

## Sommaire

1. [Présentation](#1-présentation)
2. [Premiers pas : connexion et rôles](#2-premiers-pas--connexion-et-rôles)
3. [Prise en main de l'interface](#3-prise-en-main-de-linterface)
4. [Le cycle de vie complet en un coup d'œil](#4-le-cycle-de-vie-complet-en-un-coup-dœil)
5. [Tableau de bord direction](#5-tableau-de-bord-direction)
6. [Organisation, clients, sites et postes](#6-organisation-clients-sites-et-postes)
7. [Recrutement](#7-recrutement)
8. [Dossiers salariés](#8-dossiers-salariés)
9. [Contrats de travail](#9-contrats-de-travail)
10. [Administration RH](#10-administration-rh)
11. [Congés et autorisations](#11-congés-et-autorisations)
12. [Formation, compétences et carrières](#12-formation-compétences-et-carrières)
13. [Départs et solde de tout compte](#13-départs-et-solde-de-tout-compte)
14. [Planification : besoins et planning des équipes](#14-planification--besoins-et-planning-des-équipes)
15. [Contrôle de présence (contrôleurs terrain)](#15-contrôle-de-présence-contrôleurs-terrain)
16. [Absences, qualification RH et heures supplémentaires](#16-absences-qualification-rh-et-heures-supplémentaires)
17. [Paie](#17-paie)
18. [Rapports et analyses](#18-rapports-et-analyses)
19. [Documents et notifications](#19-documents-et-notifications)
20. [Administration de la plateforme](#20-administration-de-la-plateforme)
21. [Extensions terrain : GPS, rondes, incidents](#21-extensions-terrain--gps-rondes-incidents)
22. [Procédure mensuelle type (check-list)](#22-procédure-mensuelle-type-check-list)
23. [Règles métier à connaître](#23-règles-métier-à-connaître)
24. [Questions fréquentes et dépannage](#24-questions-fréquentes-et-dépannage)
25. [Glossaire](#25-glossaire)

---

## 1. Présentation

**Super Gestion - HR** est un ERP de gestion des ressources humaines conçu pour les sociétés de sécurité et de services multi-sites à Djibouti. Il couvre l'ensemble du cycle de vie du salarié :

| Module | Ce qu'il permet |
|---|---|
| **Recrutement** | Candidats, candidatures, entretiens, approbation, conversion en salarié sans ressaisie |
| **RH** | Dossier salarié unique (matricule à vie), contrats, avenants, mutations, attestations, congés, formation, carrières, départs |
| **Planification** | Besoins en effectifs par client / site / poste / créneau, planning des équipes, cycles de rotation, publication |
| **Contrôle de présence** | Constat terrain des arrivées, départs, retards, absences, évacuations et remplacements |
| **Qualification RH** | Validation administrative des faits constatés avant toute transmission à la paie |
| **Paie** | Paramétrage daté, variables, imports Excel, calcul, contrôles, validation, clôture, bulletins, virements, déclarations |
| **Reporting** | Tableaux de bord, extractions multicritères Excel/PDF, modèles enregistrés |

Chaque organisation cliente (« tenant ») dispose de **sa propre base de données**, isolée des autres.
L'application est disponible en **français** (par défaut), **anglais** et **arabe** (affichage de droite à gauche).
Toutes les heures sont affichées dans le fuseau **Africa/Djibouti**, les montants en **DJF**.

---

## 2. Premiers pas : connexion et rôles

### 2.1 Se connecter

1. Ouvrez votre navigateur à l'adresse communiquée par votre administrateur (en local : **http://127.0.0.1:19008**).
2. Saisissez :
   - **Code organisation (tenant)** : le code de votre société (ex. `DEMO`) ;
   - **Adresse e-mail** ;
   - **Mot de passe**.
3. Cliquez sur **Se connecter**.

![Écran de connexion](img/01-connexion.png)

> 🔒 **Sécurité :** après 8 tentatives échouées, la connexion est bloquée 15 minutes pour ce compte. Toutes les connexions (réussies ou non) sont enregistrées. La session expire après 8 heures.
> Pour changer votre mot de passe : cliquez sur votre avatar (en haut à droite) → **Changer le mot de passe** (10 caractères minimum, avec majuscule, minuscule et chiffre).

### 2.2 Comptes de démonstration (tenant `DEMO`)

Mot de passe commun : **`Demo@2026!`**

| E-mail | Rôle | Usage type |
|---|---|---|
| admin@demo.s3 | Super administrateur | Accès complet |
| rh@demo.s3 | Responsable RH | Dossiers, contrats, qualification, congés, départs |
| gestion.rh@demo.s3 | Gestionnaire RH | Opérations RH quotidiennes |
| planning@demo.s3 | Planificateur | Clients, sites, besoins, planning |
| controleur@demo.s3 | Contrôleur terrain | Constat des faits sur site uniquement |
| paie@demo.s3 | Responsable paie | Paramétrage, calcul, validation, clôture |
| recrutement@demo.s3 | Chargé de recrutement | Candidats et pipeline |
| manager@demo.s3 | Manager opérationnel | Consultation, validation des congés |
| audit@demo.s3 | Auditeur | Lecture seule + journal d'audit |

### 2.3 Ce que chaque rôle voit

Le menu s'adapte automatiquement aux droits de l'utilisateur. Les droits sont **contrôlés par le serveur**. Masquer un bouton ne suffit pas : une action interdite est refusée, et la tentative est enregistrée dans le journal d'audit.

Exemple : le **contrôleur terrain** ne voit ni les salaires ni la paie, et ne peut pas qualifier une absence. S'il tente d'ouvrir un écran de paie, il obtient :

![Accès refusé pour un contrôleur](img/58-controleur-acces-refuse.png)

---

## 3. Prise en main de l'interface

![Tableau de bord et structure de l'écran](img/02-tableau-de-bord.png)

### 3.1 La barre latérale (à gauche)

- **En-tête** : logo **HR**, nom du logiciel **Super Gestion - HR**, nom de la société éditrice du logiciel (**NEXUS RAJAN S.A.R.L**) et numéro de version (horodatage de la publication, ex. `v20261208…`).
- **Boutons ＋ / −** : déplient ou replient **tous** les groupes de menu d'un clic.
- **Groupes de menu** (Pilotage, Ressources humaines, Clients & planification, Contrôle de présence, Terrain, Paie, Plateforme) : cliquez sur un groupe pour l'ouvrir ou le fermer (flèche ⌄). L'état ouvert/fermé est mémorisé.
- La page active est surlignée.

### 3.2 La barre supérieure

De gauche à droite :

| Élément | Rôle |
|---|---|
| **Ligne de contexte** | `NOM DE VOTRE ORGANISATION / TOUTES LES SOCIÉTÉS` : nom de votre organisation (modifiable dans *Paramètres système*) et société employeuse affichée (« Toutes les sociétés » par défaut) |
| **Recherche globale** | Tapez un nom, un matricule, un client ou un site : les résultats s'affichent instantanément, cliquez pour ouvrir |
| **🔔 Notifications** | Le badge rouge indique les notifications non lues (congé à valider, paie clôturée, planning publié…) |
| **Changer de société** | Restreint les tableaux de bord à une société employeuse |
| **🎨 Thème** | Mode Clair / Sombre / Automatique et couleur de la barre latérale |
| **🌐 Langue** | FR Français / EN English / AR العربية |
| **Nom et rôle** | Utilisateur connecté et son rôle |
| **Avatar** | Menu personnel (e-mail, changement de mot de passe) |
| **⇥ Déconnexion** | Ferme la session |

**Changer de société :**

![Changer de société](img/05-changer-de-societe.png)

**Thème et couleurs :** choisissez *Clair*, *Sombre* ou *Automatique* (suit le réglage de Windows), puis l'une des 10 couleurs de barre latérale (Marine, Or, Dégradé, Bleu, Violet, Vert, Sarcelle, Bordeaux, Coucher de soleil, Océan). Le choix est mémorisé sur votre poste.

![Menu thème](img/04-menu-theme.png)

![Exemple : mode sombre et barre latérale « Or »](img/54-mode-sombre-or.png)

**Arabe :** l'interface bascule entièrement de droite à gauche (menus, tableaux, formulaires).

![Interface en arabe (RTL)](img/55-arabe-rtl.png)

### 3.3 Conventions communes à tous les écrans

- **Fil d'Ariane** (en haut) : Accueil › Groupe › Page. Cliquez pour remonter.
- **Listes** : zone **Rechercher**, **filtres** (listes déroulantes), tri en cliquant sur l'en-tête de colonne, **pagination** en bas (25 lignes par page).
- **Nouveau** : ouvre un panneau latéral de saisie. Les champs obligatoires sont marqués d'un astérisque rouge **\***. En cas d'erreur, le champ concerné est signalé en rouge.
- **✎ Modifier** / **🗑 Supprimer (désactiver)** : en fin de ligne. Les éléments qui ont un historique sont **désactivés** et non effacés.
- **Exporter** : télécharge la liste filtrée au format CSV (compatible Excel).
- **Messages** : un bandeau vert confirme une opération, un bandeau rouge explique une erreur en clair (ex. *[DUPLICATE_ABSENCE] Une absence existe déjà…*).
- **Sélecteur de référence** (ex. Société, Site, Salarié) : la petite case 🔍 à gauche filtre la liste déroulante à droite.

---

## 4. Le cycle de vie complet en un coup d'œil

```
 RECRUTEMENT ──► SALARIÉ (matricule unique) ──► CONTRAT ──► PLANNING (théorique)
                                                               │
                                                               ▼
 REPORTING ◄── PAIE (contrat valide + éléments fixes ◄── QUALIFICATION RH ◄── CONTRÔLE TERRAIN
                     + variables APPROUVÉES)                (valide / rejette)    (constate les faits)
```

Principes à retenir :

1. **Une information est saisie une seule fois** puis réutilisée (le candidat devient salarié sans ressaisie, le salarié est planifié, contrôlé, payé).
2. **Le planning est indépendant** : un salarié non planifié peut quand même avoir des absences saisies par les RH et être payé.
3. **Le contrôleur constate, les RH qualifient, la paie calcule** : aucune absence ou heure supplémentaire non approuvée n'a d'effet sur la paie.
4. **Pas de paie sans contrat valide** couvrant la période ; le planning et le contrôle restent possibles.
5. **Tout est tracé** dans le journal d'audit.

---

## 5. Tableau de bord direction

Menu : **Pilotage › Tableau de bord direction**

![Tableau de bord](img/02-tableau-de-bord.png)

**Utilisation :**

1. **Période** : boutons rapides **Ce mois**, **Mois dernier**, **Cette année**, ou dates *Du / Au* personnalisées. **À la date du** fixe la date de calcul de l'effectif.
2. **Filtres** : *Société* et *Établissement* (ou le bouton **Changer de société** de la barre supérieure).
3. Lisez les indicateurs :
   - **Indicateurs RH** : effectif total, entrées, sorties, taux de rotation, taux d'absentéisme, masse salariale brute (si vous avez le droit de voir les salaires) ;
   - **Indicateurs opérationnels** : salariés planifiés et contrôlés aujourd'hui, retards, absences, heures supplémentaires (calculées et validées), contrôles manquants, anomalies ouvertes ;
   - **Recrutement & formation** : candidatures, embauches, sessions, certifications et CDD arrivant à échéance.
4. **Cliquez sur une carte** pour ouvrir la liste détaillée correspondante. Cliquez sur une barre du graphique *Effectif par établissement* pour voir la liste des salariés concernés.

![Graphiques du tableau de bord](img/03-tableau-de-bord-graphiques.png)

> ℹ️ **Règle de population** (affichée en bas de page) : un salarié est compté « à la date D » s'il est embauché au plus tard à D, n'est pas sorti avant D et fait partie de votre périmètre. **La même règle est utilisée partout** (tableau de bord, rapports, extractions, contrôle de la paie) : à filtres identiques, résultats identiques.

**Vue d'ensemble RH** (menu *Ressources humaines › Vue d'ensemble RH*) : synthèse quotidienne des congés à valider, CDD à échéance, salariés sans contrat valide et certifications qui expirent.

![Vue d'ensemble RH](img/06-vue-ensemble-rh.png)

---

## 6. Organisation, clients, sites et postes

À paramétrer **avant** de planifier.

### 6.1 Structure interne

Menu : **Clients & planification › Établissements & sites**. Les onglets permettent de gérer :
**Société** (employeur légal) → **Établissement** → **Service** ; ainsi que les **Postes / fonctions** et **Catégories professionnelles**.

![Établissements et sites](img/22-sites.png)

### 6.2 Clients, sites et postes de sécurité

1. **Sociétés clientes** : créez le client (code, nom, contact, référence du contrat).

   ![Sociétés clientes](img/21-clients.png)

2. **Établissements & sites › onglet Site** : rattachez chaque site à son client (adresse, ville, coordonnées GPS, rayon de géorepérage).
3. **Postes de sécurité** : créez les postes d'un site (poste principal, accès véhicules…), leur type (fixe, ronde, accueil, vidéosurveillance) et s'ils sont **armés**.

   ![Postes de sécurité](img/23-postes.png)

---

## 7. Recrutement

Menu : **Ressources humaines › Recrutement**

### 7.1 Les étapes

```
Reçue → Présélectionnée → Entretien → Évaluée → Retenue → APPROUVÉE → Embauché
             (à tout moment : Rejetée ou En attente)
```

### 7.2 Procédure

1. **Demande de recrutement** (onglet) : créez le besoin (référence, intitulé, poste, effectif).
2. **Candidat** (onglet) : enregistrez le candidat (identité, métier, compétences, expérience). Les CV se joignent depuis *Documents*.
3. **Pipeline** : cliquez sur **Nouveau — Candidature** et associez le candidat à la demande.

   ![Pipeline de recrutement](img/19-recrutement-pipeline.png)

4. Cliquez sur une carte pour ouvrir la candidature. Ajoutez un **commentaire** puis cliquez sur l'étape suivante (→ Présélectionnée, → Entretien…). Chaque changement est historisé (date, auteur, commentaire).

   ![Détail d'une candidature](img/20-recrutement-candidature.png)

5. **Entretiens** (onglet *Date et heure*) : planifiez l'entretien, puis **envoyez l'invitation** depuis la candidature ; saisissez la note (/20) et la recommandation.
6. **Approbation** : seul un utilisateur ayant le droit de validation peut passer une candidature à **Approuvée**.
7. **Conversion en salarié** : sur une candidature approuvée, cliquez sur **Embauché → Salarié**. Choisissez société, établissement, service, poste, catégorie, type de contrat, dates et salaire, puis **Créer**.

   Le système crée **en une seule opération** :
   - le **dossier salarié** avec un **matricule unique**, à partir de l'identité du candidat (sans ressaisie) ;
   - le **contrat** (période d'essai calculée automatiquement) ;
   - les **tâches d'intégration** (badge, visite médicale, formation sécurité…) ;
   - les **notifications** aux équipes RH, planning et paie.

---

## 8. Dossiers salariés

Menu : **Ressources humaines › Dossiers salariés**

![Liste des salariés](img/07-dossiers-salaries.png)

### 8.1 Créer un salarié

1. Cliquez sur **Nouveau salarié**.
2. Remplissez **Identité**, **Coordonnées** et **Affectation** (société, établissement, service, poste, catégorie, responsable, date d'embauche, salaire de base, banque).
3. Cliquez sur **Créer** : le **matricule** est attribué automatiquement (ex. `S3000321`). Il ne change **jamais**, même en cas de mutation.

![Nouveau salarié](img/11-nouveau-salarie.png)

> ⚠️ **Doublon d'identité :** si une personne avec le même nom et la même date de naissance, ou le même numéro de pièce d'identité, existe déjà, l'application affiche les fiches concernées. Vérifiez-les, puis cliquez sur **Créer malgré tout** si nécessaire. Ce choix est tracé.

### 8.2 La fiche salarié

Cliquez sur un salarié pour ouvrir sa fiche. Les onglets regroupent toute l'information **sans aucune double saisie** :

| Onglet | Contenu |
|---|---|
| Identité | État civil, pièce d'identité, banque (champs sensibles réservés aux RH habilitées) |
| Emploi | Société, établissement, service, poste, catégorie, responsable, dates, salaire |
| Contrats | Contrats, avenants, impression PDF |
| Présence | Derniers événements de contrôle et vacations planifiées |
| Absences | Absences et leur qualification |
| Congés | Soldes et demandes |
| Formations & certifications | Sessions suivies, certifications et dates d'expiration |
| Compétences & évaluations | Compétences, évaluations annuelles, sanctions |
| Documents | Dossier électronique (pièces confidentielles 🔒) |
| Historique | Toutes les modifications datées : embauche, mutation, salaire, poste… |
| Intégration | Tâches d'accueil |
| Paie | Bulletins (réservé aux droits paie) |

![Fiche salarié — Identité](img/08-fiche-salarie-identite.png)

![Fiche salarié — Contrats](img/09-fiche-salarie-contrats.png)

### 8.3 Actions sur la fiche

- **Modifier** : mise à jour des informations. Chaque champ modifié est historisé (ancienne et nouvelle valeur, auteur, date).
- **Mutation / changement d'affectation** : indiquez la **date d'effet**, la nouvelle société / établissement / service / poste et le **motif**. Le matricule reste identique.
- **Attestation de travail** : génère un PDF prêt à signer (certificat de travail pour un salarié sorti).
- **Documents › Téléverser** : PDF, images, Word, Excel (10 Mo maximum). Cochez 🔒 *Confidentiel* pour les pièces sensibles.

![Historique d'un salarié](img/10-fiche-salarie-historique.png)

---

## 9. Contrats de travail

Menu : **Ressources humaines › Contrats de travail**

![Contrats](img/12-contrats.png)

### 9.1 Créer un contrat

1. Cliquez sur **Nouveau**.
2. Choisissez le **salarié**, le **type** (CDI, CDD, Stage, Journalier…), la **date de début**, la **date de fin** (obligatoire pour un CDD), le **salaire** et la durée hebdomadaire.
3. La fin de période d'essai est calculée automatiquement selon le type de contrat (modifiable).

> Deux contrats actifs ne peuvent pas se chevaucher pour un même salarié : le système refuse la saisie.

### 9.2 Actions disponibles sur chaque ligne

| Bouton | Action |
|---|---|
| **Imprimer** | Contrat au format PDF |
| **↻** | **Renouvellement** d'un CDD : l'ancien contrat passe à *Terminé*, un nouveau contrat est créé et lié |
| **±** | **Avenant** : date d'effet, description, nouveau salaire, nouvelle date de fin ou nouvel intitulé |
| **✕** | **Rupture** : date de fin et motif obligatoires |

### 9.3 Alertes

L'onglet **Alertes** liste les **CDD arrivant à échéance**, les **périodes d'essai qui se terminent**, et les **salariés sans contrat valide** (qui seront bloqués en paie).

![Alertes contrats](img/13-contrats-alertes.png)

---

## 10. Administration RH

Menu : **Ressources humaines › Administration RH**

![Administration RH](img/14-administration-rh.png)

| Onglet | Utilisation |
|---|---|
| **Attestation** | Enregistrez une demande (attestation de travail, de salaire, certificat). Le bouton **Délivré** génère le PDF et clôt la demande. |
| **Mise à pied** (sanctions) | Avertissement, blâme, mise à pied, licenciement : date, motif, sanction, statut |
| **Mutation / Historique** | Journal de tous les mouvements de tous les salariés |
| **Intégration** | Tâches d'accueil des nouveaux salariés (cochez *Fait*) |

---

## 11. Congés et autorisations

Menu : **Ressources humaines › Congés & autorisations**

![Congés](img/15-conges.png)

### 11.1 Demander un congé

1. Cliquez sur **Nouveau**, puis choisissez le **salarié**, le **type de congé**, les dates et le motif.
2. Le système compte les **jours ouvrés**, hors vendredis (paramétrable) et jours fériés. Il vérifie le **solde disponible** et l'absence de **chevauchement** avec une autre demande.

### 11.2 Valider

1. Filtrez sur **Demandé**.
2. Cliquez sur **Approuver** ou **Rejeter**. Vous ne pouvez pas valider votre propre congé.
3. À l'approbation :
   - le solde est débité ;
   - une **absence approuvée** est créée automatiquement : elle est payée ou non selon le type de congé, et seuls les congés **non payés** génèrent une retenue en paie ;
   - si le salarié était **planifié** sur ces dates, le planificateur est alerté pour organiser un remplacement ;
   - le salarié est notifié.

### 11.3 Soldes, acquisition et report

- **Onglet Droits** : soldes par salarié, type et année.
- **Onglet Acquisition** (validation RH) :
  - **Acquisition mensuelle** : ajoute les jours du mois (ex. 2,5 j de congé annuel). Chaque mois ne peut être traité qu'**une seule fois**.
  - **Report N → N+1** : reporte le reliquat dans la limite du maximum autorisé par type.

---

## 12. Formation, compétences et carrières

### 12.1 Formation

Menu : **Ressources humaines › Formation**

![Formation](img/16-formation.png)

1. **Besoins** (onglet *Thème*) : recueillez les besoins, puis **approuvez** (✓) ou **rejetez** (✗).
2. **Organisme** : enregistrez les organismes de formation.
3. **Sessions** : créez la session (dates, lieu, capacité, coût, **certification délivrée** et **validité en mois**). Cliquez sur la session pour :
   - **inscrire** les salariés (convocation automatique) ;
   - cocher la **présence** ;
   - cliquer sur **Terminée** : les **certifications** sont créées automatiquement pour les présents, avec leur date d'expiration.
4. **Certifications à échéance** : liste des habilitations expirées (en rouge) ou qui expirent bientôt.

### 12.2 Compétences et carrières

Menu : **Ressources humaines › Compétences & carrières**

![Compétences et carrières](img/17-competences-carrieres.png)

- **Rechercher** : trouvez les salariés qui ont une compétence (niveau minimum) ou une certification valide.
- **Compétence** : niveau 1 à 5 par salarié.
- **Évaluations** : note annuelle, objectifs et commentaires.
- **Historique** : postes occupés et évolution de salaire.
- **Catalogue** : référentiel des compétences.

---

## 13. Départs et solde de tout compte

Menu : **Ressources humaines › Départs & solde de tout compte**

![Départs](img/18-departs.png)

1. Cliquez sur **Nouveau**, puis choisissez le **salarié**, le **motif** (démission, licenciement, fin de CDD, retraite, rupture conventionnelle…), la date de notification et la **date de sortie**.
2. Cliquez sur **Calculer**. Le système calcule :
   - l'**ancienneté** ;
   - l'**indemnité de départ**, selon les paramètres validés et les motifs éligibles ;
   - l'**indemnité compensatrice de congés**, à partir du solde restant ;
   - le **solde de tout compte**.
3. Cliquez sur la ligne pour voir le **détail du calcul**.
4. Cliquez sur **Valider**. Le système, en une seule opération :
   - passe le salarié au statut **Sorti** ;
   - **termine** les contrats ;
   - **désactive** son accès à l'application ;
   - **annule** ses vacations futures ;
   - **archive** son dossier ;
   - prévient la **paie**.

> L'historique de paie et d'emploi est **conservé intégralement**.

---

## 14. Planification : besoins et planning des équipes

> Rappel : le planning est **facultatif** et **indépendant** de l'administration RH et de la paie.

### 14.1 Besoins en effectifs

Menu : **Clients & planification › Besoins en effectifs**

1. **Onglet Besoins en effectifs** : pour chaque **poste**, définissez les créneaux (ex. 06:00–18:00 et 18:00–06:00), les **jours** (1 = lundi … 7 = dimanche), l'**effectif requis** et, si besoin, une **période d'activité** (ex. haute saison).
2. **Onglet Couverture besoins / planifié** : choisissez la période, le client ou le site. Pour chaque poste, jour et créneau, le tableau affiche l'effectif **requis**, l'effectif **planifié**, l'**écart**, et le statut **Sous-effectif** (rouge), **Sur-effectif** ou **Conforme**.

![Besoins en effectifs et couverture](img/24-besoins-effectifs.png)

Autres onglets de paramétrage :
- **Vacations types** : J12, N12, M8, S8, ADM… avec leurs horaires et leur couleur.
- **Cycles de rotation** : ex. `2J2N2R` (2 jours, 2 nuits, 2 repos).
- **Équipes**.
- **Règles légales** : maximum d'heures par jour et par semaine, repos minimum, plage de nuit.
- **Jours fériés**.

### 14.2 Planning des équipes

Menu : **Clients & planification › Planning des équipes**

![Planning — vue semaine](img/25-planning-semaine.png)

**Navigation :**
- Vues **Jour**, **Semaine** et **Mois** ; flèches ‹ › ; bouton **Aujourd'hui** ; filtre par **site**.
- Chaque vacation affiche le salarié et ses horaires. La couleur correspond à la vacation type ; un point orange ● signale une vacation *planifiée* mais pas encore *publiée*.

![Planning — vue mois](img/26-planning-mois.png)

**Ajouter une vacation :**
1. Cliquez sur **+** dans la case du poste et du jour (ou sur **Ajouter une vacation**).
2. Choisissez le **salarié**, puis une **vacation type** ou des horaires libres. Une fin avant le début signifie que la vacation se termine le lendemain (nuit).
3. Cliquez sur **Enregistrer**. Le système vérifie :
   - le **chevauchement** avec une autre vacation (double affectation) : toujours bloquant ;
   - un **congé ou une absence approuvés** ce jour-là ;
   - les **limites légales** (heures par jour et par semaine, repos minimum).

   Si une règle n'est pas respectée, les alertes s'affichent. Vous pouvez **forcer**, sauf en cas de chevauchement, et ce choix est tracé.

**Modifier ou annuler :** cliquez sur une vacation, puis **Modifier**, **Annuler la vacation**, **Échanger** avec un autre salarié ou consulter l'**Historique** des versions.

> 🔒 Une vacation qui a déjà des **faits de contrôle** (arrivée, absence…) ne peut plus être re-minutée ni réattribuée : la base de données le refuse. Le planning théorique reste la référence.

**Outils :**

| Bouton | Effet |
|---|---|
| **Copier une période** | Duplique la période affichée vers une date cible. Les conflits sont ignorés et listés. |
| **Générer depuis un cycle** | Applique un cycle de rotation à une liste de salariés sur un poste et une période |
| **Publier** | Passe les vacations au statut *Publié* et notifie les salariés concernés. Toute modification ultérieure les notifie aussi. |

Les **demandes d'échange** apparaissent en bas de page ; le planificateur les approuve (✓) ou les refuse (✗). La vacation d'origine est conservée dans l'historique.

---

## 15. Contrôle de présence (contrôleurs terrain)

Menu : **Contrôle de présence › Contrôle de présence**

> **Le contrôleur constate des faits. La qualification administrative relève exclusivement des RH.**

![Tableau de contrôle (contrôleur)](img/56-controleur-tableau.png)

### 15.1 Le tableau du jour

1. Choisissez la **date** et le **site**. Les indicateurs affichent : planifiés, contrôlés, arrivés, retards, absences, évacuations, remplacements, non contrôlés.
2. Le filtre permet d'afficher par exemple uniquement les **non contrôlés** ou les **retards**.
3. Chaque ligne montre le **prévu** (vacation théorique), le **réel** constaté et les **écarts** (retard en minutes, départ anticipé, évacuation).

### 15.2 Enregistrer les faits

| Situation | Action |
|---|---|
| L'agent est présent à l'heure | Bouton **Arrivée** : l'heure actuelle est enregistrée |
| L'agent quitte son poste | Bouton **Départ** |
| Retard, absence, évacuation, ou heure à corriger | Bouton **…** : choisissez le type (Arrivée, Retard, Départ, Absence constatée, Évacuation), l'heure réelle, l'heure de fin pour une évacuation, et une note |
| L'agent absent est remplacé | Bouton **Remplacer** : remplaçant, heure de début et heure de fin réelles |

![Saisie d'un fait](img/57-controleur-saisie-fait.png)

**Points importants :**
- **Plusieurs événements** sont possibles pour un même agent dans la journée (par exemple arrivée, sortie, retour, départ).
- **Constater une absence ne modifie jamais la vacation théorique** et crée une absence au statut *Constatée*.
- **Un remplacement n'efface jamais l'absence d'origine** : ce sont deux faits distincts et liés (l'absence de l'agent prévu + la présence du remplaçant).
- Si les heures du remplaçant sont manquantes, complétez-les plus tard avec le bouton ⏱.

### 15.3 Anomalies de contrôle

Onglet **Anomalies ouvertes** : cliquez sur **Détecter les anomalies (14 j)**. Le système détecte :

| Anomalie | Signification |
|---|---|
| Aucun contrôle | Agent planifié sans aucun enregistrement |
| Pointage incomplet | Arrivée sans départ (ou l'inverse) |
| Évacuation sans heure de fin | À compléter |
| Remplacement incomplet | Heures du remplaçant manquantes |
| Double affectation | Le remplaçant est déjà en poste ailleurs au même moment |
| Incohérence horaire | Ex. absence et arrivée enregistrées sur la même vacation, départ avant l'arrivée |
| Absence non qualifiée | Absence constatée non traitée par les RH après N jours |

Corrigez la cause, puis cliquez sur ✓ pour **résoudre** (motif obligatoire). Les anomalies qui ne sont plus détectées se résolvent automatiquement.

![Anomalies de présence](img/31-anomalies-presence.png)

### 15.4 Pointeuse (simulateur)

L'onglet **Import pointeuse (simulateur)** illustre l'intégration future d'une pointeuse ou d'un lecteur biométrique (badge = matricule). Un matériel réel ne pourra être raccordé qu'après confirmation du fabricant, du modèle et du SDK.

---

## 16. Absences, qualification RH et heures supplémentaires

### 16.1 Absences et remplacements

Menu : **Contrôle de présence › Absences & remplacements**

![Absences et remplacements](img/27-absences-remplacements.png)

La liste affiche toutes les absences avec :
- leur **source** : Contrôleur, Saisie RH, Congé, Pointeuse ;
- la **vacation prévue**, qui reste « inchangée » ;
- le **remplaçant** éventuel ;
- le statut : *Constatée*, *Approuvé*, *Rejeté* ;
- la transmission à la paie (→ date).

**Saisie manuelle d'absence :** pour les salariés **non planifiés** ou **non contrôlés** (administratifs, chauffeurs…), aucun planning n'est nécessaire.
1. Cliquez sur **Saisie manuelle d'absence**.
2. Indiquez le salarié, le **type d'absence**, les dates, les heures, si l'absence est **justifiée** et si elle est **payée**.
3. Cliquez sur **Enregistrer** : l'absence est directement **approuvée**. Une deuxième absence sur les mêmes dates est **refusée** (pas de doublon).

### 16.2 Qualification RH

Menu : **Contrôle de présence › Qualification RH**

![Qualification RH](img/28-qualification-rh.png)

C'est ici que les RH **valident ou rejettent** les faits constatés **avant** toute transmission à la paie.

| Onglet | Décision |
|---|---|
| **Absences** | **Approuver** : choisissez le **type d'absence**, *justifiée* oui ou non, *payée* oui ou non, et les heures si besoin. **Rejeter** : l'absence est écartée. |
| **Évacuation** | Approuver ou rejeter. Si l'évacuation est **non payée**, les heures perdues deviennent une absence non payée. **Corriger (avec historique)** permet de rectifier l'heure ; l'événement d'origine est conservé. |
| **Remplacement** | Vérifier que le remplacement a eu lieu (heures complètes obligatoires) |
| **Heures supplémentaires** | **Valider** (minutes validées, *payables* ou *récupérables*) ou **Rejeter** |
| **Historique** | Toutes les décisions : qui, quand, quoi |

**Transmettre à la paie :**
1. Choisissez la **période** de paie ouverte.
2. Cliquez sur **Transmettre à la paie**.

Seuls les éléments **approuvés** sont transmis :
- les absences **non payées** deviennent une retenue en heures ;
- les heures supplémentaires **validées et payables** sont transmises en heures de jour, de nuit, de repos ou de jour férié.

Retransmettre **ne crée jamais de doublon** : le message indique le nombre de « doublons évités ».

### 16.3 Heures supplémentaires

Menu : **Contrôle de présence › Heures supplémentaires**

![Heures supplémentaires](img/29-heures-supplementaires.png)

1. Choisissez la période, puis cliquez sur **Calculer**. Pour chaque salarié et chaque jour, le système compare les heures **prévues** et les heures **réellement travaillées** (arrivées et départs constatés, y compris les remplacements).
2. Au-delà du seuil (15 min, paramétrable), l'excédent est réparti en **Jour / Nuit / Repos / Férié**. L'indicateur « Remplacement » montre les heures supplémentaires dues à un remplacement.
3. Cliquez sur **Soumettre**, puis la validation se fait dans **Qualification RH**.
4. Les majorations (125 %, 150 %, 200 %…) sont **paramétrables** dans le paramétrage de la paie.

Une heure supplémentaire **non validée** n'est **jamais** payée.

---

## 17. Paie

> ⚠️ **Paramètres légaux :** les taux CNSS, le barème ITS, les majorations et les règles d'indemnité livrés sont **indicatifs**. Ils doivent être **validés par un spécialiste de la paie à Djibouti** avant toute paie réelle. Tant qu'ils ne le sont pas, chaque calcul signale une anomalie *Paramètres non validés*.

Le sélecteur de **période** (en haut à droite des écrans de paie) est commun à tous les écrans. **Nouvelle période** crée un mois (`AAAA-MM`).

### 17.1 Paramétrage de la paie

Menu : **Paie › Paramétrage de la paie**

![Paramétrage de la paie](img/32-parametrage-paie.png)

| Onglet | Contenu |
|---|---|
| **Rubrique** | Éléments de paie : gains, avantages en nature, retenues, cotisations, impôt. Chaque rubrique définit sa méthode de calcul (montant, quantité × taux horaire, quantité × taux journalier, % du salaire de base), son caractère **imposable** ou **soumis CNSS**, son signe, son ordre d'affichage, son compte comptable et si une **approbation** est requise. |
| **Paramètre** | Valeurs **datées** (en vigueur depuis / jusqu'au) : taux CNSS, plafond, majorations HS, heures et jours de référence, seuils de contrôle. Une nouvelle valeur se crée avec une nouvelle date d'effet ; l'historique est conservé. |
| **ITS** | Barème de l'impôt sur les traitements et salaires (voir ci-dessous) |
| **Fixe** | Éléments fixes par salarié (prime de transport, prime d'arme, logement…) |
| **Absences** | Types d'absence (justifiée, payée, rubrique de retenue) |
| **Type de contrat** | CDI, CDD… (date de fin obligatoire, période d'essai par défaut) |

**Barème ITS** — deux méthodes au choix :

![Barème ITS](img/33-bareme-its.png)

- **Par montant de tranche** : l'impôt est le **montant fixe de la tranche** dans laquelle se situe la base imposable, plus un **taux optionnel** sur la part qui dépasse la borne inférieure. Pour un montant purement forfaitaire, mettez le taux à 0 %.
- **Barème progressif par taux (%)** : chaque taux s'applique uniquement à la part de la base comprise dans sa tranche.

Pour modifier une tranche, cliquez sur ✎ : borne inférieure, borne supérieure (en DJF), **montant fixe de la tranche** (DJF) et **taux** (saisi directement en %, ex. 15). Le changement de méthode est tracé dans le journal d'audit.

### 17.2 Variables de paie

Menu : **Paie › Variables de paie**

![Variables de paie](img/34-variables-paie.png)

Les variables sont les éléments variables du mois : primes de rendement, avances, rappels, régularisations, absences, heures supplémentaires.

1. **Intégrer les variables RH validées** : récupère les absences et heures supplémentaires approuvées par les RH. C'est l'équivalent de « Transmettre à la paie ».
2. **Nouveau** : saisie manuelle (salarié, rubrique, quantité ou montant, source *Manuel / Régularisation / Rappel* ; pour un rappel, la période concernée).
3. Les variables importées ou saisies sont **En attente**. Cochez-les, puis cliquez sur **Approuver** ou **Rejeter**.

> Une variable **En attente** n'est **jamais** prise en compte dans le calcul.

### 17.3 Imports Excel

Menu : **Paie › Imports Excel**

![Imports Excel](img/35-imports.png)

Deux types d'import : **Variables de paie** (pour une période ouverte) et **Données salariés** (mise à jour des fiches existantes).

**Étape 1 — Fichier :**
- Téléchargez le **modèle** (bouton *Télécharger le modèle*), remplissez-le, puis **téléversez** le fichier (.xlsx ou .csv).
- Un fichier **identique** déjà importé est refusé. Vous pouvez le réimporter volontairement après confirmation, et ce choix est tracé.

**Étape 2 — Correspondance des colonnes :** chaque colonne du fichier est associée à un champ (proposition automatique). La colonne **matricule** est obligatoire.

**Étape 3 — Contrôle :** chaque ligne est vérifiée, et le résultat affiche le nombre de lignes **acceptées** et **rejetées** avec le motif :
- matricule manquant, inexistant ou **en double** dans le fichier ;
- rubrique inconnue ;
- valeur non numérique ;
- date invalide ;
- code inconnu ;
- salarié sorti ;
- montant négatif…

**Étape 4 — Intégration :** cliquez sur **Intégration**. Le traitement se fait **en arrière-plan** : vous pouvez continuer à travailler.

**Corrections :** cliquez sur **Modifier** sur une ligne rejetée, corrigez-la, puis cliquez sur **Enregistrer + Contrôle**, puis à nouveau sur **Intégration** : seules les lignes corrigées sont intégrées.

> ✅ **Aucune donnée non ciblée n'est écrasée :** seules les colonnes associées **et non vides** sont mises à jour. Une cellule vide ne remplace jamais une valeur existante.
> L'historique de chaque import (utilisateur, date, fichier, empreinte SHA-256, correspondance, résultat) est conservé.

### 17.4 Calcul de la paie

Menu : **Paie › Calcul de la paie**

![Calcul de la paie](img/36-calcul-paie.png)

1. Sélectionnez la période, puis cliquez sur **Calculer**. Le calcul s'exécute en arrière-plan, avec une barre de progression.
2. Pour chaque salarié employé sur la période :
   - **contrôle du contrat** : sans contrat valide couvrant la période, le salarié est **bloqué** et listé dans *Salariés bloqués* (son planning et son contrôle restent possibles) ;
   - **salaire de base** proratisé selon la période couverte par le contrat (convention de 30 jours) ;
   - **éléments fixes** ;
   - **variables approuvées uniquement** ;
   - **cotisations CNSS** (salariale et patronale, avec plafond), **ITS** et **net à payer**.
3. Les cartes affichent le nombre de bulletins, de salariés bloqués, le brut, les cotisations, l'ITS et le net.
4. **Journal de paie (Excel)** : une ligne par salarié et une colonne par rubrique.

Recalculer est sans risque : les bulletins de la période sont simplement recalculés.

### 17.5 Audit et anomalies de paie

Menu : **Paie › Audit & anomalies de paie**

![Anomalies de paie](img/37-anomalies-paie.png)

Contrôles automatiques réalisés à chaque calcul :

| Contrôle | Gravité |
|---|---|
| Sans contrat valide | Critique |
| Variation du net de plus de 20 % par rapport au mois précédent (seuil paramétrable) | Avertissement |
| Bulletin en double / élément en double | Critique / Avertissement |
| Salarié sorti inclus | Critique |
| Salarié actif absent de la paie | Avertissement |
| Élément inhabituel (montant supérieur à 50 % du salaire de base) | Avertissement |
| Montant négatif | Critique |
| Écart d'effectif entre RH et paie | Info |
| Paramètres légaux non validés | Avertissement |

Cliquez sur une anomalie pour l'**attribuer** à une personne, la passer **En cours**, **Résolu** ou **Accepté** (justification obligatoire).

> Les anomalies **critiques** ouvertes **bloquent l'approbation** de la paie.

### 17.6 Validation et clôture

Menu : **Paie › Validation & clôture**

![Validation et clôture — période calculée](img/38-validation-cloture.png)

1. **Circuit d'approbation**, en 3 étapes paramétrables : *Revue paie → Revue RH → Approbation finale*. Les étapes se valident **dans l'ordre**, avec un commentaire facultatif. Les conditions préalables :
   - la paie est calculée ;
   - aucune variable n'est en attente ;
   - aucune anomalie critique n'est ouverte.
2. Une fois toutes les étapes validées, la période passe au statut **Approuvé**.
3. **Clôturer et verrouiller** : les bulletins deviennent **définitifs**, la période est **verrouillée** et une archive est créée.

> 🔒 **Une paie clôturée ne peut plus être modifiée.** Ce verrou est appliqué par la base de données elle-même.

**Réouverture contrôlée** : réservée aux utilisateurs habilités. Un **motif d'au moins 10 caractères** est obligatoire. La réouverture est notifiée aux responsables et tracée dans le journal d'audit. Il faut ensuite recalculer, puis approuver à nouveau.

![Période clôturée](img/38b-cloture-periode-close.png)

### 17.7 Bulletins de paie

Menu : **Paie › Bulletins de paie**

![Bulletins](img/39-bulletins.png)

- Recherchez un salarié par nom ou matricule.
- Cliquez sur une ligne pour afficher le **détail** : rubriques, base, taux, montants, part patronale.
- Le bouton **PDF** génère le bulletin. Il porte la mention *Définitif* après clôture, *Provisoire* avant.

![Détail d'un bulletin](img/40-bulletin-detail.png)

### 17.8 Virements bancaires

Menu : **Paie › Virements bancaires**

![Virements](img/41-virements.png)

Sur une période **approuvée ou clôturée**, cliquez sur **Générer**. Le fichier de virement des nets à payer est créé ; les salariés **sans RIB** sont signalés. Ensuite, **Télécharger** le fichier.

> Le format est un CSV générique. Le format exact attendu par votre banque doit être confirmé avant la mise en production.

### 17.9 Déclarations sociales et fiscales

Menu : **Paie › Déclarations sociales & fiscales**

![Déclarations](img/42-declarations.png)

Sur une période approuvée ou clôturée, cliquez sur **Générer CNSS + ITS**. Le détail par salarié s'exporte sous **Excel**.

> Les formats officiels de télédéclaration doivent être confirmés auprès de la CNSS et de l'administration fiscale.

---

## 18. Rapports et analyses

Menu : **Pilotage › Rapports & analyses**

### 18.1 Générateur de rapports

![Générateur de rapports](img/43-rapports-generateur.png)

1. Choisissez les **données** : salariés, absences, heures supplémentaires, présence, contrats ou bulletins (selon vos droits).
2. Cochez les **colonnes** voulues. Les colonnes sensibles n'apparaissent que si vous avez les droits correspondants.
3. Indiquez les **filtres** : à la date du, période, société, établissement, service.
4. Cliquez sur **Voir** (aperçu des 1 000 premières lignes), **Excel** ou **PDF**.
5. **Enregistrer comme modèle** : retrouvez ensuite le rapport dans la liste *Modèles enregistrés*.

![Résultat d'un rapport](img/44-rapports-resultat.png)

### 18.2 Voir la liste (exploration)

Cet onglet s'ouvre aussi quand vous cliquez sur un indicateur du tableau de bord. Il affiche la liste exacte des salariés comptés, avec la règle de population appliquée.

### 18.3 Contrôle de cohérence

Cet onglet calcule le même effectif par **quatre chemins différents** (comptage, liste, tableau de bord, extraction) et vérifie qu'ils sont **identiques**.

![Contrôle de cohérence](img/45-rapports-coherence.png)

Chaque export est enregistré dans le journal d'audit.

---

## 19. Documents et notifications

Menu : **Plateforme › Documents & notifications**

![Documents](img/46-documents.png)

- **Documents** :
  - recherche par titre ;
  - affichage des documents actifs ou archivés ;
  - téléversement d'un document général ou rattaché à un salarié ;
  - **téléchargement** (enregistré dans le journal d'audit) ;
  - **archivage** : aucun document n'est supprimé.
- Les pièces **confidentielles 🔒** ne sont visibles que des personnes habilitées.
- **Notifications** : historique complet de vos notifications ; bouton **Tout marquer comme lu**.

---

## 20. Administration de la plateforme

### 20.1 Utilisateurs et rôles

Menu : **Plateforme › Utilisateurs & rôles**

![Utilisateurs](img/47-utilisateurs.png)

**Créer un utilisateur :**
1. Cliquez sur **Nouveau**, puis renseignez le nom, l'e-mail, la langue, le salarié lié (facultatif), les **rôles** et le **périmètre de données** (sociétés, établissements, services ; vide = tout).
2. Cliquez sur **Enregistrer** : un **mot de passe temporaire** s'affiche. Transmettez-le par un canal sûr ; l'utilisateur doit le changer à sa première connexion.
3. **🔑** réinitialise le mot de passe. Décochez **Actif** pour désactiver un compte (vous ne pouvez pas vous désactiver vous-même).

**Rôles :** cliquez sur un rôle pour cocher ses droits **par module et par action** : consulter, créer, modifier, valider, exporter, supprimer/désactiver. Des droits spéciaux existent aussi :
- *employees.sensitive* : données personnelles et bancaires ;
- *salary.view* : salaires et montants de paie ;
- *payroll.close* : clôture ;
- *payroll.reopen* : réouverture ;
- *users.manage* : gestion des utilisateurs.

Le rôle Super administrateur n'est pas modifiable.

![Rôles et permissions](img/48-roles.png)

L'onglet **Connexions** liste toutes les connexions réussies et échouées, avec l'adresse IP et le navigateur.

### 20.2 Journal d'audit

Menu : **Plateforme › Journal d'audit**

![Journal d'audit](img/49-journal-audit.png)

Le journal est **immuable** : aucune ligne ne peut être modifiée ni supprimée. Il enregistre toutes les créations, modifications, validations, imports, exports, téléchargements, clôtures, réouvertures, désactivations et **refus d'accès**.

Vous pouvez filtrer par texte, objet, action et dates. Cliquez sur une ligne pour comparer les **anciennes** et les **nouvelles valeurs**.

### 20.3 Paramètres système

Menu : **Plateforme › Paramètres système**

![Paramètres système](img/50-parametres-systeme.png)

- **Identité de l’organisation** : champ **Nom de l’organisation (affiché dans la barre supérieure)**. Saisissez le nom de votre organisation puis cliquez sur **Enregistrer** : il s’affiche immédiatement en haut à gauche de la barre supérieure pour tous vos utilisateurs. La modification est tracée dans le journal d’audit. (Le nom de l’éditeur NEXUS RAJAN S.A.R.L affiché dans la barre latérale est fixe.)
- **Paramètres** (valeurs JSON). Exemples :
  - préfixe du matricule ;
  - tolérance de retard (5 min) ;
  - délai de qualification (3 j) ;
  - seuil des heures supplémentaires (15 min) ;
  - jours de week-end (5 = vendredi) ;
  - étapes d'approbation de la paie ;
  - séparation des tâches (la même personne ne peut pas valider deux étapes) ;
  - motifs ouvrant droit à indemnité ;
  - tâches d'intégration ;
  - durées de conservation.
- **Sauvegardes** : sauvegarde automatique quotidienne de chaque base, conservée 14 jours.
- **Santé** : état de la base et de la file de traitements.
- **Tenant** : informations sur votre organisation (base de données dédiée).

---

## 21. Extensions terrain : GPS, rondes, incidents

Ces modules sont **optionnels** et s'activent pour chaque organisation.

| Écran | Utilisation |
|---|---|
| **Supervision GPS** | Dernière position des agents **pendant leur vacation uniquement**, avec leur consentement. La distance au site est calculée et le respect de la zone de géorepérage est indiqué (vert : dans la zone ; rouge : hors zone). |
| **Rondes & patrouilles** | Définition des rondes (points de contrôle, fréquence) et suivi des passages |
| **Incidents & rapports** | Déclaration des incidents (intrusion, vol, incendie, médical…), gravité, mesures prises, statut |

![Supervision GPS](img/51-supervision-gps.png)

![Incidents](img/52-incidents.png)

---

## 22. Procédure mensuelle type (check-list)

| Quand | Qui | Action | Écran |
|---|---|---|---|
| Avant le mois | Planificateur | Vérifier la couverture, générer ou copier le planning, **publier** | Besoins / Planning |
| Chaque jour | Contrôleur | Enregistrer arrivées, départs, absences, remplacements | Contrôle de présence |
| Chaque jour | RH | Saisir les absences des non-planifiés ; valider les congés | Absences / Congés |
| Chaque semaine | Contrôleur + RH | **Détecter les anomalies** et les traiter | Contrôle › Anomalies |
| Chaque semaine | RH | **Qualifier** absences, évacuations, remplacements | Qualification RH |
| Fin de mois | RH | **Calculer** les heures sup., les **valider** | Heures sup. / Qualification |
| Fin de mois | RH | **Transmettre à la paie** | Qualification RH |
| Fin de mois | Paie | **Importer** les primes (Excel), approuver les variables | Imports / Variables |
| Fin de mois | Paie | Vérifier les alertes contrats (salariés sans contrat) | Contrats › Alertes |
| Fin de mois | Paie | **Calculer** la paie | Calcul |
| Fin de mois | Paie | **Traiter les anomalies** (aucune critique ouverte) | Anomalies |
| Fin de mois | Paie → RH → Direction | **Approuver** les 3 étapes | Validation & clôture |
| Fin de mois | Paie | **Clôturer** ; générer **virements** et **déclarations** ; diffuser les **bulletins** | Clôture / Virements / Déclarations / Bulletins |
| Début du mois suivant | RH | **Acquisition des congés** du mois | Congés › Acquisition |

---

## 23. Règles métier à connaître

1. **Matricule unique à vie** : il ne change jamais et ne peut pas être saisi à la main.
2. **Pas de paie sans contrat valide** couvrant la période. Le planning et le contrôle de présence restent possibles.
3. **Planning indépendant** : son absence ne bloque ni le dossier RH, ni la saisie d'absence, ni la paie.
4. **Plusieurs événements par jour** sont autorisés pour un même salarié.
5. **Une absence ou une évacuation ne modifie jamais la vacation prévue.**
6. **Le remplacement n'efface pas l'absence d'origine.**
7. **Seuls les éléments approuvés vont en paie** : une absence ou une heure supplémentaire non validée n'entraîne aucune retenue ni aucun paiement.
8. **Pas de doublon** : une même absence ne peut être ni saisie ni transmise deux fois ; un même fichier ne peut pas être importé deux fois.
9. **Imports non destructifs** : seules les colonnes associées et non vides sont mises à jour.
10. **Paie clôturée = verrouillée** : seule une réouverture autorisée, motivée et tracée permet de la modifier.
11. **Mêmes filtres = mêmes résultats** dans tous les rapports.
12. **Tout est tracé** : qui, quoi, quand, avant et après.

---

## 24. Questions fréquentes et dépannage

| Situation | Réponse |
|---|---|
| « Identifiants invalides » | Vérifiez le code organisation, l'e-mail et le mot de passe (majuscules, caractères spéciaux). Après 8 échecs, patientez 15 minutes. |
| Un menu n'apparaît pas | Votre rôle ne donne pas accès à ce module : demandez à l'administrateur. |
| « Accès refusé » | Même cause ; la tentative est enregistrée. |
| Je ne vois pas les salaires | Le droit *salary.view* est nécessaire. |
| Impossible d'ajouter une vacation (*Chevauchement*) | Le salarié a déjà une vacation sur ce créneau : annulez-la ou choisissez un autre salarié. |
| Alerte *Congé* ou *limite légale* au planning | Corrigez, ou cliquez sur **Forcer** (tracé). Le chevauchement ne peut jamais être forcé. |
| « Une absence existe déjà » | L'absence a déjà été saisie (par le contrôleur, les RH ou via un congé) : consultez *Absences & remplacements*. |
| Un salarié n'a pas de bulletin | Il est probablement **sans contrat valide** : voir *Calcul › Salariés bloqués* et *Contrats › Alertes*. |
| L'approbation de la paie est refusée | Il reste des **variables en attente** ou des **anomalies critiques** ouvertes. |
| « Période clôturée » | La paie est verrouillée : une réouverture autorisée est nécessaire. |
| Import refusé (« fichier déjà importé ») | Le même fichier a déjà été intégré. Réimportez seulement si c'est voulu (confirmation tracée). |
| L'interface est en anglais ou en arabe | Bouton 🌐 de la barre supérieure → **FR Français**. |
| L'écran est sombre | Bouton 🎨 → **Clair**. |

---

## 25. Glossaire

| Terme | Définition |
|---|---|
| **Tenant** | Organisation cliente de la plateforme, avec sa propre base de données |
| **Matricule** | Identifiant unique et permanent du salarié |
| **Vacation** | Créneau de travail planifié (théorique) d'un salarié sur un poste |
| **Fait constaté** | Événement relevé sur le terrain (arrivée, départ, retard, absence, évacuation, présence d'un remplaçant) |
| **Qualification** | Décision RH sur un fait constaté (type, justifié, payé, approuvé ou rejeté) |
| **Variable de paie** | Élément variable du mois (prime, retenue, heures) ; seules les variables **approuvées** sont calculées |
| **Rubrique** | Ligne de bulletin de paie paramétrable |
| **ITS** | Impôt sur les traitements et salaires |
| **CNSS** | Caisse nationale de sécurité sociale (cotisations salariale et patronale) |
| **Clôture** | Verrouillage définitif d'une période de paie |
| **Périmètre** | Sociétés, établissements ou services auxquels un utilisateur a accès |
| **Journal d'audit** | Registre immuable de toutes les opérations |

---

*Super Gestion - HR — guide établi à partir du tenant de démonstration (données fictives). Pour toute question, contactez l'administrateur de votre organisation.*

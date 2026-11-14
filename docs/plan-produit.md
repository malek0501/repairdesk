# Plan d'amélioration RepairDesk (version révisée)

> **État au 14/11/2026 : toutes les phases sont codées en local** (pas encore commitées, pas déployées, pas encore testées sur une vraie base).
> Phase 0 : CLAUDE.md et métriques dans la console admin. Phase 1 : modèles et pannes, scan de l'IMEI, date promise, vues « en retard / aujourd'hui / à relancer / bloquée », garantie, relances.
> Phase 2 : module stock. Phase 3 : marges et devis assisté. Phase 4 : chronomètre et charge par technicien.
> Phase 5 : page publique (3 styles au choix, 5 couleurs, une photo par emplacement) et avis. Phase 6 : assistant IA (brouillons de réponse, pistes de diagnostic).
> Les modules (stock, chrono, page publique, IA) sont désactivés par défaut et s'activent dans Réglages → Modules optionnels.
> Restent à faire avant mise en ligne : lancer les migrations 011 à 016 et tous les tests sur Docker, puis le test avec de vrais ateliers.

Ce plan remplace le plan initial. Il part de ce qui existe déjà dans le code (audit du 14/11/2026), pour ne pas refaire ce qui marche.

## Objectif

Rendre l'outil indispensable au quotidien d'un petit atelier de 1 à 10 personnes, sans le compliquer.

Priorité absolue : **mettre l'application entre les mains de 3 à 5 vrais ateliers le plus tôt possible**. Leurs retours décident de la suite.

## Principes (non négociables)

- **Mobile d'abord** : tout se fait d'une main sur un petit écran.
- **Arabe (RTL), français et anglais partout**, y compris dans les messages envoyés aux clients. Les textes de l'interface vont dans `apps/web/src/lib/i18n.ts`, jamais en dur.
- **Enregistrer un appareil en moins d'une minute.** Les seuls champs obligatoires sont : nom, téléphone, modèle et panne.
- **Modules activables un par un** (stock, marges…). Rien d'obligatoire au démarrage.
- **Automatiser plutôt qu'ajouter des boutons.**
- **Isolation stricte entre boutiques** (RLS Postgres) et journal d'audit sur toutes les actions sensibles.

## Règles de travail pour Claude Code

- Une phase à la fois, en petites PR, chacune avec ses tests : API dans `apps/api/test` et parcours dans `e2e/tests`.
- **Toute nouvelle migration SQL** : présenter le plan et attendre la validation avant de l'écrire.
- Pas de dépendance lourde sans justification.
- Ne pas fusionner ni déployer sans demande explicite. La PR #13 (monitoring) reste ouverte et ne doit pas être fusionnée.
- Garder `CLAUDE.md` à jour : stack, commandes, conventions, décisions.

## Ce qui existe déjà (ne pas refaire)

| Domaine | Existant |
|---|---|
| Sécurité | RLS par boutique avec le test `tenant-isolation.spec.ts`, rôles gérant / manager / technicien / caissier, `audit_log`, 2FA sur la console opérateur |
| Langues | fr / ar / en, RTL pour l'arabe |
| Réparations | Création rapide (boutons de marque, IMEI optionnel), tableau par statut, glisser-déposer, photos avec visionneuse plein écran, reçu PDF avec QR code, code de déverrouillage chiffré |
| Client | Lien de suivi public, devis accepté ou refusé en ligne |
| Messages | Reçu, devis, attente de pièce, prêt. Modèles modifiables par boutique, refus des messages par client, journal des messages. Liens WhatsApp en un clic (gratuit). Canaux WhatsApp Cloud API et SMS Twilio présents dans le code mais non activés |
| Historique | Recherche par IMEI, téléphone, nom ou modèle, page Historique, fiche client |
| Équipe | Assignation d'un technicien, historique du ticket, page Performance (réservée au gérant et au manager) |
| Abonnement | Essai, grâce, lecture seule, invitations, console opérateur, paiements enregistrés à la main |
| Tests | 13 suites e2e et environ 18 fichiers de tests API |

## Phase 0 : base documentée (1 à 2 jours)

- Écrire `CLAUDE.md` avec :
  - l'architecture (NestJS, Next.js, Postgres RLS, Docker, Caddy, Azure) ;
  - le modèle de données ;
  - les commandes de test et de déploiement ;
  - les décisions déjà prises.
- Faire la liste des dettes techniques.
- **Métriques calculées depuis la base**, sans outil de suivi externe. Elles s'affichent dans la console opérateur :
  - délai entre l'inscription et le premier appareil enregistré ;
  - boutiques actives chaque semaine par rapport aux inscrites ;
  - réparations créées par boutique et par semaine ;
  - messages envoyés et appareils récupérés après un rappel ;
  - boutiques parties après 3 mois.

**Critère de sortie** : CLAUDE.md fusionné, métriques visibles dans la console admin, tests verts.

## Phase 1 : gains rapides (1 à 2 semaines), puis test avec de vrais ateliers

### 1.1 Prise en charge plus rapide

- Listes de modèles courants par marque et de pannes fréquentes, avec recherche pendant la frappe. Une saisie libre reste toujours possible.
- La boutique peut ajouter ses propres pannes fréquentes.
- Scan de l'IMEI par la caméra seulement si c'est simple et fiable sur Android et iPhone. Sinon, on le reporte.

**Critère** : un novice enregistre un appareil et envoie le lien de suivi en moins de 2 minutes, sans aide.

### 1.2 Garantie et fiche appareil

- Durée de garantie par défaut dans les réglages de la boutique (par exemple 30 ou 90 jours), modifiable sur chaque réparation.
- La garantie démarre quand l'appareil est rendu au client.
- Fiche appareil, retrouvée par l'IMEI ou par le téléphone du client. Elle montre les réparations passées, les dates, le technicien, les photos et la **garantie restante**.
- La garantie apparaît sur le reçu et sur la page de suivi du client.

**Critère** : retrouver une réparation passée et sa garantie en moins de 10 secondes.

### 1.3 Date promise et vue « Aujourd'hui »

- Saisie de la date promise à la création et sur le ticket. Elle existe déjà en base, mais rien ne permet de la saisir.
- Vue « Aujourd'hui » sur le tableau :
  - réparations en retard ;
  - réparations bloquées trop longtemps dans un statut ;
  - réparations en attente de pièce ;
  - appareils prêts mais non récupérés.
- Délais d'alerte réglables par boutique.

### 1.4 Relances des appareils non récupérés

- Relances à J+3 et J+7 (réglables, désactivables), avec un modèle de message par langue.
- **Par défaut**, la relance apparaît dans la vue « Aujourd'hui » avec un bouton WhatsApp en un clic. C'est gratuit.
- **En option**, la boutique peut activer l'envoi automatique par WhatsApp Cloud API (voir « Décisions à prendre »).
- Toutes les relances sont inscrites dans le journal des messages.

**Après la phase 1** : déployer, installer chez 3 à 5 ateliers et recueillir leurs retours pendant 2 à 4 semaines **avant** de lancer la phase 2.

## Phase 2 : pièces et stock (environ 3 semaines, module désactivé par défaut)

À lancer seulement si les ateliers testeurs le demandent.

- Catalogue de pièces avec :
  - nom et modèles compatibles ;
  - qualité (origine ou compatible) ;
  - prix d'achat ;
  - fournisseur ;
  - seuil d'alerte.
- Pièces rattachées à une réparation, avec déduction automatique du stock.
- Alerte de stock bas et liste d'achat partageable par WhatsApp au fournisseur.
- Statut « en attente de pièce » lié à la pièce commandée.
- Import CSV du stock de départ.

**Critère** : une boutique démarre avec 20 références en moins de 15 minutes.

## Phase 3 : marges et prix (environ 2 semaines)

Cette phase vient juste après le stock, parce qu'elle a besoin du coût des pièces.

- Marge par réparation : prix facturé moins coût des pièces.
- Rapport par type de réparation et par technicien, lisible sur téléphone.
- Suggestion de prix tirée de l'historique de la boutique, avec une alerte si la marge passe sous un seuil.
- Réservé au gérant et au manager. Le technicien ne voit jamais les marges.

## Phase 4 : compléments équipe (environ 1 semaine)

L'assignation et la performance existent déjà. Il reste :

- un chronomètre démarrer / arrêter, ou bien une durée estimée comparée à la durée réelle ;
- la charge actuelle de chaque technicien sur la page Performance.

## Phase 5 : page publique de la boutique (1 à 2 semaines)

- Une page par boutique : nom, adresse, horaires, tarifs indicatifs et lien WhatsApp.
- La page de suivi du client renvoie vers cette page.
- Avis clients en option, modérés par le gérant.

## Phase 6 : assistant IA (3 à 4 semaines)

À faire seulement si les phases 1 à 3 sont utilisées chaque semaine.

- Réponses WhatsApp automatiques en ar et fr à « mon téléphone est prêt ? » et « combien pour un écran ? », tirées des données de la boutique, avec passage à un humain en cas de doute.
- Devis assisté : prix et délai proposés à partir de l'historique.
- Aide au diagnostic : toujours présentée comme une suggestion à vérifier.
- Règles :
  - aucun prix promis sans validation du gérant ;
  - toutes les réponses sont journalisées ;
  - plafond de coût par boutique ;
  - chaque fonction peut être désactivée.

## Plus tard (seulement sur demande claire)

- Paiement en ligne de l'abonnement (Konnect, D17…).
- Factures fiscales : **voir d'abord un comptable tunisien**. Aujourd'hui l'application fait des reçus, pas des factures.
- Application dans les stores (PWA, TWA, Capacitor).
- Plusieurs boutiques pour un même gérant.
- Autres métiers : ordinateurs, électroménager.
- Commande de pièces auprès de grossistes partenaires.
- Migration vers un serveur hébergé en Tunisie, avec Grafana et Prometheus.

## Décisions à prendre

1. **Relances WhatsApp automatiques** : faut-il activer l'API WhatsApp Business de Meta ? Il faut un compte Business vérifié, des modèles approuvés et un **paiement par message**. Les tarifs pour la Tunisie sont à vérifier.
2. **Durée de garantie par défaut** proposée aux boutiques : 30 ou 90 jours ?
3. **Ateliers testeurs** : qui sont les 3 à 5 premiers ?

## Règle de décision

Un module utilisé chaque semaine par moins de 30 % des ateliers qui l'ont activé est revu ou abandonné.

On n'ajoute une fonction que si au moins 5 ateliers la demandent ou la valident.

Questions à poser aux gérants avant chaque phase :
- « Quel est votre pire moment de la semaine ? »
- « Qu'est-ce qui vous coûte de l'argent sans que vous le voyiez ? »
- « Qu'avez-vous déjà essayé ? »

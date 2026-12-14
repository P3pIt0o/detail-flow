# L69 — Bouton « Ajouter à mon agenda » pour le client

Risque : FAIBLE (lecture seule, sans migration, sans paiement, sans envoi). Branche partie de `main`. Aperçu OBLIGATOIRE avant approbation (la page de confirmation change). Aucune mention de Claude/IA.

## Constat
- Après une réservation, le client voit la page `app/(site)/reservation/confirmation/page.tsx` et la page « gérer » (`reservation/gerer/[token]`), mais il ne peut pas mettre le rendez-vous dans son téléphone. Aucun export agenda (.ics) n'existe dans `lib/` ni `app/`.
- Conséquence : plus d'oublis et de rendez-vous manqués, donc moins d'annulations pour le detailer. Le détail des concurrents (Klinter) met en avant la synchro Google Agenda.
- Zéro réglage pour le detailer : le bouton apparaît tout seul.

## Décisions
- [x] Nouveau module `lib/booking/ics.ts` : fonction pure qui construit un fichier iCalendar (UID stable = référence de réservation, début/fin avec le fuseau Europe/Paris, durée, titre « <prestation> — <nom de l'entreprise> », lieu, ligne de description sans montant ni donnée privée).
- [x] Nouvelle route publique `app/(site)/reservation/agenda/route.ts` : GET avec `ref` (confirmation) ou `token` (page gérer), renvoie `text/calendar`. Le `companyId` vient de la réservation retrouvée, jamais d'un paramètre ; référence inconnue = 404 ; limitation de débit comme les autres routes publiques (`lib/booking/rate-limit.ts`).
- [x] Bouton « Ajouter à mon agenda » (icône Calendar déjà utilisée) sur la page de confirmation et sur la page « gérer », masqué si la réservation est annulée.
- [x] Aucun e-mail ni SMS modifié (pas d'envoi). Textes en français, vouvoiement.
- [x] Aperçu visuel (captures confirmation 390×844 et ordinateur) avant approbation.
## Critères d'acceptation
- [ ] C1 Test unitaire du .ics : en-têtes valides (BEGIN/END, UID, DTSTART/DTEND), échappement des virgules/points-virgules/retours à la ligne, lignes pliées à 75 octets, accents conservés.
- [ ] C2 Test des cas limites : réservation sur plusieurs heures, passage à l'heure d'été/hiver, adresse vide (pas de ligne LOCATION), réservation annulée (refusée).
- [ ] C3 Test tenant A / tenant B : la référence ou le jeton d'une réservation du tenant A ne renvoie jamais un fichier avec le nom, le lieu ou les données du tenant B ; un jeton inconnu donne 404.
- [ ] C4 Le fichier ne contient ni prix, ni téléphone du client, ni jeton de gestion.
- [ ] C5 Le bouton s'affiche en 390×844 sans pousser les autres boutons de la page de confirmation.
- [ ] C6 Pas plus de tests en échec ni d'erreurs TypeScript qu'avant.
## Après fusion (Clément)
Réserver une prestation de test sur un site detailer, ouvrir le bouton sur iPhone et sur Android, vérifier l'heure et le lieu dans l'agenda. Pas de migration. Les prochains e-mails de rappel pourront reprendre ce lien plus tard (lot séparé, avec ton accord pour tout envoi).

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

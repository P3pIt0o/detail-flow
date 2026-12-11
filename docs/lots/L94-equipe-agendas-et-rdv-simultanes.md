# L94 — Équipe (2/3) : agenda par collaborateur et rendez-vous simultanés

Risque : critique (moteur de réservation `lib/booking/`). Après L93.
Base : L93 (lot empilé, 11/12 : démarre sur la branche de L93 sans attendre sa fusion ; entre dans main après L93)

## À faire
- Chaque collaborateur a ses horaires et ses absences ; chaque rendez-vous est attribué à un collaborateur (attribution automatique au premier libre,
  modifiable par le gérant).
- Rendez-vous simultanés : la disponibilité publique devient « au moins un collaborateur libre et compétent » ; un créneau n'est plus bloqué tant qu'un
  collaborateur reste libre. Sans collaborateur (plans sans Équipe) : **comportement actuel strictement inchangé** (tests de non-régression sur tous
  les tests de réservation existants, dont L73 premier jour disponible et L75 heures de début fixes).
- Agenda du gérant : vue par collaborateur (colonnes sur ordinateur, filtre sur téléphone). Collaborateur : ne voit que son agenda.
- Protection contre la double réservation au même instant pour le même collaborateur (transaction ou contrainte), test de concurrence.
- Synchronisation calendrier (L82) : par collaborateur si simple, sinon reportée et signalée.
Aperçu : agenda gérant à 2 collaborateurs (ordinateur) + vue collaborateur (téléphone).

## Décisions (10/12/2026, 23 h 30 — Clément : avancer en autonomie)
L'ancienne branche a plusieurs centaines de versions de retard sur main et ne s'intègre plus. **Le lot repart de zéro sur une branche neuve créée depuis
main** ; l'ancienne branche est renommée `archive/<nom>` et sert seulement de référence (`git show archive/...:<fichier>`) pour reprendre ce qui était
bon. Les fonctionnalités vont dans **la formule payante unique** (voir L95), réservées côté serveur. Migrations additives, appliquées par Claude après
`done` avec sauvegarde.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

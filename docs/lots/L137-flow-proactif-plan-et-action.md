# L137 — Flow proactif : il propose chaque semaine un nouveau plan, le detailer valide d'un geste, Flow l'exécute et s'améliore

Fait par Johnny (ouvrier 3, compte de Cindy), après L140. Risque : critique (envois automatiques au nom du detailer, e-mails à des tiers, données). Dépend de : L136 (fait juste avant par Johnny). Modèle : sonnet (plus aucun opus).
Demande de Clément (01/12, 8 h 05 et 8 h 07) : « Flow est bien, mais je le voyais plus performant, plus d'effet waouh. Il n'y a rien d'automatisé,
ce n'est pas un agent, c'est simplement un assistant. » — « Il faut surtout que Flow, à chaque fois, s'améliore et propose une nouvelle façon de
prospecter, ou qu'il mette un plan en place que le detailer valide. Montrer qu'il est vraiment proactif, c'est ça qui ferait l'effet waouh. »
Rappel du 29/11 : autorisations domaine par domaine ; la façon dont Flow est fabriqué reste secrète ; tout en version neutre réutilisable GroomFlow
(textes métier dans les packs) ; rester rentable à 39 €.
Aperçu à produire d'abord (`.lot-state/L137.apercu.html`), approuvé automatiquement (feu vert de Clément).

## Décisions (déléguées par Clément, déjà tranchées)
### 1. Le plan de la semaine (le cœur du lot)
- Chaque lundi matin, Flow présente **un plan de prospection de la semaine** : un objectif chiffré simple (ex. « 2 nouveaux clients pros »), 2 à 4
  actions concrètes, et **une idée nouvelle** qu'il n'a jamais proposée à ce detailer (tirée de la banque d'angles du pack : garages, concessions,
  loueurs, flottes d'entreprise, VTC, préparation avant vente, cartes cadeaux d'entreprise, partenariats avec des commerces voisins, offre de saison…).
- Écran : « Voici mon plan pour cette semaine » + les actions, chacune avec ce qu'elle peut rapporter ; boutons **« Je valide »** (un geste),
  « Modifier » (retirer une action), « Pas cette semaine ». Une fois validé, Flow exécute ce qui est autorisé et met le reste dans le point du jour.
- **Flow s'améliore** : chaque action du plan est suivie (envoyée, réponse, rendez-vous, client gagné). Le plan suivant garde ce qui a marché,
  abandonne ce qui n'a rien donné après 2 essais, et ajoute une nouvelle idée. Bilan du vendredi en une phrase : « Cette semaine : 6 garages
  contactés, 1 réponse, 1 rendez-vous. La semaine prochaine j'essaie les loueurs. » Le tout mémorisé dans le cerveau du detailer (L129).

### 2. Flow agit seul, dans ce que le detailer autorise
- Autorisations par domaine (écran des réglages, simples interrupteurs avec une phrase d'exemple) : prospection par e-mail ; relances clients ;
  publications Instagram ; demandes d'avis. Par défaut : tout en « Flow me demande avant » ; le premier plan validé propose d'activer
  « Flow s'en occupe » pour les actions du plan.
- **Prospection automatique** (si autorisée) : prospects trouvés par la recherche existante (L126) ; adresse e-mail lue sur la page contact du site du
  prospect (seulement des adresses d'entreprise : contact@, accueil@… ; jamais d'adresse nominative devinée) ; e-mail rédigé au nom du detailer,
  réponses dans sa propre boîte (Reply-To = e-mail du detailer) ; une relance au bout de 5 jours ; arrêt dès une réponse ou une désinscription.
  **10 e-mails par jour au plus par detailer** au début. Lien de désinscription dans chaque e-mail ; liste des désinscrits commune à toute la
  plateforme (plus jamais recontacté, par aucun detailer). Domaine d'envoi dédié séparé (sous-domaine dans `lib/brand.ts`), jamais le domaine
  des e-mails de réservation.
- **Relances clients** (si autorisées) : celles de L130 partent seules (entretien, météo) + client pas revenu depuis 3 mois.
- **Instagram** (si autorisé) : chaque semaine, Flow choisit les meilleures photos des prestations, écrit la légende et programme la publication (L127/L134).
- **Avis** : demande automatique après chaque prestation terminée (existant L128, branché aux autorisations).

### 2 bis. Pluie demain : Flow décale les rendez-vous (ajout du 01/12, 16 h 14, demande de Clément)
- Quand la météo annonce de la pluie (ou du gel) pour un rendez-vous en extérieur / à domicile du lendemain, Flow envoie au client, au nom du
  detailer, un message avec 2 ou 3 nouveaux créneaux libres et un lien pour choisir ; le rendez-vous est déplacé dès que le client choisit,
  et le detailer est prévenu. Si l'autorisation « relances clients » n'est pas donnée : Flow prépare le message et le detailer l'envoie d'un geste.
- Jamais pour un rendez-vous en atelier ; jamais deux messages pour le même rendez-vous ; tests tenant A / tenant B.

### 2 ter. Tout est réglable, simplement (Clément, 01/12, 16 h 24 : « il faut que tous ces réglages d'automatisation soient réglables »)
- Un seul écran **« Ce que Flow fait pour moi »** (dans les réglages de Flow, construit sur L136) : une ligne par automatisation
  (prospection, relances d'entretien, météo / décalage, publications Instagram, demandes d'avis, plan de la semaine).
- Pour chaque ligne, 3 choix clairs : **« Flow s'en occupe »** / **« Flow me demande avant »** / **« Désactivé »**, une phrase qui dit qui reçoit
  quoi et par quel moyen, un bouton « Voir le message », et le réglage utile en un seul champ (ex. nombre d'e-mails par jour, délai de relance,
  jours de publication). Valeurs par défaut sensées, jamais de formulaire vide.
- Un interrupteur général « Mettre Flow en pause » (vacances).

### 3. Le moment « waouh » quotidien
- En haut de la page Flow et dans le SMS du matin (L129) : « Cette nuit, j'ai contacté 6 garages, relancé 3 clients et programmé 2 publications.
  Le garage Martin vous a répondu. » Chaque élément cliquable vers le détail. Si rien n'a été fait : la prochaine action du plan.

### 4. Rentabilité et garde-fous
- Rédaction par le modèle le moins cher, textes de base dans le pack, une seule rédaction par action ; e-mails via Resend.
  Plafond de coût par entreprise et par mois documenté et testé.
- `companyId` uniquement depuis `requireCompanyMember()` ; un prospect, une relance ou une publication n'est jamais visible ni envoyé pour un autre
  tenant (tests tenant A / tenant B) ; aucune donnée d'un detailer n'apparaît dans le plan d'un autre.
- Aucun emoji, aucune mention d'IA ni de modèle à l'écran ou dans les e-mails ; vouvoiement ; textes métier dans `lib/flow/packs/…`.

## Tests
- Plan : nouvelle idée jamais répétée, action abandonnée après 2 échecs, bilan du vendredi, validation / modification / refus.
- Autorisations : rien ne part sans l'interrupteur ; plafond de 10 e-mails par jour ; relance unique à J+5 ; arrêt sur réponse ou désinscription ;
  liste des désinscrits commune ; adresse nominative jamais utilisée.
- Coût mensuel par entreprise sous le plafond ; tenant B ne voit ni ne déclenche rien du tenant A.

## Délégation de Clément (26/11)
Si une décision métier manque, ne t arrête pas : prends l option la plus logique et la plus prudente (celle que tu proposerais), écris-la dans ton rapport sous « Décisions prises par délégation », et continue jusqu au bout. Seules exceptions : n invente jamais un prix, un montant, un taux, une commission, une remise ou une durée d essai (reprends une valeur existante). Clément relit avant de fusionner.

# Sécurité du partage de position (Realtime) : règles pour la PWA

## Pourquoi c'est à la PWA de couper le partage

Les positions passent par le canal privé `session:<id>`. Le backend n'autorise que les deux participants d'une recherche **active et non expirée** (politiques RLS sur `realtime.messages`, migration `20261022000003`).

Mais **Supabase Realtime ne vérifie ces droits qu'au moment où l'on rejoint le canal**. Quand une session se termine, le serveur refuse les nouveaux abonnements, mais un canal **déjà ouvert** continue de transmettre les messages. Ce comportement a été vérifié par `npm run test:e2e`.

La règle de sécurité : **chaque appareil arrête lui-même d'émettre et d'écouter dès que la session n'est plus active.** Ainsi, aucune position ne circule après la fin, même si l'autre appareil garde son canal ouvert.

## Règle 1 : couper GPS + canal dès que la session n'est plus active

Deux déclencheurs, les deux sont obligatoires :

1. L'événement broadcast **`status_changed`** reçu sur le canal, avec un `status` différent de `'active'`. Il est envoyé par le trigger `broadcast_search_status` quand la session passe à `ended`, `expired`, etc.
2. Le **compte à rebours local** jusqu'à `search_sessions.expires_at` arrive à zéro. C'est le filet de sécurité si l'événement n'arrive pas : réseau coupé, app en arrière-plan.

Dans les deux cas, il faut appeler `navigator.geolocation.clearWatch(...)` **et** `supabase.removeChannel(...)`.

```js
function startSharing(session) {
  let stopped = false;
  const channel = supabase.channel(`session:${session.id}`, { config: { private: true } });

  const stop = () => {
    if (stopped) return;
    stopped = true;
    navigator.geolocation.clearWatch(watchId);
    clearTimeout(expiryTimer);
    supabase.removeChannel(channel);
  };

  channel
    .on('broadcast', { event: 'position' }, ({ payload }) => {
      if (stopped) return; // Règle 3
      showFriendPosition(payload);
    })
    .on('broadcast', { event: 'status_changed' }, ({ payload }) => {
      if (payload.status !== 'active') stop(); // Règle 1, déclencheur 1
    })
    .subscribe();

  const watchId = navigator.geolocation.watchPosition(({ coords }) => {
    if (stopped) return;
    channel.send({
      type: 'broadcast',
      event: 'position',
      payload: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy },
    });
  });

  // Règle 1, déclencheur 2 : compte à rebours local
  const expiryTimer = setTimeout(stop, new Date(session.expires_at).getTime() - Date.now());

  return stop; // aussi appelé par le bouton « Terminer », après rpc('end_search')
}
```

## Règle 2 : écouter aussi `postgres_changes` sur `search_sessions`

Un broadcast manqué ne se rattrape pas : app en veille, reconnexion, etc. En plus du canal de session, garde un abonnement **`postgres_changes`** sur la table `search_sessions`. Realtime applique la RLS : on ne reçoit que ses propres recherches.

```js
supabase
  .channel('mes-recherches')
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'search_sessions' }, ({ new: s }) => {
    if (s.status !== 'active') stopSharingFor(s.id);
  })
  .subscribe();
```

Au retour au premier plan (`visibilitychange`) ou après une reconnexion, **relis l'état** de la session (`select status, expires_at from search_sessions where id = ...`) et coupe si elle n'est plus active.

## Règle 3 : ignorer toute position reçue après la fin

Entre la fin de la session et l'exécution de `stop()`, un dernier message peut encore arriver. Il ne doit **jamais** être affiché : on vérifie `stopped` dans le handler `position` (voir le code de la règle 1). Ne garde pas non plus d'historique des positions après la fin.

## Rappels

- Un canal privé exige `config: { private: true }`, et **Allow public access** doit rester désactivé dans Realtime → Settings.
- Ne rejoins le canal que si la session est `active`. Sinon l'abonnement sera refusé (`CHANNEL_ERROR … Unauthorized`).
- Après `delete_my_account()`, appelle `stop()` sur les partages en cours, puis `supabase.auth.signOut()`.

## Implémentation dans l'app (parcours de recherche)

Le code suit ces règles dans `web/src/lib/sessionChannel.ts` (canal) et `web/src/hooks/useLiveSearch.ts` (GPS et envois).

- **Précision progressive, appliquée par l'EXPÉDITEUR avant l'envoi.** Chaque appareil arrondit sa propre position sur une grille fixe, selon la distance entre les deux :

  | Distance | Niveau | Arrondi |
  |---|---|---|
  | plus de 20 km | Ville | ≈ 5 km |
  | 2 à 20 km | Quartier | ≈ 200 m |
  | moins de 2 km | Précis | ≈ 1 m |

  Tant que la position de l'autre est inconnue, le niveau est « Ville ». La position exacte ne quitte jamais l'appareil, sauf vers l'Edge Function `route` pour calculer un itinéraire, et elle n'y est pas journalisée.
- **Fréquence.** Un envoi au plus toutes les 3 s, et seulement si la zone arrondie change (en mode Précis : un déplacement de 10 m).
- **Expéditeur.** Chaque message porte `from` (l'identifiant de l'expéditeur). Seuls ceux de l'autre participant sont acceptés : jamais les miens, même depuis un autre onglet ou appareil. Sans ça, ma propre position passerait pour celle de l'ami et ferait monter la précision partagée.
- **Rien avant SUBSCRIBED.** Hors du canal, `send()` passerait par l'API REST, et le message reviendrait à son expéditeur. La position la plus récente est gardée, puis envoyée à l'arrivée sur le canal.
- **`hello`.** À l'arrivée sur le canal, l'appareil envoie `hello` et l'autre renvoie sa dernière position, puisque Realtime ne stocke rien.
- **Longue distance.** Dès que plus de 150 km séparent les deux : UNE position « Ville » (`once: true`), puis le GPS s'arrête. Il n'y a pas de retour au suivi continu pendant la session.
- **Validation.** Les positions reçues sont validées (nombres, bornes, niveau connu) avant d'être affichées.
- **Durée et arrêt.** Une session dure au plus 60 min, garanti par la contrainte `search_sessions_max_duration`. Wake Lock pendant la session, et tout s'arrête (GPS, canal, Wake Lock) à la fin, à l'expiration, au bouton « Arrêter » ou en quittant l'écran.

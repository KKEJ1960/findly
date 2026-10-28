# Findly : mise en place de Supabase

Tout le code backend est déjà écrit dans `supabase/`. Ce guide liste ce qu'il reste à faire à la main.

## Ce qui est dans le dossier

| Fichier | Contenu |
|---|---|
| `migrations/…01_schema_et_rls.sql` | Tables `profiles`, `friendships`, `search_sessions`, `push_subscriptions` et leur RLS |
| `migrations/…02_fonctions_metier.sql` | Fonctions RPC : amis, `create_search`, `accept_search`, `refuse_search`, `end_search`, abonnements push |
| `migrations/…03_securite_realtime.sql` | Canaux privés `session:<id>` réservés aux 2 amis d'une session active |
| `migrations/…04_declencheurs_push.sql` | Triggers qui appellent l'Edge Function à chaque événement |
| `migrations/…05_expiration_cron.sql` | Expiration auto (5 min sans réponse, 2 h max actif) et purge à 30 jours |
| `migrations/…06_suppression_compte.sql` | `delete_my_account()` + purge quotidienne des comptes anonymes inactifs depuis 30 jours |
| `migrations/…07_profil_onboarding_avatar.sql` | `profiles.onboarded` et `profiles.avatar_color` (5 couleurs, tirée au hasard) |
| `migrations/…08_username_onboarding.sql` | `profiles.username` unique + `is_username_available()` et `complete_onboarding()` |
| `migrations/…09_amis_et_reglages.sql` | Amis par pseudo (demande, refus discret, blocage), réglages `user_settings` et `friend_settings`, mode fantôme, recherche automatique, `mark_found`, limites d'appels |
| `migrations/…10_comptes_permanents.sql` | Vrais comptes : `onboarded` seulement si email confirmé + prénom + pseudo + avatar ; fonctions d'amitié/recherche refusées aux anonymes ; `profiles.bio` |
| `templates/*.html` | Modèles d'email avec code à 6 chiffres (à coller dans le dashboard) |
| `../scripts/e2e-test.mjs` | Test de bout en bout contre le vrai projet : `npm run test:e2e` |
| `../docs/realtime-securite.md` | Règles obligatoires de la PWA pour couper le partage de position |
| `functions/send-push/index.ts` + `messages.ts` | Edge Function d'envoi Web Push (les **deux** fichiers sont à déployer) |
| `tests/database/retrouve_moi.test.sql` | 42 tests pgTAP |

## Règles métier

- Chaque utilisateur (anonyme ou email) reçoit automatiquement un profil et un **code ami** de 8 caractères.
- On ajoute un ami avec son code ; l'autre accepte ou refuse.
- Une recherche n'est possible qu'entre amis, avec **une seule recherche ouverte par paire**. Il faut attendre 30 s avant de relancer le même ami.
- Une demande en attente expire au bout de **5 min**. Une session acceptée dure **2 h** au maximum.
- Les positions GPS ne sont **jamais stockées** : elles passent uniquement par le canal Realtime privé.

---

## Étape 1 : créer le projet (dashboard)

1. Va sur [supabase.com](https://supabase.com) et crée un projet, région **West EU (Paris)** ou **Central EU (Frankfurt)**. Garde le mot de passe de la base.
2. **Authentication → Sign In / Providers** : active **Allow anonymous sign-ins** et **Email**.
3. **Realtime → Settings** : désactive **Allow public access**, pour que seuls les canaux privés soient acceptés.
4. **Authentication → Attack Protection** : active le CAPTCHA (Turnstile), recommandé à cause des connexions anonymes.

## Étape 2 : relier le dossier au projet

> Le CLI est installé globalement (`npm install -g supabase`) : tu peux écrire `supabase …` ou `npx supabase …`, c'est la même chose.

Dans le dossier `Retrouve moi` (le `supabase init` est déjà fait, ne le relance pas) :

```powershell
npx supabase login
npx supabase link --project-ref <ref-du-projet>   # ref = l'identifiant dans l'URL du dashboard
npx supabase db push                               # applique les 5 migrations
```

## Étape 3 : les notifications push

1. Génère les clés VAPID et garde-les :
   ```powershell
   npx web-push generate-vapid-keys
   ```
2. Génère un secret aléatoire pour le webhook :
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Envoie les secrets à l'Edge Function, puis déploie-la :
   ```powershell
   npx supabase secrets set PUSH_WEBHOOK_SECRET=<secret> VAPID_PUBLIC_KEY=<publique> VAPID_PRIVATE_KEY=<privée> VAPID_SUBJECT=mailto:<ton-email>
   npx supabase functions deploy send-push --no-verify-jwt
   ```
4. Dans **SQL Editor**, exécute ceci une seule fois. Le secret doit être **le même** qu'au point 3 :
   ```sql
   select vault.create_secret('https://<ref-du-projet>.supabase.co', 'project_url');
   select vault.create_secret('<secret>', 'push_webhook_secret');
   ```
5. La **clé VAPID publique** sert aussi côté PWA, dans `pushManager.subscribe({ applicationServerKey })`.

## Étape 4 : tester

**Tests automatiques** (Docker Desktop doit être lancé) :

```powershell
npx supabase start
npx supabase test db
```

**Vérifications sur le projet distant :**
- **Database → Cron Jobs** : `expire-search-sessions` tourne chaque minute.
- **Edge Functions → send-push → Logs** : un appel apparaît quand tu crées une recherche.
- Dans **SQL Editor**, `select * from net._http_response order by created desc limit 10;` affiche les réponses de l'Edge Function. Un `200` veut dire OK. Un `401` veut dire que les secrets du point 3 et du point 4 sont différents.

---

## Côté PWA : comment appeler le backend

```ts
// Connexion anonyme
await supabase.auth.signInAnonymously({ options: { data: { display_name: 'Emma' } } });

// Amis
await supabase.rpc('add_friend_by_code', { p_code: 'ABCD2345' });
await supabase.rpc('respond_friend_request', { p_friendship_id: id, p_accept: true });
await supabase.rpc('remove_friend', { p_friend_id: friendId });

// Recherches
const { data: session } = await supabase.rpc('create_search', { p_target_id: friendId });
await supabase.rpc('accept_search', { p_session_id: session.id });
await supabase.rpc('refuse_search', { p_session_id: session.id });
await supabase.rpc('end_search',    { p_session_id: session.id });

// Push : après registration.pushManager.subscribe(...)
const { endpoint, keys } = subscription.toJSON();
await supabase.rpc('register_push_subscription', {
  p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_user_agent: navigator.userAgent,
});

// Partage de position (uniquement quand la session est 'active')
const channel = supabase.channel(`session:${session.id}`, { config: { private: true } });
channel
  .on('broadcast', { event: 'position' }, ({ payload }) => afficherAmi(payload))
  .on('broadcast', { event: 'status_changed' }, ({ payload }) => {
    if (payload.status !== 'active') supabase.removeChannel(channel); // couper le GPS
  })
  .subscribe();
channel.send({ type: 'broadcast', event: 'position', payload: { lat, lng, accuracy } });
```

Les erreurs RPC renvoient un code stable dans `error.message` (`not_friends`, `search_already_open`, `too_many_requests`…) et une explication en français dans `error.details`.

Notification reçue par le service worker : `{ title, body, tag, url, requireInteraction, actions, data }`. Une demande de recherche propose les actions `accept` et `refuse`.


---

## Comptes permanents (email + mot de passe)

À régler une fois dans le dashboard :

1. **Authentication → Sign In / Providers** : activer **Allow manual linking**. Sans ça, impossible de lier un email à un compte anonyme. Laisser **Confirm email** activé.
2. **Authentication → Emails → SMTP Settings** : identifiants SMTP de Brevo (adresse d'expéditeur validée).
3. **Authentication → Emails → Templates** : coller le contenu de ces fichiers :
   - `supabase/templates/confirmation.html` → **Confirm signup**
   - `supabase/templates/email_change.html` → **Change email address**
   - `supabase/templates/recovery.html` → **Reset password** (pour « Mot de passe oublié »)
4. **Authentication → Rate Limits** : vérifier la limite d'emails par heure. Avec un SMTP personnalisé, elle est réglable.
5. Le code doit faire **6 chiffres** (réglage « Email OTP length »).

Pour le test de bout en bout, ajouter `SUPABASE_SERVICE_ROLE_KEY` dans le `.env` **à la racine**. Il sert uniquement à créer des comptes de test à l'email déjà confirmé, et ne va **jamais** dans `web/.env`.

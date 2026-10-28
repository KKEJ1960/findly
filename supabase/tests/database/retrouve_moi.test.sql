-- =============================================================================
-- Retrouve-moi — Tests de la base (pgTAP)
-- Lancer : npx supabase test db   (nécessite `npx supabase start` + Docker)
-- Tout se passe dans une transaction annulée à la fin : aucune donnée ne reste.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(46);

-- -----------------------------------------------------------------------------
-- Données : Alice, Bob (amis) et Carole (étrangère)
-- -----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'alice@test.local', '{"display_name":"Alice"}'),
  ('22222222-2222-2222-2222-222222222222', 'bob@test.local',   '{"display_name":"Bob"}'),
  ('33333333-3333-3333-3333-333333333333', 'carole@test.local','{"display_name":"Carole"}');

select is(
  (select count(*)::int from public.profiles),
  3,
  'un profil est créé automatiquement pour chaque utilisateur'
);
select is(
  (select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Alice',
  'le nom affiché vient des métadonnées d''inscription'
);
select matches(
  (select friend_code from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  '^[A-Z2-9]{8}$',
  'un code ami de 8 caractères est généré'
);

select is(
  (select count(*)::int from public.profiles
   where avatar_color in ('#FF5A1F', '#3EE0B0', '#F2C94C', '#F7F2EA', '#8FB8FF')),
  3,
  'chaque profil reçoit une couleur d''avatar autorisée'
);
select is(
  (select bool_or(onboarded) from public.profiles),
  false,
  'un nouveau profil n''a pas terminé l''onboarding'
);

-- Comptes complets (normalement : email confirmé puis complete_onboarding()).
update auth.users set email_confirmed_at = now();
update public.profiles set username = 'alice' where id = '11111111-1111-1111-1111-111111111111';
update public.profiles set username = 'bob' where id = '22222222-2222-2222-2222-222222222222';
update public.profiles set username = 'carole' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set onboarded = true, avatar_config = '{"v":1}';

-- =============================================================================
-- Amis (demande par pseudo exact)
-- =============================================================================
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

select is(
  public.send_friend_request('BOB') ->> 'result',
  'sent',
  'Alice envoie une demande d''ami à Bob par son pseudo (insensible à la casse)'
);
select is(
  public.send_friend_request('bob') ->> 'result',
  'already_sent',
  'une deuxième demande identique ne crée rien'
);
select is(
  public.send_friend_request('inconnu') ->> 'error',
  'user_not_found',
  'un pseudo inconnu est signalé'
);
select throws_ok(
  $$ select public.accept_friend_request((select id from public.friendships limit 1), false) $$,
  'P0001', 'friend_request_not_found',
  'Alice ne peut pas accepter sa propre demande'
);
select is(
  (select count(*)::int from public.profiles),
  2,
  'Alice voit son profil et celui de Bob, pas celui de Carole'
);

-- Carole
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.friendships),
  0,
  'Carole ne voit pas l''amitié Alice/Bob'
);

-- Bob accepte
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select lives_ok(
  $$ select public.accept_friend_request((select id from public.friendships limit 1), false) $$,
  'Bob accepte la demande d''Alice'
);
select is(
  (select status from public.friendships limit 1),
  'accepted'::public.friendship_status,
  'l''amitié est acceptée'
);

-- =============================================================================
-- Profils : droits d'écriture
-- =============================================================================
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

select lives_ok(
  $$ update public.profiles set display_name = 'Alice B.' where id = '11111111-1111-1111-1111-111111111111' $$,
  'Alice peut modifier son nom affiché'
);
select throws_ok(
  $$ update public.profiles set onboarded = true where id = '11111111-1111-1111-1111-111111111111' $$,
  '42501', null,
  'onboarded n''est modifiable que par complete_onboarding()'
);
update public.profiles set display_name = 'Pirate' where id = '22222222-2222-2222-2222-222222222222';
select is(
  (select display_name from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'Bob',
  'Alice ne peut pas modifier le profil de Bob'
);
select throws_ok(
  $$ update public.profiles set friend_code = 'AAAAAAAA' where id = '11111111-1111-1111-1111-111111111111' $$,
  '42501', null,
  'le code ami n''est pas modifiable'
);
select throws_ok(
  $$ insert into public.friendships (requester_id, addressee_id) values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333') $$,
  '42501', null,
  'impossible d''écrire directement dans friendships'
);

-- =============================================================================
-- Recherches : création
-- =============================================================================
select throws_ok(
  $$ select public.create_search('33333333-3333-3333-3333-333333333333') $$,
  'P0001', 'not_friends',
  'Alice ne peut pas rechercher Carole (pas amies)'
);
select throws_ok(
  $$ select public.create_search('11111111-1111-1111-1111-111111111111') $$,
  'P0001', 'cannot_search_self',
  'impossible de se rechercher soi-même'
);
select throws_ok(
  $$ insert into public.search_sessions (requester_id, target_id) values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222') $$,
  '42501', null,
  'impossible d''écrire directement dans search_sessions'
);

select set_config('test.s1', (public.create_search('22222222-2222-2222-2222-222222222222')).id::text, true);
select is(
  (select status from public.search_sessions where id = current_setting('test.s1')::uuid),
  'pending'::public.search_status,
  'Alice lance une recherche de Bob (en attente)'
);
select throws_ok(
  $$ select public.create_search('22222222-2222-2222-2222-222222222222') $$,
  'P0001', 'search_already_open',
  'une seule recherche ouverte par paire'
);
select throws_ok(
  $$ select public.accept_search(current_setting('test.s1')::uuid) $$,
  'P0001', 'not_target',
  'Alice ne peut pas accepter sa propre recherche'
);
select is(
  private.can_access_session_channel('session:' || current_setting('test.s1')),
  false,
  'canal temps réel fermé tant que la recherche est en attente'
);

-- Carole n'a rien à voir avec cette recherche
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.search_sessions),
  0,
  'Carole ne voit pas la recherche'
);
select throws_ok(
  $$ select public.accept_search(current_setting('test.s1')::uuid) $$,
  'P0001', 'search_not_found',
  'Carole ne peut pas accepter la recherche'
);

-- =============================================================================
-- Recherches : acceptation + canal temps réel
-- =============================================================================
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select is(
  (public.accept_search(current_setting('test.s1')::uuid)).status,
  'active'::public.search_status,
  'Bob accepte : la recherche devient active'
);
select ok(
  (select expires_at between now() + interval '14 minutes' and now() + interval '15 minutes 5 seconds'
   from public.search_sessions where id = current_setting('test.s1')::uuid),
  'une session active dure session_minutes de la personne cherchée (15 min par défaut)'
);
select is(
  private.can_access_session_channel('session:' || current_setting('test.s1')),
  true,
  'Bob peut rejoindre le canal'
);

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select is(
  private.can_access_session_channel('session:' || current_setting('test.s1')),
  true,
  'Alice peut rejoindre le canal'
);
select is(
  private.can_access_session_channel('session:' || upper(current_setting('test.s1'))),
  true,
  'le nom de canal est insensible à la casse de l''UUID'
);
select is(
  private.can_access_session_channel('session:pas-un-uuid'),
  false,
  'un nom de canal invalide est refusé sans erreur'
);
select is(
  private.can_access_session_channel('autre:' || current_setting('test.s1')),
  false,
  'un autre préfixe de canal est refusé'
);

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select is(
  private.can_access_session_channel('session:' || current_setting('test.s1')),
  false,
  'Carole ne peut pas rejoindre le canal'
);

-- =============================================================================
-- Recherches : fin de session
-- =============================================================================
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select is(
  (public.end_search(current_setting('test.s1')::uuid)).status,
  'ended'::public.search_status,
  'Alice termine la recherche'
);
select is(
  private.can_access_session_channel('session:' || current_setting('test.s1')),
  false,
  'le canal est fermé après la fin de la recherche'
);
select throws_ok(
  $$ select public.end_search(current_setting('test.s1')::uuid) $$,
  'P0001', 'search_already_closed',
  'une recherche terminée ne peut pas être terminée à nouveau'
);

-- =============================================================================
-- Recherches : refus et anti-spam
-- =============================================================================
select throws_ok(
  $$ select public.create_search('22222222-2222-2222-2222-222222222222') $$,
  'P0001', 'too_many_requests',
  'pas de nouvelle demande au même ami dans les 30 secondes'
);

reset role;
update public.search_sessions set created_at = now() - interval '1 minute';
set local role authenticated;

select set_config('test.s2', (public.create_search('22222222-2222-2222-2222-222222222222')).id::text, true);
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select is(
  (public.refuse_search(current_setting('test.s2')::uuid)).status,
  'refused'::public.search_status,
  'Bob refuse une nouvelle recherche'
);
select throws_ok(
  $$ select public.accept_search(current_setting('test.s2')::uuid) $$,
  'P0001', 'search_not_pending',
  'une recherche refusée ne peut plus être acceptée'
);

-- =============================================================================
-- Recherches : expiration
-- =============================================================================
reset role;
update public.search_sessions set created_at = now() - interval '1 minute';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select set_config('test.s3', (public.create_search('22222222-2222-2222-2222-222222222222')).id::text, true);

reset role;
update public.search_sessions set expires_at = now() - interval '1 second'
where id = current_setting('test.s3')::uuid;

select is(
  private.expire_search_sessions(),
  1,
  'la tâche d''expiration traite la demande sans réponse'
);
select is(
  (select status from public.search_sessions where id = current_setting('test.s3')::uuid),
  'expired'::public.search_status,
  'la demande est passée en « expired »'
);

-- =============================================================================
-- Suppression d'un ami
-- =============================================================================
update public.search_sessions set created_at = now() - interval '1 minute';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select set_config('test.s4', (public.create_search('22222222-2222-2222-2222-222222222222')).id::text, true);
select lives_ok(
  $$ select public.remove_friend('22222222-2222-2222-2222-222222222222') $$,
  'Alice retire Bob de ses amis'
);
select is(
  (select status from public.search_sessions where id = current_setting('test.s4')::uuid),
  'cancelled'::public.search_status,
  'la recherche en cours est annulée quand on retire l''ami'
);

-- =============================================================================
-- Utilisateur non connecté (rôle anon)
-- =============================================================================
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$ select public.create_search('22222222-2222-2222-2222-222222222222') $$,
  '42501', null,
  'un visiteur non connecté ne peut pas appeler les fonctions'
);

reset role;
select * from finish();
rollback;

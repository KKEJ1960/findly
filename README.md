# Findly

PWA pour retrouver ses potes : on lance une recherche, l'ami accepte, et chacun voit la position de l'autre en temps réel jusqu'à ce que vous vous retrouviez. Les positions ne sont jamais stockées.

## Organisation du dépôt

| Dossier | Contenu |
|---|---|
| `web/` | L'app (Vite + React + TypeScript, PWA). Déployée sur Vercel avec `web` comme Root Directory. |
| `supabase/` | Backend : migrations SQL (tables, RLS, fonctions, Realtime, cron) et Edge Function `send-push`. Voir [SUPABASE.md](SUPABASE.md). |
| `scripts/` | `e2e-test.mjs` (test de bout en bout contre le vrai projet) et `convert-illustrations.mjs` (conversion ponctuelle des images). |
| `docs/` | [realtime-securite.md](docs/realtime-securite.md) : règles obligatoires pour le partage de position. |

## Lancer l'app en local

```
cd web
npm install
npm run dev
```

Il faut d'abord un fichier `web/.env` : copie `web/.env.example` et renseigne la clé anon et la clé VAPID publique.

## Tests

```
npm install
npm run test:e2e
```

Ce test tourne contre le projet Supabase réel, avec la clé publique de `.env` à la racine. Il supprime à la fin tout ce qu'il a créé.

## Illustrations

```
node scripts/convert-illustrations.mjs "<dossier des images source>"
```

Le script produit `web/public/illustrations/*.webp` : 800 px de large au maximum, avec transparence.

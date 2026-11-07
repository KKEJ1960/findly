// =============================================================================
// Findly — Prépare les secrets de l'administration (npm run admin:secrets)
// =============================================================================
// Lit ADMIN_LOGIN et ADMIN_PASSWORD dans le .env À LA RACINE (jamais commité),
// calcule l'empreinte du mot de passe (PBKDF2, même code que l'Edge Function) et
// envoie à Supabase :
//   ADMIN_LOGIN, ADMIN_PASSWORD_HASH, ADMIN_SESSION_SECRET (nouveau à chaque fois :
//   les sessions ouvertes sont alors déconnectées).
// Le mot de passe en clair n'est jamais envoyé, jamais écrit ailleurs, jamais affiché.
// =============================================================================

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import dotenv from "dotenv";
import { hashPassword } from "../supabase/functions/admin/auth.ts";

dotenv.config({ quiet: true });

const login = process.env.ADMIN_LOGIN?.trim();
const password = process.env.ADMIN_PASSWORD ?? "";

if (!login || !password) {
  console.error("❌ Renseigne ADMIN_LOGIN et ADMIN_PASSWORD dans le fichier .env à la racine, puis relance.");
  process.exit(1);
}
const problems = [];
if (password.length < 12) problems.push("au moins 12 caractères");
if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) problems.push("des minuscules et des majuscules");
if (!/\d/.test(password)) problems.push("au moins un chiffre");
if (problems.length) {
  console.error(`❌ Mot de passe trop faible : il faut ${problems.join(", ")}.`);
  process.exit(1);
}

const hash = await hashPassword(password);
const sessionSecret = randomBytes(48).toString("base64url");

// Fichier temporaire lisible par moi seul, supprimé juste après l'envoi.
const dir = mkdtempSync(join(tmpdir(), "findly-admin-"));
const file = join(dir, "admin.env");
try {
  writeFileSync(file, `ADMIN_LOGIN=${login}\nADMIN_PASSWORD_HASH=${hash}\nADMIN_SESSION_SECRET=${sessionSecret}\n`, { mode: 0o600 });
  // Une seule ligne de commande (le chemin est celui de notre dossier temporaire) : npx a besoin du shell sous Windows.
  const result = spawnSync(`npx supabase secrets set --env-file "${file}"`, { stdio: ["ignore", "ignore", "pipe"], shell: true });
  if (result.status !== 0) {
    console.error("❌ Envoi des secrets impossible. Vérifie que tu es connecté (npx supabase login) et lié au projet.");
    process.exit(1);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log("✅ Secrets de l'administration envoyés à Supabase : ADMIN_LOGIN, ADMIN_PASSWORD_HASH, ADMIN_SESSION_SECRET.");
console.log("   (le mot de passe lui-même n'a pas été envoyé : seulement son empreinte)");

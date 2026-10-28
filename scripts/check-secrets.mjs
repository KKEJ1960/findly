// =============================================================================
// Findly — contrôle avant chaque commit (hook .husky/pre-commit)
// =============================================================================
// Bloque le commit si un fichier indexé (staged) :
//   - est un fichier d'environnement (.env, .env.* sauf .env.example), .secrets.local,
//     une clé (.pem, .key, .p12, .pfx) ou un service-account*.json ;
//   - contient une chaîne qui ressemble à un secret.
// Ne jamais contourner avec --no-verify.
//
// Les motifs sont assemblés en morceaux pour que ce fichier ne se bloque pas lui-même.
// =============================================================================

import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'

const MAX_BYTES = 2 * 1024 * 1024

const FORBIDDEN_FILES = [
  { test: (name) => /^\.env(\..+)?$/.test(name) && name !== '.env.example', why: 'fichier d’environnement (.env)' },
  { test: (name) => name === '.secrets.local' || name.includes('.secrets'), why: 'fichier de secrets' },
  { test: (name) => /\.(pem|key|p12|pfx)$/i.test(name), why: 'fichier de clé ou de certificat' },
  { test: (name) => /^service-account.*\.json$/i.test(name), why: 'compte de service (JSON)' },
]

// Une valeur ÉCRITE en dur : entre guillemets (code) ou en ligne `CLÉ=valeur` (fichier .env).
// La simple lecture d'une variable (process.env.SUPABASE_SERVICE_ROLE_KEY) n'est pas bloquée.
const assigned = (name, minLength) =>
  new RegExp(
    `${name}[A-Za-z_]*["']?\\s*[:=]\\s*["'][A-Za-z0-9._-]{${minLength},}["']` +
      `|^\\s*[A-Z_]*${name}[A-Z_]*\\s*=\\s*[A-Za-z0-9._-]{${minLength},}\\s*$`,
    'i',
  )

const SECRET_PATTERNS = [
  { re: new RegExp('sb' + 'p_[A-Za-z0-9]{20,}'), why: 'un jeton d’accès Supabase' },
  { re: new RegExp('sb_' + 'secret_[A-Za-z0-9_-]{10,}'), why: 'une clé secrète Supabase' },
  { re: new RegExp('xsmtp' + 'sib-'), why: 'une clé SMTP Brevo' },
  { re: new RegExp('xkey' + 'sib-'), why: 'une clé API Brevo' },
  { re: assigned('service' + '_role', 20), why: 'une clé service_role' },
  { re: assigned('vapid_' + 'private_key', 40), why: 'une clé privée VAPID' },
  { re: new RegExp('-----' + 'BEGIN'), why: 'une clé privée ou un certificat' },
  {
    re: new RegExp('ey' + 'J[A-Za-z0-9_-]{15,}\\.ey' + 'J[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{20,}'),
    why: 'une longue clé JWT',
  },
]

function git(args, options = {}) {
  return execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024, ...options })
}

const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'])
  .toString('utf8')
  .split('\0')
  .filter(Boolean)

const problems = []

for (const path of staged) {
  const name = basename(path)
  const forbidden = FORBIDDEN_FILES.find((rule) => rule.test(name))
  if (forbidden) {
    problems.push(`${path} : ${forbidden.why}, ne doit jamais être commité`)
    continue
  }

  // Contenu tel qu'il sera commité (version indexée).
  const blob = git(['show', `:${path}`])
  if (blob.length > MAX_BYTES || blob.includes(0)) continue // binaire ou trop gros
  const lines = blob.toString('utf8').split(/\r?\n/)
  for (const pattern of SECRET_PATTERNS) {
    const index = lines.findIndex((line) => pattern.re.test(line))
    if (index !== -1) problems.push(`${path} (ligne ${index + 1}) : contient ce qui ressemble à ${pattern.why}`)
  }
}

if (problems.length) {
  console.error('\n❌ Commit bloqué : fichier sensible ou secret détecté.\n')
  for (const problem of problems) console.error(`   • ${problem}`)
  console.error(
    '\n   Retire-le du commit (git restore --staged <fichier>, ou git rm --cached <fichier> avant le premier' +
      ' commit), mets le secret dans un fichier ignoré (.env, .secrets.local), puis recommence.' +
      '\n   Ne contourne jamais ce contrôle avec --no-verify.\n',
  )
  process.exitCode = 1
}

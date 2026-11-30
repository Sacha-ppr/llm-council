#!/usr/bin/env node
'use strict';

/**
 * gemini-cli.js - Gemini via l'abonnement Google (Gemini CLI), sans clé API.
 *
 * ask-gemini.js parle normalement à l'API Gemini avec une clé payante. Ce module
 * lui donne un second « moteur » : la CLI officielle `gemini`, connectée à un
 * compte Google (perso, Google AI Pro, compte établissement / edu...). Chaque
 * compte vit dans son propre dossier de profil, pour en avoir plusieurs sur la
 * même machine et basculer sur le suivant quand le quota du premier est épuisé.
 *
 * Le module expose un client qui imite `client.models.generateContent` du SDK
 * @google/genai, pour que ask-gemini.js n'ait presque rien à changer.
 *
 * Variables (environnement, puis .env.local, comme le reste de la boîte à outils) :
 *   GEMINI_BACKEND        api | abonnement | auto (défaut : auto = api si une
 *                         GEMINI_API_KEY existe, sinon abonnement si
 *                         GEMINI_COMPTES est rempli)
 *   GEMINI_COMPTES        Comptes à essayer, dans l'ordre, séparés par des
 *                         virgules (défaut : "defaut", le compte de ta session).
 *                         Exemple : GEMINI_COMPTES=perso,edu
 *   GEMINI_COMPTES_DIR    Dossier des profils (défaut : ~/.llm-council/comptes)
 *   GEMINI_CLI_COMMANDE   Commande à lancer (défaut : gemini)
 *   GEMINI_CLI_MODEL      Modèle à imposer à la CLI (défaut : celui de la CLI)
 *   GEMINI_CLI_TIMEOUT_MS Délai max d'une réponse (défaut : 600000, 10 min)
 *
 * Usage direct (diagnostic) :
 *   node .claude/scripts/gemini-cli.js tester [compte]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_ACCOUNT = 'defaut';

/**
 * Variables lues seulement dans le vrai environnement (jamais dans un .env.local,
 * voir ALLOWED_KEYS dans env-local.js) : elles choisissent quel programme tourne
 * ou quel dossier d'identifiants est utilisé.
 */
const PROJECT_FILE = 'projet-google-cloud.txt';

function realEnv(name) {
  return (process.env[name] || '').trim();
}

function comptesDir() {
  const fromEnv = realEnv('GEMINI_COMPTES_DIR');
  return fromEnv ? path.resolve(fromEnv.replace(/^~(?=$|[\\/])/, os.homedir())) : path.join(os.homedir(), '.llm-council', 'comptes');
}

/** Nom de compte sûr : lettres, chiffres, tiret, souligné. */
function checkAccountName(name) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) {
    throw new Error(`Nom de compte invalide : "${name}". Utilise seulement lettres, chiffres, - et _ (ex. perso, edu).`);
  }
  return name;
}

/** Dossier « maison » d'un compte. `defaut` = ta vraie session, sans dossier à part. */
function accountHome(name) {
  if (name === DEFAULT_ACCOUNT) return null;
  return path.join(comptesDir(), checkAccountName(name));
}

/** Liste ordonnée des comptes à essayer. */
function accountList(override) {
  const raw = override || process.env.GEMINI_COMPTES || DEFAULT_ACCOUNT;
  const list = raw.split(',').map(s => s.trim()).filter(Boolean);
  list.forEach(n => { if (n !== DEFAULT_ACCOUNT) checkAccountName(n); });
  return list.length ? list : [DEFAULT_ACCOUNT];
}

/** Environnement du processus `gemini` pour un compte donné. */
function accountEnv(name) {
  const env = { ...process.env };
  // La CLI ne doit jamais retomber sur une clé API : on veut l'abonnement.
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_API_KEY;
  const home = accountHome(name);
  if (home) {
    fs.mkdirSync(home, { recursive: true });
    // Node (donc la CLI) lit HOME sous Linux/macOS et USERPROFILE sous Windows
    // pour trouver ~/.gemini, où sont rangés les identifiants du compte.
    env.HOME = home;
    env.USERPROFILE = home;
    env.GEMINI_CLI_HOME = home;
    // Projet Google Cloud propre au compte (souvent requis pour un compte edu /
    // Workspace) : enregistré par `comptes-gemini.js projet <nom> <id>`.
    const projectFile = path.join(home, PROJECT_FILE);
    if (fs.existsSync(projectFile)) {
      const id = fs.readFileSync(projectFile, 'utf8').trim();
      if (id) env.GOOGLE_CLOUD_PROJECT = id;
    }
  }
  return env;
}

/** Vrai si l'erreur ressemble à un quota épuisé : on passe alors au compte suivant. */
function isQuotaError(msg) {
  return /\b429\b|quota|RESOURCE_EXHAUSTED|rate.?limit|exhausted|limit reached|too many requests/i.test(msg || '');
}

/** Vrai si le compte n'est pas connecté. */
function isAuthError(msg) {
  return /login|log in|no longer supported|auth method|authenticat|credential|oauth|sign.?in|GOOGLE_CLOUD_PROJECT|not authorized|permission denied/i.test(msg || '');
}

/**
 * Moteurs en ligne de commande. Le texte complet de la demande passe toujours par
 * l'entrée standard ; `args` ne porte qu'une courte consigne.
 *   gemini      : Gemini CLI (la connexion Google « particuliers » est fermée par
 *                 Google depuis fin 2026 : utile seulement avec Workspace / Vertex)
 *   antigravity : la CLI d'Antigravity (`agy`), le remplaçant officiel
 *   commande    : n'importe quelle autre CLI d'IA (codex, opencode, ...) via la
 *                 variable d'environnement LLM_COUNCIL_COMMANDE, ex. `codex exec -`
 */
function providerSpec(instruction) {
  const backend = (process.env.GEMINI_BACKEND || '').trim().toLowerCase();
  const model = (process.env.GEMINI_CLI_MODEL || '').trim();
  if (['antigravity', 'agy'].includes(backend)) {
    // agy attend la demande en argument, pas sur l'entrée standard (il y reste bloqué) :
    // elle est donc déposée dans demande.md, que agy lit depuis le dossier jetable.
    return { command: realEnv('AGY_COMMANDE') || 'agy', fileMode: true,
      args: ['-p', 'Lis le fichier demande.md du dossier courant et reponds directement a sa demande, sans modifier aucun fichier.', '--print-timeout', '600s', ...(model ? ['--model', model] : [])] };
  }
  if (backend === 'commande') {
    const raw = realEnv('LLM_COUNCIL_COMMANDE');
    if (!raw) throw new Error('GEMINI_BACKEND=commande demande la variable d\'environnement LLM_COUNCIL_COMMANDE (ex. codex exec -).');
    const parts = raw.match(/"[^"]*"|\S+/g).map(x => x.replace(/^"|"$/g, ''));
    return { command: parts[0], args: parts.slice(1).map(x => x === '{consigne}' ? instruction : x) };
  }
  return { command: realEnv('GEMINI_CLI_COMMANDE') || 'gemini', args: ['-p', instruction, ...(model ? ['-m', model] : [])] };
}

function quoteForCmd(arg) {
  return `"${String(arg).replace(/"/g, '""')}"`;
}

/**
 * Lance la CLI une fois. Le texte complet passe par l'entrée standard (pas de
 * limite de longueur de ligne de commande, pas de souci de guillemets).
 */
function runOnce({ prompt, account, images = [], timeoutMs }) {
  return new Promise((resolve, reject) => {
    // Dossier de travail vide et jetable : la CLI ne voit pas ton projet, et les
    // images y sont copiées pour être citées avec @fichier.
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-council-gemini-'));
    const refs = [];
    images.forEach((img, i) => {
      if (!fs.existsSync(img)) throw new Error(`Image introuvable : ${img}`);
      const name = `image-${i + 1}${path.extname(img).toLowerCase() || '.png'}`;
      fs.copyFileSync(img, path.join(workDir, name));
      refs.push(`@${name}`);
    });
    const instruction = refs.length
      ? `Regarde ces images ${refs.join(' ')} puis suis la demande complete fournie sur l entree standard.`
      : 'Suis la demande complete fournie sur l entree standard.';
    let spec;
    try { spec = providerSpec(instruction); } catch (e) { return reject(e); }
    const { command, args } = spec;
    if (spec.fileMode) fs.writeFileSync(path.join(workDir, 'demande.md'), prompt);

    const isWin = process.platform === 'win32';
    const child = isWin
      ? spawn([command, ...args.map(quoteForCmd)].join(' '), { cwd: workDir, env: accountEnv(account), shell: true, windowsHide: true })
      : spawn(command, args, { cwd: workDir, env: accountEnv(account) });

    let out = '';
    let err = '';
    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill();
      reject(new Error(`Gemini CLI n'a pas répondu en ${Math.round(timeoutMs / 1000)} s (timeout).`));
    }, timeoutMs);

    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (e.code === 'ENOENT') {
        reject(new Error(`Commande "${command}" introuvable. Installe-la (Antigravity : agy ; Gemini CLI : npm install -g @google/gemini-cli) ou règle GEMINI_BACKEND.`));
      } else {
        reject(e);
      }
    });
    child.on('close', code => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* sans gravité */ }
      const text = out.trim();
      if (code === 0 && text) return resolve(text);
      const detail = (err.trim() || text || `code de sortie ${code}`).split(/\r?\n/).slice(-6).join(' | ');
      reject(new Error(detail));
    });

    child.stdin.on('error', () => { /* la CLI peut fermer l'entrée tôt */ });
    child.stdin.end(spec.fileMode ? undefined : prompt);
  });
}

/**
 * Pose une question à Gemini via l'abonnement, en essayant chaque compte dans
 * l'ordre. Passe au compte suivant sur quota épuisé ou compte non connecté.
 */
async function askGemini({ prompt, images = [], accounts, timeoutMs }) {
  const list = accountList(accounts);
  const limit = timeoutMs || parseInt(process.env.GEMINI_CLI_TIMEOUT_MS, 10) || 600000;
  const errors = [];
  for (const account of list) {
    console.error(`Gemini via abonnement, compte : ${account}`);
    try {
      return { text: await runOnce({ prompt, account, images, timeoutMs: limit }), account };
    } catch (e) {
      const msg = e.message || String(e);
      errors.push(`${account} : ${msg}`);
      const next = list[list.indexOf(account) + 1];
      if (next && (isQuotaError(msg) || isAuthError(msg))) {
        console.error(`⚠️  Compte "${account}" indisponible (${isQuotaError(msg) ? 'quota épuisé' : 'non connecté'}), bascule sur "${next}".`);
        continue;
      }
      if (/introuvable/.test(msg)) throw e;
      if (isAuthError(msg)) {
        throw new Error(`Compte "${account}" non connecté. Lance : node <scripts>/comptes-gemini.js ajouter ${account}\n${msg}`);
      }
      if (!next) break;
    }
  }
  throw new Error(`Gemini CLI a échoué sur tous les comptes :\n- ${errors.join('\n- ')}`);
}

/** Texte d'un `contents` façon SDK (chaîne, ou [{ parts: [{ text } | { inlineData }] }]). */
function flattenContents(contents) {
  if (typeof contents === 'string') return { text: contents, images: [] };
  const texts = [];
  const images = [];
  const tmp = [];
  for (const msg of Array.isArray(contents) ? contents : [contents]) {
    for (const part of msg.parts || []) {
      if (part.text) texts.push(part.text);
      if (part.imagePath) images.push(part.imagePath);
      else if (part.inlineData && part.inlineData.data) {
        const ext = (part.inlineData.mimeType || 'image/png').split('/')[1] || 'png';
        const file = path.join(os.tmpdir(), `llm-council-img-${process.pid}-${tmp.length}.${ext}`);
        fs.writeFileSync(file, Buffer.from(part.inlineData.data, 'base64'));
        tmp.push(file);
        images.push(file);
      }
    }
  }
  return { text: texts.join('\n\n'), images, tmp };
}

/**
 * Client compatible avec l'usage que ask-gemini.js fait du SDK :
 * `await client.models.generateContent({ model, contents, config })`.
 */
function createCliClient(options = {}) {
  return {
    backend: 'abonnement',
    models: {
      async generateContent({ contents, config = {} }) {
        const { text, images, tmp = [] } = flattenContents(contents);
        const system = config.systemInstruction ? `${config.systemInstruction}\n\n---\n\n` : '';
        const rules = 'Réponds directement par écrit. N\'utilise aucun outil, ne lis ni ne modifie aucun fichier sauf les images citées.\n\n';
        try {
          const { text: answer } = await askGemini({ prompt: rules + system + text, images, accounts: options.accounts });
          return { text: answer, candidates: [{ finishReason: 'STOP' }], usageMetadata: {} };
        } finally {
          tmp.forEach(f => { try { fs.unlinkSync(f); } catch { /* sans gravité */ } });
        }
      },
    },
  };
}

/** Choix du moteur : 'api' ou 'abonnement'. */
function resolveBackend() {
  const v = (process.env.GEMINI_BACKEND || 'auto').trim().toLowerCase();
  if (['abonnement', 'cli', 'subscription', 'antigravity', 'agy', 'commande'].includes(v)) return 'abonnement';
  if (v === 'api') return 'api';
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) return 'api';
  // Sans clé : l'abonnement dès que des comptes sont déclarés, sinon l'API (qui
  // dira clairement qu'il manque une clé, et comment passer à l'abonnement).
  return process.env.GEMINI_COMPTES && process.env.GEMINI_COMPTES.trim() ? 'abonnement' : 'api';
}

module.exports = {
  createCliClient, askGemini, resolveBackend, accountList, accountHome, accountEnv,
  comptesDir, isQuotaError, PROJECT_FILE, isAuthError, checkAccountName, DEFAULT_ACCOUNT,
};

if (require.main === module) {
  const [cmd, compte] = process.argv.slice(2);
  if (cmd !== 'tester') {
    console.log('Usage : node gemini-cli.js tester [compte]');
    process.exit(cmd ? 1 : 0);
  }
  askGemini({ prompt: 'Réponds seulement : OK', accounts: compte })
    .then(r => { console.log(`✅ Compte "${r.account}" : ${r.text}`); })
    .catch(e => { console.error(`❌ ${e.message}`); process.exit(1); });
}

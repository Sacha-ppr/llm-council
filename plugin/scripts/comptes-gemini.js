#!/usr/bin/env node
'use strict';

/**
 * comptes-gemini.js - gérer les comptes Google utilisés par Gemini CLI.
 *
 * Chaque compte a son propre dossier de profil (~/.llm-council/comptes/<nom>),
 * donc tu peux brancher ton compte perso ET ton compte edu sur la même machine.
 *
 *   node .claude/scripts/comptes-gemini.js ajouter perso   # ouvre Gemini CLI pour te connecter
 *   node .claude/scripts/comptes-gemini.js ajouter edu
 *   node .claude/scripts/comptes-gemini.js lister
 *   node .claude/scripts/comptes-gemini.js etat            # toutes les IA branchées, testées en direct
 *   node .claude/scripts/comptes-gemini.js tester          # teste les comptes de GEMINI_COMPTES
 *   node .claude/scripts/comptes-gemini.js tester edu
 *   node .claude/scripts/comptes-gemini.js projet edu mon-projet-123   # compte Workspace / edu
 *
 * Puis dans .env.local :  GEMINI_BACKEND=abonnement  et  GEMINI_COMPTES=perso,edu
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadEnvLocal } = require('./env-local.js');
const cli = require('./gemini-cli.js');

loadEnvLocal();

function hasLogin(home) {
  const dir = path.join(home, '.gemini');
  return ['oauth_creds.json', 'google_accounts.json', 'settings.json'].some(f => fs.existsSync(path.join(dir, f)));
}

function ajouter(nom) {
  if (!nom) throw new Error('Donne un nom de compte : ajouter perso');
  cli.checkAccountName(nom);
  const home = cli.accountHome(nom);
  console.log(`\nConnexion du compte "${nom}" (profil : ${home})`);
  console.log('Gemini CLI va s\'ouvrir. Choisis « Login with Google », connecte-toi avec le bon compte,');
  console.log('attends le message de bienvenue, puis tape /quit pour revenir ici.\n');
  const isAgy = ['antigravity', 'agy'].includes((process.env.GEMINI_BACKEND || '').trim().toLowerCase());
  const command = isAgy ? (process.env.AGY_COMMANDE || 'agy').trim() : (process.env.GEMINI_CLI_COMMANDE || 'gemini').trim();
  const r = spawnSync(command, [], { stdio: 'inherit', env: cli.accountEnv(nom), shell: process.platform === 'win32' });
  if (r.error && r.error.code === 'ENOENT') {
    throw new Error(`Commande "${command}" introuvable. Installe Gemini CLI : npm install -g @google/gemini-cli`);
  }
  console.log(hasLogin(home)
    ? `\n✅ Compte "${nom}" enregistré. Vérifie avec : node comptes-gemini.js tester ${nom}`
    : `\n⚠️  Aucun identifiant trouvé pour "${nom}". Relance la commande et termine la connexion.`);
}

function projet(nom, id) {
  if (!nom || !id) throw new Error('Usage : projet <nom> <id-du-projet-google-cloud>');
  if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(id)) throw new Error(`Identifiant de projet invalide : ${id}`);
  const home = cli.accountHome(cli.checkAccountName(nom));
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, cli.PROJECT_FILE), id + '\n');
  console.log(`✅ Le compte "${nom}" utilisera le projet Google Cloud "${id}".`);
}

function lister() {
  const dir = cli.comptesDir();
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => fs.statSync(path.join(dir, n)).isDirectory()) : [];
  console.log(`Profils dans ${dir} :`);
  if (!names.length) console.log('  (aucun) - ajoute-en un avec : ajouter perso');
  names.forEach(n => console.log(`  ${hasLogin(path.join(dir, n)) ? '✅' : '⚠️ '} ${n}${hasLogin(path.join(dir, n)) ? '' : ' (pas encore connecté)'}`));
  console.log(`\nOrdre utilisé (GEMINI_COMPTES) : ${cli.accountList().join(' → ')}`);
  console.log(`Moteur (GEMINI_BACKEND) : ${cli.resolveBackend()}`);
}

async function tester(nom) {
  const list = nom ? [nom] : cli.accountList();
  let ok = true;
  for (const n of list) {
    try {
      const r = await cli.askGemini({ prompt: 'Réponds seulement : OK', accounts: n, timeoutMs: 180000 });
      console.log(`✅ ${n} : ${r.text.slice(0, 80)}`);
    } catch (e) {
      ok = false;
      console.log(`❌ ${n} : ${e.message}`);
    }
  }
  process.exit(ok ? 0 : 1);
}

/** Tableau de bord : qui construit, qui critique, et est-ce que ça répond. */
async function etat() {
  const line = (ia, role, ok, detail) => console.log(`${ok === null ? '➖' : ok ? '✅' : '❌'}  ${ia.padEnd(24)} ${role.padEnd(12)} ${detail}`);
  console.log('\nLLM Council : IA branchées\n');
  const claude = spawnSync('claude', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' });
  line('Claude (Claude Code)', 'construit', claude.status === 0, claude.status === 0 ? claude.stdout.trim() : 'Claude Code introuvable');
  const backend = cli.resolveBackend();
  if (backend === 'api') {
    line('Gemini (clé API)', 'critique', !!(process.env.GEMINI_API_KEY || '').trim(), (process.env.GEMINI_API_KEY || '').trim() ? 'clé présente' : 'pas de clé ni de GEMINI_COMPTES');
  } else {
    for (const n of cli.accountList()) {
      const t0 = Date.now();
      try {
        const r = await cli.askGemini({ prompt: 'Réponds seulement : OK', accounts: n, timeoutMs: 180000 });
        line(`Gemini, compte ${n}`, 'critique', true, `répond (${((Date.now() - t0) / 1000).toFixed(1)} s) : ${r.text.slice(0, 40)}`);
      } catch (e) {
        line(`Gemini, compte ${n}`, 'critique', false, e.message.split('\n').pop().replace(/^- [^:]+ : /, '').slice(0, 90));
      }
    }
  }
  const gpt = (process.env.OPENAI_API_KEY || '').trim();
  line('ChatGPT (clé API)', 'critique', gpt ? true : null, gpt ? 'clé présente (/tk:ask-gpt)' : 'non configuré (optionnel)');
  console.log('');
}

const [cmd, arg] = process.argv.slice(2);
try {
  if (cmd === 'ajouter') ajouter(arg);
  else if (cmd === 'lister') lister();
  else if (cmd === 'etat') etat();
  else if (cmd === 'tester') tester(arg);
  else if (cmd === 'projet') projet(arg, process.argv[4]);
  else {
    console.log('Usage : node comptes-gemini.js ajouter <nom> | lister | etat | tester [nom] | projet <nom> <id>');
    process.exit(cmd && cmd !== '--help' ? 1 : 0);
  }
} catch (e) {
  console.error(`❌ ${e.message}`);
  process.exit(1);
}

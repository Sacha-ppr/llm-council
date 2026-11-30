# LLM Council

**Plusieurs IA sur la même tâche : Claude construit, Gemini critique, et ça s'améliore tour après tour.** Pour le code, les modèles 3D, les documents et les pitchs.

Version privée et améliorée de [LLM Peer Review](https://github.com/mayankmankhand/llm-peer-review) de Mayank Mankhand (licence MIT, conservée dans [LICENSE](LICENSE)).

## Pourquoi deux IA plutôt qu'une

Une IA qui relit son propre travail est presque toujours d'accord avec elle-même. Une IA d'une autre famille a d'autres angles morts : elle repère ce que la première laisse passer. Le gain vient surtout de la **critique**, pas de la création : faire construire la même chose par deux IA en parallèle donne souvent deux versions proches, ou deux versions impossibles à fusionner. Ici, une seule IA construit (Claude, dans Claude Code), l'autre critique (Gemini), et Claude trie la critique avant de corriger : rien n'est accepté sans preuve.

## Ce que cette version ajoute

| Ajout | Ce que ça change |
|---|---|
| **Mode abonnement** | Gemini tourne sur ton **compte Google** via Gemini CLI, sans clé API ni facture à l'usage. |
| **Plusieurs comptes** | `GEMINI_COMPTES=perso,edu` : quand le quota du premier compte est épuisé, le suivant prend le relais tout seul. |
| **`/tk:critique-3d`** | Rend le modèle 3D en images sous 6 angles (+ filaire), Claude et Gemini **regardent** les rendus, Claude corrige, re-rend, recommence. |
| **`/tk:critique-doc`** | Gemini relit un document (en éditeur exigeant) ou un pitch (en jury d'investisseurs), puis Claude réécrit. |
| **Images dans les débats** | `ask-gemini.js --images` envoie des captures ou des rendus avec la question. |
| **Réponses en français** | Gemini répond en français (`REPONSE_LANGUE=en` pour l'anglais). |

Tout le reste du toolkit d'origine est là : `/tk:explore`, `/tk:create-plan`, `/tk:execute`, `/tk:review`, `/tk:document`, `/tk:merge`, et les débats `/tk:ask-gemini` / `/tk:ask-gpt`.

## Comment ça marche

```
Toi : « fais-moi une chaise low-poly pour un jeu »
  └─ Claude construit le modèle (script Blender, three.js, .glb…)
      └─ render-3d.js → face, dos, côtés, dessus, 3/4, filaire
          ├─ Claude regarde les images lui-même
          └─ Gemini (compte perso → compte edu si quota) regarde et critique
              └─ Claude trie : vrai problème / goût / faux
                  └─ corrige → nouveau rendu → tour suivant (2 à 4 tours)
```

## Installation rapide

Le guide pas à pas (Windows et Mac, comptes perso + edu, dépannage) est dans **[docs/GUIDE-FR.md](docs/GUIDE-FR.md)**. En bref :

1. **Prérequis** : Claude Code, Node.js 22+, Google Chrome (pour les rendus 3D), et en option Blender.
2. **Gemini CLI** : `npm install -g @google/gemini-cli`
3. **Le plugin**, dans Claude Code :
   ```
   /plugin marketplace add Sacha-ppr/llm-council
   /plugin install tk@llm-peer-review
   ```
   Redémarre Claude Code, ouvre ton projet, lance `/tk:setup`.
4. **Tes comptes Google** (une fois chacun) :
   ```
   node ~/.claude/plugins/data/tk-llm-peer-review/current/scripts/comptes-gemini.js ajouter perso
   node ~/.claude/plugins/data/tk-llm-peer-review/current/scripts/comptes-gemini.js ajouter edu
   ```
5. **Dans le `.env.local` de ton projet** : `GEMINI_COMPTES=perso,edu`

Le dépôt est privé : pour l'installer, ton collègue doit être ajouté comme collaborateur sur GitHub et connecté à GitHub sur sa machine (`gh auth login`).

## Les commandes utiles au quotidien

| Commande | Pour quoi |
|---|---|
| `/tk:critique-3d` | Modèle 3D : rendu → critique visuelle → correction, en boucle |
| `/tk:critique-doc` | Document, README, lettre, pitch, script de présentation |
| `/tk:ask-gemini` | Débat jusqu'à 3 tours sur un plan, du code, une branche, un doc, un pitch ou de la 3D |
| `/tk:explore` → `/tk:create-plan` → `/tk:execute` → `/tk:review` | Le cycle complet d'un projet de code, avec critique à chaque étape |

## Limites honnêtes

- **Deux comptes Gemini = même modèle.** Le compte edu sert surtout de réserve de quota, pas d'avis différent. Pour un troisième regard vraiment différent, `/tk:ask-gpt` marche toujours avec une clé OpenAI.
- **Les rendus 3D jugent la forme**, pas les matériaux finaux : éclairage neutre, fond uni.
- **Comptes Google edu** : certains établissements bloquent Gemini CLI, ou demandent un projet Google Cloud. Voir le [guide](docs/GUIDE-FR.md#compte-edu).
- Le reste de la documentation d'origine (dans `docs/`) est en anglais.

## Docs

- [docs/GUIDE-FR.md](docs/GUIDE-FR.md) : installation, comptes, 3D, dépannage, en français
- [docs/COMMANDS.md](docs/COMMANDS.md), [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md), [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) : le manuel d'origine (anglais)
- [API-KEYS.md](API-KEYS.md) : si tu préfères les clés API
- [CHANGELOG.md](CHANGELOG.md)

## Licence

MIT, voir [LICENSE](LICENSE). Projet d'origine : [Mayank Mankhand](https://github.com/mayankmankhand/llm-peer-review).

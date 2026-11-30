# Guide d'installation et d'utilisation (français)

Ce guide te mène de zéro à ta première critique 3D. Compte 20 minutes.

## 1. Ce qu'il te faut

| Outil | Pourquoi | Vérifier |
|---|---|---|
| Claude Code (abonnement Claude Pro ou Max) | C'est Claude qui construit et qui orchestre | `claude --version` |
| Node.js 22 ou plus | Les scripts du toolkit | `node --version` |
| Gemini CLI | Gemini via ton abonnement Google | `gemini --version` |
| Google Chrome (ou Edge) | Les rendus 3D, sans fenêtre | déjà installé en général |
| Blender (optionnel) | Rendre des `.blend` ou des scripts Blender `.py` | `blender --version` |
| Git + accès GitHub | Installer le plugin depuis un dépôt privé | `gh auth status` |

Installer Gemini CLI :

```
npm install -g @google/gemini-cli
```

## 2. Installer le plugin

Le dépôt `Sacha-ppr/llm-council` est privé. Avant tout :

1. Le propriétaire t'ajoute comme collaborateur (GitHub → Settings → Collaborators).
2. Tu te connectes à GitHub sur ta machine : `gh auth login` (ou le gestionnaire d'identifiants de Git sous Windows).

Puis, dans Claude Code :

```
/plugin marketplace add Sacha-ppr/llm-council
/plugin install tk@llm-peer-review
```

Redémarre Claude Code, ouvre ton projet, et lance `/tk:setup`. Il crée un petit fichier de règles et des fichiers de départ ; il n'écrase jamais tes fichiers.

Mise à jour plus tard : `/plugin marketplace update llm-peer-review`, puis redémarre.

## 3. Brancher Gemini : Antigravity (recommandé)

⚠️ Depuis fin 2026, Google a **fermé Gemini CLI aux comptes Google perso** (« migrate to Antigravity »). Le moteur à utiliser est la CLI d'**Antigravity**, `agy`, installée avec Antigravity IDE. Dans `.env.local` :

```
GEMINI_BACKEND=antigravity
```

Connecte-toi une fois dans Antigravity (ton compte Google), vérifie avec `agy -p "dis OK" --print-timeout 90s`, puis `node <scripts>/comptes-gemini.js etat`. Réglages : `GEMINI_CLI_MODEL` pour choisir le modèle ; si `agy` n'est pas dans le PATH, crée la variable d'environnement `AGY_COMMANDE`.

### Autres IA (Codex, OpenCode, ...)

Toute CLI d'IA qui lit la demande sur l'entrée standard et répond sur la sortie peut servir de critique : `GEMINI_BACKEND=commande`, et la variable d'environnement `LLM_COUNCIL_COMMANDE`, par exemple `codex exec -` ou `opencode run`. Mets `{consigne}` dans la commande si la CLI veut la demande en argument.

## 3 bis. Comptes Gemini CLI (Workspace / Vertex seulement)

Les sections ci-dessous valent pour Gemini CLI avec un compte d'établissement ou Vertex ; un compte perso n'y marche plus.


Chaque compte a son propre profil, rangé dans `~/.llm-council/comptes/<nom>`. Les scripts sont dans le dossier du plugin :

- Mac / Linux / PowerShell : `~/.claude/plugins/data/tk-llm-peer-review/current/scripts`
- Invite de commandes Windows (cmd) : `%USERPROFILE%\.claude\plugins\data\tk-llm-peer-review\current\scripts`

Dans la suite, `<scripts>` désigne ce dossier.

```
node <scripts>/comptes-gemini.js ajouter perso
```

Gemini CLI s'ouvre : choisis **Login with Google**, connecte-toi avec ton compte perso dans le navigateur, attends le message de bienvenue, puis tape `/quit`. Recommence pour le second compte :

```
node <scripts>/comptes-gemini.js ajouter edu
```

Vérifie :

```
node <scripts>/comptes-gemini.js lister
node <scripts>/comptes-gemini.js tester
```

Enfin, dans le fichier `.env.local` à la racine de ton projet (créé par `/tk:setup`), ajoute :

```
GEMINI_BACKEND=abonnement
GEMINI_COMPTES=perso,edu
```

L'ordre compte : `perso` d'abord, `edu` quand le quota de `perso` est épuisé ou qu'il n'est plus connecté.

### Compte edu

Les comptes Google d'établissement (Google Workspace for Education) marchent parfois tels quels, parfois non :

- **« Gemini n'est pas activé pour ce compte »** : l'administrateur de ton école l'a désactivé. Rien à faire de ton côté, garde `perso` seul.
- **Message qui parle de `GOOGLE_CLOUD_PROJECT`** : les comptes Workspace demandent un projet Google Cloud. Crée-en un sur console.cloud.google.com avec ce compte (gratuit), active l'API « Gemini for Google Cloud », puis rattache-le au compte, et à lui seul :
  ```
  node <scripts>/comptes-gemini.js projet edu ton-id-de-projet
  ```

### Plutôt une clé API ?

Mets `GEMINI_API_KEY=...` dans `.env.local` et retire `GEMINI_BACKEND=abonnement` : la clé est alors utilisée (paiement à l'usage, voir [API-KEYS.md](../API-KEYS.md)). Sans clé, l'abonnement est utilisé dès que `GEMINI_COMPTES` est rempli.

## 4. Utiliser

### Un modèle 3D : `/tk:critique-3d`

Dans Claude Code : `/tk:critique-3d`, puis décris ce que tu veux (« une chaise low-poly pour un jeu, 1 m de haut, moins de 2 000 triangles »). Claude :

1. construit ou ouvre le modèle,
2. le rend en images : face, dos, gauche, droite, dessus, trois-quarts, plus une vue filaire,
3. regarde les images lui-même,
4. les envoie à Gemini, qui critique ce qu'il voit,
5. trie la critique (vrai problème / goût / faux), corrige, re-rend,
6. recommence, 2 tours par défaut et 4 au maximum, puis te fait le bilan.

Formats : `.glb .gltf .obj .stl .ply .fbx` (rendus dans Chrome avec three.js), `.blend` et scripts Blender `.py` (rendus avec Blender). Pour une scène three.js dans une page web, le plus fiable est de l'exporter en `.glb`.

Rendu à la main :

```
node <scripts>/render-3d.js mon-modele.glb --out rendus --filaire
node <scripts>/render-3d.js scene.py --moteur blender --taille 1500
```

### Un document ou un pitch : `/tk:critique-doc`

`/tk:critique-doc`, puis donne le fichier (.md, .docx, .pptx, .pdf) ou colle le texte, et dis pour qui c'est. Gemini joue l'éditeur exigeant (document) ou le jury d'investisseurs (pitch), Claude trie et réécrit. Il n'invente jamais de chiffres : il écrit `[à compléter]` là où une preuve manque.

### Du code ou un plan : `/tk:ask-gemini`

Débat jusqu'à 3 tours sur un plan, du code, une branche, un doc, un pitch ou de la 3D, avec un verdict à la fin : points d'accord, désaccords, actions classées par gravité.

## 5. Dépannage

| Message | Solution |
|---|---|
| `Commande "gemini" introuvable` | `npm install -g @google/gemini-cli`, puis rouvre le terminal |
| `Compte "perso" non connecté` | `node <scripts>/comptes-gemini.js ajouter perso` |
| `quota épuisé` sur tous les comptes | Attends la remise à zéro du quota (souvent le lendemain), ou ajoute un compte |
| `Aucun navigateur Chrome/Edge trouvé` | Installe Chrome, ou crée la variable d'environnement `CHROME_PATH` vers chrome.exe (voir plus bas) |
| `playwright-core manque` | Dans `<scripts>/..`, lance `npm install` |
| `three.js non trouvé en local` | Simple info : three.js est chargé depuis internet. Hors ligne, lance `npm install three` dans `<scripts>/..` |
| `Blender introuvable` | Installe Blender, ou crée la variable d'environnement `BLENDER_PATH` vers blender.exe |
| `Rendu impossible : Le modèle est vide` | Le fichier n'a aucune géométrie visible : exporte à nouveau en cochant les objets |

Les réglages (`GEMINI_BACKEND`, `GEMINI_COMPTES`, `GEMINI_CLI_MODEL`, `GEMINI_CLI_TIMEOUT_MS`, `REPONSE_LANGUE`) se mettent dans `.env.local`. Les chemins de programmes (`CHROME_PATH`, `BLENDER_PATH`, `GEMINI_CLI_COMMANDE`, `GEMINI_COMPTES_DIR`, `THREE_DIR`) ne sont **jamais** lus dans un `.env.local`, par sécurité : un projet cloné ne doit pas pouvoir choisir quel programme tourne sur ta machine. Crée-les comme vraies variables d'environnement :

- Windows (PowerShell) : `setx CHROME_PATH "C:\Program Files\Google\Chrome\Application\chrome.exe"`, puis rouvre le terminal et Claude Code.
- Mac / Linux : ajoute `export BLENDER_PATH=/Applications/Blender.app/Contents/MacOS/Blender` à ton `~/.zshrc` ou `~/.bashrc`.

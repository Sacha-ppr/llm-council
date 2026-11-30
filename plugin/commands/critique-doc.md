---
description: "Critique Doc - faire critiquer un document ou un pitch par Gemini"
allowed-tools:
  - "Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/ask-gemini.js *)"
  - "Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/ask-gemini.js)"
---
# Critique Doc - faire critiquer un document ou un pitch par Gemini

**Use this when:** You want a second opinion from Gemini on a text: a document, a README, a report, a cover letter, a pitch script or a deck outline, then an improved version.
**Don't use this when:** You want a review of code or a plan (use `/tk:ask-gemini`), or of a 3D model (use `/tk:critique-3d`).

You are the author. Gemini is the critic: an editor for a document, a demanding jury for a pitch. You debate, you keep what is right, you rewrite.

Answer the user in French unless they write in another language.

<procedure>

## Step 1: Pin the target

Ask the user, in one message, only what is missing:

> 1. **Le texte** : quel fichier (.md, .txt, .docx, .pptx, .pdf) ou colle-le ici ?
> 2. **Doc ou pitch** ?
> 3. **Pour qui et pour quoi** : le public, et ce que le texte doit obtenir (un oui du jury, un recrutement, une compréhension) ?
> 4. **Contraintes** : durée du pitch, nombre de pages ou de slides, ton.

For a `.docx`, `.pptx` or `.pdf`, extract the text first (slide by slide for a deck, with slide numbers). Write to `/tmp/critique-doc-contexte.md`: the target and constraints at the top, then the text.

## Step 2: Ask Gemini

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/ask-gemini.js review --context-file /tmp/critique-doc-contexte.md --review-type <doc|pitch>
```

For a deck, you can add slide images (exported PNGs) with `--images`, so Gemini also judges the layout.

## Step 3: Debate once, then decide

Sort every point: **à corriger**, **question de goût**, or **faux** (with the passage that shows why). If you disagree with an important point, write your answer under `## Claude:` at the end of a debate file `/tmp/critique-doc-debat.md` (start it with Gemini's review), then:

```bash
node ${CLAUDE_PLUGIN_ROOT}/scripts/ask-gemini.js respond --context-file /tmp/critique-doc-contexte.md --debate-file /tmp/critique-doc-debat.md
```

One extra round at most. Then decide.

## Step 4: Rewrite

Show the user the sorted points in a short table, then the improved version. Change only what a point justified; keep the user's voice. Never invent facts, figures or quotes to make a pitch stronger: write `[à compléter]` where proof is missing. Edit the original file in its own format only if the user asks; otherwise give the new version next to it.

</procedure>

Static site built with [Inrō](https://github.com/w3done/inro): Pug pages, CSS and TypeScript in `src/`, compiled to `dist/`.

## Skills

- **Always** load `.agents/skills/modern-web-guidance` before any HTML, Pug, CSS or client-side TypeScript change. Search and retrieve guides first; don't write from memory.
- Use `.agents/skills/inro` for project layout, pages, assets, build, CLI and deployment questions.

## Tools

Use Node.js 24+ and this project's package manager. Run scripts via `<manager> run <script>`:

{{scripts}}
- Stop `dev` before `build`. `build` does not type-check; run `check-types` separately.
- Run `icons` after replacing `public/favicon.svg`.

## Rules

- Edit `src/` and `public/`; never edit `dist/` or `.cache/`.
- Prefer platform HTML, CSS and JS over libraries. Keep pages fast, accessible and usable without JavaScript where possible.
- Browser support: Baseline Widely available. Newer features need the fallback from the guide.
- Keep page metadata and `public/manifest.webmanifest` accurate.

## Guardrails

- Ask before adding dependencies, changing tooling or deleting files.
- Never commit, push, deploy or publish unless asked.
- Never commit secrets or `.env` files.
- Before handoff, run `check-types`, `build`{{checks}}. Report anything skipped or failing.

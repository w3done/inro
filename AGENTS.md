# Landpack repository rules

## Boundaries

- Keep the compiler independent of the Riga demo. The private demo must use the installed `@webdone/landpack` workspace dependency (`*`) and binary, never compiler source imports. The GitHub owner `w3done` is not the npm scope.
- Preserve zero-config use for a single page. Optional optimizations must not make browser, Lighthouse or Python installations mandatory for ordinary builds. Keep browser-free behavior covered by tests.
- Keep page scripts and third-party requests blocked during build measurements. Do not equate static coverage with runtime behavior, remove unobserved interaction styles or silently enable service workers or font modification.
- Treat output as replaceable. Fix generators, not generated files. Preserve the last successful site after compiler errors and keep development reload code out of production output.

## Change flow

- Use English for project prose, diagnostics and fixtures. Retain proper names and intentional Unicode coverage. Never assume the compiler license grants rights to redistribute or modify demo assets.
- Declare dependencies and types in the consuming workspace. Extend shared compiler settings; keep lint and format policies at the root. Use explicit return types on public exports and preserve the packaged ESM and declaration entry points.
- Register CLI actions once for both the picker and named commands. When behavior changes, align API defaults, CLI help, user documentation and the [consumer skill](.agents/skills/landpack/SKILL.md). Keep that skill usable outside this checkout.
- Check local skills before changing stack tooling. For a new dependency or tool, search with `npx skills find <technology>`, review the source, then vendor a suitable skill with `npx skills add <owner>/<repo> -s <skill> -y`. Keep vendored skills and their lockfile together; review `npx skills update -y` changes. Don't register first-party skills as remote downloads.
- Follow the [contributor checks](docs/contributing.md#verify-a-change) before handoff. Add a focused regression for changed behavior. Force fresh browser tasks after browser availability changes. Report skipped checks and verify the packed consumer, not just workspace resolution.

## Releases

- Target `master`. Include a Changeset for release-worthy compiler changes; keep the root and demo private. Follow the [release flow](docs/contributing.md#versioning-and-publication) and keep versioning separate from publishing.
- Don't change access, publishing gates, credentials or release versions without explicit approval. Treat manual publishing as a real release, not a validation command. Never commit, tag, push or publish unless requested.

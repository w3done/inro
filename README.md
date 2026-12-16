# Inrō

Inrō turns **an HTML or Pug home page**, its linked pages and their local assets into a directory you can upload to a static host. No configuration file, client framework or server runtime is required.

This repository holds the compiler and the project docs. **To use Inrō in your own site, read the [package guide](packages/inro/README.md).**

[Package guide](packages/inro/README.md) · [Optimizations](docs/optimizations.md) · [Deployment](docs/deployment.md) · [Contributing](docs/contributing.md) · [Agent skill](.agents/skills/inro/SKILL.md)

Upgrading an existing project? See the [migration guide](docs/migration.md).

## Repository layout

| Path                   | Contents                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `packages/inro/`       | The published `@webdone/inro` compiler, CLI and Node.js API. [Guide](packages/inro/README.md)                             |
| `docs/`                | [Optimizations](docs/optimizations.md), [deployment](docs/deployment.md) and [contributing](docs/contributing.md) guides. |
| `.agents/skills/inro/` | Consumer [agent skill](.agents/skills/inro/SKILL.md) to copy into a site's `.agents/skills/`.                             |
| `AGENTS.md`            | [Repository guidelines](AGENTS.md) for work on the compiler itself.                                                       |

## Where to go next

- [Package guide](packages/inro/README.md): quick start, project layout, linked pages, CLI, build optimizations and Node.js API.
- [Optimizations](docs/optimizations.md): every change a build makes, with examples and web.dev references.
- [Deployment and troubleshooting](docs/deployment.md): static hosting, cache headers, offline updates, fonts and audits.
- [Contributing and releasing](docs/contributing.md): workspace commands, compiler boundaries, tests and Changesets.
- [Changelog](packages/inro/CHANGELOG.md) and [MIT license](packages/inro/LICENSE).

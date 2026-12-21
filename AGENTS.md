# Codex guide for Arm SDS

This repository builds the Arm SDS extension for VS Code. Follow the
[contribution guide](CONTRIBUTING.md) and the [specification map](docs/specification/OVERVIEW.md).

## Development workflow

1. Check `git status --short --branch`. Review staged and unstaged changes before editing.
   Preserve existing work and keep unrelated files out of the change.
2. Read the relevant specification and tests. Check [GitHub Issues](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/issues)
   when current behavior differs from the specification.
3. Identify the expected result. For a bug, reproduce it and add a regression test where practical.
4. Make the smallest complete change. Update affected tests, documentation and cross-references.
5. Run the applicable checks below. Review the final diff and report results, skipped checks and risks.
   Stage, commit, push or open a pull request only when requested.

## Repository boundaries

| Area | Responsibility |
| --- | --- |
| `src/extension.ts`, `src/commands/`, `src/config/`, `src/controller/`, `src/providers/` | Extension activation, commands, configuration, SDSIO and the VS Code sidebar. Keep command IDs and settings compatible. |
| `src/viewer/` | Host one CMSIS Timeline UI control in the SDS Data view. Manage editor sessions, native dialogs, restoration and cleanup. |
| `src/sds/`, `src/backend/` | Discover recordings, decode and validate data, serve timeline requests and export reports. Keep VS Code APIs out of the worker and adapter. |
| `test/unit/`, `test/e2e/` | Test behavior with Vitest and browser integration with Playwright. Use temporary copies for tests that modify recordings. |
| `scripts/`, `.github/workflows/` | Build, dependency verification, packaging and CI. Keep supported platforms in sync. |

CMSIS Timeline UI owns rendering and interaction. Use its public interfaces.
Track implementation gaps in [GitHub issue #302](https://github.com/Open-CMSIS-Pack/vscode-cmsis-sds/issues/302) or related issues.
Keep the downloaded UI and pinned
report runtime intact. For dependency updates, review provenance, hashes, lockfile and license notices together.
Never bypass an integrity check.

Keep recordings and metadata read-only during viewing. Keep credentials, binding tokens and private
recordings out of logs, fixtures and exports. Use `.work/` for scratch files.
Do not hand-edit generated bundles, downloaded tools or installed dependencies.

## Coding conventions

- Follow [TypeScript settings](tsconfig.json) and [ESLint rules](eslint.config.cjs).
  Use four spaces, single quotes and semicolons. Match filename case exactly.
- Keep strict typing. Omit absent optional properties unless their type explicitly permits `undefined`.
- Use portable path handling. Dispose listeners, workers and file handles on cancellation and close.
- Follow existing license headers. For fully AI-generated code files, include `// generated with AI`
  near the top as described in the contribution guide.
- Use **SDS Data view** for the editor and **CMSIS Timeline UI** for the embedded control.
  Keep requirements concise. Link shared specifications instead of repeating them.

## Setup

Use the Node.js and npm versions in [package.json](package.json).
On a clean checkout, run `npm run setup`. It verifies the pinned Timeline UI package before
`npm ci` resolves the local dependency. For browser tests, install Chromium once with
`npx playwright install chromium --only-shell`.

## Mandatory verification

Apply every relevant row. Run focused tests during development, then the required checks before handoff.

| Change | Required checks |
| --- | --- |
| All changes | Inspect `git status --short`, `git diff` and `git diff --cached`. Review new files separately. Run `git diff --check` and `git diff --cached --check`. |
| Markdown | Run `npx markdownlint -c .github/markdownlint.jsonc <changed-files>`. Verify local links, heading anchors and any diagrams. |
| Extension or backend code | Run `npm run lint`, `npm run compile` and `npm run test:unit`. Run `npm run copyright:check` for TypeScript source changes. |
| Build scripts or toolbox | Run `npm run compile:scripts`, `npm run lint` and the affected unit tests. Verify target-specific behavior on the relevant platform. |
| Viewer, timeline protocol, media or exports | Run `npm run test:e2e`. Check affected acceptance and visual cases in the [test specification](docs/specification/TEST_SPECIFICATION.md). |
| Performance-sensitive changes | Run `npx tsx scripts/benchmark-system-analyzer.ts` on comparable builds. Record the environment and compare results using the test specification. |
| Dependencies or packaging | Verify clean setup, run `npm run build` and `npm run package`, then inspect the VSIX. Follow the [packaged checks](docs/specification/TEST_SPECIFICATION.md#packaged-integration-checks). |

Browser tests do not exercise VS Code editor restoration or remote forwarding.
Verify affected host behavior in an installed extension. For offline reports, reopen the HTML
without network access or source files. If a check is blocked, state why and what remains unverified.

<!-- cmsis-developer-assistant:rules:begin -->
<!-- Managed by the CMSIS Developer Assistant extension; edits between these markers are replaced. To take the rules out, uncheck this file in "CMSIS Developer Assistant: Configure Agent", or delete the block with its markers. -->
## CMSIS Developer Assistant tool rules

These rules cover Arm Cortex-M targets of the CMSIS Debugger (`gdbtarget` launch configurations, CMSIS solutions). A host program or a board of another toolchain is not covered: use your usual tools there. For a covered target only the user lifts a rule, by asking for the specific command.

- Talk to the board only through the cmsis-developer-assistant MCP tools: never run `pyocd`, `gdb`, `JLinkExe`, `JLinkGDBServer` or `openocd` against it from a shell, and never install pyOCD.
- Build, load, erase, run and debug with `cmsis_action`; program with `flash`. Run `cbuild`, `csolution` or `cpackget` in a shell only when the user asks or a procedure from `knowledge_get` or a CMSIS skill names it.
- Serial I/O only through the `serial_*` tools, not `screen`, PuTTY, a read of the port or a serial script.
- Manuals, datasheets and register meanings through the documentation tools; use the web only to find a PDF URL for `fetch_doc`, and never read a PDF into your context.
- Firmware symbol, section, memory-usage and build-log questions through the build-artefact tools, not `nm`, `size` or a grep of the map file.
- When a call fails twice the same way, follow the hints of `get_session_status` and `get_recent_problems`, never a shell command; a value GDB cannot read is an answer, not a failure. Leave the target running when you finish, and ask the user only for what no tool can do.
<!-- cmsis-developer-assistant:rules:end -->

# AGENTS.md

## Development principles

This repository follows specification-driven, agentic software development.
All implementation code and automated tests are generated and maintained
by AI coding agents.

Engineers define requirements, review specifications, make architectural
decisions and approve results.

- Treat the specification as the authoritative source of product behavior.
- Follow established repository conventions.
- Keep solutions simple, maintainable and testable.
- Avoid unnecessary abstractions and dependencies.
- Follow the DRY principle for code, specifications and documentation.
- Never silently introduce new product behavior.

## Specification

Start with [Specification Overview](docs/specification/OVERVIEW.md).
Read the specifications relevant to the requested change.

The specification defines the intended behavior. Existing implementation
code may be incomplete or incorrect.

- Identify missing, ambiguous or conflicting requirements.
- Propose specification changes before implementing new functionality.
- Obtain agreement on changes affecting product behavior or architecture.
- Do not modify requirements to accommodate implementation limitations.
- Keep specifications independent of implementation status and history.
- Reference external specifications instead of duplicating their content.

Bug fixes that restore specified behavior do not require a specification
change.

## Architecture

Maintain the separation of responsibilities between repositories.

### vscode-cmsis-sds

Owns:

- VS Code extension integration and lifecycle.
- SDS file handling, decoding and indexing.
- SDS metadata and configuration.
- SDS-specific presentation and behavior.
- Mapping SDS data to the Timeline UI interface.

### cmsis-timeline-ui

Owns:

- Generic timeline visualization and rendering.
- Navigation, zooming, selection and cursors.
- Shared interaction behavior.
- Generic viewer and backend interfaces.

Use only the documented public interfaces of cmsis-timeline-ui.
Do not duplicate viewer functionality or depend on internal implementation
details.

### SDS-Framework

Defines the SDS file formats, metadata and SDSIO concepts.
Refer to the upstream documentation for these definitions.

## Cross-repository development

The cmsis-timeline-ui repository may be available as a sibling directory
at ../cmsis-timeline-ui.

- Read its AGENTS.md before making changes.
- Implement generic viewer functionality in cmsis-timeline-ui.
- Implement SDS-specific functionality in vscode-cmsis-sds.
- Verify changes independently in each affected repository.
- Verify integration using a locally built package when necessary.
- Keep released dependencies pinned to reproducible versions.
- Do not commit local dependency paths.

## Development workflow

Follow these steps for every feature, enhancement and bug fix.

1. Understand
   - Read the relevant specifications, implementation and tests.
   - Identify missing functionality, ambiguities and conflicting requirements.
   - Identify affected components and dependencies.

2. Specify
   - Identify required specification changes.
   - Define acceptance criteria and verification methods.
   - Resolve open product and architecture decisions before coding.

3. Plan
   - Document the scope, dependencies, implementation steps, acceptance
     criteria and verification methods.
   - Divide larger changes into independently reviewable steps.
   - Identify affected files, interfaces and regression risks.
   - Obtain user approval of the plan before starting implementation.
     Reuse an approved plan when the requested scope is unchanged.

4. Create or update a GitHub issue
   - Record the approved plan in an existing issue or create one.
   - Track implementation progress and defects in GitHub Issues.
   - Update specifications only when agreed requirements change.

5. Prepare the branch and tests
   - Create a dedicated branch from the latest `main`.
   - Create or update automated tests based on the specification.
   - For bug fixes, reproduce the defect with a regression test
     where practical.

6. Implement
   - Stay within the approved scope.
   - Implement the smallest complete change satisfying the requirements.
   - Preserve unrelated functionality.
   - Avoid unrelated refactoring.

7. Verify
   - Build the affected components.
   - Run relevant automated tests and static analysis.
   - Verify acceptance criteria against the specification.
   - Investigate failures and iterate until resolved.

8. Review
   - Review the complete change against the specification.
   - Check for unintended behavior and unnecessary complexity.
   - Report verification results and remaining limitations.

9. Create a pull request
   - Commit and push the changes. Open a pull request linked to the issue.
   - Describe the changes, verification results and remaining limitations.
   - Use `Closes #<issue>` when the PR fulfills all acceptance criteria.
     Use `Part of #<issue>` for partial implementations.
   - Never merge a pull request without explicit user approval.

10. Update the GitHub issue after opening the pull request
    - Link the PR and mark completed steps.
    - Record remaining work, limitations and unresolved decisions.
    - Keep the issue open until all acceptance criteria are met and the
      corresponding changes are merged.

After plan approval, proceed autonomously through the issue update.
Pause if a new product or architecture decision, scope change or
unresolved ambiguity requires user input.

## Testing

Tests shall verify observable behavior defined by the specification.

- Maintain unit tests for decoding, timing and data processing.
- Maintain integration tests for component interfaces.
- Maintain end-to-end tests for VS Code workflows.
- Use visual regression tests for rendering and layout.
- Use reproducible reference datasets with known expected results.
- Cover malformed input, missing metadata and incomplete recordings.
- Verify performance and resource consumption for large recordings.

Do not weaken tests, remove assertions or update reference results
solely to make a failing test pass.

A passing test suite does not establish compliance with requirements
that are not covered by tests.

## Performance and robustness

- Keep the VS Code extension host responsive.
- Avoid blocking operations and unnecessary data copies.
- Avoid loading entire recordings into memory.
- Support cancellation of long-running operations.
- Release resources when recordings or editors are closed.
- Treat recordings and metadata as untrusted input.
- Preserve original recording files unless modification is explicitly
  requested.

## Build and verification

Use the repository-provided scripts.

- npm run setup       — install dependencies
- npm run test:unit   — run unit tests
- npm run test:e2e    — run end-to-end tests
- npm run test        — run the complete test suite

Consult package.json and the CI workflows for additional checks
and prerequisites.

Never claim that a check passed if it was not executed.

## Definition of done

A task is complete when:

- The agreed specification is satisfied.
- Relevant automated tests exist and pass.
- Existing functionality has been preserved.
- Required build and quality checks pass.
- Documentation is consistent with the implemented behavior.
- Remaining limitations and unverified requirements are disclosed.
- For implementation tasks, a linked pull request has been opened and
  the GitHub issue updated afterward.

## Completion report

Provide a concise summary containing:

- Changes implemented.
- Links to the issue and pull request for implementation tasks.
- Specifications affected.
- Tests executed and results.
- Known limitations or unresolved issues.
- Any required changes in related repositories.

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

For each development task:

1. Understand
   - Read the relevant specifications and existing tests.
   - Identify affected components and dependencies.

2. Specify
   - Identify required specification changes.
   - Define acceptance criteria and verification methods.
   - Resolve open product and architecture decisions before coding.

3. Plan
   - Divide larger changes into independently verifiable steps.
   - Identify affected files, interfaces and regression risks.

4. Test
   - Create or update automated tests based on the specification.
   - For bug fixes, reproduce the defect with a regression test
     where practical.

5. Implement
   - Implement the smallest complete change satisfying the requirements.
   - Preserve unrelated functionality.
   - Avoid unrelated refactoring.

6. Verify
   - Build the affected components.
   - Run relevant automated tests and static analysis.
   - Verify acceptance criteria against the specification.
   - Investigate failures and iterate until resolved.

7. Review
   - Review the complete change against the specification.
   - Check for unintended behavior and unnecessary complexity.
   - Report verification results and remaining limitations.

Proceed autonomously through these steps unless a product decision,
architectural decision or unresolved ambiguity requires human input.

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

## Completion report

Provide a concise summary containing:

- Changes implemented.
- Specifications affected.
- Tests executed and results.
- Known limitations or unresolved issues.
- Any required changes in related repositories.

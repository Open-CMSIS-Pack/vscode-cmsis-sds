# Standalone System Analyzer embedding

This is an ordinary Node/browser application using the installed `cmsis-timeline-ui` package and the generic RPC controller. It imports no VS Code API, SDS adapter, extension command, or workspace setting. The small example adapter supplies two synthetic recordings; each viewer has its own authorized signal assignment and session.

From this repository after installing locked dependencies:

```sh
npm run compile:webviews
node examples/system-analyzer/server.cjs
```

Open the loopback address printed by the application. Resize the browser, navigate either graph, and close either viewer independently. Closing a view disposes the public UI instance and revokes its backend binding. Stop the application with Ctrl+C to close the HTTP listener, worker, and remaining sessions. This example is a single application session: reopening its URL after revoking a binding requires restarting the example.

## Use outside this repository

Create a separate application directory containing:

- This example's `server.cjs` and `source.cjs`.
- The bundled generic `controller.js` and `worker.js` from `out/system-analyzer/backend`, together in a `runtime` directory. The SDS adapter is unnecessary.
- `LICENSE`, `THIRD_PARTY_NOTICES.txt`, and `WS-LICENSE` from `out/system-analyzer`.
- An installed copy of the approved UI package archive, retaining its package notices and Codicons font.

```sh
npm install /path/to/cmsis-timeline-ui-0.2.0.tgz
node server.cjs ./runtime
```

The server resolves UI assets through public package exports. It serves only an explicit asset allowlist, binds to loopback, uses a restrictive content policy, and requires the corresponding binding token for view revocation. It does not implement an internet-facing hosting or user-authentication service. The UI package remains a private pinned archive under the current distribution policy; obtain redistribution approval before sharing it.

The browser uses only `ViewerUI.GetApiVersion()`, `ViewerUI.mount(...)`, and `viewer.dispose()`. It supplies a container and binding for each view; the shared UI owns rendering, navigation, and resizing. The example demonstrates numeric embedding. Separate suites cover inline media, action gating, portable reports and installed VS Code; this example focuses on independent numeric embedding.

## Acceptance test

```sh
npm run test:e2e -- system-analyzer-embedding.spec.ts
```

The test copies the example, generic runtime, UI package, and notices to an isolated temporary application directory. It verifies distinct assignments, binary graph responses, resizing, independent navigation, disposal, binding revocation, and listener cleanup. Browser getters fail immediately if the UI accesses `acquireVsCodeApi`, `require`, or `process`. No SDS adapter or extension runtime is copied into the application.

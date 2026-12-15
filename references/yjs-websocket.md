Source URL(s): https://docs.yjs.dev/ , https://docs.yjs.dev/ecosystem/connection-provider/y-websocket , https://github.com/yjs/y-websocket-server
Retrieval date: 2026-12-15
Library / Spec version: Yjs v13.x (`yjs`, `y-websocket`, `@y/websocket-server`)
Verified: yes

# Yjs & `y-websocket` Reference (M7 Stretch)

## 1. Architecture & Compatibility

- Production-stable `y-websocket` and `@y/websocket-server` target **Yjs v13** (stay on v13 rather than experimental v14 branches).
- `SyncStrategy` interface (defined in M1/M3) separates `PollingSync` (v1) from `YjsSync` (M7) without rewriting editor state orchestration.

## 2. Document Updates vs Ephemeral Awareness

- **`Y.Doc` updates**: CRDT binary document updates synced across all clients in a pad room and persisted in PostgreSQL (`yjs_state` bytea column).
- **Awareness (`y-protocols/awareness`)**: Ephemeral presence state (active user count, cursor selection, display color). Awareness is **not** persisted to the database and expires automatically on disconnect.

## 3. Server-Side Persistence Hook (`setPersistence`)

- `@y/websocket-server` exposes `setPersistence({ bindState, writeState })`:
  - `bindState(docName, ydoc)`: Loads persisted binary `yjs_state` from PostgreSQL (normalized `docName`), applies `Y.applyUpdate(ydoc, state)`, and subscribes to `ydoc.on('update', ...)` (or debounced flush / `writeState` on room close).
  - Combine with Redis Pub/Sub for horizontal scaling across multiple Fastify WebSocket nodes.
- Security rule: Normalize and validate `docName` with `PathNormalizer` before room admission; reject reserved prefixes and enforce per-message byte caps.

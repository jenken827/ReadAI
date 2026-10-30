# @readai/cli

`@readai/cli` is the local command and MCP entry point for external AI access to ReadAny.

Current phase:

- `readai --version`
- `readai doctor`
- `readai install`
- `readai uninstall`
- `readai skill install`
- `readai skill uninstall`
- `readai skill status`
- `readai tools list`
- `readai books list`
- `readai books search`
- `readai book get`
- `readai chapters list`
- `readai chapter get`
- `readai notes search`
- `readai highlights search`
- `readai rag search --book <book-id>`
- `readai mcp serve --profile readonly`

Current MCP tools:

```text
books.list
books.search
books.get
chapters.list
chapters.get
notes.search
highlights.search
rag.search
```

Development:

```bash
pnpm --filter @readai/cli dev -- --version
pnpm --filter @readai/cli check
pnpm --filter @readai/cli test
pnpm --filter @readai/cli build
```

Design docs live in `docs/readai-cli`.

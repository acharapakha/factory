# Factory client contract

Install the `factory-client-<version>.tgz` asset from a `client-v<version>` GitHub release. The package exports `@acharapakha/factory-client/sdk` for HTTP and `@acharapakha/factory-client/words` for shared display text. Both are ES modules with TypeScript declarations. The JSON files can be imported by their path.

- `http/openapi.public.v1.json` describes the public HTTP API.
- `words/words.json` holds the shared vocabulary. `words/Words.swift` is the generated Swift source.
- `cases/words.json` and `cases/board.json` are the shared wording and board cases.
- `examples/<family>/<Name>/` contains valid HTTP fixtures. Each file retains its `value` envelope and optional `projectId`.

The package major follows the HTTP major. A change to the HTTP document, except its explanations, and a new word use a minor version. Other wording and new examples use a patch. Removing a word or a placeholder requires a new major. CI compares each change with the last released package, so changes between two releases share one version.

To build from the engine checkout, run `pnpm --filter @acharapakha/factory-contracts client-package build <output-folder>`. To prepare a new version, describe it in `client/CHANGES.md` and set it in `client-release.json`, both in the contracts package. To release it, start the workflow "release client" on `main`.

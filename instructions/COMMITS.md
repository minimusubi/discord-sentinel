# Commit message guidance

Read this file when preparing a commit message.

Make small, coherent commits that each cover a generally complete change. Build and compilation checks are optional for individual commits; run the relevant acceptance checks on the integrated result before handoff.

Use the Angular commit format `type(scope): summary`. Scope is optional. Use `build`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, or `test`; start the summary with a lowercase imperative verb and omit the trailing period.

Separate the body from the header with a blank line. The body is required except for `docs` and must explain why in at least 20 characters. Add an optional footer for breaking changes, deprecations, or issue and pull request references. For a revert, use `revert: <original header>` and include the reverted SHA and reason in the body.

See [Angular commit message guidelines](https://github.com/angular/angular/blob/main/contributing-docs/commit-message-guidelines.md).

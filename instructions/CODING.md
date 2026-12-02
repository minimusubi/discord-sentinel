# Coding guidance

Read this file when writing or reviewing code.

- Prioritize readable, maintainable code. Use descriptive names for files, identifiers, and arguments. Avoid single-letter identifiers and unfamiliar abbreviations; use established abbreviations such as `URL`, `HTML`, and `HTTP` where appropriate.
- Keep pages, layouts, components, and composables focused. Extract reusable UI or well-defined sections while preserving meaningful structure in the page. Avoid wrappers that simply mirror a page. Split files when it improves clarity, organization, or reuse; revisit components that become difficult to navigate as they grow.
- Use modern, idiomatic JavaScript, TypeScript, and Vue 3 conventions. Prefer template literals when they read better than concatenation, and single quotes unless double quotes improve readability or avoid escaping.
- Favor self-documenting code over comments. Add comments for intent, non-obvious behavior, or important context the code cannot express clearly.

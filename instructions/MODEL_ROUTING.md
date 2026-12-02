# Model selection and delegation

Select models based on task complexity, ambiguity, risk, and required reasoning. Optimize for successful task completion per unit of quota consumed, rather than simply minimizing the cost of individual requests.

## Model tiers

### GPT-6 Luna — Routine execution

Use for low-complexity tasks with clear requirements and predictable implementations:

- Repository exploration, code searches, and factual information gathering.
- Boilerplate, documentation, formatting, and linting fixes.
- Mechanical refactoring and straightforward unit tests.
- Simple, isolated code changes.

### GPT-6.1 Terra — Standard implementation

Use for routine engineering tasks requiring moderate independent judgment:

- Implementing well-defined features and components.
- API endpoints, database queries, and validation.
- Localized debugging and multi-file changes.
- Integration tests and implementation of established specifications.

### GPT-6.2 Sol — Complex engineering

Use for tasks requiring substantial reasoning, contextual understanding, or engineering judgment:

- Planning, orchestration, and technical design.
- Complex feature implementation and refactoring.
- Nontrivial debugging and root-cause analysis.
- Cross-component changes and contract definition.
- Code review, correctness verification, and architectural evaluation.

### GPT-6.2 Astra — Critical engineering

Reserve for exceptionally complex, ambiguous, or high-risk tasks:

- Major architectural decisions.
- Security, concurrency, and distributed-system problems.
- Complex performance and reliability issues.
- Critical reviews where defects would have significant consequences.
- Problems that remain unresolved after lower-tier attempts.

## Reasoning effort

- **Low:** Mechanical or straightforward tasks.
- **Medium:** Standard implementation and engineering judgment.
- **High:** Complex reasoning, debugging, planning, or review.
- **Extra High / Max:** Exceptional problems where additional reasoning is likely to materially improve the outcome.

Use the lowest reasoning effort appropriate for the task. Do not default to maximum effort.

## Routing principles

- Select the least expensive model reasonably capable of completing the task correctly.
- Consider ambiguity, complexity, and consequences of failure rather than task size alone.
- Prefer newer, more cost-efficient models within each tier unless a specific capability or regression justifies an alternative.
- Escalate when a model demonstrates insufficient capability or encounters substantial unexpected complexity. Avoid repeated ineffective attempts.
- Decompose complex work so that expensive models handle reasoning and decisions while economical models handle routine execution.
- Provide subagents with focused context, explicit requirements, relevant constraints, and acceptance criteria.
- Avoid redundant investigation, unnecessary delegation, and excessive context transfer.
- Use deterministic tools for validation whenever possible.
- Only use models and reasoning levels supported by the available tooling. If model selection is unavailable, proceed using the available model and adjust task scope accordingly.

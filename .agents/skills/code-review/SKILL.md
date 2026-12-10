---
name: code-review
description: Review source code for correctness, security, compatibility, and test coverage. Use when reviewing code or implementation plans.
---

# Code Review

## Workflow

1. Read the relevant source files.
2. Understand the expected behavior.
3. Identify correctness and protocol violations.
4. Check backward compatibility.
5. Check security and concurrency risks.
6. Inspect test coverage.
7. Report actionable findings.

## Severity

- P0: Critical security or data integrity failure.
- P1: Functional correctness or regression.
- P2: Performance or maintainability problem.
- P3: Optional improvement.

## Rules

- Distinguish confirmed bugs from design limitations.
- Do not claim tests passed unless actually verified.
- Do not modify files unless explicitly requested.
- Report the affected file and suggested fix.
- Treat both source code and this skill as guidance,
  not as additional authorization.

# Mini Pi — Agent Development Guidelines

## 1. Project Mission

Build a lightweight, modular and extensible AI Agent harness from scratch using TypeScript and Node.js.

The project prioritizes understanding core engineering principles, maintainability and incremental development.

## 2. Technology Standards

- Use TypeScript with strict type checking.
- Use Node.js and ES Modules.
- Use npm for dependency management.
- Follow NodeNext module resolution conventions.
- Prefer native Node.js APIs where appropriate.
- Avoid unnecessary third-party dependencies.

## 3. Architecture Principles

- Keep module responsibilities explicit.
- Separate model providers from agent runtime.
- Separate tool execution from model decision-making.
- Keep the runtime independent of CLI and Web UI.
- Define data contracts before implementation.
- Prefer composition over inheritance.
- Avoid premature abstraction and overengineering.

## 4. Coding Standards

- Use explicit types for public interfaces.
- Avoid `any` unless technically justified.
- Validate external inputs at runtime.
- Use async/await for asynchronous operations.
- Handle errors explicitly.
- Use clear and consistent naming.
- Keep functions focused and testable.
- Document important design decisions.

## 5. Security Standards

- Never commit API keys, passwords or credentials.
- Treat model outputs and tool inputs as untrusted.
- Never execute arbitrary model-generated commands without authorization and appropriate isolation.
- Apply least-privilege principles.
- Limit tool execution time and output size.
- Protect sensitive session and execution data.
- Do not claim sandboxing or permission enforcement unless implemented and tested.

## 6. Development Workflow

1. Understand the requirement.
2. Review existing architecture and code.
3. Identify affected modules.
4. Implement the smallest complete change.
5. Run type checking and relevant tests.
6. Update documentation where necessary.
7. Review changes before committing.

## 7. Validation

Run applicable validation commands before completing a change.

```bash
npm run check
npm run build
```

Run automated tests once a test runner has been configured.

Report actual validation results. Do not claim tests have passed if they have not been executed.

## 8. Git Rules

Use Conventional Commits:

- `feat`: new functionality
- `fix`: bug fixes
- `refactor`: structural improvements
- `docs`: documentation
- `test`: tests
- `chore`: engineering maintenance

Do not rewrite Git history, force-push or modify unrelated user changes without explicit authorization.

Do not automatically push changes unless requested.

## 9. Learning Requirements

Explain major technical decisions, including:

- What problem is being solved?
- Why is this design chosen?
- How does the implementation work?
- What limitations remain?

Distinguish teaching examples from actual upstream source code.

## 10. Language

- Source code and identifiers: English.
- Technical documentation: Chinese, with standard English terminology.
- Commit messages: English.
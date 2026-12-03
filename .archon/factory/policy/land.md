# Land policy

The owner lets the factory land routine changes by itself, and wants to be asked about anything that changes the factory's own rules, the project's direction, or its dependencies.

## A ready change lands without an ask when all of these hold

- Every CI check (ubuntu and windows) passed at the change's head commit, and it merges cleanly into `main`.
- The check stage approved it with no finding left open. A change that reached the land gate through an ask after its check rounds ran out (take-as-is) does not qualify.
- It touches none of these paths: `.github/`, `.archon/`, `.claude/`, `.agents/`, `direction.md`, `architecture.md`, `engineering.md`, `AGENTS.md`, `CLAUDE.md`, `PRD.md`.
- It adds or upgrades no dependency in `package.json` (and so changes `bun.lock` only by what its own code needs: no new package).
- It changes fewer than about 500 lines in total (added plus removed).

When any of these does not hold, or the facts cannot be read, ask, and say which one failed.

## How a change is merged

As one squashed commit into `main`.

## After it lands

Nothing is waited for. If CI on `main` fails after a landing, file it as an issue for the owner; do not revert by yourself.

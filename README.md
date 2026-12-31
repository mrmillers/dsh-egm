# @yanzhang65535/dsh-egm

An unofficial community [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
(`dsh`) carrier plugin bundling the Apache-2.0
[Elephant-Goldfish Model (EGM)](https://github.com/google/elephant-goldfish-model)
skills, canonical reviewer personas, and document standards.

Zero runtime dependencies. Requires `dsh >=0.4.0-rc.1 <0.5.0-0` and Node.js `>=22`.

## Commands

All 7 upstream EGM skills ship with `disable-model-invocation: true` and are
registered as `{ modelInvocable: false, userInvocable: true }` by default, so
they add **zero idle tokens** to the system prompt and load on demand when
invoked as slash commands:

- `/egm-brainstorm` — interactive ideation + Goldfish review → `concepts_brief.md`
- `/egm-draft` — section-by-section design doc construction → `design_draft.md`
- `/egm-review` — 5-stage sequential Goldfish design review
- `/egm-review-loop` — configurable multi-agent review-and-remediation loop
- `/egm-resolve` — Elephant resolution protocol for Goldfish deficiency reports
- `/egm-bootstrap` — Peanuts & Hay `README.md` contract generation
- `/egm-drift-report` — audit checked-in design docs / READMEs against code

At load time, `lib/index.js` prepends a **DeepSeek Harness (dsh) runtime
notes** block that maps persona/standard paths to this plugin's bundled
`assets/` folder, instructs the coordinator to delegate Goldfish reviewers to
fresh `subagent` calls (never `subagent_fork`), caps waves via
`maxParallelReviewers`, and uses plain-text approval gates.

## Install

```sh
dsh plugin --profile web add @yanzhang65535/dsh-egm
```

Or install directly from GitHub:

```sh
dsh plugin --profile web add github:mrmillers/dsh-egm
```

Restart `dsh` after installing so the bundle patch layer is composed.

## Configuration (optional)

Override the `egm` row in your profile's `cordis.patch.yml`:

```yaml
- id: egm
  config:
    # Maximum concurrent Goldfish subagents per wave (default: 4).
    maxParallelReviewers: 4
    # Set true to expose all 7 skills in the model's catalog for auto-discovery
    # (default: false — slash commands only, zero idle prompt tokens).
    modelInvocable: false
```

Restart `dsh` after changing configuration.

## Isolation note

Goldfish reviewers are launched via `dsh`'s built-in `subagent` tool (fresh,
history-free context — never `subagent_fork`). In `dsh`, subagents inherit
their parent's toolset, so **read-only reviewer behavior is enforced via
persona and runtime instructions** rather than a harness-level tool deny-list.

## Development & upstream sync

Run the unit tests (zero dependencies):

```sh
npm test
```

Refresh the bundled upstream EGM files from a local checkout of
`google/elephant-goldfish-model`:

```sh
./scripts/sync-upstream.sh /path/to/elephant-goldfish-model
```

This copies `LICENSE`, `agents/*.md`, `resources/`, and each skill's `SKILL.md`
(+ `references/` when present) into `assets/`, and records the version and sync
timestamp in `assets/UPSTREAM`.

## License & credits

- `@yanzhang65535/dsh-egm` is licensed under the Apache License, Version 2.0 ([LICENSE](LICENSE)).
- Bundled upstream skills, agents, and standards under `assets/` are from
  [google/elephant-goldfish-model](https://github.com/google/elephant-goldfish-model),
  Copyright 2026 Google LLC, licensed under Apache-2.0. See [NOTICE](NOTICE).

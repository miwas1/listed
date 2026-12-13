# Listed | Start here

**Track** — [Analytics, Data & Media](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/)

This is an implementation handoff. The research engine, CLI data probe, starting database schema and tests are supplied. The full application, collector, RPC integration, website and deployment remain to be built.

## Give this to your coding agent

> Implement Listed as its own Long Tail Analytics, Data & Media submission in this directory. Read START_HERE.md, STATUS.md and steps/00.md. Use PLAN.md as the complete specification. Start at the first open step. Load only that step and the relevant code and tests at a time. Work through all steps in order, updating STATUS.md after each. Write a failing check for every new behavior, then implement it and run the relevant tests. Preserve the provided reference behavior unless a real provider contract demonstrates a discrepancy. Document any change and add a regression test. Keep the case-sensitive mint as identity and CoinGecko activated_at as the event. Count distinct observed senders across token pools. Preserve independent denominators and timing. Never present a causal effect or call a sender a person. Use synthetic fixtures when secrets are unavailable and keep live verification open. Never put live credentials in code or fabricate a result. Complete independent work before reporting blockers. Prepare release material and keep external publishing and submission for the owner unless specifically authorized. End each session with the last verified command, remaining items and the exact next step.

## First commands

Run from this directory with Python 3.12. No external packages are needed to exercise the provided code.

```bash
python -m unittest discover -v
python -m engine.probe
```

With a local key and authorized API access, run `python -m engine.probe --live`. The probe reads COINGECKO_API_KEY from the process environment or prompts privately. It consumes up to 26 requests. The packaged example environment file is for the eventual application. No real credentials are included. Test fixtures are invented records for deterministic QA. Do not put them into the real study.

## Contents

- [PLAN.md](PLAN.md) is the standalone specification. It includes task order, exact inputs, algorithms, interface, behavior, deployment and demo.
- [STATUS.md](STATUS.md) is the persistent progress checklist. Each task links to a short file under steps. Step 00 describes the product. Step 01 starts execution.
- [AGENT_PROMPT.md](AGENT_PROMPT.md) is the paste-ready prompt.
- engine/feed.py handles bounded diagnostic requests. engine/probe.py exercises the project's actual provider paths when authorized. engine/listed.py computes the metrics and small-sample rules. engine/peers.py ranks eligible controls.
- db/schema.sql creates the initial SQLite tables. The supplied schema test verifies fresh installation, reinstallation and duplicate job prevention.
- tests/ uses only offline synthetic data. After extraction the expected test count is 15.
- The app should listen on host port 8000. Use a separate repository and deployment for each entry. The source URLs are included in step 12.

## Working with limited context

Open the relevant step file and its tests. If the agent restarts, consult STATUS.md first and continue from the last passing check. Keep secrets, real captures, temporary DB files and provider responses outside version control. Avoid pasting a private key into chat. Do not mark the release complete until the live checks have evidence.

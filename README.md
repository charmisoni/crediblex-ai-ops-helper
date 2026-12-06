# CredibleX AI Agent Dashboard

Live: https://charmisoni.github.io/crediblex-ai-ops-helper/

A dashboard showing how an AI agent would handle CredibleX's operations work
(SP Jain × CredibleX student project: Customer Service AI Agent for CX):

- **Overview** – figures from the synthetic query dataset (on-time rate, open queries, request types).
- **How the agent works** – the seven steps (receive, identify, understand, check, route, track, resolve) for six example situations.
- **Agent inbox** – 16 sample messages, each with its priority colour, owner, Slack channel, deadline and follow-up rhythm.
- **Onboarding checks** – 12 sample customer files checked against the document checklist and application form.
- **Invoice checks** – 16 sample drawdown requests checked before money goes out, with the payout worked out.
- **Team boards** – what lands on each department's desk.

The checks run in the browser from `engine.js` (fixed rules on fields the AI reads from documents).
All companies, messages, documents and invoices are invented. Only summary figures come from the dataset.
`explainer.html` is a plain-language one-page version.

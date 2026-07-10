---
name: next-ticket
description: Report which ready-for-agent tickets can start right now — the frontier of open issues whose blocking tickets are all closed. Use when deciding what to implement next, or when the user types /next-ticket.
---

Show the user which tickets are ready to grab.

1. Run the frontier script from this skill's directory:

   ```
   bash .agents/skills/next-ticket/frontier.sh
   ```

   It lists every open issue labeled `ready-for-agent`, splits them into **READY**
   (all their blockers are closed) and **BLOCKED** (still waiting on open
   blockers), reading the machine-readable `Blocked-by:` trailer in each issue body.

2. Relay the result. If there is exactly one READY ticket, recommend it. If there
   are several, list them and let the user pick (they are independent — any can be
   grabbed). If none are ready, say what everything is waiting on.

3. If the user wants to start one, suggest running `/implement` on that issue with
   a fresh context.

The dependency graph lives in the issues themselves (each body carries a
`Blocked-by:` line). This skill only reads state — it never opens, closes, or edits
issues.

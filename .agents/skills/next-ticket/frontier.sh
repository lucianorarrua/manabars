#!/usr/bin/env bash
# next-ticket: report ready-for-agent issues whose blockers are all closed.
#
# Reads the "Blocked-by:" trailer line in each issue body (e.g. "Blocked-by: #2, #3"
# or "Blocked-by: none"), resolves blocker states, and prints READY vs BLOCKED.
set -euo pipefail

LABEL="${1:-ready-for-agent}"

# All issues (open + closed) so blocker states can be resolved.
all=$(gh issue list --state all --limit 300 --label "$LABEL" --json number,title,state,body)

echo "$all" | jq -r '
  # closed issue numbers
  ([.[] | select(.state=="CLOSED") | .number]) as $closed
  | [ .[]
      | select(.state=="OPEN")
      | . as $i
      # a ticket is any issue carrying a "Blocked-by:" trailer; parents/specs have none
      | ( ($i.body // "") | [ scan("(?im)^Blocked-by:[^\n]*") ] ) as $trailer
      | select($trailer | length > 0)
      # pull the #NN references from the trailer line(s)
      | ( $trailer | join(" ")
          | [ scan("#[0-9]+") | ltrimstr("#") | tonumber ] ) as $blk
      | { number: $i.number, title: $i.title,
          pending: [ $blk[] | select( ($closed | index(.)) | not ) ] }
    ] as $open
  | ($open | map(select(.pending | length == 0))) as $ready
  | ($open | map(select(.pending | length  > 0))) as $blocked
  | "READY (blockers done — grab any):",
    ( if ($ready|length) > 0
      then ($ready[] | "  #\(.number)  \(.title)")
      else "  (none)" end ),
    "",
    "BLOCKED (waiting on):",
    ( if ($blocked|length) > 0
      then ($blocked[] | "  #\(.number)  \(.title)  <- \(.pending | map("#"+(.|tostring)) | join(", "))")
      else "  (none)" end )
'

#!/usr/bin/env bash
#
# Ditto Guard — CI entry point.
#
# The heavy lifting is server-side: the Ditto API fetches the PR, extracts the
# changed functions, searches the repo index, and runs the sandbox probe. This
# script only submits the PR, waits for the result, and reports it.
#
# Depends on: bash, curl, jq, gh (all present on GitHub-hosted runners).

set -euo pipefail

API_URL="${INPUT_API_URL:-https://ditto-backend-1016629498190.asia-south2.run.app}"
API_URL="${API_URL%/}"
FAIL_ON="${INPUT_FAIL_ON:-none}"
TIMEOUT="${INPUT_TIMEOUT_SECONDS:-300}"
COMMENT="${INPUT_COMMENT:-true}"
MARKER="<!-- ditto-guard -->"

# --- advisory-exit helper: by default a Ditto/infra problem never breaks the build ---
soft_exit() { # $1 = message
  echo "::warning::$1"
  [[ "$FAIL_ON" == "none" ]] && exit 0 || { echo "::error::$1"; exit 1; }
}

# --- validate inputs before the event-payload check ---
case "$FAIL_ON" in
  none|duplicate|proven-divergence) ;; # valid
  *)
    echo "::error::Invalid fail-on '${FAIL_ON}'. Expected one of: none, duplicate, proven-divergence."
    exit 1
    ;;
esac

if [[ ! "$TIMEOUT" =~ ^[0-9]+$ ]] || [[ "$TIMEOUT" -eq 0 ]]; then
  echo "::error::Invalid timeout '${TIMEOUT}'. Expected a positive integer (seconds)."
  exit 1
fi

case "$COMMENT" in
  true|false) ;; # valid
  *)
    echo "::error::Invalid comment '${COMMENT}'. Expected true or false."
    exit 1
    ;;
esac

# Default INPUT_GITHUB_TOKEN so standalone runs don't die on unbound variable
GH_TOKEN_VALUE="${INPUT_GITHUB_TOKEN:-}"

# --- resolve the PR from the event payload ---
event="${GITHUB_EVENT_PATH:-}"
if [[ -z "$event" || ! -f "$event" ]]; then
  echo "::error::No event payload found. Ditto Guard must run on a 'pull_request' event."
  exit 1
fi
owner="$(jq -r '.repository.owner.login' "$event")"
name="$(jq -r '.repository.name' "$event")"
pr_number="$(jq -r '.pull_request.number // .number // empty' "$event")"
if [[ -z "$pr_number" || "$owner" == "null" || "$name" == "null" ]]; then
  echo "::error::Could not determine owner/name/PR-number from the event payload."
  exit 1
fi
echo "Ditto Guard: analysing ${owner}/${name} PR #${pr_number} via ${API_URL}"

api() { # $1 method  $2 path  [$3 json body]
  local method="$1" path="$2" body="${3:-}"
  if [[ -n "$body" ]]; then
    curl -sS --fail-with-body -X "$method" "${API_URL}${path}" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -sS --fail-with-body -X "$method" "${API_URL}${path}"
  fi
}

# --- submit the PR ---
body="$(jq -nc --arg o "$owner" --arg n "$name" --argjson p "$pr_number" \
  '{owner:$o, name:$n, prNumber:$p}')"
submit="$(api POST /api/v1/pr "$body")" || soft_exit "Ditto API request failed (network or 4xx/5xx)."

if [[ "$(jq -r '.success // false' <<<"$submit")" != "true" ]]; then
  soft_exit "Ditto API returned an error: $(jq -r '.message // "unknown"' <<<"$submit")"
fi

pr_analysis_id="$(jq -r '.data.prAnalysisId // empty' <<<"$submit")"
job_id="$(jq -r '.data.jobId // empty' <<<"$submit")"

# --- poll the job if the result was not returned synchronously ---
if [[ -z "$pr_analysis_id" && -n "$job_id" ]]; then
  echo "Queued as job ${job_id}; polling up to ${TIMEOUT}s…"
  deadline=$(( $(date +%s) + TIMEOUT ))
  while :; do
    job="$(api GET "/api/v1/jobs/${job_id}")" || soft_exit "Failed to poll job ${job_id}."
    status="$(jq -r '.data.status // empty' <<<"$job")"
    echo "  status=${status} stage=$(jq -r '.data.stage // "?"' <<<"$job")"
    case "$status" in
      done)   pr_analysis_id="$(jq -r '.data.prAnalysisId // empty' <<<"$job")"; break ;;
      failed) soft_exit "Ditto analysis failed: $(jq -r '.data.error // "unknown"' <<<"$job")" ;;
    esac
    (( $(date +%s) >= deadline )) && soft_exit "Ditto analysis timed out after ${TIMEOUT}s."
    sleep 5
  done
fi

[[ -z "$pr_analysis_id" ]] && soft_exit "No PR analysis id was returned."

# --- fetch the finished analysis ---
analysis="$(api GET "/api/v1/pr/${pr_analysis_id}")" || soft_exit "Failed to fetch PR analysis ${pr_analysis_id}."
findings="$(jq -c '.data.findings // []' <<<"$analysis")"
changed="$(jq -r '.data.changedFunctions // 0' <<<"$analysis")"
# Only count unsuppressed findings for failing the workflow or triggering an alert
dupe_count="$(jq '[.[] | select((.verdict=="duplicate" or .verdict=="near-duplicate") and .suppressed != true)] | length' <<<"$findings")"
total_dupe_count="$(jq '[.[] | select(.verdict=="duplicate" or .verdict=="near-duplicate")] | length' <<<"$findings")"
# Deliberate: proven_count includes suppressed findings because suppression mutes duplicate claims, never proven divergences.
proven_count="$(jq '[.[] | select(.proof=="executed")] | length' <<<"$findings")"
# Functions the server could not check. Their verdict is "novel" only as a placeholder, so they must not read as a pass.
unevaluated_count="$(jq '[.[] | select(.unevaluated == true)] | length' <<<"$findings")"

# --- build the report ---
report="$(mktemp)"
{
  echo "$MARKER"
  echo "## 🔁 Ditto Guard"
  echo ""
  if [[ "$total_dupe_count" -eq 0 && "$unevaluated_count" -gt 0 ]]; then
    echo "⚠️ No reinvented logic found, but **${unevaluated_count}** of ${changed} changed function(s) could not be checked, so this is not a clean result."
  elif [[ "$total_dupe_count" -eq 0 ]]; then
    echo "✅ No reinvented logic found in this PR's changed functions."
  else
    if [[ "$dupe_count" -gt 0 ]]; then
      echo "Found **${dupe_count}** function(s) that reinvent existing behaviour (**${proven_count}** proven by execution):"
    else
      echo "Found **${total_dupe_count}** intentional duplicate(s) (all suppressed via \`.dittoignore\`):"
    fi
    echo ""
    jq -r '
      .[] | select(.verdict=="duplicate" or .verdict=="near-duplicate") |
      (if .suppressed == true then
        "- " +
        (if .proof=="executed" then "⚪ suppressed, 🔴 proven divergence: " else "⚪ suppressed: " end) +
        "`" + .newFunction.name + "` (`" + .newFunction.file + ":" + (.newFunction.startLine|tostring) + "`) " +
        "intentional duplicate of `" + (.match.name // "?") + "` (`" + (.match.file // "?") + ":" + ((.match.startLine // 0)|tostring) + "`)" +
        (if .suppressionReason then " — *" + .suppressionReason + "*" else "" end)
      else
        "- " +
        (if .proof=="executed" then "🔴 **PROVEN divergence** — " else "🟡 suspected — " end) +
        "`" + .newFunction.name + "` (`" + .newFunction.file + ":" + (.newFunction.startLine|tostring) + "`) " +
        "reinvents `" + (.match.name // "?") + "` (`" + (.match.file // "?") + ":" + ((.match.startLine // 0)|tostring) + "`)" +
        (if (.usedBy|length) > 0 then " — already used by " + ((.usedBy|length)|tostring) + " module(s)" else "" end) +
        (if .suppressionKey then
          "\n  <details>\n  <summary>Mark this duplicate as intentional</summary>\n\n  Add to `.dittoignore`:\n  ```ini\n  [suppressions]\n  " + .suppressionKey + " # Intentional duplicate: " + .newFunction.name + " (" + .newFunction.file + ") <-> " + (.match.name // "?") + " (" + (.match.file // "?") + ")\n  ```\n  </details>"
        else "" end)
      end)
    ' <<<"$findings"
    if [[ "$unevaluated_count" -gt 0 ]]; then
      echo ""
      echo "⚠️ **${unevaluated_count}** of ${changed} changed function(s) could not be checked, so this result is incomplete."
    fi
  fi
  if [[ "$unevaluated_count" -gt 0 ]]; then
    echo ""
    # Capped: an outage can hit every function of a large PR, and GitHub rejects very long comments.
    jq -r --argjson max 20 '
      [.[] | select(.unevaluated == true)] |
      (.[:$max][] |
        "- ❔ not checked: `" + .newFunction.name + "` (`" + .newFunction.file + ":" + (.newFunction.startLine|tostring) + "`)" +
        (if .unevaluatedReason then " — " + .unevaluatedReason else "" end)),
      (if length > $max then "- …and " + ((length - $max)|tostring) + " more" else empty end)
    ' <<<"$findings"
  fi
  echo ""
  if [[ "$unevaluated_count" -gt 0 ]]; then
    analysed="$((changed - unevaluated_count)) of ${changed}"
  else
    analysed="$changed"
  fi
  echo "_Analysed ${analysed} changed function(s). Proven = both functions ran in a sandbox and disagreed._"
} > "$report"

# --- surface it: job summary always, PR comment maintained sticky in place ---
# Deliberate: unevaluated functions show up in the summary and in an existing comment, but they
# neither start a first comment nor change the exit status. They are a tooling failure, not a finding.
cat "$report" >> "${GITHUB_STEP_SUMMARY:-/dev/null}" || true
if [[ "$COMMENT" == "true" ]]; then
  comment_id=""
  if comments_json="$(GH_TOKEN="${GH_TOKEN_VALUE}" gh api "repos/${owner}/${name}/issues/${pr_number}/comments" --paginate 2>/dev/null)"; then
    comment_id="$(jq -s -r --arg marker "$MARKER" '[.[][] | select(.body != null and (.body | contains($marker)))] | last | .id // empty' <<<"$comments_json")"
  fi

  if [[ -n "$comment_id" ]]; then
    GH_TOKEN="${GH_TOKEN_VALUE}" gh api --method PATCH "repos/${owner}/${name}/issues/comments/${comment_id}" \
      -F "body=@${report}" >/dev/null \
      || echo "::warning::Could not update PR comment — ensure the workflow grants 'pull-requests: write'."
  elif [[ "$total_dupe_count" -gt 0 ]]; then
    GH_TOKEN="${GH_TOKEN_VALUE}" gh pr comment "$pr_number" --repo "${owner}/${name}" --body-file "$report" \
      || echo "::warning::Could not post PR comment — ensure the workflow grants 'pull-requests: write'."
  fi
fi

# --- optional gate ---
# Deliberate: proven-divergence continues to fail even if the finding is suppressed (divergences are never muted).
case "$FAIL_ON" in
  proven-divergence) (( proven_count > 0 )) && { echo "::error::${proven_count} proven divergence(s) found."; exit 1; } ;;
  duplicate)         (( dupe_count   > 0 )) && { echo "::error::${dupe_count} reinvented function(s) found."; exit 1; } ;;
esac
exit 0

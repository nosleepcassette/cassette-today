#!/usr/bin/env bash
# Commits what a robot run changed and pushes it, replaying on top if someone pushed meanwhile.
# Prints pushed=true for the workflow when there was something to push.
set -euo pipefail
git config user.name nosleepcassette
git config user.email 27917469+nosleepcassette@users.noreply.github.com
git add robot/queue readings feed.xml
if git diff --cached --quiet; then echo "nothing to save"; exit 0; fi
git commit -qm "$1"
for try in 1 2 3 4; do
  if git push -q origin "HEAD:$GITHUB_REF_NAME"; then echo "pushed=true" >> "$GITHUB_OUTPUT"; exit 0; fi
  sleep $((try * 3)); git pull -q --rebase origin "$GITHUB_REF_NAME"
done
exit 1

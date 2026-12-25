#!/bin/bash
# An experiment, not for main: runs the tests again and again, every second time on a busy computer,
# and says in the summary of the run how each one ended and how long the test waited for what.
set -uo pipefail
device=$1
args=(-project BBPRPocket.xcodeproj -scheme BBPRPocket -destination "id=$device"
  -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO)
quick=()
case "$(xcodebuild -help 2>&1)" in
  *collect-test-diagnostics*) quick=(-collect-test-diagnostics never) ;;
esac
xcodebuild build-for-testing "${args[@]}" > build.log 2>&1 || { tail -30 build.log; exit 1; }
one_line() { sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}'; }
table=""; failed=0; n=0
while [ "$SECONDS" -lt 960 ]; do
  n=$((n + 1)); state=calm; load=()
  if [ $((n % 2)) -eq 0 ]; then
    state=busy
    for _ in 1 2 3 4 5 6; do yes > /dev/null & load+=("$!"); done
  fi
  xcrun simctl uninstall "$device" io.github.sapn95.pocket || true
  began=$SECONDS; result=passed
  xcodebuild test-without-building "${args[@]}" ${quick[@]+"${quick[@]}"} > run.log 2>&1 || result=FAILED
  took=$((SECONDS - began))
  for pid in ${load[@]+"${load[@]}"}; do kill "$pid"; done
  where=$(sed -nE 's/^.*\/([A-Za-z]+\.swift:[0-9]+): error: (.*)$/\1 \2/p' run.log | head -2 | cut -c1-200 | tr '\n' ' ')
  table+="$n $state $result ${took}s $where"$'\n'
  echo "$n $state $result ${took}s $where"
  if [ "$result" = FAILED ]; then
    failed=$((failed + 1))
    # The last steps before the first error, with their times.
    context=$(grep -n -m1 ': error: ' run.log | cut -d: -f1)
    [ -n "$context" ] || context=$(wc -l < run.log)
    if [ "$failed" -le 6 ]; then
      echo "::error title=run $n $state::$(head -n "$context" run.log | tail -25 | cut -c1-220 | one_line)"
    fi
  fi
  if [ "$n" -le 2 ]; then
    echo "::notice title=steps of run $n $state::$(grep -E '^ *t = ' run.log | grep -E 'Waiting|Wait for|Tap|Type|Synthesize' | cut -c1-140 | one_line)"
  fi
done
echo "::notice title=$failed of $n runs failed::$(printf '%s' "$table" | one_line)"
[ "$failed" -eq 0 ]

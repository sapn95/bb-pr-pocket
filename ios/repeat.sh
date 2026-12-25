#!/bin/bash
# An experiment, not for main: runs the tests again and again, each time in a simulator that was
# erased before, as on a new runner. Says in the summary of the run how each one ended.
set -uo pipefail
device=$1
limit=${2:-420}
total=${3:-1020}
args=(-project BBPRPocket.xcodeproj -scheme BBPRPocket -destination "id=$device"
  -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO)
quick=()
case "$(xcodebuild -help 2>&1)" in
  *collect-test-diagnostics*) quick=(-collect-test-diagnostics never) ;;
esac
xcodebuild build-for-testing "${args[@]}" > build.log 2>&1 || { tail -30 build.log; exit 1; }
one_line() { sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}'; }
failed=0; n=0
while [ "$SECONDS" -lt "$total" ]; do
  n=$((n + 1))
  xcrun simctl shutdown "$device" 2> /dev/null
  xcrun simctl erase "$device"
  began=$SECONDS; result=passed
  xcodebuild test-without-building "${args[@]}" ${quick[@]+"${quick[@]}"} > run.log 2>&1 &
  test=$!
  while kill -0 "$test" 2> /dev/null; do
    if [ $((SECONDS - began)) -ge "$limit" ]; then
      result=HUNG
      kill "$test"; sleep 5; kill -9 "$test" 2> /dev/null
      break
    fi
    sleep 2
  done
  wait "$test" || [ "$result" = HUNG ] || result=FAILED
  took=$((SECONDS - began))
  echo "$n $result ${took}s"
  if [ "$result" = passed ]; then
    steps=$(grep -E '^ *t = .*(Tap|Type|Waiting)' run.log | sed -n '/Edit b.invalid/,$p' |
      sed -E 's/^ *t = *//; s/ to exist$//' | cut -c1-80 | one_line)
    echo "::notice title=run $n passed in ${took}s::$steps"
  else
    failed=$((failed + 1))
    # The last steps before the first error, or before the end if there is none.
    last=$(grep -n -m1 -E ': error: |^Testing failed' run.log | cut -d: -f1)
    [ -n "$last" ] || last=$(wc -l < run.log)
    echo "::error title=run $n $result after ${took}s::$(head -n "$last" run.log | grep -v 'Synthesize event' |
      tail -24 | cut -c1-165 | one_line)"
  fi
done
echo "$failed of $n runs did not pass"
[ "$failed" -eq 0 ]

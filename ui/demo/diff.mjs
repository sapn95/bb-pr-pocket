// Line by line, in the shape of a Bitbucket diff. Fine for short texts, slow for long ones.

const split = (text) => (text ? text.split("\n") : []);

/** Every line of both texts in order, with its number on each side. */
function compare(before, after) {
  const common = Array.from({ length: before.length + 1 }, () => Array(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      common[i][j] =
        before[i] === after[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const rows = [];
  let [i, j] = [0, 0];
  while (i < before.length || j < after.length) {
    const row = { source: i + 1, destination: j + 1 };
    if (i < before.length && j < after.length && before[i] === after[j]) {
      rows.push({ ...row, type: "CONTEXT", line: before[i++] });
      j++;
    } else if (i < before.length && (j === after.length || common[i + 1][j] >= common[i][j + 1])) {
      rows.push({ ...row, type: "REMOVED", line: before[i++] });
    } else {
      rows.push({ ...row, type: "ADDED", line: after[j++] });
    }
  }
  return rows;
}

function hunkOf(rows) {
  const count = (type) => rows.filter((row) => row.type !== type).length;
  const segments = [];
  for (const { type, ...line } of rows) {
    if (segments.at(-1)?.type !== type) segments.push({ type, lines: [] });
    segments.at(-1).lines.push(line);
  }
  return {
    sourceLine: rows[0].source,
    sourceSpan: count("ADDED"),
    destinationLine: rows[0].destination,
    destinationSpan: count("REMOVED"),
    segments,
  };
}

/** The changed parts of a text, each with `around` unchanged lines before and after it. */
export function hunks(before, after, around) {
  const rows = compare(split(before), split(after));
  const changed = rows.flatMap((row, i) => (row.type === "CONTEXT" ? [] : [i]));
  const parts = [];
  for (const i of changed) {
    const [from, to] = [Math.max(0, i - around), Math.min(rows.length, i + around + 1)];
    const last = parts.at(-1);
    if (last && from <= last.to) last.to = to;
    else parts.push({ from, to });
  }
  return parts.map(({ from, to }) => hunkOf(rows.slice(from, to)));
}

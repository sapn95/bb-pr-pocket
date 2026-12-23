// Markdown to a tree of [tag, props, children]. It never produces HTML text, so
// nothing somebody writes into a pull request can become markup or a script.
import { Lexer } from "marked";
import { prHash, repoHash, unescape } from "./core.mjs";

/** Pull requests and repositories open in the app, other web pages in the phone's browser. */
export function linkTarget(href, server) {
  let url;
  try {
    url = new URL(unescape(href), `${server}/`);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  return inApp(url, server) ?? `pocket://open?url=${encodeURIComponent(url.href)}`;
}

function inApp(url, server) {
  if (!url.href.startsWith(`${server}/`)) return null;
  const path = url.href.slice(server.length).split(/[?#]/)[0];
  // Only what the app has a page for. A file or a commit would get lost on the branch list.
  const match =
    /^\/(projects|users)\/([^/]+)\/repos\/([^/]+)(?:\/browse|\/branches|\/pull-requests\/(\d+)(?:\/(?:overview|diff|commits))?)?\/?$/.exec(
      path,
    );
  if (!match) return null;
  const [, kind, owner, slug, id] = match;
  try {
    const project = (kind === "users" ? "~" : "") + decodeURIComponent(owner);
    const ref = { project, repo: decodeURIComponent(slug), id };
    return id ? prHash(ref) : repoHash(ref);
  } catch {
    // A broken escape such as %E0. The browser can deal with it.
    return null;
  }
}

const isImage = (token) =>
  token.type === "image" ||
  (token.type === "link" && token.tokens.length > 0 && token.tokens.every(isImage));
const onlyImages = (cell) => {
  const rest = cell.tokens.filter((token) => token.type !== "text" || token.text.trim());
  return rest.length > 0 && rest.every(isImage);
};

export function markdown(source, server) {
  // Bitbucket allows sizes behind an image: ![alt](url){height=20}
  const text = source.replace(/(!\[[^\]\n]*\]\([^)\s]*\))(?:\{[^}\n]*\})+/g, "$1");

  const all = (tokens = []) => tokens.flatMap(one);

  function table(token) {
    // A column of badges says nothing without its pictures.
    const keep = token.header.map(
      (_, i) => !token.rows.length || !token.rows.every((r) => onlyImages(r[i])),
    );
    const row = (cells, tag) => [
      "tr",
      {},
      cells.filter((_, i) => keep[i]).map((c) => [tag, {}, all(c.tokens)]),
    ];
    if (!keep.includes(true)) return [];
    const body = token.rows.map((cells) => row(cells, "td"));
    return [
      [
        "div",
        { class: "table" },
        [
          [
            "table",
            {},
            [
              ["thead", {}, [row(token.header, "th")]],
              ["tbody", {}, body],
            ],
          ],
        ],
      ],
    ];
  }

  function one(token) {
    switch (token.type) {
      case "heading":
        return [["h3", {}, all(token.tokens)]];
      case "paragraph":
        return [["p", {}, all(token.tokens)]];
      case "strong":
      case "em":
      case "del":
      case "blockquote":
        return [[token.type, {}, all(token.tokens)]];
      case "codespan":
        return [["code", {}, [token.text]]];
      case "code":
        return [["pre", {}, [["code", {}, [token.text]]]]];
      case "list":
        return [
          [
            token.ordered ? "ol" : "ul",
            token.ordered ? { start: token.start } : {},
            token.items.map((item) => ["li", item.task ? { class: "task" } : {}, all(item.tokens)]),
          ],
        ];
      case "checkbox":
        return [token.checked ? "☑ " : "☐ "];
      case "table":
        return table(token);
      case "link": {
        const href = linkTarget(token.href, server);
        return href ? [["a", { href }, all(token.tokens)]] : all(token.tokens);
      }
      // Not loaded: a picture from elsewhere would tell its server who reads this.
      case "image":
        return token.text ? [["span", { class: "dim" }, [`[${unescape(token.text)}]`]]] : [];
      case "hr":
      case "br":
        return [[token.type, {}, []]];
      case "escape":
        return [token.text];
      case "html": {
        const inner = token.text.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/<[^>]*>/g, "");
        return inner.trim() ? [["p", {}, [unescape(inner.trim())]]] : [];
      }
      case "text":
        return token.tokens ? all(token.tokens) : [unescape(token.text)];
      default:
        return [];
    }
  }

  return all(Lexer.lex(text, { gfm: true, breaks: true }));
}

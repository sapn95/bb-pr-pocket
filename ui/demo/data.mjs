// Invented repositories and pull requests. Nothing in here belongs to anyone.

const person = (name, displayName) => ({ name, slug: name, displayName });
export const DEMO = person("demo", "Demo User");
const ada = person("ada", "Ada Example");
const noah = person("noah", "Noah Sample");
const mia = person("mia", "Mia Placeholder");
export const USERS = [DEMO, ada, noah, mia];

const shop = { key: "SHOP", name: "Web shop" };
const ops = { key: "OPS", name: "Platform" };

const lines = (...text) => text.join("\n");

/** `files` is the default branch. */
export const REPOS = [
  {
    slug: "storefront",
    name: "Storefront",
    project: shop,
    files: {
      "README.md": lines(
        "# Storefront",
        "",
        "The pages of the example shop.",
        "",
        "    npm ci",
        "    npm start",
      ),
      "package.json": lines(
        "{",
        '  "name": "storefront",',
        '  "version": "2.4.0",',
        '  "scripts": {',
        '    "start": "node src/server.js",',
        '    "test": "node --test"',
        "  }",
        "}",
      ),
      "src/server.js": lines(
        'import { createServer } from "node:http";',
        'import { render } from "./render.js";',
        "",
        "const port = 8080;",
        "",
        "createServer((request, response) => {",
        '  response.writeHead(200, { "Content-Type": "text/html" });',
        "  response.end(render(request.url));",
        "}).listen(port);",
      ),
      "src/render.js": lines(
        'import { products } from "./products.js";',
        "",
        "const card = (product) => `<li>${product.name}: ${product.price}</li>`;",
        "",
        "export function render(path) {",
        '  if (path !== "/") return "<h1>Not found</h1>";',
        '  return `<h1>Shop</h1><ul>${products.map(card).join("")}</ul>`;',
        "}",
      ),
      "src/products.js": lines(
        "export const products = [",
        '  { name: "Notebook", price: 4.5 },',
        '  { name: "Pencil", price: 1.2 },',
        '  { name: "Backpack", price: 59 },',
        "];",
      ),
      "src/theme.css": lines(
        ":root {",
        "  --text: #222;",
        "  --page: #fff;",
        "}",
        "",
        "body {",
        "  background: var(--page);",
        "  color: var(--text);",
        "}",
      ),
    },
  },
  {
    slug: "checkout-api",
    name: "Checkout API",
    project: shop,
    files: {
      "README.md": lines("# Checkout API", "", "Takes an order and answers with its total."),
      "checkout/total.py": lines(
        "def total(items, voucher=None):",
        '    """The sum of all items, less the voucher."""',
        '    amount = sum(item["price"] * item["count"] for item in items)',
        "    if voucher:",
        '        amount -= voucher["value"]',
        "    return amount",
      ),
      "checkout/client.py": lines(
        "import urllib.request",
        "",
        "",
        "def fetch_rates(url):",
        "    with urllib.request.urlopen(url) as answer:",
        "        return answer.read()",
      ),
      "tests/test_total.py": lines(
        "from checkout.total import total",
        "",
        "",
        "def test_sum():",
        '    assert total([{"price": 2, "count": 3}]) == 6',
      ),
    },
  },
  {
    slug: "infrastructure",
    name: "Infrastructure",
    project: ops,
    files: {
      "README.md": lines("# Infrastructure", "", "Everything the example shop runs on."),
      "main.tf": lines('module "shop" {', '  source    = "./modules/shop"', "  instances = 2", "}"),
      "modules/shop/variables.tf": lines(
        'variable "instances" {',
        "  type = number",
        "}",
        "",
        'variable "old_region" {',
        "  type    = string",
        '  default = "none"',
        "}",
      ),
    },
  },
  {
    slug: "handbook",
    name: "Handbook",
    project: ops,
    files: {
      "README.md": lines("# Handbook", "", "How we work, in short pages."),
      "on-call.md": lines(
        "# On call",
        "",
        "1. Look at the dashboard.",
        "2. Tell the team what you see.",
        "3. Fix it or roll back.",
      ),
      "reviews.md": lines("# Reviews", "", "A review looks at the change, not at the person."),
    },
  },
];

const reviewer = (user, status = "UNAPPROVED") => ({ user, status });
const comment = (id, author, minutes, text, more = {}) => ({ id, author, minutes, text, ...more });

/**
 * Ids are unique over all repositories. `changes` holds the new text of a file, null for one that
 * is gone, or `{ from, text }` for one that was renamed. `minutes` is how long ago something was.
 */
export const PULL_REQUESTS = [
  {
    id: 42,
    repo: "storefront",
    branch: "feature/dark-mode",
    title: "Follow the dark mode of the device",
    description: lines(
      "The shop is now dark when the device is.",
      "",
      "- [x] Colours are variables",
      "- [x] Contrast checked",
      "- [ ] Product pictures, in a later change",
      "",
      "| | Light | Dark |",
      "|---|---|---|",
      "| Text | `#222` | `#eee` |",
      "| Page | `#fff` | `#111` |",
    ),
    author: ada,
    minutes: 25,
    build: "successful",
    reviewers: [reviewer(DEMO), reviewer(noah, "APPROVED")],
    changes: {
      "src/theme.css": lines(
        ":root {",
        "  color-scheme: light dark;",
        "  --text: #222;",
        "  --page: #fff;",
        "}",
        "",
        "@media (prefers-color-scheme: dark) {",
        "  :root {",
        "    --text: #eee;",
        "    --page: #111;",
        "  }",
        "}",
        "",
        "body {",
        "  background: var(--page);",
        "  color: var(--text);",
        "}",
      ),
    },
    comments: [
      comment(1, noah, 20, "Nice and small. Is `#111` dark enough for you?", {
        path: "src/theme.css",
        line: 10,
        replies: [comment(2, ada, 15, "Yes, pure black smears on some screens.")],
      }),
      comment(3, noah, 14, "Looks good to me."),
    ],
  },
  {
    id: 57,
    repo: "checkout-api",
    branch: "bugfix/negative-total",
    title: "Never charge less than nothing",
    description: lines(
      "A voucher worth more than the order led to a **negative total**.",
      "",
      "The total now stops at zero. There is a test for it.",
    ),
    author: noah,
    minutes: 130,
    build: "successful",
    reviewers: [reviewer(DEMO), reviewer(mia)],
    changes: {
      "checkout/total.py": lines(
        "def total(items, voucher=None):",
        '    """The sum of all items, less the voucher, but never below zero."""',
        '    amount = sum(item["price"] * item["count"] for item in items)',
        "    if voucher:",
        '        amount = max(0, amount - voucher["value"])',
        "    return amount",
      ),
      "tests/test_total.py": lines(
        "from checkout.total import total",
        "",
        "",
        "def test_sum():",
        '    assert total([{"price": 2, "count": 3}]) == 6',
        "",
        "",
        "def test_large_voucher():",
        '    assert total([{"price": 2, "count": 1}], {"value": 5}) == 0',
      ),
    },
    comments: [],
  },
  {
    id: 61,
    repo: "checkout-api",
    branch: "feature/rates-timeout",
    title: "Give up on slow exchange rates",
    description: "Without a timeout one slow server could hold up every order.",
    author: mia,
    minutes: 300,
    build: "failed",
    reviewers: [reviewer(DEMO, "NEEDS_WORK"), reviewer(ada)],
    changes: {
      "checkout/client.py": lines(
        "import urllib.request",
        "",
        "TIMEOUT_SECONDS = 60",
        "",
        "",
        "def fetch_rates(url):",
        "    with urllib.request.urlopen(url, timeout=TIMEOUT_SECONDS) as answer:",
        "        return answer.read()",
      ),
    },
    comments: [
      comment(4, DEMO, 240, "A minute is still long. Would 5 seconds do?", {
        path: "checkout/client.py",
        line: 3,
        severity: "BLOCKER",
        state: "OPEN",
      }),
    ],
  },
  {
    id: 18,
    repo: "infrastructure",
    branch: "feature/third-instance",
    title: "Run a third instance of the shop",
    description: "More people come in winter. This also drops a variable that nothing uses.",
    author: noah,
    minutes: 1500,
    build: "inProgress",
    reviewers: [reviewer(DEMO, "APPROVED"), reviewer(ada)],
    changes: {
      "main.tf": lines('module "shop" {', '  source    = "./modules/shop"', "  instances = 3", "}"),
      "modules/shop/variables.tf": lines('variable "instances" {', "  type = number", "}"),
    },
    comments: [],
  },
  {
    id: 23,
    repo: "handbook",
    branch: "docs/incidents",
    title: "Say who to call at night",
    description: "Renames the page, because people search for *incident*.",
    author: DEMO,
    minutes: 90,
    build: "successful",
    reviewers: [reviewer(ada, "APPROVED"), reviewer(mia)],
    changes: {
      "incidents.md": {
        from: "on-call.md",
        text: lines(
          "# Incidents",
          "",
          "1. Look at the dashboard.",
          "2. Tell the team what you see.",
          "3. Fix it or roll back.",
          "4. At night, call the person on duty.",
        ),
      },
    },
    comments: [comment(5, ada, 60, "Thank you, that was missing.")],
  },
  {
    id: 64,
    repo: "storefront",
    branch: "feature/port-setting",
    title: "Read the port from the environment",
    description: "Needed to run two shops on one machine.",
    author: DEMO,
    minutes: 4000,
    build: "successful",
    reviewers: [reviewer(noah), reviewer(mia)],
    changes: {
      "src/server.js": lines(
        'import { createServer } from "node:http";',
        'import { render } from "./render.js";',
        "",
        "const port = Number(process.env.PORT ?? 8080);",
        "",
        "createServer((request, response) => {",
        '  response.writeHead(200, { "Content-Type": "text/html" });',
        "  response.end(render(request.url));",
        "}).listen(port);",
      ),
    },
    comments: [],
  },
];

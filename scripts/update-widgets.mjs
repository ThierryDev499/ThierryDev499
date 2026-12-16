import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const assets = path.join(root, "assets");
const username = "ThierryDev499";
const MAX_SVG_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const ATTEMPTS = 3;

function url(base, options) {
  const endpoint = new URL(base);
  endpoint.search = new URLSearchParams(options).toString();
  return endpoint.href;
}

const cardColors = {
  username,
  bg_color: "0D1117",
  title_color: "A78BFA",
  text_color: "C9D1D9",
  hide_border: "true",
  disable_animations: "true",
};

export const widgets = [
  {
    name: "header-banner",
    url: url("https://capsule-render.vercel.app/api", {
      type: "waving", color: "0:0D1117,55:161B22,100:818CF8", height: "220",
      section: "header", text: "Thierry Azevedo", fontColor: "A78BFA",
      fontSize: "44", fontAlignY: "38", animation: "fadeIn",
      desc: "Software Engineer and Tech Lead", descAlignY: "60",
    }),
    expected: [/Thierry Azevedo/, /Software Engineer/],
  },
  {
    name: "typing",
    url: url("https://readme-typing-svg.demolab.com/", {
      font: "Fira Code", size: "23", duration: "3400", pause: "1000",
      color: "A78BFA", center: "true", vCenter: "true", width: "900", height: "60",
      lines: "Software Engineer & Tech Lead;Applied AI | LLMs | RAG;Python | Automation | Enterprise Integrations",
    }),
    expected: [/Software Engineer/, /Applied AI/, /Enterprise Integrations/],
  },
  {
    name: "stats",
    url: url("https://github-stats-extended.vercel.app/api", {
      ...cardColors, show_icons: "true", icon_color: "818CF8", hide_rank: "true",
    }),
    expected: [/Thierry/i, /GitHub Stats/i, /Total Commits/i],
    numeric: true,
  },
  {
    name: "languages",
    url: url("https://github-stats-extended.vercel.app/api/top-langs/", {
      ...cardColors, layout: "compact",
    }),
    expected: [/Most Used Languages/i, /JavaScript|TypeScript|Python/],
    numeric: true,
  },
  {
    name: "streak",
    url: url("https://streak-stats.demolab.com/", {
      user: username, background: "0D1117", border: "30363D", stroke: "161B22",
      ring: "A78BFA", fire: "C084FC", currStreakNum: "E6EDF3", sideNums: "E6EDF3",
      currStreakLabel: "A78BFA", sideLabels: "818CF8", dates: "9CA3AF",
    }),
    expected: [/Total Contributions/i, /Current Streak/i],
    numeric: true,
  },
  {
    name: "trophies",
    // Volunteer mirror listed by ryo-ma/github-profile-trophy. The original
    // Vercel endpoint is disabled; an unsuccessful refresh keeps the cache.
    url: url("https://trophygithubreadmelang.cybee.dpdns.org/", {
      username, theme: "tokyonight", "no-frame": "true", "no-bg": "true",
      column: "4", "margin-w": "12", "margin-h": "12",
    }),
    expected: [/Commits|Repositories|Experience/],
    numeric: true,
  },
  {
    name: "activity",
    url: url("https://github-readme-activity-graph.ashutosh-dwivedi0710.workers.dev/graph", {
      username, bg_color: "0D1117", color: "A78BFA", line: "818CF8",
      point: "C084FC", area: "true", area_color: "818CF8", hide_border: "true",
      hide_title: "true",
    }),
    expected: [/Days/, /Contributions/],
    numeric: true,
  },
  {
    name: "footer",
    url: url("https://capsule-render.vercel.app/api", {
      type: "waving", color: "0:818CF8,55:161B22,100:0D1117",
      height: "120", section: "footer",
    }),
  },
  ...[
    ["stack-languages", "py,js,ts"],
    ["stack-frontend", "react,html,css,tailwind"],
    ["stack-backend", "fastapi,nodejs,mongodb,sqlite"],
    ["stack-tooling", "gcp,docker,git,github,gitlab,grafana"],
  ].map(([name, icons]) => ({
    name,
    url: url("https://skillicons.dev/icons", {
      i: icons, theme: "dark", perline: "6",
    }),
  })),
];

const snakeWidget = {
  name: "contribution-snake",
  expected: [/Generated with https:\/\/github\.com\/Platane\/snk/i, /@keyframes/i],
};

function normalizeWidgetSvg(bytes, widget) {
  if (widget.name !== "activity") return bytes;
  // This upstream leaves an empty XHTML title even with hide_title=true.
  // Remove only that empty wrapper; unexpected content is still rejected below.
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const normalized = source.replace(/<foreignObject\b[^>]*>([\s\S]*?)<\/foreignObject>/gi,
    (original, content) => /^\s*<h1\s+xmlns=["']http:\/\/www\.w3\.org\/1999\/xhtml["']\s+class=["']header["']\s*>\s*<\/h1>\s*$/i.test(content)
      ? "" : original);
  return Buffer.from(normalized);
}

/** Reject error cards and active SVG content before replacing a cached image. */
export function validateSvg(input, widget = {}) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length < 64 || bytes.length > MAX_SVG_BYTES) {
    throw new Error("SVG size is outside the accepted limits");
  }
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
  const withoutProlog = source
    .replace(/^<\?xml[\s\S]*?\?>\s*/i, "")
    .replace(/^(?:<!--[\s\S]*?-->\s*)+/, "");
  if (!/^<svg\b[^>]*\bxmlns=["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(withoutProlog) ||
    !/<\/svg>\s*$/i.test(withoutProlog) ||
    !/<(?:path|rect|circle|text|g|line|polygon|use)\b/i.test(withoutProlog)) {
    throw new Error("Response is not a complete SVG image");
  }
  if (/<\s*(?:[\w.-]+:)?(?:script|foreignObject)\b/i.test(source) ||
    /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(source) ||
    /\s+on[a-z][\w:-]*\s*=/i.test(source) ||
    /\b(?:href|xlink:href)\s*=\s*["']\s*(?:javascript:|vbscript:|data:text\/html)/i.test(source)) {
    throw new Error("SVG contains active or unsupported content");
  }
  if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[\da-f]+;)/i.test(source)) {
    throw new Error("SVG contains an invalid XML entity");
  }
  if (/(?:something went wrong|api rate limit|rate limit exceeded|deployment[_ ](?:disabled|not[_ ]found)|error fetching|temporarily unavailable|bad gateway|invalid username|could not (?:fetch|resolve)|unable to (?:fetch|resolve))/i.test(source)) {
    throw new Error("Upstream returned an error card");
  }
  if (widget.expected?.some(pattern => !pattern.test(source))) {
    throw new Error("SVG is missing the expected widget data");
  }
  if (widget.numeric) {
    const text = [...source.matchAll(/<(?:text|title|desc)\b[^>]*>([\s\S]*?)<\/(?:text|title|desc)>/gi)]
      .map(match => match[1].replace(/<[^>]+>/g, "")).join(" ");
    if (!/\d/.test(text)) throw new Error("SVG is missing numeric activity data");
  }
  return bytes;
}

async function atomicWrite(target, bytes) {
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}`;
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function hasValidCache(target, widget) {
  try {
    validateSvg(await readFile(target), widget);
    return true;
  } catch {
    return false;
  }
}

async function fetchSvg(widget) {
  let lastError;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(widget.url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          accept: "image/svg+xml",
          "user-agent": "ThierryDev499-profile-widgets",
        },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!/^image\/svg\+xml(?:\s*;|$)/i.test(response.headers.get("content-type") || "")) {
        throw new Error("Unexpected response content type");
      }
      if (Number(response.headers.get("content-length")) > MAX_SVG_BYTES) {
        throw new Error("Response exceeds the SVG size limit");
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_SVG_BYTES) throw new Error("Response exceeds the SVG size limit");
      return validateSvg(normalizeWidgetSvg(bytes, widget), widget);
    } catch (error) {
      lastError = error;
      if (attempt + 1 < ATTEMPTS) await delay(600 * 2 ** attempt);
    }
  }
  throw lastError;
}

async function refreshWidget(widget) {
  const target = path.join(assets, `${widget.name}.svg`);
  try {
    const svg = await fetchSvg(widget);
    await atomicWrite(target, svg);
    console.log(`Updated ${widget.name}.svg (${svg.length} bytes)`);
    return true;
  } catch (error) {
    if (await hasValidCache(target, widget)) {
      console.warn(`Kept valid ${widget.name}.svg cache: ${error.message}`);
      return true;
    }
    console.error(`No valid ${widget.name}.svg available: ${error.message}`);
    return false;
  }
}

async function refreshWidgets() {
  let next = 0;
  let complete = true;
  const worker = async () => {
    while (next < widgets.length) {
      const widget = widgets[next++];
      if (!await refreshWidget(widget)) complete = false;
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  return complete;
}

async function finalizeSnake() {
  const target = path.join(assets, "contribution-snake.svg");
  try {
    const source = await readFile(path.join(root, "tmp", "contribution-snake.svg"));
    const svg = validateSvg(source, snakeWidget);
    await atomicWrite(target, svg);
    console.log(`Updated contribution-snake.svg (${svg.length} bytes)`);
    return true;
  } catch (error) {
    if (await hasValidCache(target, snakeWidget)) {
      console.warn(`Kept valid contribution-snake.svg cache: ${error.message}`);
      return true;
    }
    console.error(`No valid contribution-snake.svg available: ${error.message}`);
    return false;
  }
}

async function checkAssets() {
  let complete = true;
  for (const widget of [...widgets, snakeWidget]) {
    const valid = await hasValidCache(path.join(assets, `${widget.name}.svg`), widget);
    console.log(`${valid ? "Valid" : "Missing or invalid"} ${widget.name}.svg`);
    if (!valid) complete = false;
  }
  return complete;
}

async function main() {
  const mode = process.argv[2];
  if (mode && mode !== "--snake" && mode !== "--check") {
    throw new Error("Usage: node scripts/update-widgets.mjs [--snake|--check]");
  }
  const complete = mode === "--snake"
    ? await finalizeSnake()
    : mode === "--check"
      ? await checkAssets()
      : await refreshWidgets();
  if (!complete) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

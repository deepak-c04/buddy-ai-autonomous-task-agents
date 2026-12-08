const MAX_WEBSITE_BRIEF_CHARS = 1_400;
export const MAX_WEBSITE_HTML_CHARS = 30_000;

const WEBSITE_CSS = `
:root{color-scheme:light;--ink:#18312f;--muted:#526a66;--accent:#14796b;--paper:#f5f3ed;--card:#fffefa;--line:#dfe6df;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);line-height:1.65}.wrap{width:min(1060px,calc(100% - 40px));margin:0 auto}.top{padding:22px 0}.brand{font-size:13px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:var(--accent)}.hero{padding:90px 0 82px;background:radial-gradient(ellipse at 85% 20%,#d5e8dd 0,transparent 35%),linear-gradient(135deg,#f5f3ed,#edf4ef)}.eyebrow{margin:0 0 16px;color:var(--accent);font-size:12px;font-weight:700;letter-spacing:.15em;text-transform:uppercase}.hero h1{max-width:820px;margin:0;font-size:clamp(42px,8vw,84px);line-height:1.02;letter-spacing:-.055em}.tagline{max-width:650px;margin:24px 0 0;color:var(--muted);font-size:clamp(17px,2.5vw,22px)}.hero a{display:inline-block;margin-top:30px;padding:12px 18px;border-radius:999px;background:var(--accent);color:white;text-decoration:none;font-size:14px;font-weight:700}.section-nav{display:flex;flex-wrap:wrap;gap:10px;padding:18px 0}.section-nav a{color:var(--muted);font-size:13px;text-decoration:none}.sections{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px;padding:24px 0 86px}.section{padding:25px;border:1px solid var(--line);border-radius:18px;background:var(--card);box-shadow:0 12px 34px #18312f0a}.section h2{margin:0 0 12px;font-size:22px;line-height:1.2;letter-spacing:-.03em}.section p{margin:0 0 12px;color:var(--muted)}.section p:last-child{margin-bottom:0}.section ul{margin:14px 0 0;padding-left:20px;color:var(--muted)}.section li{padding:3px 0}.footer{padding:25px 0;border-top:1px solid var(--line);color:var(--muted);font-size:12px}@media(max-width:560px){.wrap{width:min(100% - 28px,1060px)}.hero{padding:65px 0 58px}.sections{padding-bottom:54px}.section{padding:21px}}
`;

function cleanText(value, maxLength, label) {
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (!text || text.length > maxLength) throw new Error(`${label} must be between 1 and ${maxLength} characters.`);
  return text;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function parseWebsiteBrief(brief) {
  const text = cleanText(brief, MAX_WEBSITE_BRIEF_CHARS, "Website brief");
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const titleLine = lines.find((line) => line.length > 0);
  if (!titleLine?.startsWith("# ")) throw new Error("Website copy must start with a Markdown title heading.");
  const title = cleanText(titleLine.slice(2), 90, "Website title");
  const titleIndex = lines.indexOf(titleLine);
  let tagline = "";
  const sections = [];
  let activeSection = null;

  for (const line of lines.slice(titleIndex + 1)) {
    if (!line) continue;
    if (line.startsWith("## ")) {
      if (sections.length >= 6) throw new Error("A website can have at most 6 sections.");
      activeSection = { heading: cleanText(line.slice(3), 70, "Website section heading"), paragraphs: [], bullets: [] };
      sections.push(activeSection);
      continue;
    }
    if (line.startsWith("#")) throw new Error("Website copy may use one title and section headings only.");
    if (!activeSection) {
      tagline = tagline ? `${tagline} ${line}` : line;
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (activeSection.bullets.length >= 5) throw new Error("Each website section can have at most 5 bullet points.");
      activeSection.bullets.push(cleanText(line.replace(/^[-*]\s+/, ""), 220, "Website bullet"));
    } else {
      if (activeSection.paragraphs.length >= 3) throw new Error("Each website section can have at most 3 paragraphs.");
      activeSection.paragraphs.push(cleanText(line, 420, "Website paragraph"));
    }
  }

  tagline = cleanText(tagline, 240, "Website tagline");
  if (sections.length < 1 || sections.some((section) => !section.paragraphs.length && !section.bullets.length)) {
    throw new Error("Website copy needs at least one populated section.");
  }
  return { title, tagline, sections };
}

function renderSection(section, index) {
  const paragraphs = section.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("");
  const bullets = section.bullets.length
    ? `<ul>${section.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : "";
  return `<section class="section" id="section-${index + 1}"><h2>${escapeHtml(section.heading)}</h2>${paragraphs}${bullets}</section>`;
}

export function renderStaticWebsite(brief) {
  const { title, tagline, sections } = parseWebsiteBrief(brief);
  const navigation = sections.map((section, index) => `<a href="#section-${index + 1}">${escapeHtml(section.heading)}</a>`).join("");
  const content = sections.map(renderSection).join("");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="description" content="${escapeHtml(tagline)}">
<title>${escapeHtml(title)}</title>
<style>${WEBSITE_CSS}</style>
</head>
<body>
<header class="top"><div class="wrap"><span class="brand">${escapeHtml(title)}</span></div></header>
<main>
<section class="hero"><div class="wrap"><p class="eyebrow">Welcome</p><h1>${escapeHtml(title)}</h1><p class="tagline">${escapeHtml(tagline)}</p><a href="#section-1">Explore</a></div></section>
<nav class="section-nav wrap" aria-label="On this page">${navigation}</nav>
<div class="sections wrap">${content}</div>
</main>
<footer class="footer"><div class="wrap">Generated by Buddy for an in-app preview. Not published.</div></footer>
</body>
</html>`;
  if (html.length > MAX_WEBSITE_HTML_CHARS) throw new Error("Generated website exceeds its size limit.");
  return { kind: "website", title, tagline, html };
}

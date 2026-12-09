#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const header = fs.readFileSync(path.join(ROOT, 'partials', 'header.html'), 'utf8').trim();
const footer = fs.readFileSync(path.join(ROOT, 'partials', 'footer.html'), 'utf8').trim();

const headerPattern = /<header\b[^>]*class="[^"]*\btopbar\b[^"]*"[^>]*>[\s\S]*?<\/header>/i;
const footerPattern = /<footer\b[^>]*>[\s\S]*?<\/footer>/i;
const sharedHeaderPages = new Set([
  'index.html', 'project.html', 'pricing.html', 'about.html', 'contact.html',
  'legal.html', 'fleet.html', 'booking.html', '404.html',
]);

for (const name of fs.readdirSync(PUBLIC).filter((name) => name.endsWith('.html'))) {
  const file = path.join(PUBLIC, name);
  let html = fs.readFileSync(file, 'utf8');
  if (sharedHeaderPages.has(name) && headerPattern.test(html)) {
    let pageHeader = header;
    const currentHref = {
      'about.html': '/about.html',
      'contact.html': '/contact.html',
      'pricing.html': '/pricing.html',
      'project.html': '/project.html',
    }[name];
    if (currentHref) pageHeader = pageHeader.replace(`href="${currentHref}"`, `href="${currentHref}" aria-current="page"`);
    html = html.replace(headerPattern, pageHeader);
  }
  if (footerPattern.test(html)) {
    html = html.replace(footerPattern, footer);
  } else {
    html = html.replace(/<\/body>/i, `${footer}\n</body>`);
  }
  fs.writeFileSync(file, html);
}

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SITE = path.resolve('site');

const REMOVALS = [
  // Header search widget: <div class="w-search ush_search_1 ..."> ... </form></div></div>
  [/<div class="w-search ush_search_1[\s\S]*?<\/form><\/div><\/div>/g, 'search widget'],
  // Contact Form 7 block: <div role="form" class="wpcf7" ...> ... </form></div>
  [/<div role="form" class="wpcf7"[\s\S]*?<\/form>\s*<\/div>/g, 'cf7 form'],
  [/<link[^>]*contact-form-7[^>]*>\s*/g, 'cf7 css'],
  [/<script[^>]*contact-form-7[^>]*><\/script>\s*/g, 'cf7 js'],
  // Tempered dot: WP wraps inline scripts in CDATA comments, which contain '<'.
  [/<script[^>]*>(?:(?!<\/script>)[\s\S])*?var wpcf7(?:_recaptcha)? =[\s\S]*?<\/script>\s*/g, 'cf7 inline settings'],
  [/<script[^>]*www\.google\.com\/recaptcha[^>]*><\/script>\s*/g, 'recaptcha api'],
  [/<link rel='dns-prefetch' href='\/\/www\.google\.com'[^>]*\/>\s*/g, 'google dns-prefetch'],
  // Intro paragraph of the removed contact form ("or fill in this form...")
  [/<p style="text-align: center;">O rellena este formulario[^<]*<\/p>/g, 'orphaned form intro'],
  // WordPress head cruft
  [/<link rel="alternate" type="application\/rss\+xml"[^>]*\/>\s*/g, 'rss feed link'],
  [/<link rel="https:\/\/api\.w\.org\/"[^>]*\/>/g, 'wp-json api link'],
  [/<link rel="alternate" type="application\/json"[^>]*\/>/g, 'wp-json page link'],
  [/<link rel="EditURI"[^>]*\/>/g, 'xmlrpc rsd'],
  [/<link rel="wlwmanifest"[^>]*\/>\s*/g, 'wlwmanifest'],
  [/<link rel='shortlink'[^>]*\/>\s*/g, 'shortlink'],
  [/<link rel="alternate" type="application\/json\+oembed"[^>]*\/>\s*/g, 'oembed json'],
  [/<link rel="alternate" type="text\/xml\+oembed"[^>]*\/>\s*/g, 'oembed xml'],
  [/<meta name="generator"[^>]*\/?>\s*/g, 'generator meta'],
  [/<link rel='dns-prefetch' href='\/\/s\.w\.org'[^>]*\/>\s*/g, 'emoji dns-prefetch'],
  [/<script[^>]*>\s*window\._wpemojiSettings[\s\S]*?<\/script>\s*/g, 'emoji script'],
  [/<style[^>]*>\s*img\.wp-smiley[\s\S]*?<\/style>\s*/g, 'emoji style'],
];

async function* htmlFiles(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith('.html')) yield p;
  }
}

let modified = 0;
for await (const file of htmlFiles(SITE)) {
  let html = await readFile(file, 'utf8');
  const before = html.length;
  const hits = [];
  for (const [re, label] of REMOVALS) {
    if (re.test(html)) { html = html.replace(re, ''); hits.push(label); }
    re.lastIndex = 0;
  }
  if (html.length !== before) {
    await writeFile(file, html);
    modified++;
    console.log(`${path.relative(SITE, file)}: -${before - html.length} bytes (${hits.join(', ')})`);
  }
}
console.log(`Done. ${modified} files modified.`);

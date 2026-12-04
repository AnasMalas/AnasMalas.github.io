const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const Image = require("@11ty/eleventy-img");

// What's worked out from a file (its hash, a photo's shape), once per version of the file:
// each build looks at a file's version once (cleared at the start of a build), and the results
// are kept by version, across Studio's preview builds too (tools/studio-build-worker.js).
const versions = new Map();
const versionOf = (file) => {
  if (!versions.has(file)) {
    try { const stat = fs.statSync(file); versions.set(file, `${stat.mtimeMs}:${stat.size}`); } catch { versions.set(file, ""); }
  }
  return versions.get(file);
};
const fileFacts = globalThis.__siteFileFacts || (globalThis.__siteFileFacts = new Map());
const fromFile = (kind, file, make) => {
  const version = versionOf(file);
  if (!version) return make();
  const key = `${kind}\n${file}\n${version}`;
  if (!fileFacts.has(key)) fileFacts.set(key, make());
  return fileFacts.get(key);
};
const hashOf = (file) => fromFile("hash", file, () => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 10));

// A page's link preview photo, for the home page and subtiles: the rendered link preview
// (1200x630, cropped in Studio's Cover panel), or before one is saved, the photo the link
// preview would use, filled and centered on the same point, which is how it starts out.
function previewPhoto(entry = {}) {
  if (entry.share?.preview) {
    let version = "0";
    try { version = hashOf(path.join("src", entry.share.preview)); } catch {}
    return { src: `${entry.share.preview}?v=${version}`, position: "50% 50%" };
  }
  const view = entry.variants?.share?.desktop || {};
  return { src: entry.share?.image || entry.image || entry.tile?.image || "", position: `${view.cropX ?? 50}% ${view.cropY ?? 50}%` };
}

module.exports = function (eleventyConfig) {
  // Reload pages on a change instead of patching them in place: a patch
  // resets what their scripts set up (the update page lost its update card
  // and showed every method at once) without running the scripts again.
  eleventyConfig.setServerOptions({ domDiff: false });
  eleventyConfig.on("eleventy.before", () => versions.clear());
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/favicon.svg": "favicon.svg" });
  eleventyConfig.addPassthroughCopy({ "src/CNAME": "CNAME" });
  // The BCv2 console is a standalone app, copied in by the firmware repo's
  // web-console/scripts/publish-site.ps1. Serve it as-is, not as templates.
  eleventyConfig.addPassthroughCopy({ "src/bcv2/console": "bcv2/console" });
  eleventyConfig.ignores.add("src/bcv2/console/**");
  // The easy flashers are downloaded and run as-is.
  eleventyConfig.addPassthroughCopy({ "src/bcv2/flash": "bcv2/flash" });
  eleventyConfig.ignores.add("src/bcv2/flash/**");
  // The Python script the guide's USB protocol section links to.
  eleventyConfig.addPassthroughCopy({ "src/bcv2/bcv2.py": "bcv2/bcv2.py" });

  // Short content hash for ?v= on script references, so browsers and
  // Cloudflare pick up a changed file straight away.
  eleventyConfig.addFilter("fileHash", (file) => hashOf(path.join("src", file)));
  eleventyConfig.addFilter("padIndex", (value) => String(value).padStart(2, "0"));
  eleventyConfig.addFilter("json", (value) => JSON.stringify(value));
  // Covers, tiles and More cards (src/_data/posts.json `variants`, set in Studio's Cover panel).
  // The top of a page (`dedicated`) and a tile (`shared`) each have, per device, where the title
  // sits (outside the photo, or over it: top, bottom, left, right, fade) and a photo in a frame.
  // A tile follows its page unless `tile.separate` is on. On desktop the top of a page can be
  // `layout: "portrait"`: the photo on the left (`photoWidth`, % of the width) and the title
  // beside it. A More card (`more`) has a 16:10 frame and one setting for desktop and phone.
  // Studio's Cover panel follows the same rules (tools/studio/studio.js).
  const placements = ["outside", "top", "bottom", "left", "right", "fade"];
  const placementOf = (variant) => (placements.includes(variant?.titlePlacement) ? variant.titlePlacement : "");
  const number = (value, fallback) => (Number.isFinite(Number(value)) && value !== "" && value !== null && value !== undefined ? Number(value) : fallback);
  const within = (value, low, high, fallback) => Math.min(high, Math.max(low, number(value, fallback)));
  const round = (value) => Math.round(value * 10000) / 10000;
  const ASPECTS = { wide: 16 / 9, landscape: 4 / 3, portrait: 3 / 4 };
  const FRAME_ASPECTS = ["natural", "wide", "landscape", "portrait", "free"];
  const MORE_FRAME = 16 / 10;
  // A photo file's width over its height (0 when it can't be read), once per version of the file.
  const imageSize = (() => {
    try {
      const library = require(require.resolve("image-size", { paths: [require.resolve("@11ty/eleventy-img")] }));
      return library.imageSize || library.default || library;
    } catch { return null; }
  })();
  const naturalRatio = (src = "") => {
    if (!imageSize || !/^\/assets\//.test(src)) return 0;
    const file = path.join("src", decodeURIComponent(src.split(/[?#]/)[0]));
    if (!versionOf(file)) return 0;
    return fromFile("ratio", file, () => {
      try {
        const size = imageSize(file);
        // EXIF orientations 5 to 8 show the photo turned a quarter.
        if (size.width && size.height) return size.orientation >= 5 ? size.height / size.width : size.width / size.height;
      } catch {}
      return 0;
    });
  };
  // A photo in a frame. The frame has a shape (whole: the photo's own). The whole photo sits in
  // it at a zoom (1 fits it inside the frame); cropX and cropY (0 to 100) place it across and
  // down the frame or, where it's larger than the frame, choose the part that shows. Beyond the
  // photo: the page's color (blank) or a matched color. `w` and `h` are the photo's size in % of
  // the frame's width and height; `ratio` is the frame's width over its height.
  const cropOf = (variant = {}, natural = 0, fixedFrame = 0) => {
    const view = {
      frameAspect: fixedFrame ? "fixed" : FRAME_ASPECTS.includes(variant.frameAspect) ? variant.frameAspect : "natural",
      frameRatio: within(variant.frameRatio, 0.3, 3, 1),
      cropZoom: within(variant.cropZoom, 0.2, 5, 1),
      cropX: within(variant.cropX, 0, 100, 50),
      cropY: within(variant.cropY, 0, 100, 50),
      cropFill: variant.cropFill === "match" ? "match" : "blank",
      cropColor: /^#[0-9a-f]{6}$/i.test(variant.cropColor || "") ? variant.cropColor : "#252525"
    };
    const frame = fixedFrame || (view.frameAspect === "natural" ? natural : view.frameAspect === "free" ? view.frameRatio : ASPECTS[view.frameAspect]);
    // The whole photo at its own shape: nothing to crop or place.
    const plain = !fixedFrame && view.frameAspect === "natural" && view.cropZoom === 1;
    view.ratio = frame ? round(frame) : 0;
    // A More card whose photo can't be measured shows it whole, as without settings.
    view.crop = Boolean(frame) && !plain && (Boolean(natural) || !fixedFrame);
    if (view.crop) {
      const shape = natural || frame;
      view.w = round(view.cropZoom * Math.min(1, shape / frame) * 100);
      view.h = round(view.cropZoom * Math.min(1, frame / shape) * 100);
    }
    return view;
  };
  const coverView = (entry = {}, device = "desktop") => {
    const variant = entry.variants?.dedicated?.[device] || {};
    const portrait = device === "desktop" && variant.layout === "portrait";
    return {
      layout: portrait ? "portrait" : "landscape",
      photoWidth: within(variant.photoWidth, 25, 75, 50),
      // Beside a portrait photo, the title is outside it.
      titlePlacement: portrait ? "outside" : placementOf(variant) || "outside",
      ...cropOf(variant, naturalRatio(entry.image))
    };
  };
  eleventyConfig.addFilter("coverView", coverView);
  eleventyConfig.addFilter("tileView", (entry = {}, device = "desktop") => {
    const page = coverView(entry, device);
    if (!entry.tile?.separate) return page;
    const variant = entry.variants?.shared?.[device] || {};
    return { titlePlacement: placementOf(variant) || page.titlePlacement, ...cropOf(variant, naturalRatio(entry.tile.image || entry.image)) };
  });
  // More shows what the tile shows: the key photo, or the tile's own photo when it has one.
  const morePhoto = (entry = {}) => (entry.tile?.separate && entry.tile?.image) || entry.image || entry.tile?.image || "";
  eleventyConfig.addFilter("moreView", (entry = {}) => cropOf(entry.variants?.more?.desktop, naturalRatio(morePhoto(entry)), MORE_FRAME));
  // The style variables of a photo in a frame: `name` is desktop or mobile (a cover or tile) or
  // more (a More card).
  eleventyConfig.addFilter("cropStyle", (view = {}, name = "desktop") => {
    const prefix = name === "more" ? "--more" : `--crop-${name}`;
    let style = view.ratio && name !== "more" ? `${prefix}-ratio: ${view.ratio}; ` : "";
    if (view.crop) style += `${prefix}-w: ${view.w}%; ${prefix}-h: ${view.h}%; ${prefix}-x: ${view.cropX / 100}; ${prefix}-y: ${view.cropY / 100}; ${prefix}-color: ${view.cropColor}; `;
    return style;
  });
  // The label on a tile, cover or More card: "Article" on the Articles page (and on the cover
  // of anything on it); otherwise "Open source" when it has a GitHub repository, else "Project".
  const kindOf = (entry = {}, slug = "", posts = {}, list = "") => {
    const inArticles = (posts.order?.articles || []).includes(slug);
    if (list === "articles" || (!list && inArticles)) return "Article";
    // A label set in Studio (posts.json `kind`) wins over the repository rule.
    if (entry.kind === "Project" || entry.kind === "Open source") return entry.kind;
    return entry.repo ? "Open source" : "Project";
  };
  eleventyConfig.addFilter("kindOf", kindOf);
  // The home page's three articles and three projects (posts.json `home`, set in Studio). A
  // slot that's empty, or names a post no longer on that list, takes the next on the list
  // that isn't on the home page yet.
  // A home page pick's photo: its link preview (1200×630, cropped in Studio's Cover panel).
  // Before one is saved, the photo the link preview would use, filled and centered on the
  // same point, which is how the link preview starts out.
  eleventyConfig.addFilter("homePhoto", previewPhoto);
  // A video in the link preview's frame (the home page): the same zoom, place and color as its
  // link preview crop, as style variables.
  eleventyConfig.addFilter("previewCrop", (entry = {}) => {
    const view = cropOf(entry.variants?.share?.desktop, naturalRatio(entry.image), 1200 / 630);
    if (!view.crop) return "";
    return `--pv-w: ${view.w}%; --pv-h: ${view.h}%; --pv-x: ${view.cropX / 100}; --pv-y: ${view.cropY / 100}; background: ${view.cropFill === "match" ? view.cropColor : "var(--soft)"};`;
  });

  // Cards in page text: a <figure class="post-card" data-card="slug"> is filled, every build,
  // with a card linking to that article, project or subtile item: its link preview photo,
  // label, date, title and summary. The card is marked data-generated, so Studio's editor
  // saves only the figure; it moves like a photo there.
  const GITHUB_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .8a11.4 11.4 0 0 0-3.6 22.2c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.8.1-.8 1.2.1 1.9 1.3 1.9 1.3 1.1 1.9 2.9 1.3 3.6 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.2 11.2 0 0 1 6 0C17.5 4.3 18.5 4.6 18.5 4.6c.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .4.2.7.8.6A11.4 11.4 0 0 0 12 .8Z"/></svg>';
  const cardOf = (data, slug) => {
    const entry = data.posts?.[slug];
    if (!entry?.url || (entry.draft && !process.env.STUDIO_DRAFTS)) return "";
    const escape = (text) => String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const link = entry.page === "link";
    const github = link && /^https:\/\/github\.com\//.test(entry.url);
    const photo = previewPhoto(entry);
    const date = entry.date ? new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(entry.date)) : "";
    const image = photo.src ? `<img src="${escape(photo.src)}" alt="" width="1200" height="630" loading="lazy" decoding="async"${photo.position !== "50% 50%" ? ` style="object-position: ${photo.position}"` : ""}>` : "";
    return `<a class="post-card-link" href="${escape(entry.url)}"${link ? ' rel="noopener"' : ""} data-generated contenteditable="false">`
      + `<span class="post-card-photo">${image || (github ? GITHUB_MARK : "")}${image && github ? `<span class="subtile-badge">${GITHUB_MARK}</span>` : ""}</span>`
      + `<span class="post-card-text"><span class="post-meta"><span class="post-kind">${escape(kindOf(entry, slug, data))}</span>${date ? `<time datetime="${escape(entry.date)}">${date}</time>` : ""}</span>`
      + `<span class="post-card-title">${escape(entry.title)}</span>${entry.summary ? `<span class="post-card-summary">${escape(entry.summary)}</span>` : ""}</span></a>`;
  };
  eleventyConfig.addTransform("post-cards", function (content) {
    if (!(this.page.outputPath || "").endsWith(".html") || !content.includes("data-card=")) return content;
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join("src", "_data", "posts.json"), "utf8")); } catch { return content; }
    return content.replace(/(<figure\b[^>]*\bdata-card="([^"]+)"[^>]*>)([\s\S]*?)(<\/figure>)/g, (whole, open, slug, inner, close) => {
      const caption = (inner.match(/<figcaption[\s\S]*?<\/figcaption>/) || [""])[0];
      return `${open}${cardOf(data, slug)}${caption}${close}`;
    });
  });
  eleventyConfig.addFilter("homePicks", (posts = {}, list, showDrafts = false) => {
    const lists = ["articles", "projects"];
    const shown = (slug) => posts.posts?.[slug] && (showDrafts || !posts.posts[slug].draft);
    const orders = Object.fromEntries(lists.map((name) => [name, (posts.order?.[name] || []).filter(shown)]));
    const picks = Object.fromEntries(lists.map((name) => [name, [0, 1, 2].map((index) => {
      const slug = posts.home?.[name]?.[index];
      // Projects can also show a subtile item (`page: "link"`).
      const item = name === "projects" && posts.posts?.[slug]?.page === "link" && shown(slug);
      return slug && (orders[name].includes(slug) || item) ? slug : null;
    })]));
    const used = new Set(lists.flatMap((name) => picks[name].filter(Boolean)));
    for (const name of lists) {
      picks[name] = picks[name].map((slug) => {
        if (slug) return slug;
        const next = orders[name].find((each) => !used.has(each));
        if (next) used.add(next);
        return next || null;
      }).filter(Boolean);
    }
    return picks[list] || [];
  });
  // Subtiles: small links under a tile on the Projects page (posts.json `subtiles`, set in
  // Studio's Cover panel). Each is a page of this site ({ post: slug }), shown with its label,
  // title and photo, or a link ({ url, title }); a GitHub link shows the repository's name when
  // it has no title. Drafts are left out of the live site.
  // Each shows as a tile at 70% of its parent's width, photo beside text, with a line saying what
  // it includes (`text`). A page uses its link preview photo, label, date and title, and has a
  // GitHub badge linking to its repository when it's open source. A link can have a photo
  // (`photo`); a GitHub link has the GitHub badge on it.
  eleventyConfig.addFilter("subtilesOf", (entry = {}, posts = {}) => (entry.subtiles || []).map((item, index) => {
    if (item.post) {
      const sub = posts.posts?.[item.post];
      if (!sub?.url || (sub.draft && !process.env.STUDIO_DRAFTS)) return null;
      const kind = kindOf(sub, item.post, posts);
      const list = kind === "Article" ? "articles" : "projects";
      const photo = previewPhoto(sub);
      // A subtile item (posts.json `page: "link"`) has no page: its tile goes to its link.
      const link = sub.page === "link";
      let github = false;
      if (link) { try { github = new URL(sub.url).hostname === "github.com"; } catch {} }
      return {
        href: sub.url, kind, date: sub.date || "",
        title: sub.tile?.[list]?.title || sub.title,
        text: item.text || (link ? sub.summary || "" : ""),
        photo: photo.src, position: photo.position === "50% 50%" ? "" : photo.position,
        repo: !link && kind === "Open source" ? sub.repo : "",
        github, external: link, index
      };
    }
    let address;
    try { address = new URL(item.url); } catch { return null; }
    if (address.protocol !== "https:") return null;
    const github = address.hostname === "github.com";
    const name = github ? address.pathname.replace(/^\/+|\/+$/g, "") : address.hostname.replace(/^www\./, "");
    return { href: item.url, kind: github ? "Open source" : "Link", title: item.title || name, text: item.text || "", photo: item.photo || "", github, external: true, index };
  }).filter(Boolean));
  eleventyConfig.addFilter("linksTo", (subtiles = [], url = "") => Boolean(url) && subtiles.some((item) => item.href === url));
  // Candidates for "More" at the bottom of a page: listed, published pages other than this
  // one, from one list or both.
  eleventyConfig.addFilter("moreCandidates", (posts = {}, pageUrl = "", from = "") => {
    const lists = from ? [from] : ["articles", "projects"];
    const own = from === "articles" ? "projects" : from === "projects" ? "articles" : "";
    const skip = new Set(own ? posts.order?.[own] || [] : []);
    const seen = new Set();
    const result = [];
    for (const list of lists) {
      for (const slug of posts.order?.[list] || []) {
        const entry = posts.posts?.[slug];
        if (!entry || entry.draft || !entry.url || entry.url === pageUrl || seen.has(slug) || skip.has(slug)) continue;
        seen.add(slug);
        const override = entry.tile?.[list] || {};
        result.push({
          slug,
          entry,
          title: override.title || entry.title,
          kind: kindOf(entry, slug, posts, list),
          photo: morePhoto(entry)
        });
      }
    }
    return result;
  });
  // Published posts, newest first, for the feed.
  eleventyConfig.addFilter("postsByDate", (posts = {}) => Object.entries(posts.posts || {})
    .filter(([, entry]) => entry.url && !entry.draft && entry.date)
    .map(([slug, entry]) => ({ slug, ...entry }))
    .sort((a, b) => b.date.localeCompare(a.date)));

  // Contents that keep themselves up to date: a <nav class="toc" data-toc="auto"> gets a
  // list of the page's headings (H2, with its H3s under it) that come after it in the
  // article. A heading without an id gets one from its text. The list is marked
  // data-generated: Studio's editor leaves it out of what it saves.
  eleventyConfig.addTransform("auto-contents", function (content) {
    if (!(this.page.outputPath || "").endsWith(".html") || !content.includes('data-toc="auto"')) return content;
    const navStart = content.indexOf('data-toc="auto"');
    const open = content.lastIndexOf("<nav", navStart);
    const close = content.indexOf("</nav>", navStart);
    if (open < 0 || close < 0) return content;
    const articleEnd = content.indexOf("</article>", close);
    const end = articleEnd < 0 ? content.length : articleEnd;
    const plain = (html) => html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const used = new Set([...content.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
    const slugOf = (text) => {
      const base = text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&[a-z#0-9]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section";
      let id = base;
      for (let index = 2; used.has(id); index += 1) id = `${base}-${index}`;
      used.add(id);
      return id;
    };
    const headings = [];
    const body = content.slice(close, end).replace(/<h([23])((?:\s[^>]*)?)>([\s\S]*?)<\/h\1>/g, (whole, level, attributes, inner) => {
      const text = plain(inner);
      if (!text) return whole;
      let id = (attributes.match(/\sid="([^"]+)"/) || [])[1];
      let tag = `<h${level}${attributes}>`;
      if (!id) { id = slugOf(text); tag = `<h${level} id="${id}"${attributes}>`; }
      headings.push({ level: Number(level), id, text });
      return `${tag}${inner}</h${level}>`;
    });
    const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    let list = "";
    let openSub = false;
    headings.forEach((heading, index) => {
      if (heading.level === 2 || index === 0) {
        if (openSub) { list += "</ol>"; openSub = false; }
        if (index) list += "</li>";
        list += `<li><a href="#${heading.id}">${escapeHtml(heading.text)}</a>`;
      } else {
        if (!openSub) { list += "<ol>"; openSub = true; }
        list += `<li><a href="#${heading.id}">${escapeHtml(heading.text)}</a></li>`;
      }
    });
    if (openSub) list += "</ol>";
    if (headings.length) list += "</li>";
    const generated = headings.length ? `<ol data-generated>${list}</ol>` : `<p data-generated class="toc-empty">Headings added below this show here.</p>`;
    return content.slice(0, close) + generated + body + content.slice(end);
  });

  const dateFormat = new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  eleventyConfig.addFilter("readableDate", (value) => (value ? dateFormat.format(new Date(value)) : ""));

  eleventyConfig.addFilter("shortDate", (value) => {
    if (!value) return "";
    const date = new Date(value);
    return `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, "0")}.${String(date.getUTCDate()).padStart(2, "0")}`;
  });

  eleventyConfig.addFilter("isoDate", (value) => {
    if (!value) return "";
    return new Date(value).toISOString();
  });

  eleventyConfig.addFilter("xmlEscape", (value) => String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;"));

  eleventyConfig.addFilter("excerpt", (value, length = 150) => {
    const text = String(value || "")
      .replace(/<[^>]*>/g, "")
      .replace(/[#*_`>]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
  });

  eleventyConfig.addNunjucksAsyncShortcode("responsiveImage", async function (src, alt, sizes = "100vw") {
    const metadata = await Image(path.resolve(src), {
      widths: [480, 800, 1200],
      formats: ["avif", "webp", "jpeg"],
      outputDir: "./_site/assets/generated/",
      urlPath: "/assets/generated/",
      filenameFormat: function (id, srcPath, width, format) {
        const sourceName = path.basename(srcPath, path.extname(srcPath));
        return `${sourceName}-${width}w.${format}`;
      }
    });
    return Image.generateHTML(metadata, {
      alt,
      sizes,
      loading: "lazy",
      decoding: "async"
    });
  });

  eleventyConfig.addCollection("notes", (collectionApi) => collectionApi
    .getFilteredByGlob("src/notes/*.md")
    .filter((item) => !item.data.draft)
    .sort((a, b) => b.date - a.date));

  return {
    dir: {
      input: "src",
      includes: "_includes",
      data: "_data",
      output: "_site"
    },
    templateFormats: ["md", "njk", "html", "xml", "txt"],
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    passthroughFileCopy: true,
    pathPrefix: "/"
  };
};

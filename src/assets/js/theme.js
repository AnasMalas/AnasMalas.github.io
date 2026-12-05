(function () {
  const root = document.documentElement;
  const themeSelect = document.querySelector("[data-appearance]");
  const validThemes = ["system", "light", "dark"];
  let theme = validThemes.includes(root.dataset.theme) ? root.dataset.theme : "system";

  function setTheme(nextTheme) {
    theme = validThemes.includes(nextTheme) ? nextTheme : "system";
    root.dataset.theme = theme;
    if (themeSelect) themeSelect.value = theme;
    try { localStorage.setItem("anas-appearance", theme); } catch (error) {}
  }

  if (themeSelect) {
    themeSelect.value = theme;
    themeSelect.addEventListener("change", function () { setTheme(themeSelect.value); });
  }

  // "More" at the bottom of a page: three of the listed pages, picked at random per visit.
  document.querySelectorAll("[data-more]").forEach(function (section) {
    const items = Array.from(section.querySelectorAll(".more-item"));
    for (let index = items.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [items[index], items[other]] = [items[other], items[index]];
    }
    items.forEach(function (item, index) {
      item.hidden = index >= 3;
      item.parentElement.appendChild(item);
    });
  });

  // ---- Search: the search page and the 404 page's guesses. A little forgiving: a word matches
  // when it's in the text (also with spaces and dashes taken out, so "usbc" finds "USB-C"), or,
  // for words of 5 letters or more, when a word there or the start of one is a letter off (two
  // letters for words of 8 or more).
  function normalize(value) {
    return String(value || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
  }

  function textOf(value) {
    const plain = normalize(value);
    return {
      plain: plain,
      compact: plain.replace(/[^a-z0-9]+/g, ""),
      words: Array.from(new Set(plain.split(/[^a-z0-9]+/).filter(function (word) { return word.length >= 3; })))
    };
  }

  // Letters to change, add, remove or swap to turn a into b, if at most `most`.
  function closeEnough(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return false;
    let before = null;
    let previous = Array.from({ length: b.length + 1 }, function (_, index) { return index; });
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      let best = i;
      for (let j = 1; j <= b.length; j += 1) {
        let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (before && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
        current.push(value);
        best = Math.min(best, value);
      }
      if (best > most) return false;
      before = previous;
      previous = current;
    }
    return previous[b.length] <= most;
  }

  // 2: the word is in the text; 1: close to a word in it; 0: not there.
  function matchIn(term, text) {
    if (!term) return 0;
    if (text.plain.includes(term) || text.compact.includes(term)) return 2;
    if (term.length < 5) return 0;
    const most = term.length >= 8 ? 2 : 1;
    for (const word of text.words) {
      if (closeEnough(term, word, most)) return 1;
      if (word.length > term.length && closeEnough(term, word.slice(0, term.length), most)) return 1;
    }
    return 0;
  }

  // The 404 page: the words in the address, matched against the search index; the best three
  // show with their link preview photos.
  const guessBox = document.querySelector("[data-not-found-guess]");
  if (guessBox) {
    const skip = new Set(["articles", "projects", "notes", "html", "index", "www", "the", "and"]);
    let path = location.pathname;
    try { path = decodeURIComponent(path); } catch (error) {}
    const words = normalize(path).split(/[^a-z0-9]+/).filter(function (word) { return word.length > 1 && !skip.has(word); });
    if (words.length) {
      fetch("/search-index.json").then(function (response) { return response.json(); }).then(function (items) {
        const found = items.map(function (item) {
          const url = textOf(item.url);
          const title = textOf(item.title);
          const content = textOf(item.content);
          const score = words.reduce(function (sum, word) { return sum + matchIn(word, url) * 2 + matchIn(word, title) * 1.5 + matchIn(word, content) * 0.5; }, 0);
          return { item: item, score: score };
        }).filter(function (each) { return each.score > 1; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 3);
        if (!found.length) return;
        const list = guessBox.querySelector("ul");
        found.forEach(function (each) {
          const item = each.item;
          const entry = document.createElement("li");
          const link = document.createElement("a");
          link.className = "not-found-pick";
          link.href = item.url;
          const photo = item.preview || item.image;
          if (photo) {
            const image = document.createElement("img");
            image.src = photo;
            image.alt = "";
            image.decoding = "async";
            if (item.position && item.position !== "50% 50%") image.style.objectPosition = item.position;
            link.appendChild(image);
          } else {
            const blank = document.createElement("span");
            blank.className = "not-found-blank";
            link.appendChild(blank);
          }
          const text = document.createElement("span");
          text.className = "not-found-text";
          const meta = document.createElement("span");
          meta.className = "post-meta";
          const kind = document.createElement("span");
          kind.className = "post-kind";
          kind.textContent = item.type;
          meta.appendChild(kind);
          const title = document.createElement("strong");
          title.textContent = item.title;
          text.append(meta, title);
          link.appendChild(text);
          entry.appendChild(link);
          list.appendChild(entry);
        });
        guessBox.hidden = false;
      }).catch(function () {});
    }
  }

  const searchInput = document.querySelector("[data-search-input]");
  const resultsRoot = document.querySelector("[data-search-results]");
  const summary = document.querySelector("[data-search-summary]");
  if (!resultsRoot || !summary) return;

  function resultSnippet(item, terms) {
    let text = String(item.content || item.summary || "").replace(/\s+/g, " ").trim();
    if (text.startsWith(String(item.title || ""))) {
      text = text.slice(String(item.title).length).trim();
    }
    const normalized = normalize(text);
    const positions = terms.map(function (term) { return normalized.indexOf(term); }).filter(function (position) { return position >= 0; });
    const matchAt = positions.length ? Math.min.apply(null, positions) : 0;
    const start = Math.max(0, matchAt - 72);
    const end = Math.min(text.length, start + 220);
    return `${start ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
  }

  const params = new URLSearchParams(window.location.search);
  const query = (params.get("q") || "").trim();
  if (searchInput) searchInput.value = query;
  if (!query) return;

  summary.textContent = `Searching for “${query}”…`;
  fetch("/search-index.json").then(function (response) {
    if (!response.ok) throw new Error("Search index unavailable");
    return response.json();
  }).then(function (items) {
    const terms = normalize(query).split(" ").filter(Boolean);
    const matches = items.map(function (item, order) {
      const title = normalize(item.title);
      const titleText = textOf(item.title);
      const type = normalize(item.type);
      const all = textOf(`${item.title} ${item.type} ${item.section || ""} ${item.repo || ""} ${item.content}`);
      let score = 0;
      for (const term of terms) {
        const found = matchIn(term, all);
        if (!found) return null;
        if (title === term) score += 12;
        else if (title.startsWith(term)) score += 8;
        else if (title.includes(term)) score += 5;
        else if (matchIn(term, titleText)) score += 3;
        if (type.includes(term)) score += 2;
        // A near match ranks below the same word spelled as written.
        if (found === 1) score -= 1;
      }
      return { item: item, score: score, order: order };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score || a.order - b.order; });

    summary.textContent = matches.length
      ? `${matches.length} result${matches.length === 1 ? "" : "s"} for “${query}”`
      : `No results for “${query}”`;

    matches.forEach(function (match) {
      const item = match.item;
      const article = document.createElement("article");
      article.className = `search-result${item.image ? " search-result-image" : ""}`;
      const link = document.createElement("a");
      link.href = item.url;
      if (item.image) {
        const image = document.createElement("img");
        image.src = item.image;
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        link.appendChild(image);
      }
      const copy = document.createElement("div");
      const meta = document.createElement("div");
      meta.className = "search-result-meta";
      const kind = document.createElement("span");
      kind.className = "post-kind";
      kind.textContent = item.type;
      meta.appendChild(kind);
      if (item.date) {
        const time = document.createElement("time");
        time.dateTime = item.date;
        time.textContent = new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(item.date));
        meta.appendChild(time);
      }
      const heading = document.createElement("h2");
      heading.textContent = item.title;
      const excerpt = document.createElement("p");
      excerpt.textContent = resultSnippet(item, terms);
      copy.append(meta, heading, excerpt);
      link.appendChild(copy);
      article.appendChild(link);
      if (item.alternateUrl || item.repo) {
        const related = document.createElement("div");
        related.className = "search-result-links";
        if (item.alternateUrl) {
          const alternate = document.createElement("a");
          alternate.href = item.alternateUrl;
          alternate.textContent = `${item.alternateLabel} ↗`;
          related.appendChild(alternate);
        }
        if (item.repo) {
          const repository = document.createElement("a");
          repository.href = item.repo;
          repository.rel = "noopener";
          repository.textContent = "GitHub repository ↗";
          related.appendChild(repository);
        }
        article.appendChild(related);
      }
      resultsRoot.appendChild(article);
    });
  }).catch(function () {
    summary.textContent = "Search is temporarily unavailable. Please try again.";
  });
}());

// Whatever a link adds after a page's address (?utm_source=chatgpt.com) is counted by asking
// for /tag/<page>~/<what was added>. That address doesn't exist, so it costs only a 404, and
// Cloudflare's request log keeps its path: the analytics archive saves it every day, with no
// Worker involved. Click IDs (fbclid, gclid and the like) and email addresses become *. Once
// per page and tag per tab.
(function () {
  if (!location.search) return;
  const hidden = /^(fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|ttclid|twclid|li_fat_id|igshid|igsh|mc_eid|_hsenc|_hsmi|mkt_tok|yclid|rdt_cid|srsltid|epik|_gl|si|sc_cid)$/i;
  const parts = [];
  new URLSearchParams(location.search).forEach(function (value, name) {
    if (value && (hidden.test(name) || value.indexOf("@") >= 0)) value = "*";
    parts.push(name.slice(0, 40) + (value ? "=" + value.slice(0, 60) : ""));
  });
  const tag = parts.join("&").slice(0, 300);
  if (!tag) return;
  const key = "tag " + location.pathname + " " + tag;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch (error) {}
  fetch("/tag" + location.pathname + "~/" + encodeURIComponent(tag), { method: "HEAD", cache: "no-store", credentials: "omit", keepalive: true }).catch(function () {});
}());

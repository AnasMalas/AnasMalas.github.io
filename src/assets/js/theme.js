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

  const searchInput = document.querySelector("[data-search-input]");
  const resultsRoot = document.querySelector("[data-search-results]");
  const summary = document.querySelector("[data-search-summary]");
  if (!resultsRoot || !summary) return;

  function normalize(value) {
    return String(value || "").normalize("NFKD").toLowerCase().trim().replace(/\s+/g, " ");
  }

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
      const type = normalize(item.type);
      const haystack = normalize(`${item.title} ${item.type} ${item.section || ""} ${item.repo || ""} ${item.content}`);
      if (!terms.every(function (term) { return haystack.includes(term); })) return null;
      let score = 0;
      terms.forEach(function (term) {
        if (title === term) score += 12;
        else if (title.startsWith(term)) score += 8;
        else if (title.includes(term)) score += 5;
        if (type.includes(term)) score += 2;
      });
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

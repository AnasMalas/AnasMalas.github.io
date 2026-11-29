// Photo viewer: click a photo in a page to see it full screen, at its largest size.
// Wheel, pinch or a click zooms; drag pans when zoomed. Esc, the close button or a
// click outside the photo closes it.
(function () {
  // Studio shows pages in frames, where a click on a photo selects it for editing.
  if (window.self !== window.top) return;

  const MIN_WIDTH = 120; // smaller image files (icons, logos) stay as they are
  const MAX_ZOOM = 8;
  const CLICK_ZOOM = 2.5;
  const MARGIN = 12;
  const MOVE_SLOP = 6; // px a press can move and still count as a click

  function zoomable(img) {
    if (!img.closest("main") || img.closest("a, button, .reading-sidebar, [contenteditable='true']")) return false;
    // The file's own width: a photo shown small in a narrow column is the one worth enlarging.
    return (Number(img.getAttribute("width")) || img.naturalWidth) >= MIN_WIDTH;
  }

  function mark(img) {
    img.classList.add("zoomable");
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    img.setAttribute("aria-label", img.alt ? "Enlarge photo: " + img.alt : "Enlarge photo");
  }
  document.querySelectorAll("main img").forEach(function (img) {
    if (zoomable(img)) mark(img);
    // A photo with no size given has none until it loads.
    else if (!img.complete) img.addEventListener("load", function () { if (zoomable(img)) mark(img); }, { once: true });
  });

  // The largest file in srcset, else the file shown.
  function largest(img) {
    let best = { url: img.currentSrc || img.src, width: Number(img.getAttribute("width")) || img.naturalWidth };
    (img.getAttribute("srcset") || "").split(",").forEach(function (entry) {
      const parts = entry.trim().split(/\s+/);
      const width = parseInt(parts[1], 10);
      if (parts[0] && /w$/.test(parts[1] || "") && width > (best.found || 0)) best = { url: parts[0], width: width, found: width };
    });
    return best;
  }

  let viewer, photo, source;
  let naturalWidth = 1, naturalHeight = 1, fitWidth = 1, fitHeight = 1;
  let scale = 1, x = 0, y = 0;
  const pointers = new Map();
  let press = null;

  function build() {
    viewer = document.createElement("dialog");
    viewer.className = "photo-viewer";
    viewer.setAttribute("aria-label", "Photo viewer");
    photo = document.createElement("img");
    photo.alt = "";
    photo.draggable = false;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "photo-viewer-close";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    close.addEventListener("click", function () { viewer.close(); });
    viewer.append(photo, close);
    document.body.append(viewer);

    viewer.addEventListener("close", function () {
      // The event can arrive after the viewer was opened again; then there's nothing to undo.
      if (viewer.open) return;
      document.documentElement.classList.remove("photo-viewer-open");
      photo.removeAttribute("src");
      pointers.clear();
      if (source && source.isConnected) source.focus({ preventScroll: true });
      source = null;
    });
    viewer.addEventListener("wheel", onWheel, { passive: false });
    viewer.addEventListener("pointerdown", onDown);
    viewer.addEventListener("pointermove", onMove);
    viewer.addEventListener("pointerup", onUp);
    viewer.addEventListener("pointercancel", onUp);
    // Safari's own pinch would zoom the page behind.
    ["gesturestart", "gesturechange"].forEach(function (name) {
      viewer.addEventListener(name, function (event) { event.preventDefault(); });
    });
    window.addEventListener("resize", function () { if (viewer.open) { fit(); draw(false); } });
  }

  // Fit the photo in the window, up to twice its own size, centered.
  function fit() {
    const room = Math.min((window.innerWidth - 2 * MARGIN) / naturalWidth, (window.innerHeight - 2 * MARGIN) / naturalHeight, 2);
    fitWidth = naturalWidth * room;
    fitHeight = naturalHeight * room;
    photo.style.width = fitWidth + "px";
    photo.style.height = fitHeight + "px";
    scale = 1;
    keepInView();
  }

  // A photo smaller than the window stays centered; a larger one can't leave a gap at an edge.
  function keepInView() {
    const width = fitWidth * scale, height = fitHeight * scale;
    const roomX = window.innerWidth - width, roomY = window.innerHeight - height;
    x = roomX >= 0 ? roomX / 2 : Math.min(0, Math.max(roomX, x));
    y = roomY >= 0 ? roomY / 2 : Math.min(0, Math.max(roomY, y));
  }

  function draw(animate) {
    photo.classList.toggle("animate", animate);
    photo.style.transform = "translate(" + x + "px, " + y + "px) scale(" + scale + ")";
    viewer.classList.toggle("zoomed", scale > 1.01);
  }

  // Zoom to a new scale, keeping the point under (px, py) where it is.
  function zoomAt(px, py, next) {
    next = Math.min(MAX_ZOOM, Math.max(1, next));
    const change = next / scale;
    x = px - (px - x) * change;
    y = py - (py - y) * change;
    scale = next;
    keepInView();
  }

  function open(img) {
    if (!viewer) build();
    source = img;
    const best = largest(img);
    const ratio = img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth
      : Number(img.getAttribute("height")) / Number(img.getAttribute("width")) || 1;
    naturalWidth = best.width || img.naturalWidth || 1000;
    naturalHeight = naturalWidth * ratio;
    photo.alt = img.alt;
    photo.src = img.currentSrc || img.src;
    if (best.url && best.url !== photo.src && !photo.src.endsWith(best.url)) {
      const full = new Image();
      full.onload = function () { if (source === img) photo.src = full.src; };
      full.src = best.url;
    }
    document.documentElement.classList.add("photo-viewer-open");
    viewer.showModal();
    fit();
    draw(false);
  }

  // Capture, so this sees a collapsed card before theme.js opens it: that click opens the
  // card, not the photo.
  document.addEventListener("click", function (event) {
    const img = event.target.closest && event.target.closest("img.zoomable");
    if (!img || img.closest("[data-disclosure][data-open='false']")) return;
    event.preventDefault();
    open(img);
  }, true);
  document.addEventListener("keydown", function (event) {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches && event.target.matches("img.zoomable")) {
      event.preventDefault();
      open(event.target);
    }
  });

  function onWheel(event) {
    event.preventDefault();
    const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
    // A trackpad pinch arrives as a wheel event with ctrlKey and small steps.
    const factor = Math.exp(-event.deltaY * step * (event.ctrlKey ? 0.01 : 0.0015));
    zoomAt(event.clientX, event.clientY, scale * factor);
    draw(false);
  }

  function onDown(event) {
    if (event.target.closest(".photo-viewer-close")) return;
    try { viewer.setPointerCapture(event.pointerId); } catch (error) {}
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) press = { x: event.clientX, y: event.clientY, target: event.target, moved: false };
    else if (press) press.moved = true; // a pinch is never a click
  }

  function onMove(event) {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const now = { x: event.clientX, y: event.clientY };
    if (pointers.size === 1) {
      if (press && Math.hypot(now.x - press.x, now.y - press.y) > MOVE_SLOP) press.moved = true;
      if (press && press.moved && scale > 1.01) {
        x += now.x - last.x;
        y += now.y - last.y;
        keepInView();
        viewer.classList.add("dragging");
        draw(false);
      }
    } else if (pointers.size === 2) {
      const other = Array.from(pointers.entries()).find(function (entry) { return entry[0] !== event.pointerId; })[1];
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      const midX = (now.x + other.x) / 2, midY = (now.y + other.y) / 2;
      x += midX - (last.x + other.x) / 2;
      y += midY - (last.y + other.y) / 2;
      if (before > 0) zoomAt(midX, midY, scale * after / before);
      else keepInView();
      draw(false);
    }
    pointers.set(event.pointerId, now);
  }

  function onUp(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) return;
    viewer.classList.remove("dragging");
    const click = press && !press.moved && event.type === "pointerup";
    const target = press && press.target;
    press = null;
    if (!click) return;
    if (target === photo) {
      // A click on the photo zooms in there, or back out to the whole photo.
      if (scale > 1.01) zoomAt(event.clientX, event.clientY, 1);
      else zoomAt(event.clientX, event.clientY, CLICK_ZOOM);
      draw(true);
    } else if (target === viewer) {
      viewer.close();
    }
  }
})();

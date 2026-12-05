# Anas Malas — Hardware Engineer

This is a small, static Eleventy site for engineering notes, teardown reports, and hardware projects. It ships plain HTML, CSS, a tiny theme switcher, and no analytics.

## Preview it locally

1. Install the current Node.js LTS release from [nodejs.org](https://nodejs.org/).
2. Double-click `preview.cmd`.
3. The first run installs the site tools. Later runs open the live preview at `http://localhost:8080/`.

The preview watches the source files and refreshes when they change. The public site does not include build dependencies.

## Edit and publish with Studio

Double-click `studio.cmd`. The Studio builds the site and opens at `http://127.0.0.1:4173/studio/`.

1. Pick a page from the menu at the top: Site (the Articles and Projects pages, About), Articles, Projects (with Open source and The Negotiator II's Update and Changelog pages under it), and anything on no list. Drafts are marked. Type to find a page; **+ New article** and **+ New project** are at the bottom.
2. Turn the four previews on or off. They are arranged as desktop light / mobile light, then desktop dark / mobile dark; Studio opens with the two dark ones. Desktop previews can switch between 1440×900 (16:10) and 1440×810 (16:9); phones stay at 390×844. Every screen keeps its exact ratio and uses blank space around it when needed, so all four fit without scrolling. A single desktop preview fills the preview wall. One desktop and one phone show side by side at the same height, as tall as fits. Drag the line between the previews, or the edge of the code panel, to resize them; double-click a line to reset it. **Focus** (or `F`) gives the previews that are on the whole screen, with every control in a compact ribbon (hover a button for what it does). Desktop previews can be 16:10 (1440 × 900), 16:9 (1440 × 810) or Full (the page at the size of its space). Previews are shrunk to fit but never enlarged, so all three show at the same zoom. The pin keeps the ribbon showing; unpinned, it hides until the mouse reaches the top of the screen. Esc leaves focus mode.
3. Click **Edit** and write directly on the real page. See "Writing on the page" below.
4. **Cover** (on an article or project) sets everything about it that isn't its text:
   - **Key photo:** at the top of its page, on its tile and in More. **Choose…** uploads one (resized to WebP); **From the page** picks one of the page's photos (for a subtile item, **From the tile**: the photos of the tile it sits under and of all its subtiles, and the photos on the pages they go to; a photo uploaded for a subtile item goes in its project's photo folder). Write its description under it.
   - **Top of the page**, for desktop and phone. **Layout** (desktop only): Landscape puts the photo across the page with the title under it (Out) or over it (top, bottom, left, right, or on a fade); Portrait puts the photo on the left, **Width** of the page, with the title beside it. Phones always show the photo above the title. The top of a page always fits the first screen with its title: a tall photo is narrowed to at most 55% of the window's height (52% on phones; 78% beside the title in Portrait). Readers can click the photo to see it whole.
   - **Frame:** each place shows the whole photo in a frame, the box's shape on the page: Whole (the photo's own shape), 16:9, 4:3, 3:4 or Free (with a Shape slider, width over height). **Zoom** 1 (**Fit**) shows the whole photo inside the frame; **Fill** makes it just cover the frame. A photo that covered its frame keeps covering it when you change the frame. In the crop editor the photo runs past the frame, dimmed: drag it (or use the arrow keys) to place it in the frame, or to choose the part that shows when it's larger. Scroll to zoom. It snaps to the middle, Fit and Fill. **Outside** is what shows where the photo doesn't cover the frame: blank, or a color matched to its edge. **Center** centers it; **Open large** opens the editor in a big window.
   - **Tile:** the tile on the Articles or Projects page follows the top of the page unless you choose **Its own photo, title placement and crop**, which starts from the page's settings. **Photo width** sets the photo's share of a tile on a wide screen (25 to 75%); dragging the line between a tile's photo and its text on the list page does the same and saves at once.
   - **Subtiles on the Projects page** (projects only): tiles stacked under its tile, each 70% of its width with the photo beside the text (full width with the photo on top on phones). Each is any article, project or subtile (**Add a page…**: shown with its link preview photo, label, date and title, and a GitHub badge on the photo, linking to the repository, when that page is open source). **Add link** makes a subtile item: a tile with no page, living under this project (posts.json `page: "link"`, `parent`), that goes to its link; empty, it uses the project's repository. **Edit** on a row opens an item (it's also in the page menu under Projects › Subtiles) to set its photo, the photo's 1200 × 630 crop, title, link and what it includes; a GitHub link is labeled Open source with the GitHub badge on its photo. The same item can sit under other projects, looking the same (the PCB Edge USB C connector lives under The Negotiator and shows under The Negotiator II too), and it can go in the home page's Projects slots. Each row's line says what it includes; empty, an item uses its own text. ↑ ↓ reorder them and × removes one. The same controls show on the Projects page in the preview: hover a subtile for **Edit**, ↑, ↓ and ×, and use **+ Subtile…** under a project's subtiles to add one. The same page or link can sit under several projects. A tile's GitHub button is left out when one of its subtiles links to the same repository. While you change subtiles, the previews show the Projects page.
   - **More:** its card at the bottom of other pages: a 16:10 frame with the photo's zoom and position. One setting for desktop and phone.
   - **Link preview:** what LinkedIn, X and chat apps show when the page's link is shared: its own photo if you choose one, else the key photo, else the tile's. Its crop works like the others in a 1200 × 630 frame, and starts as those apps show a photo: covering the frame, centered. Once you change it, saving makes `<folder>-link-preview.jpg` next to the page's photos, and the page's link preview uses that file.
   - **Discussion** (not The Negotiator II): shown under the page. Its post on X and on LinkedIn (links), replies on X to show (one link per line; the site shows each through X's free oEmbed, built into the page with nothing loaded from X, and a reply that's deleted or private drops out), and LinkedIn comments to quote. LinkedIn has no way for a site to show comments, and its User Agreement needs the author's permission to copy one, so quote only comments whose authors said yes: a blank line between comments, each "Name | link to the comment" and then the text. Every page that started on LinkedIn has its LinkedIn post filled in; Project 7999 also has its X post.
   - **Details:** date, the summary under the tile's title, **Label on its tile** (Automatic, Project or Open source), the GitHub repository, **GitHub button text** (empty: View on GitHub; posts.json `repoText`), and **Draft**. A tile's label follows its list: Article on the Articles page; on the Projects page, Open source when there's a repository (with a GitHub button on the tile), otherwise Project. **Delete this article…** (or project) removes its page, its tile, its settings, any subtiles pointing to it, and its photos unless another page uses them. It first lists the pages that link to it, and Studio keeps a backup (Publish › Backups). It leaves the live site at the next publish. The Negotiator II, with its page of its own, can't be deleted here.

   **Expand** shows every place the photo appears at once, live, on desktop and phone: the top of the page, the tile, the More card and the link preview, each with its photo and settings above it, then the subtiles, Discussion and Details. Every Cover option is in that one view. Drag a photo to place it in its frame, hold Ctrl and scroll (or pinch) over it to zoom, and drag the bottom edge of a free frame to change its shape. Scrolling without Ctrl moves down the list; a photo you scroll onto in the side panel zooms only once the scrolling stops. **Dark** and **Light** switch the places' theme. **Side panel** goes back; Studio opens the Cover the way you last used it.

   In the side panel, **Show the page** and **Show the tile** switch the previews between the page and its tile. Changes show straight away and save with **Save** (or **Save changes**). **Undo** and **Redo** (Ctrl+Z and Ctrl+Shift+Z while the Cover is open) step through them; a drag or a slider is one step. **Cancel** throws them all away. The Negotiator II's page has a layout of its own, so its Cover sets only its tile and More card.
5. **Tiles:** on the Articles and Projects pages, hover a tile for **Move** (drag it up or down), **↑**, **↓**, **Cover** and **Open**. A move saves the new order straight away; `Alt+Up` and `Alt+Down` move the selected article or project. In edit mode a tile's title and summary, and the page's intro, are written on the page.
6. **New article / New project** (hover the space above the first tile, or use the page menu) asks for a title and makes a draft at the top of the list, with a page to write on. A draft shows only in Studio, marked Draft, until you switch off **Draft** in its Cover. Its file and settings are in the public repository from the first publish.
7. Click **Save changes** (or `Ctrl+S` anywhere in Studio; in the code panel it saves the file open there). Edit mode stays on. Text goes straight into the page's template or data file, and Cover settings into `src/_data/posts.json`. Studio rebuilds the site and refreshes every preview where you were, in about 1.5 s. You can keep typing while it saves: what changed after you clicked stays in the page, unsaved, and the message says so. Messages stay up longer the longer they are, and while the pointer is over them; one saying something wasn't saved stays until you close it.

   Studio's previews build in a worker that keeps Eleventy loaded (`tools/studio-build-worker.js`); before each build it drops the site files that changed from Eleventy's caches, as its watch mode does. Studio's builds don't copy `src/assets` and the other files the site copies as they are; the previews serve them from `src`. After changing `tools/studio-server.js` or the worker itself, restart Studio; changes to `.eleventy.js` and the templates are picked up by the next build.
8. **Revert** throws away unsaved changes and goes back to the last saved version.
9. **Publish** lists the saved files that aren't live yet. **Publish now** brings in any newer commits from GitHub's `main`, builds the site (a build error stops it), commits only `src/` as "Studio: …", and pushes to `main`. The live site updates about a minute later; Cloudflare can show the old pages for up to 10 minutes.
10. **Undo last publish** (in the Publish dialog) pushes a new commit that reverses the latest "Studio: …" publish. Anything older, or anything Studio didn't publish, needs a `git revert`.
11. **Sync** makes Studio match the live site: it lists the saved files in `src/` that aren't published, puts them back after you confirm, and brings in newer commits.
12. **Backups** (in the Publish dialog): Sync and Revert keep a backup of what they throw away, saved and unsaved. Revert's holds just the unsaved edits; Sync's holds every file it put back. **Restore** puts a backup's files back and first keeps a backup of the files it replaces. Studio keeps the newest 20. They're commits in this folder's Git under `refs/studio-backups/`, never pushed, and Git stores each version of a file once, so a backup takes only the space of what changed.

Studio only publishes, puts back or undoes files in `src/`. Other files in the folder are never committed or reset by it.

### Writing on the page

In edit mode every part of a page that Studio can write back has a faint outline: click in and type. The page's own scripts are off while editing, so you edit exactly what the template makes; collapsible sections open, and parts the page normally hides until its script shows them appear faded.

- **Toolbar:** **↶** undo and **↷** redo, bold, italic, superscript, subscript, paragraph, title (H1), heading (H2), subheading (H3), lists, quote, link, **Photo** (resized to WebP and inserted where the cursor is; a video or animated GIF becomes a video, see below), **Key** (a BCv2 button name in key-cap style), **Clear** formatting, and **Add after…** for a new block after the selected one: paragraph, title, heading, subheading, list, photo, a row of photos, a photo beside text, two columns, note box, Contents, collapsible section or divider. **Contents** lists the page's headings (H2) and subheadings (H3) as links, and updates itself each time the site builds. Buttons that can't do anything where you are are greyed out; hover one to see why. **Boxes** outlines every box on the page with its name (Note box, Photo row, Column · 48%), so you can see what sits inside what. **MD** lists the Markdown you can type.
- **What's selected** has an orange outline with its name on the page. The bar under the toolbar shows its path from the outside in (Page › Page body › Note box › Paragraph): click a name to select that box instead. The selected block can move up or down, be duplicated or deleted. A photo shows its description, **Width** and alignment, and **Replace…**; drag the orange handle on its corner to resize it. Width is a share of the column and the photo keeps its ratio; 100% is exactly the column's width. Phones always show photos full width, and a photo in a row follows the row. Alignment applies below 100%. A link shows its address.
- **Photo quality:** click a photo for Low, Medium (the default), High and Lossless, each with its width and the size of the file a sharp screen loads (4K at 200%, a Mac, a phone). The page shows a photo at most 690 px wide (420 px tall ones). Low makes only that size, 700 px (480 px tall), which looks soft on sharp screens; the others add a 1400 px file (960 px tall), or the photo's own width if it's narrower. Add photos at least 1400 px wide to get the sharp file. Studio keeps the photo you added in `.studio-originals`, which isn't published, so you can change the level later; photos added before Studio kept originals need **Replace…** with the original first. Lossless is lossless WebP, or the original GIF for an animation when that is smaller. When you save, files for levels no page uses are removed.
- **Videos:** add an MP4, WebM or MOV, or an animated GIF, with **Photo**, **Replace…**, paste or drop. It becomes an MP4 (H.264) that plays like a GIF (on its own, muted, looping), with a still from its first frame shown until it plays. Sound and metadata are dropped. It's many times smaller than an animated WebP: an 8 s loop went from 3.2 MB to 131 KB. Click it for Low, Medium (the default), High and Best with sizes; a video has one size for every screen, so High and Best go up to twice the page's width (1400 px) for sharp screens. A video drags into rows, takes captions and is replaced like a photo; its description is its `aria-label`. Videos need FFmpeg (`winget install Gyan.FFmpeg`), which is only for Studio. GIFs added before this stay animated WebP; **Replace…** them with the original to make them video.
- **Arrange photos by dragging them.** Drop a photo on the left or right side of another photo and they become a row, sized to one height across the column. Drop it above or below a block and it stands on its own at full width. A row you drag the last-but-one photo out of goes back to a single photo. You can also paste a photo or drop one from your computer onto the page.
- **Columns:** **Photo beside text** puts a photo in one column and a paragraph in the other; **Two columns** gives two columns of text, and photos can be dragged into either. With a column selected, the bar has ½ ½, ⅔ ⅓ and ⅓ ⅔, **+ Column** (it starts empty), **− Column** (its contents move into the column before it) and **One column**, which puts everything back at full width. Drag the line between two columns to change their widths; it snaps at a third, a half and two thirds. Phones show columns one under the other.
  - An empty column shows "Empty column: type here, or drag a photo in" while editing. Click it and type, use **Add after…**, or drag a photo onto it. An empty column is saved empty.
  - **↑** and **↓** move a block through the columns in reading order: down from just above the columns into the top of the first column, from the end of a column to the top of the next, and out below the last; **↑** goes the other way. **←** and **→** move a block to the column beside it, at the same place (the second block stays second). With a whole column selected (click **Column** in the path), **←** and **→** swap it with the one beside it, and each column keeps its width.
- **Captions:** click a photo, then **Caption** (in the bar or beside the photo) to write one under it. In a row of photos, **Row caption** writes one caption under the whole row. A new photo comes with an empty caption that shows "Write a caption"; a caption left empty isn't saved. Enter in a caption starts a new line. If you drag all but one photo out of a row, its row caption becomes that photo's caption.
- **Space between blocks:** hovering the gap between two blocks outlines it; click it to select it. The size is the gap you see, from the last thing above to the first thing below, including a header's or the page body's padding. Drag the handle at its bottom edge, or set the size in the bar, in px. Within 3 px of the page's own spacing it goes back to that, and **Default** (or Backspace) resets it. It's saved on the block below as `--space-above` (with `--space-flush` where a box without a border or background gives up its padding there), so the gap is exactly that size on every screen. With a space selected, typing starts a new paragraph in it.
- **Undo and redo:** `Ctrl+Z` undoes, `Ctrl+Y` or `Ctrl+Shift+Z` redoes, from the page or anywhere in Studio except a text box or the code panel, which keep their own. Every change is a step: each button in the bar, each photo dragged, resized or added, each space or column line dragged, each paste, and typing up to a pause or a click elsewhere. Each page keeps its last 1000 steps through saves and page switches, until Studio's tab is closed or reloaded. Undoing back to the saved version marks the page saved again; **Revert** drops only the steps after the last save. Undoing a quality change makes that quality's files again. Sync, Undo last publish and saving a file in the code panel clear the steps, since the files changed under them. Text from a data file keeps the browser's own undo.
- **Ctrl+A** selects the paragraph, heading, list item or caption you're in; press it again for everything.
- **Click in empty space** (below the photos, say) and start typing: the text becomes a new paragraph there.
- **Markdown** works as you type. At the start of a paragraph: `#` to `####` and a space for headings, `- ` a list, `1. ` (or any number) a numbered list, `> ` a quote, `---` then Enter a divider, ```` ``` ```` then Enter a code block. In text, as you close them: `**bold**`, `*italic*`, `***both***`, `` `code` ``, `~~struck~~`, `==highlighted==`, `^2^` or `x^2` and a space for superscript, `~2~` for subscript, `[text](address)`, `![description](/assets/…)`, and a web address followed by a space. Inline HTML works too: `<sup>2</sup>`, `<sub>`, `<kbd>`, `<mark>`, `<br>` and the like. Pasted Markdown becomes formatted blocks, tables included.
- **Unsaved writing** is kept in this browser for each page. Switching pages, stopping editing or closing Studio keeps it, and it comes back the next time you edit that page. **Revert** throws it away.
- **Word count:** the box in the bottom left shows the words and characters in the page's main content, and in the selected text.
- **Orange-underlined parts come from code**, such as `{{ fw.name }}` or a key cap. They're kept exactly as they are when you save. Click one to see its code; if its text comes from a data file, **Edit text** changes it there. **Remove** takes it out so you can type your own text.
- **Dotted outlines** mark text that lives in a JSON data file, such as changelog entries. Typing there saves into that file.
- A part that is a single paragraph or heading has **+ Paragraph after**, **Duplicate** and **Delete**, which save straight away.
- Pasted text keeps bold, italic, links, lists and headings and drops the rest.

Saving checks the edited markup, and if the site then doesn't build, Studio puts the files back and says why. A part that's built by a loop, or text built from code, isn't editable on the page: use **Inspect** to open its code. The shared header, navigation and footer are edited in code too (`src/_includes/layouts/base.njk`).

### Edit the code behind any page

- **Inspect** (or press `I`): click anything in a preview and the code panel opens at the line that made it, with that text selected. The panel also lists other places with the same text and the stylesheet rules for the element's classes. Text that comes from data, such as the firmware notes, opens in its JSON file.
- **Code** shows or hides the panel. Search it to find any text in `src/`.
- **Save** (`Ctrl+S`) writes the file, keeps its line endings, rebuilds the site and reloads the previews where you were. A build error appears in the panel.
- **Insert** adds an element at the cursor: a paragraph, heading, list, link, note box, photo row, or, for the BCv2 guide, a collapsible section, button name, silkscreen label or spec chip.
- **Add photo** makes WebP sizes of a photo at Medium quality, with no metadata, next to the page's other photos, and inserts a figure that uses them. Convert HEIC photos to JPEG first.

`src/bcv2/console/` opens read only: the firmware repository publishes it.

Studio's previews build into `.studio-site` with `tools/studio-eleventy.js`, which marks the writable parts of each page (`tools/studio-annotate.js`). The real site and GitHub's build never use it.

Studio listens only on this computer. Publish and Sync use the Git credentials already configured for this repository, and Studio stores no GitHub password or token. Keep its command window open while editing.

The older article canvas remains available at `http://localhost:8080/editor/` when using `preview.cmd`; Studio is the faster workflow for editing and publishing the actual site.

Articles and projects:

- `src/_data/posts.json` lists the Articles and Projects pages in order (`order`) and holds each one's title, date, address, summary, photos, layout, title placement, frame and zoom for each place, the link preview's crop, and subtiles, tile, link preview and draft flag (`posts`). Studio's Cover panel and tiles write it.
- `src/posts/<name>.njk` is each one's page body, written on the page in Studio. The cover at the top and More at the bottom come from `src/_includes/partials/`. The Negotiator II (`page: "own"`) is the exception: its page is `src/bcv2/index.njk`.
- More, at the bottom of most pages, shows three articles or projects picked at random for each visitor.
- Moved or removed pages: `src/_data/redirects.json` maps each old address to where it went (a page, a list or an outside link), and `src/redirects.njk` gives each old address a page that forwards straight on. Add a line there when a page is renamed or deleted. The 404 page suggests pages from the words in the address, with their link preview photos; it and the search page (`src/assets/js/theme.js`) forgive a letter or two in words of 5 letters or more.
- Tags on links: when a page is opened with something added after its address (`?utm_source=chatgpt.com`), `theme.js` asks once for `/tag/<page>~/<what was added>`, which doesn't exist. Cloudflare's request log keeps that path, so tagged visits can be counted by page and tag with no Worker. Click IDs (`fbclid`, `gclid` and the like) and email addresses are sent as `*`. `robots.txt` keeps crawlers off `/tag/`, and the moved-page forwards pass the tag on.
- A page's top can play a video: posts.json `video` (an MP4 in the page's photo folder) plays muted and looping in the key photo's place, with the key photo as its poster, on the page, its tile and the home page (placed as its link preview crop). Project 7999 (`/projects/7999/`) uses the tower iterations; its page has a card sending people to the article (`/7999/`), which is on the Articles list only. A card is added in the page text with **Add after…** › **Card linking to…** (any article, project or subtile item); it's filled in from posts.json at build (`<figure class="post-card" data-card="slug">`), spans the text column and drags like a photo.
- The home page (`src/index.njk`, `/`) fits one screen on desktop: three articles and three projects in two columns with a divider, each column linking on to its full list. Its Projects slots can also show a subtile item. Each pick shows its link preview at 1200:630, so its crop is set in the Cover panel's Link preview; the photos grow to fill the screen's height. Phones show the same six as the normal tiles from the Articles and Projects pages, without subtiles, and scroll. In Studio, pick Home page and open **Slots** to choose the six; each choice saves at once (posts.json `home`). "Next on the list" takes the highest on that list that isn't on the home page yet, as does a slot whose pick was deleted or taken off its list. The Articles list is at `/articles/` (`src/articles.njk`); the Projects page is titled Projects and open source.
- The 404 page suggests up to three pages whose address, title or text matches the words in the missing address.
- In Studio, a save never fails because one piece of data text (a title, say) was changed elsewhere after the page loaded: the rest saves, and Studio names what you typed there so you can type it again.

Page copy and special routes live in their matching templates, such as `src/about.njk` and `src/bcv2/index.njk`.

## BCv2 pages

- `/bcv2/` is the business card guide (`src/bcv2/index.njk`). Edit it on the page in Studio.
- `/bcv2/console/` is the console app in `src/bcv2/console/`. It is copied in by the firmware repo's `web-console/scripts/publish-site.ps1`; do not edit it here.
- `/bcv2/firmware.json` tells the console which firmware is newest. It is built from `src/_data/bcv2Firmware.json`.
- `src/404.njk` sends any capitalization of `/bcv2` and `/bcv2/console`, and the old `/bc2` addresses, to the right page.

To publish new firmware: copy the product `.bin` into `src/assets/bcv2/firmware/` twice, as `bcv2-rev1-product-<build>.bin` and as `bcv2-rev1-product-latest.bin`, then update `latest`, `date`, `download`, and `sha256` in `src/_data/bcv2Firmware.json`. Add diagnostic builds to `diagnostic` so the console does not offer them an update.

Put images and downloadable files under `src/assets/`. They are copied into the built site and hosted by GitHub Pages. Reference them with a root-relative path such as `/assets/images/posts/my-article/photo.jpg`; no external image host is needed.

## Write a note

Create a Markdown file in `src/notes/` with this front matter:

```yaml
---
layout: layouts/note.njk
title: A useful, specific title
description: One sentence that tells a reader what they will learn.
date: 2026-08-16
tags:
  - PCB design
readTime: 4
permalink: /notes/a-useful-specific-title/
---
```

Write the evidence first: what you observed, what you expected, what changed, and what remains uncertain. Put photos or diagrams in `src/assets/` and reference them with an absolute `/assets/...` path.

## Build and deploy

The GitHub Actions workflow installs the pinned pnpm lockfile, builds `_site`, and deploys it to GitHub Pages on pushes to `main`. The `CNAME` file is copied from `src/CNAME` so the custom domain survives every build.

For a local production build:

```text
pnpm install --frozen-lockfile
pnpm run build
```

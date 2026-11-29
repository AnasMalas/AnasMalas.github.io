# Anas Malas — Hardware Engineer

This is a small, static Eleventy site for engineering notes, teardown reports, and hardware projects. It ships plain HTML, CSS, a tiny theme switcher, and no analytics.

## Preview it locally

1. Install the current Node.js LTS release from [nodejs.org](https://nodejs.org/).
2. Double-click `preview.cmd`.
3. The first run installs the site tools. Later runs open the live preview at `http://localhost:8080/`.

The preview watches the source files and refreshes when they change. The public site does not include build dependencies.

## Edit and publish with Studio

Double-click `studio.cmd`. The Studio builds the site and opens at `http://127.0.0.1:4173/studio/`.

1. Pick any article, project, open-source page, or editable site page in the left sidebar.
2. Turn the four previews on or off. They are arranged as desktop light / mobile light, then desktop dark / mobile dark. Desktop previews can switch between 1440×900 (16:10) and 1440×810 (16:9); phones stay at 390×844. Every screen keeps its exact ratio and uses blank space around it when needed, so all four fit without scrolling. A single desktop preview fills the preview wall. When one desktop and one phone are visible, the desktop uses the remaining width until it fills the available height. Drag the line between the previews, or the edge of the page list or code panel, to resize them; double-click a line to reset it. **Focus** (or `F`) gives the previews that are on the whole screen, with every control in a compact ribbon (hover a button for what it does). Desktop previews can be 16:10 (1440 × 900), 16:9 (1440 × 810) or Full (the page at the size of its space). Previews are shrunk to fit but never enlarged, so all three show at the same zoom. The pin keeps the ribbon showing; unpinned, it hides until the mouse reaches the top of the screen. Esc leaves focus mode.
3. Every image post shows four control cards at once: full-page desktop, full-page mobile, shared-card desktop, and shared-card mobile. Title placement is independent in all four. Shared cards also have a draggable crop box, zoom control, 16:9 or 4:3 frame, and blank or sampled-color overflow. **Open large** brings the same crop tool into a near-full-screen workspace; **Reset crop** restores its scenario default. Position snaps to center, zoom snaps to 100%, and arrow keys provide precise movement. Expanded images always return to their natural ratio. **Opens** controls whether the shared card starts collapsed or expanded.
4. Click **Edit** and write directly on the real page, on any page in the sidebar. See "Writing on the page" below. **Details** changes a post's date, lead image, image description, repository, and related-page link. Hover an item in the left sidebar and use its arrow buttons to move it earlier or later in its section; `Alt+Up` and `Alt+Down` do the same for the selected item.
5. Click **Save changes** (or `Ctrl+S` anywhere in Studio; in the code panel it saves the file open there). Edit mode stays on. Post and About text goes into `src/_data/studioContent.json`; everything else goes straight into the page's template or data file. Studio rebuilds the site and refreshes every preview where you were.
6. **Revert** throws away unsaved changes and goes back to the last saved version.
7. **Publish** lists the saved files that aren't live yet. **Publish now** brings in any newer commits from GitHub's `main`, builds the site (a build error stops it), commits only `src/` as "Studio: …", and pushes to `main`. The live site updates about a minute later; Cloudflare can show the old pages for up to 10 minutes.
8. **Undo last publish** (in the Publish dialog) pushes a new commit that reverses the latest "Studio: …" publish. Anything older, or anything Studio didn't publish, needs a `git revert`.
9. **Sync** makes Studio match the live site: it lists the saved files in `src/` that aren't published, puts them back after you confirm, and brings in newer commits.

Studio only publishes, puts back or undoes files in `src/`. Other files in the folder are never committed or reset by it.

### Writing on the page

In edit mode every part of a page that Studio can write back has a faint outline: click in and type. The page's own scripts are off while editing, so you edit exactly what the template makes; collapsible sections open, and parts the page normally hides until its script shows them appear faded.

- **Toolbar:** **↶** undo and **↷** redo, bold, italic, superscript, subscript, paragraph, title (H1), heading (H2), subheading (H3), lists, quote, link, **Photo** (resized to WebP and inserted where the cursor is; a video or animated GIF becomes a video, see below), **Key** (a BCv2 button name in key-cap style), **Clear** formatting, and **Add after…** for a new block after the selected one: paragraph, title, heading, subheading, list, photo, a row of photos, a photo beside text, two columns, note box, collapsible section or divider. Buttons that can't do anything where you are are greyed out; hover one to see why. **Boxes** outlines every box on the page with its name (Note box, Photo row, Column · 48%), so you can see what sits inside what. **MD** lists the Markdown you can type.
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
- **Drafts:** unsaved writing is kept in this browser for each page. Switching pages, stopping editing or closing Studio keeps it, and it comes back the next time you edit that page. **Revert** throws it away.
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

The imported reading pages use two data files:

- `src/_data/linkedin.js` contains the original post wording.
- `src/_data/presentation.js` controls dates, section placement, display titles, images, repository links, and related-page links.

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

# WikiNav

**Wander Wikipedia without losing the thread.** WikiNav is a free, open-source Wikipedia reader that maps every click as a branching trail, so you can see how you got here, save links for later, and replay the whole rabbit hole.

**Try it: [wikinav.com](https://wikinav.com)** · no account, nothing to install (it's also an installable PWA)

<a href="https://wikinav.com"><img src="public/og-image.png" width="720" alt="WikiNav: a Wikipedia trail drawn as a branching tree, with your path, links saved for later, and loops back to earlier pages"></a>

## Overview

WikiNav turns Wikipedia wandering into a living, traceable tree. Every page you open is attached to the page you came from, so you always know **where you are, how you got here, and which branches you left open**.

- **Lineage rail**: the path from your first page to the current one is always visible at the top. Fork badges on each step open the other routes you took from there; chips after the current page show where you went next.
- **Branch later**: shift‑click, middle‑click, ⌘/Ctrl‑click or long‑press a link to stash it as an *open branch* without leaving the page. Press `N` to take the nearest open branch.
- **Links that know your trail**: inside the article, links are tinted and badged by their relation to your trail (branch taken, open branch, already visited, the page you came from). The strip on the right edge shows *where in the article* your branches leave from; click a tick to jump to the link.
- **Hover previews** show the summary and exactly where a link sits in your trail before you click.
- **Section bar**: once you scroll, a slim bar shows the current section and a contents menu that counts the branches you took, saved or already visited in each section.
- **Open-branch queue**: click *open* in the status bar (or *Open* on mobile) to see every saved branch, nearest first, and take or dismiss them.
- **Fast by default**: hovering a link prefetches the article, the next open branch is warmed in the background, and the summary shows instantly while the full article loads. Hovering a link that's already in your trail highlights it on the map.
- **Loops, not duplicates**: reaching a known page again (including through a redirect) keeps the lineage intact and records a loop arc instead of a duplicate node.
- **Map + outline**: a tidy tree with the current lineage highlighted, open branches dashed, recency fading, read‑progress bars and depth badges; or a compact outline view.
- **Timeline replay**: scrub or play back how the trail grew, and jump to any moment.
- **Command palette** (`⌘/Ctrl K` or `/`): search Wikipedia, jump within your trail, or run any action. `Enter` branches from the current page, `Shift+Enter` starts a new root.
- **Trails are saved locally**, can be switched, renamed, shared as a compact link, exported as JSON or a Markdown outline, and imported again. Old `?t=` share links still open.
- Scroll position, read progress, stars and notes are kept per page. Browser back / swipe back walks back through your trail.
- The original **Rabbit hole** explorer (See‑also graph + topic extraction) is still one click away on every article.

### Keyboard

| Key | Action |
| --- | --- |
| `⌘/Ctrl K`, `/` | Command palette |
| `Alt ←` / `Alt →` | Back / forward in time |
| `U` | Up the lineage |
| `,` / `.` | Previous / next sibling branch |
| `D` | Down into the most recent branch |
| `N` | Next open branch |
| `S` | Star page |
| `M` / `O` / `F` / `T` | Toggle map · map↔outline · fit · replay |
| `?` | Help and legend |

## Prerequisites

Before you begin, ensure you have the following installed:
- Node.js (version 14 or later)
- npm (Node Package Manager)
- A modern web browser

## Installation

1. Clone the repository:
```bash
git clone https://github.com/whosawme/wikinav.git
cd wikinav
```

2. Install dependencies:
```bash
npm install
```

## Available Scripts

In the project directory, you can run:

### `npm run dev`
Runs the app in development mode. If `npm install` fails on `onnxruntime-node` (an optional native dependency of the topic model), use `npm install --ignore-scripts`.
Open [http://localhost:5173/] to view it in your browser.

### `npm run build`
Builds the app for production to the `build` or `dist` folder.

## Technical Details

- React + Vite, no backend required
- Trail model and persistence: `src/lib/trail.js` (lineage tree, visit log, loops, share encoding)
- Wikipedia access: `src/lib/wiki.js` (parse API with redirect resolution, REST summaries, opensearch)
- Map layout with `d3-hierarchy` tidy tree and `d3-zoom`
- Service worker: network‑first app shell, cached Wikipedia responses for offline re‑reading

## Limitations
- Some dynamic content may not render perfectly

## Contributing

Contribs welcome..

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/UsefulFeature`)
3. Commit your changes (`git commit -m 'Added some Useful Feature'`)
4. Push to the branch (`git push origin feature/UsefulFeature`)
5. Open a Pull Request

## License

Distributed under the MIT License. See `LICENSE` for more information.

## Acknowledgments

- React
- Wikipedia API
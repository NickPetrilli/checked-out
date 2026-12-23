# Checked Out

A chess analyzer for your Chess.com games. Load the games of any public Chess.com username, review them move by move with Stockfish, find your brilliant moves, turn your mistakes into puzzles, and learn the openings you play.

**Live site:** https://checked-out.vercel.app

It works on phones as well as desktops, and can be added to an iPhone's home screen.

## Features

### Home
- Load 1, 3, 6 or 12 months of games for any public Chess.com username
- See your results at a glance
- Downloaded games are saved in the browser, so a refresh doesn't fetch them all again

### Analyzer (Game Review)
- Game list with search and filters for time control, color, result and opponent
- Stockfish review at depth 15, with every move classified the way Chess.com does: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss and Blunder, plus Tricky and Forced
- The result and how the game ended (checkmate, resignation, time, draw and so on), shown throughout and explained at the last move
- Report with accuracy, move counts, an estimated game rating and a rating for each stage of the game
- Evaluation graph and bar, engine lines, best-move arrows, clocks and captured pieces
- **Mates**: every forced mate either side missed or allowed, found by a deeper search after the review. Play the line on the board against the best defence, try any other defence, and see which replies would have escaped.
- **Retry** a mistake to find the better move yourself
- AI coach that explains a move (optional, needs an API key)
- The opening's name, with a link to its lesson

### Brilliants
- Scans your games in the background and counts your brilliant and great moves
- Opens any of them in Game Review at that exact move
- Choose how many games to scan and how deep. A stopped scan continues where it left off.

### Puzzles
- "Find a better move" puzzles made from your own blunders, mistakes and misses
- Filter by type and time control. Progress is saved.

### Lessons
- 43 openings with 10-15 challenges each, and no daily limit
- Play the moves on the board with hints and explanations, then repeat the opening from memory
- Search, filter by color, and see which openings come up most in your own games

### Insights
- Results, accuracy and rating over time
- Openings by color, with your score in each and links to the games and lessons
- How your games end, and when you play

### Heatmap
- See which squares your pieces use most, filtered by piece, color, result, and where moves start or end

### Playground
- Play a bot at six strengths (500 to 2800), or move both sides in Free Play
- Hints, take-backs, and optional live evaluation with the top five engine lines
- Open a finished game in Game Review

The boards share 8 color themes, 4 piece sets and move sounds that can be turned off.

## Getting started

You need **Node.js 20.19+ or 22.12+**.

```bash
cd chess-analyzer
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run ESLint |

### AI coach (optional)

Everything except the AI coach works without an account or API key. The coach uses Google's Gemini API:

1. Get a key at https://aistudio.google.com/apikey
2. In `chess-analyzer/`, copy `.env.example` to `.env`
3. Set `VITE_GEMINI_API_KEY`, then restart the development server

On Vercel, set `GEMINI_API_KEY` instead. The key then stays on the server, behind `api/explain.ts`. Don't set `VITE_GEMINI_API_KEY` there.

## How it works

- **No backend for your games.** Games come straight from Chess.com's public API to the browser, and Stockfish 18 Lite runs in the browser as a Web Worker. The AI coach is the only server code.
- **Saved in the browser.** Games and engine analysis are kept in IndexedDB; lesson progress, puzzle progress and settings are saved there too. Nothing syncs between devices.
- **Shared analysis.** Game Review, Brilliants and Puzzles use the same saved analysis, so each game is analyzed once and the pages agree with each other.
- **Forced mates** get their own search. Wherever a side is winning, Stockfish searches 500,000 positions instead of stopping at depth 15, and 1,000,000 before a mate is called missed or allowed. Every line shown has been played through to checkmate. Mates longer than 8 moves are left out.
- **Move classification** is based on the expected-points thresholds Chess.com publishes. The accuracy and game rating in Game Review are this app's own estimates, so they can differ from Chess.com's.
- **Streamed files.** Move sounds come from Chess.com's servers and three of the piece sets from Lichess's, so those need a connection.

## Stack

| Layer | Library |
|---|---|
| UI | React 19, TypeScript |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 |
| Routing | React Router 7 |
| Chess rules | chess.js |
| Board | react-chessboard 5 |
| Engine | Stockfish 18 Lite (WASM) |
| Icons | lucide-react |
| HTTP | axios |
| Hosting | Vercel |

## Project structure

```
chess-analyzer/
├── api/explain.ts      # server function for the AI coach
├── public/             # icons and the Stockfish engine files
└── src/
    ├── pages/          # one file per page
    ├── components/     # boards, panels and cards (insights/ and lessons/ have their own folders)
    ├── lessons/        # opening lesson content, and matching games to lessons
    ├── services/       # Chess.com client, Stockfish, classification, scanning, saved data
    ├── hooks/          # game loading, brilliants, puzzles, phone detection
    ├── context/        # loaded games, shared by all pages
    ├── utils/          # openings, insights, themes, piece sets
    ├── types/          # shared types
    └── App.tsx         # routes and navigation bar
```

The Stockfish files in `public/` are copied from `node_modules/stockfish` by a small plugin in `vite.config.ts`.

## Deployment

Vercel deploys `main` to the live site and builds a preview for each pull request.

---

This is a personal project and isn't affiliated with Chess.com or Lichess.

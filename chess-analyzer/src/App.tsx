import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import useChessGames from './hooks/useChessGames';
import { ChessGamesContext, useChessGamesContext } from './context/ChessGamesContext';
import Home from './pages/Home';
import Analyzer from './pages/Analyzer';
import Heatmap from './pages/Heatmap';
import Playground from './pages/Playground';
import Brilliants from './pages/Brilliants';
import Puzzles from './pages/Puzzles';
import Lessons from './pages/Lessons';
import Lesson from './pages/Lesson';
import Insights from './pages/Insights';

// ── Nav bar ───────────────────────────────────────────────────────────────────


function NavBar() {
  const { username, games, clearGames } = useChessGamesContext();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  function handleReset() {
    setMenuOpen(false);
    clearGames();
    navigate('/');
  }

  const linkBase =
    'px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200 cursor-pointer relative ' +
    'max-[1099px]:px-2 min-[768px]:max-[899px]:px-1.5 phone:flex phone:items-center phone:min-h-11 phone:px-4 phone:text-base';
  const active   = `${linkBase} text-white`;
  const inactive = `${linkBase} text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.05]`;

  return (
    <nav
      aria-label="Main navigation"
      className="wood-grain flex items-center gap-2 px-4 py-3 phone:pb-0 phone:pt-[env(safe-area-inset-top)] phone:pr-2"
      style={{
        minHeight: 'var(--nav-h)',
        backgroundColor: 'rgba(38, 20, 8, 0.92)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        borderBottom: '1px solid rgba(212, 168, 67, 0.18)',
        boxShadow: '0 1px 0 rgba(255,220,120,0.05), 0 4px 24px rgba(0,0,0,0.5)',
        position: 'sticky',
        top: 0,
        zIndex: 50,
      }}
    >
      {/* Logo */}
      <Link
        to="/"
        aria-label="Checked Out, home"
        onClick={() => setMenuOpen(false)}
        className="flex items-center gap-2 mr-auto select-none shrink-0 rounded-xl phone:min-h-11 transition-all duration-200 hover:brightness-125"
      >
        <div
          className="flex items-center justify-center w-8 h-8 rounded-xl"
          style={{
            background: 'linear-gradient(135deg, rgba(82,176,68,0.18) 0%, rgba(82,176,68,0.06) 100%)',
            border: '1px solid rgba(82,176,68,0.28)',
            boxShadow: '0 2px 12px rgba(82,176,68,0.22), 0 1px 0 rgba(255,255,255,0.06) inset',
            fontSize: 18,
            lineHeight: 1,
          }}
          aria-hidden="true"
        >
          ♚
        </div>
        <span
          className="font-bold text-base tracking-tight min-[768px]:max-[959px]:hidden"
          style={{ color: 'var(--text-accent)', letterSpacing: '-0.03em' }}
        >
          Checked Out
        </span>
      </Link>

      {/* Loaded-user chip */}
      {username && (
        <div
          className="flex items-center gap-2 rounded-full px-3 py-1 text-sm min-w-0 phone:py-0 phone:pr-0"
          style={{
            backgroundColor: 'rgba(82, 176, 68, 0.1)',
            border: '1px solid rgba(82, 176, 68, 0.22)',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: 'var(--brand-green)', boxShadow: '0 0 6px var(--brand-green-glow)' }}
            aria-hidden="true"
          />
          <span className="font-semibold truncate" title={username} style={{ color: 'var(--text-primary)' }}>{username}</span>
          <span className="max-[1099px]:hidden" style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>·</span>
          <span className="tabular-nums whitespace-nowrap shrink-0 max-[1099px]:hidden" style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
            {games.length} game{games.length !== 1 ? 's' : ''}
          </span>
          <button
            onClick={handleReset}
            aria-label="Reset — clear loaded games and return to Home"
            className="ml-0.5 w-4 h-4 phone:w-10 phone:h-10 phone:-ml-2 shrink-0 flex items-center justify-center rounded-full transition-all duration-150 cursor-pointer"
            style={{ color: 'var(--text-secondary)', fontSize: 11 }}
            onMouseEnter={e => {
              e.currentTarget.style.color = '#f87171';
              e.currentTarget.style.backgroundColor = 'rgba(248,113,113,0.12)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.color = 'var(--text-secondary)';
              e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Phone menu button */}
      <button
        onClick={() => setMenuOpen((o) => !o)}
        aria-label={menuOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={menuOpen}
        aria-controls="nav-links"
        className="hidden phone:flex items-center justify-center w-11 h-11 shrink-0 rounded-lg cursor-pointer"
        style={{ color: 'var(--text-primary)' }}
      >
        {menuOpen ? <X size={22} /> : <Menu size={22} />}
      </button>
      {menuOpen && (
        <div
          aria-hidden="true"
          className="hidden phone:block absolute inset-x-0 top-full h-dvh"
          onClick={() => setMenuOpen(false)}
        />
      )}

      {/* Nav links — a row on desktop, a drop-down menu on phones */}
      <div
        id="nav-links"
        onClick={() => setMenuOpen(false)}
        className={[
          'flex items-center gap-0.5 shrink-0',
          'phone:absolute phone:inset-x-0 phone:top-full phone:flex-col phone:items-stretch phone:gap-1 phone:p-2',
          'phone:max-h-[calc(100dvh-var(--nav-h))] phone:overflow-y-auto phone:bg-bg-secondary phone:shadow-2xl',
          menuOpen ? '' : 'phone:hidden',
        ].join(' ')}
      >
        <NavLink
          to="/"
          end
          aria-label="Home"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Home
        </NavLink>
        <NavLink
          to="/analyzer"
          aria-label="Game Analyzer"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Analyzer
        </NavLink>
        <NavLink
          to="/brilliants"
          aria-label="Brilliant moves"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(27, 173, 166, 0.16)',
            color: 'var(--move-brilliant)',
            boxShadow: '0 0 0 1px rgba(27, 173, 166, 0.25)',
          } : {}}
        >
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-flex items-center justify-center rounded-full min-[768px]:max-[899px]:hidden"
              style={{ width: 14, height: 14, backgroundColor: 'var(--move-brilliant)', color: '#fff', fontSize: 7.5, fontWeight: 900, letterSpacing: '-0.06em' }}
            >
              !!
            </span>
            Brilliants
          </span>
        </NavLink>
        <NavLink
          to="/puzzles"
          aria-label="Puzzles"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Puzzles
        </NavLink>
        <NavLink
          to="/lessons"
          aria-label="Lessons"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Lessons
        </NavLink>
        <NavLink
          to="/insights"
          aria-label="Insights"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Insights
        </NavLink>
        <NavLink
          to="/heatmap"
          aria-label="Move Heatmap"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Heatmap
        </NavLink>
        <NavLink
          to="/playground"
          aria-label="Playground"
          className={({ isActive }) => (isActive ? active : inactive)}
          style={({ isActive }) => isActive ? {
            background: 'rgba(82, 176, 68, 0.14)',
            color: 'var(--brand-green)',
            boxShadow: '0 0 0 1px rgba(82, 176, 68, 0.2)',
          } : {}}
        >
          Playground
        </NavLink>
      </div>
    </nav>
  );
}

// ── Animated route wrapper ────────────────────────────────────────────────────

function AnimatedRoutes() {
  const location = useLocation();

  // Pages scroll with the document, so start each one at the top
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  return (
    <div key={location.pathname} className="page-transition flex flex-col flex-1 min-h-0 phone:px-[env(safe-area-inset-left)]">
      <Routes>
        <Route path="/"           element={<Home />} />
        <Route path="/analyzer"   element={<Analyzer />} />
        <Route path="/brilliants" element={<Brilliants />} />
        <Route path="/puzzles"    element={<Puzzles />} />
        <Route path="/lessons"    element={<Lessons />} />
        <Route path="/lessons/:id" element={<Lesson />} />
        <Route path="/insights"   element={<Insights />} />
        <Route path="/heatmap"    element={<Heatmap />} />
        <Route path="/playground" element={<Playground />} />
      </Routes>
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────────────────────

export default function App() {
  const chessGames = useChessGames();

  return (
    <BrowserRouter>
      <ChessGamesContext.Provider value={chessGames}>
        <div
          className="min-h-dvh flex flex-col"
          style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
        >
          <NavBar />
          <AnimatedRoutes />
        </div>
      </ChessGamesContext.Provider>
    </BrowserRouter>
  );
}

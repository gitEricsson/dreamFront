import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { clearUser } from '../store/slices/userSlice';
import { isDemoMode } from '../api/client';

function linkClass({ isActive }: { isActive: boolean }) {
  return `navLink ${isActive ? 'navLinkActive' : ''}`;
}

export function AppShell() {
  const user = useAppSelector((s) => s.user.current);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  return (
    <>
      <header className="topBar">
        <div className="container topBarInner">
          <div className="brandMark">
            Election <span className="brandSubmark">by Ericsson</span>
          </div>
          <nav className="nav" aria-label="Primary navigation">
            {user ? (
              <>
                <NavLink to="/" className={linkClass} end>
                  Dashboard
                </NavLink>
                <NavLink to="/elections" className={linkClass}>
                  Elections
                </NavLink>
              </>
            ) : null}
            {/* {!user ? (
              <NavLink to="/auth" className={linkClass}>
                Login / Register
              </NavLink>
            ) : null} */}
            {user ? (
              <button
                className="navLink"
                type="button"
                onClick={() => {
                  dispatch(clearUser());
                  navigate('/auth', { replace: true });
                }}
              >
                Logout
              </button>
            ) : null}
          </nav>
        </div>
      </header>
      <main className="appShell">
        <div className="container">
          {isDemoMode ? (
            <p className="muted" role="note" style={{ margin: '0 0 16px', fontSize: 13 }}>
              Demo mode: there is no live server. Your data is saved in this
              browser only. Try signing in as <strong>admin@demo.election</strong>.
            </p>
          ) : null}
          <Outlet />
        </div>
      </main>
    </>
  );
}

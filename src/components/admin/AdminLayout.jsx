import React, { useState } from 'react';
import { NavLink, useNavigate, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarHeart,
  Users,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { logoImg } from '../../assets/images';
import '../../styles/admin.css';

function AdminLayout({ title, children }) {
  const { admin, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/admin/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const navItems = [
    { to: '/admin/dashboard', label: 'Overview', icon: LayoutDashboard },
    { to: '/admin/activities', label: 'Activities', icon: CalendarHeart },
    { to: '/admin/team', label: 'Team Members', icon: Users },
  ];

  return (
    <div className="admin-shell">
      {sidebarOpen && (
        <div
          className="admin-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`admin-sidebar ${sidebarOpen ? 'admin-sidebar--open' : ''}`}
        aria-label="Admin Navigation"
      >
        <div className="admin-sidebar__brand">
          <img src={logoImg} alt="AMSS Logo" className="admin-sidebar__logo" />
          <div>
            <div className="admin-sidebar__title">AMSS Admin</div>
            <div className="admin-sidebar__subtitle">Management Console</div>
          </div>
        </div>

        <nav className="admin-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `admin-nav__link ${isActive ? 'admin-nav__link--active' : ''}`
                }
              >
                <Icon size={18} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

          <Link
            to="/"
            className="admin-nav__link"
            onClick={() => setSidebarOpen(false)}
          >
            <ExternalLink size={18} aria-hidden="true" />
            <span>View Public Site</span>
          </Link>
        </nav>

        <div className="admin-sidebar__footer">
          {admin && (
            <div className="admin-user-chip">
              <span className="admin-user-chip__name">{admin.name}</span>
              <span className="admin-user-chip__email">{admin.email}</span>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="admin-nav__link admin-nav__logout"
          >
            <LogOut size={18} aria-hidden="true" />
            <span>{loggingOut ? 'Logging out...' : 'Logout'}</span>
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar__left">
            <button
              type="button"
              className="admin-menu-btn"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <h1 className="admin-topbar__title">{title}</h1>
          </div>
        </header>

        <main className="admin-content">{children}</main>
      </div>
    </div>
  );
}

export default AdminLayout;

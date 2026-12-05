import { NavLink, Navigate, Outlet } from 'react-router-dom'
import { useAdminAuth } from '../../hooks/useAdminAuth'

export function AdminLayout() {
  const { loading, isAdmin, logout, user } = useAdminAuth()

  if (loading) {
    return (
      <div className="shell">
        <p className="muted">Checking auth…</p>
      </div>
    )
  }

  if (!isAdmin) {
    return <Navigate to="/admin/login" replace />
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">Fab D Dashboard</div>
        <div className="row">
          <span className="muted">{user?.phoneNumber}</span>
          <button type="button" className="secondary" onClick={() => void logout()}>
            Log out
          </button>
        </div>
      </header>
      <div className="admin-layout">
        <nav className="admin-nav card">
          <NavLink to="/admin" end>
            Overview
          </NavLink>
          <NavLink to="/admin/catalogs">Catalogues</NavLink>
          <NavLink to="/admin/coupons">Coupons</NavLink>
          <a href="/" target="_blank" rel="noreferrer">
            Open site
          </a>
        </nav>
        <main>
          <Outlet />
        </main>
      </div>
    </div>
  )
}

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { HomePage } from './pages/public/HomePage'
import { CatalogPage } from './pages/public/CatalogPage'
import { AdminLoginPage } from './pages/admin/AdminLoginPage'
import { AdminLayout } from './pages/admin/AdminLayout'
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage'
import { AdminCatalogsPage } from './pages/admin/AdminCatalogsPage'
import { AdminCatalogEditPage } from './pages/admin/AdminCatalogEditPage'
import { AdminCouponsPage } from './pages/admin/AdminCouponsPage'
import { isFirebaseConfigured } from './lib/firebase'

export default function App() {
  if (!isFirebaseConfigured) {
    return (
      <div className="shell">
        <h1>Fab D</h1>
        <p className="error">Missing Firebase env. Copy web/.env.example to web/.env and fill values.</p>
      </div>
    )
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/catalog/:slug" element={<CatalogPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminOverviewPage />} />
          <Route path="catalogs" element={<AdminCatalogsPage />} />
          <Route path="catalogs/:id" element={<AdminCatalogEditPage />} />
          <Route path="keys" element={<AdminCouponsPage />} />
          <Route path="coupons" element={<AdminCouponsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

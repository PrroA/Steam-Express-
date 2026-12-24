import { IoGameController } from 'react-icons/io5';
import { FiMessageCircle, FiSearch } from 'react-icons/fi';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback } from 'react';
import { AlertBell } from './header/AlertBell';
import { AuthControls } from './header/AuthControls';
import { MobileMenuDrawer } from './header/MobileMenuDrawer';
import { NavItem } from './header/NavItem';
import { useHeaderState } from '../hooks/useHeaderState';

export function Header() {
  const router = useRouter();
  const {
    isMenuOpen,
    isAlertOpen,
    alerts,
    unreadCount,
    authUser,
    isAdmin,
    isLoggedIn,
    visibleNavItems,
    setIsMenuOpen,
    setIsAlertOpen,
    setAuthUser,
    handleOpenAlerts,
    handleMarkAlertsRead,
    handleClearAlerts,
    handleRemoveAlert,
    handleMarkSingleAlertRead,
  } = useHeaderState(router.asPath);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('profile_username');
    window.dispatchEvent(new Event('auth-user-updated'));
    setAuthUser(null);
    setIsMenuOpen(false);
    setIsAlertOpen(false);
    router.push('/login');
  }, [router, setAuthUser, setIsMenuOpen, setIsAlertOpen]);

  const handleCloseAlerts = useCallback(() => setIsAlertOpen(false), [setIsAlertOpen]);
  const handleToggleMenu = useCallback(() => setIsMenuOpen((prev) => !prev), [setIsMenuOpen]);
  const handleCloseMenu = useCallback(() => setIsMenuOpen(false), [setIsMenuOpen]);

  return (
    <header className="shop-header sticky top-0 z-40">
      <div className="shop-width shop-nav">
        <Link href="/" className="shop-logo"><IoGameController />GOGO</Link>
        {!isLoggedIn && (
          <div className="shop-links hidden lg:flex">
            <Link href="/" aria-current={router.pathname === '/' ? 'page' : undefined}>遊戲商店</Link>
            <Link href="/compare">遊戲比較</Link>
            <Link href="/ChatPage"><FiMessageCircle />詢問 AI 客服</Link>
          </div>
        )}
        <Link href="/#games" className="shop-find" aria-label="搜尋遊戲" title="搜尋遊戲"
          onClick={() => document.getElementById('game-search')?.focus({ preventScroll: true })}>
          <FiSearch />
        </Link>

        <nav className="hidden items-center gap-2 lg:flex">
          {visibleNavItems.map((item) => (
            <NavItem key={item.href} href={item.href} label={item.label} />
          ))}
          {isAdmin && <NavItem href="/admin" label="管理後台" />}

          <AlertBell
            unreadCount={unreadCount}
            isAlertOpen={isAlertOpen}
            onToggle={handleOpenAlerts}
            alerts={alerts}
            onClose={handleCloseAlerts}
            onMarkRead={handleMarkAlertsRead}
            onClearAlerts={handleClearAlerts}
            onRemoveAlert={handleRemoveAlert}
            onMarkSingleRead={handleMarkSingleAlertRead}
          />

          <AuthControls isLoggedIn={isLoggedIn} authUser={authUser} isAdmin={isAdmin} onLogout={handleLogout} />
        </nav>

        <div className="flex items-center gap-2 lg:hidden">
          <Link href="/ChatPage" aria-label="詢問 AI 客服" className="p-2 text-xl"><FiMessageCircle /></Link>
          <AlertBell
            unreadCount={unreadCount}
            isAlertOpen={isAlertOpen}
            onToggle={handleOpenAlerts}
            alerts={alerts}
            onClose={handleCloseAlerts}
            onMarkRead={handleMarkAlertsRead}
            onClearAlerts={handleClearAlerts}
            onRemoveAlert={handleRemoveAlert}
            onMarkSingleRead={handleMarkSingleAlertRead}
            mobile
          />

          <button
            className="rounded-md border border-[#66c0f455] bg-[#1b2b3a] p-2 text-[#d8e6f3]"
            onClick={handleToggleMenu}
            aria-label="開啟選單"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
              className="h-6 w-6"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16m-7 6h7" />
            </svg>
          </button>
        </div>
      </div>

      <MobileMenuDrawer
        isOpen={isMenuOpen}
        isLoggedIn={isLoggedIn}
        isAdmin={isAdmin}
        authUser={authUser}
        visibleNavItems={visibleNavItems}
        onClose={handleCloseMenu}
        onLogout={handleLogout}
      />
    </header>
  );
}

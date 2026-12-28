import { useEffect, useMemo, useState } from 'react';
import { clearStoredAuth, isTokenExpired, parseTokenPayload, PROFILE_USERNAME_KEY } from '../utils/authToken';

export function useHeaderState(pathname) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [authUser, setAuthUser] = useState(null);

  const isAdmin = authUser?.role === 'admin';
  const isLoggedIn = Boolean(authUser);

  const navItems = useMemo(
    () => [
      { href: '/cart', label: '購物車' },
      { href: '/orders', label: '我的訂單' },
    ],
    []
  );
  const visibleNavItems = useMemo(() => (isLoggedIn ? navItems : []), [isLoggedIn, navItems]);

  useEffect(() => {
    const syncAuthRole = () => {
      const token = localStorage.getItem('token');
      const payload = parseTokenPayload(token);
      if (!payload) {
        setAuthUser(null);
        return;
      }

      if (isTokenExpired(payload)) {
        clearStoredAuth();
        setAuthUser(null);
        return;
      }

      const profileUsername = localStorage.getItem(PROFILE_USERNAME_KEY);
      setAuthUser({
        username: profileUsername || payload.username || '會員',
        role: payload.role || 'user',
      });
    };

    syncAuthRole();
    window.addEventListener('storage', syncAuthRole);
    window.addEventListener('focus', syncAuthRole);
    window.addEventListener('auth-user-updated', syncAuthRole);

    return () => {
      window.removeEventListener('storage', syncAuthRole);
      window.removeEventListener('focus', syncAuthRole);
      window.removeEventListener('auth-user-updated', syncAuthRole);
    };
  }, [pathname]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isMenuOpen]);

  return {
    isMenuOpen,
    authUser,
    isAdmin,
    isLoggedIn,
    visibleNavItems,
    setIsMenuOpen,
    setAuthUser,
  };
}

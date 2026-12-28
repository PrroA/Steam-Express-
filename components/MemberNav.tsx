import Link from 'next/link';
import { useRouter } from 'next/router';
import { FiGrid, FiUser, FiHeart, FiPackage } from 'react-icons/fi';

const tabs = [
  { href: '/profile', label: '個人資料', Icon: FiUser },
  { href: '/wishlist', label: '願望清單', Icon: FiHeart },
  { href: '/library', label: '我的遊戲庫', Icon: FiGrid },
  { href: '/orders', label: '我的訂單', Icon: FiPackage },
];

export function MemberNav() {
  const { pathname } = useRouter();
  return (
    <nav className="member-nav" aria-label="會員中心">
      {tabs.map(({ href, label, Icon }) => (
        <Link key={href} href={href}
          aria-current={pathname === href || pathname.startsWith(href + '/') ? 'page' : undefined}>
          <Icon aria-hidden />{label}
        </Link>
      ))}
    </nav>
  );
}

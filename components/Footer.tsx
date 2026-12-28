import Link from 'next/link';

export default function Footer() {
  return (
    <footer className="border-t border-white/10 bg-[#111214] py-6 text-sm text-zinc-400">
      <div className="shop-width flex flex-wrap items-center justify-between gap-4">
        <span>© GOGO Game Store</span>
        <Link href="/ChatPage" className="hover:text-white">購買協助</Link>
      </div>
    </footer>
  );
}

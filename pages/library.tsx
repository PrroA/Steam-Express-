import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MemberNav } from '../components/MemberNav';
import { fetchOrders } from '../services/orderService';
import type { CartItem } from '../types/domain';

type OwnedGame = Pick<CartItem, 'id' | 'name' | 'variantName'> & { orderId: string };

export default function LibraryPage() {
  const [games, setGames] = useState<OwnedGame[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetchOrders(localStorage.getItem('token')).then(orders => {
      if (!active) return;
      const owned = new Map<number, OwnedGame>();
      for (const order of orders) {
        if (order.status !== 'paid') continue;
        for (const { id, name, variantName } of order.items) {
          owned.set(id, { id, name, variantName, orderId: order.id });
        }
      }
      setGames([...owned.values()]);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  return (
    <main className="mx-auto max-w-4xl px-5 py-8 text-[#d8e6f3]">
      <MemberNav />
      <h1 className="my-6 text-2xl font-bold">我的遊戲庫</h1>
      {failed ? <p role="alert">暫時無法載入遊戲庫，請稍後重新整理。</p>
        : !games ? <p role="status">正在載入遊戲…</p>
        : !games.length ? <p>還沒有遊戲。<Link href="/" className="text-sky-300">逛逛商店</Link></p>
        : <ul className="divide-y divide-slate-700">
          {games.map(game => (
            <li key={game.id} className="flex items-center justify-between gap-4 py-4">
              <div>
                <Link href={`/game/${game.id}`} className="font-semibold hover:underline">{game.name}</Link>
                <p className="text-sm text-slate-400">{game.variantName}</p>
              </div>
              <Link href={`/orders/${game.orderId}`} className="shrink-0 text-sm text-sky-300">查看訂單</Link>
            </li>
          ))}
        </ul>}
    </main>
  );
}

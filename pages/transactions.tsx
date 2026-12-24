import { MemberNav } from '../components/MemberNav';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FaFileInvoiceDollar } from 'react-icons/fa';
import { fetchTransactions } from '../services/orderService';
import type { Transaction } from '../services/orderService';

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadTransactions = async () => {
      const token = localStorage.getItem('token');
      try {
        const data = await fetchTransactions(token);
        setTransactions(data || []);
      } catch (error) {
        console.error('交易紀錄載入失敗:', error);
      } finally {
        setLoading(false);
      }
    };

    loadTransactions();
  }, []);

  if (loading) {
    return (
      <main className="member-page">
        <MemberNav />
        <div className="mx-auto w-full max-w-xl rounded-lg p-10 text-center">
          <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-yellow-300 border-t-transparent" />
          <p className="mt-4 text-sm text-zinc-400">正在載入交易紀錄...</p>
        </div>
      </main>
    );
  }

  if (transactions.length === 0) {
    return (
      <main className="member-page">
        <MemberNav />
        <div className="mx-auto w-full max-w-xl rounded-lg p-10 text-center">
          <FaFileInvoiceDollar size={68} className="mx-auto text-[#58738a]" />
          <h1 className="mt-4 text-3xl font-black text-zinc-100">目前還沒有交易紀錄</h1>
          <p className="mt-2 text-zinc-400">完成付款後，會在這裡看到每筆交易明細。</p>
          <Link href="/" className="steam-btn mt-5 inline-flex rounded-md px-5 py-2 text-sm">
            回到商店
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="member-page">
        <MemberNav />
      <section className="mx-auto w-full max-w-5xl">
        <h1 className="text-3xl font-black text-zinc-100">交易紀錄</h1>
        <p className="mt-1 text-sm text-zinc-400">付款成功後的每筆交易都會列在這裡。</p>

        <div className="steam-panel mt-5 rounded-lg p-4 md:p-5">
          <ul className="space-y-3">
            {transactions.map((txn) => (
              <li
                key={txn.transactionId}
                className="rounded-lg border border-zinc-700 bg-zinc-900 p-4"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-bold text-zinc-100">交易編號：{txn.transactionId}</p>
                    <p className="text-xs text-zinc-400">
                      付款時間：{new Date(txn.paidAt).toLocaleString()}
                    </p>
                    <p className="mt-1 text-xs text-zinc-400">
                      訂單編號：
                      <Link
                        href={`/orders/${txn.orderId}`}
                        className="ml-1 text-zinc-400 transition hover:text-yellow-300"
                      >
                        {txn.orderId}
                      </Link>
                    </p>
                  </div>
                  <p className="text-lg font-black text-yellow-300">${txn.total.toFixed(2)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}

import { useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { requestPasswordReset } from '../services/authService';
import type { FormEvent } from 'react';

export default function ForgotPasswordPage() {
  const [accountInput, setAccountInput] = useState('');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetUrl, setResetUrl] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const router = useRouter();

  const handleForgotPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const response = await requestPasswordReset(accountInput);
      setResetCode(response?.resetToken || '');
      setResetUrl(response?.resetUrl || '');
      setEmailSent(Boolean(response?.emailSent));
      setIsError(false);
      setMessage(response?.message || '如果帳號存在，我們會提供重設密碼的方式。');
    } catch {
      setIsError(true);
      setMessage('暫時無法送出重設密碼要求，請稍後再試。');
    }
  };

  return (
    <main className="account-entry">
      <section>
        <h1 className="mt-2 text-3xl font-black text-zinc-100">找回你的帳號</h1>
        <p className="mt-1 text-sm text-zinc-400">輸入帳號或 Email，我們會提供重設密碼的方式。</p>

        <form onSubmit={handleForgotPassword} className="mt-6 space-y-4">
          <input
            type="text" autoComplete="username" aria-label="輸入帳號或 Email"
            placeholder="輸入帳號或 Email"
            value={accountInput}
            onChange={(event) => setAccountInput(event.target.value)}
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
            required
          />
          <button type="submit" className="steam-btn w-full rounded-md py-2.5 text-sm">
            送出重設要求
          </button>
        </form>

        {message && <p className={`mt-4 text-sm ${isError ? 'text-[#ff9e9e]' : 'text-yellow-300'}`}>{message}</p>}

        {resetCode && !emailSent && (
          <div className="mt-4 rounded-lg border border-zinc-700 bg-zinc-900 p-3">
            <p className="text-xs text-zinc-400">本機展示驗證碼，15 分鐘內有效。</p>
            <p className="mt-1 break-all text-sm font-bold text-zinc-100">{resetCode}</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(resetCode)}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-800"
              >
                複製驗證碼
              </button>
              <button
                type="button"
                onClick={() => router.push(`/ConfirmResetPassword?token=${encodeURIComponent(resetCode)}`)}
                className="steam-btn rounded-md px-3 py-2 text-xs"
              >
                前往設定新密碼
              </button>
            </div>
          </div>
        )}

        {resetUrl && !emailSent && (
          <div className="mt-3 rounded-lg border border-zinc-700 bg-zinc-900 p-3">
            <p className="text-xs text-zinc-400">本機展示重設連結：</p>
            <p className="mt-1 break-all text-sm font-bold text-zinc-100">{resetUrl}</p>
          </div>
        )}

        <p className="mt-4 text-sm text-zinc-400">
          記得密碼了？
          <Link href="/login" className="ml-1 text-zinc-400 transition hover:text-yellow-300">
            回到登入
          </Link>
        </p>
      </section>
    </main>
  );
}

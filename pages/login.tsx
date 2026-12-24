import { useCallback, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { toast } from 'react-toastify';
import { loginDemoUser, loginUser } from '../services/authService';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [demoLoading, setDemoLoading] = useState(false);
  const router = useRouter();

  const getRedirectPath = useCallback(
    () => (typeof router.query?.redirect === 'string' ? router.query.redirect : '/'),
    [router.query?.redirect]
  );

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const response = await loginUser(username, password);
      localStorage.setItem('token', response.token);
      localStorage.setItem('profile_username', username || '');
      window.dispatchEvent(new Event('auth-user-updated'));
      toast.success('登入成功。');
      router.push(getRedirectPath());
    } catch {
      toast.error('登入失敗，請確認帳號或密碼是否正確。');
    }
  };

  const handleDemoLogin = useCallback(async () => {
    try {
      setDemoLoading(true);
      const response = await loginDemoUser();
      localStorage.setItem('token', response.token);
      localStorage.setItem('profile_username', response.user?.username || 'demo_user');
      window.dispatchEvent(new Event('auth-user-updated'));
      toast.success('已開啟試用帳號。');
      router.push(getRedirectPath());
    } catch {
      toast.error('暫時無法開啟試用帳號，請稍後再試。');
    } finally {
      setDemoLoading(false);
    }
  }, [getRedirectPath, router]);

  return (
    <main className="account-entry">
      <section>
        <h1 className="mt-2 text-3xl font-black text-zinc-100">登入你的商城帳號</h1>
        <p className="mt-1 text-sm text-zinc-400">
          登入後可以加入購物車、追蹤願望清單，並查看訂單付款狀態。
        </p>

        <form onSubmit={handleLogin} className="mt-6 space-y-4">
          <label className="block text-sm font-semibold text-zinc-100">
            帳號
            <input
              type="text" autoComplete="username"
              data-testid="login-username"
              placeholder="請輸入帳號"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="mt-2 w-full rounded-md border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
            />
          </label>

          <label className="block text-sm font-semibold text-zinc-100">
            密碼
            <input
              type="password" autoComplete="current-password"
              data-testid="login-password"
              placeholder="請輸入密碼"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-md border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
            />
          </label>

          <button type="submit" data-testid="login-submit" className="steam-btn w-full rounded-md py-2.5 text-sm">
            登入
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-sm">
          <Link href="/register" className="text-zinc-400 transition hover:text-yellow-300">
            建立新帳號
          </Link>
          <Link href="/ResetPassword" className="text-zinc-400 transition hover:text-yellow-300">
            忘記密碼？
          </Link>
        </div>

        <div className="my-5 flex items-center gap-3 text-xs text-zinc-400">
          <span className="h-px flex-1 bg-[#66c0f433]" />
          或使用試用帳號
          <span className="h-px flex-1 bg-[#66c0f433]" />
        </div>

        <button
          type="button"
          data-testid="demo-login"
          onClick={handleDemoLogin}
          disabled={demoLoading}
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 py-3 text-sm font-bold text-zinc-100 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {demoLoading ? '正在開啟試用帳號...' : '使用試用帳號進入'}
        </button>
        <p className="mt-2 text-xs leading-5 text-zinc-400">
          試用帳號會帶入範例購物車與訂單資料，方便快速體驗完整流程。
        </p>

      </section>
    </main>
  );
}

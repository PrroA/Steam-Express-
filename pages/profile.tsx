import { PlayerPreferences } from '../components/PlayerPreferences';
import { MemberNav } from '../components/MemberNav';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { fetchProfile, updateProfile } from '../services/profileService';
import { ErrorState, LoadingState } from '../components/ui/PageStates';


function normalizeStoredEmail(email?: string | null) {
  const value = (email || '').trim();
  if (!value || value === '未設定' || !value.includes('@')) return '';
  return value;
}

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');

  const loadProfile = useCallback(async () => {
    const token = localStorage.getItem('token');
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchProfile(token);
      setUsername(data.username || '');
      localStorage.setItem('profile_username', data.username || '');
      window.dispatchEvent(new Event('auth-user-updated'));
      setEmail(normalizeStoredEmail(data.email));
    } catch (error) {
      setLoadError('目前無法載入個人資料，請稍後再試。');
      toast.error('個人資料載入失敗，請稍後再試。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleUpdateProfile = async () => {
    const token = localStorage.getItem('token');
    try {
      await updateProfile(
        { username, email },
        token
      );
      localStorage.setItem('profile_username', username || '');
      window.dispatchEvent(new Event('auth-user-updated'));
      toast.success('個人資料已更新。');
    } catch (error) {
      toast.error('暫時無法儲存資料，請稍後再試。');
    }
  };

  if (loading) {
    return <LoadingState title="正在載入個人資料" description="請稍候，我們正在整理你的帳號資訊。" />;
  }

  if (loadError) {
    return <ErrorState title="個人資料載入失敗" description={loadError} onAction={loadProfile} />;
  }

  return (
    <main className="member-page">
        <MemberNav />
      <section className="mx-auto w-full max-w-3xl">
        <PlayerPreferences />
        <div className="member-profile">
          <h1 className="mt-2 text-3xl font-black text-zinc-100">個人資料</h1>
          <p className="mt-1 text-sm text-zinc-400">
            管理帳號與聯絡信箱。
          </p>

          <div className="profile-grid">
            <div>
              <label htmlFor="username" className="mb-2 block text-sm text-zinc-400">顯示名稱</label>
              <input id="username" autoComplete="username"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="email" className="mb-2 block text-sm text-zinc-400">電子信箱</label>
              <input id="email" autoComplete="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:border-zinc-700 focus:outline-none"
                placeholder="name@example.com"
              />
            </div>

            <button onClick={handleUpdateProfile} className="steam-btn w-full rounded-md py-2.5 text-sm">
              儲存資料
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

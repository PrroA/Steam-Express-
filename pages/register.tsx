import { useState } from 'react';
import { toast } from 'react-toastify';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { registerUser } from '../services/authService';
import type { ChangeEvent, FormEvent } from 'react';

interface RegisterFormData {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}

type RegisterFormErrors = Partial<Record<keyof RegisterFormData, string>>;

export default function RegisterPage() {
  const router = useRouter();
  const [formData, setFormData] = useState<RegisterFormData>({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<RegisterFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const checkPasswordStrength = (password: string) => {
    const minLength = password.length >= 8;
    const hasNumber = /\d/.test(password);
    const hasLetter = /[a-zA-Z]/.test(password);
    return minLength && hasNumber && hasLetter;
  };

  const validateForm = () => {
    const newErrors: RegisterFormErrors = {};

    if (!formData.username.trim()) {
      newErrors.username = '請輸入帳號。';
    } else if (formData.username.length < 3) {
      newErrors.username = '帳號至少需要 3 個字元。';
    }

    if (!formData.email.trim()) {
      newErrors.email = '請輸入 Email。';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Email 格式不正確。';
    }

    if (!formData.password) {
      newErrors.password = '請輸入密碼。';
    } else if (!checkPasswordStrength(formData.password)) {
      newErrors.password = '密碼至少 8 個字元，並包含英文與數字。';
    }

    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = '兩次輸入的密碼不一致。';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      await registerUser(formData.username, formData.password, formData.email);
      toast.success('帳號已建立，請登入開始使用。');
      router.push('/login');
    } catch {
      toast.error('註冊沒有完成，請確認資料後再試一次。');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="account-entry">
      <section>
        <h1 className="mt-2 text-3xl font-black text-zinc-100">加入 GOGO</h1>
        <p className="mt-1 text-sm text-zinc-400">
          建立帳號後可以追蹤願望清單、完成結帳，並在訂單中心查看付款進度。
        </p>

        <form onSubmit={handleRegister} noValidate className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-sm" htmlFor="username">帳號</label>
            <input
              type="text" autoComplete="username" id="username" aria-invalid={Boolean(errors.username)}
              name="username"
              data-testid="register-username"
              placeholder="帳號"
              className={`w-full rounded-md border bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none ${
                errors.username
                  ? 'border-[#ff8f8f] focus:border-[#ff8f8f]'
                  : 'border-zinc-700 focus:border-zinc-700'
              }`}
              value={formData.username}
              onChange={handleChange}
            />
            {errors.username && <p className="mt-1 text-xs text-[#ff9e9e]">{errors.username}</p>}
          </div>

          <div>
            <label className="mb-1 block text-sm" htmlFor="email">Email</label>
            <input
              type="email" autoComplete="email" id="email" aria-invalid={Boolean(errors.email)}
              name="email"
              data-testid="register-email"
              placeholder="Email"
              className={`w-full rounded-md border bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none ${
                errors.email
                  ? 'border-[#ff8f8f] focus:border-[#ff8f8f]'
                  : 'border-zinc-700 focus:border-zinc-700'
              }`}
              value={formData.email}
              onChange={handleChange}
            />
            {errors.email && <p className="mt-1 text-xs text-[#ff9e9e]">{errors.email}</p>}
          </div>

          <div>
            <label className="mb-1 block text-sm" htmlFor="password">密碼</label>
            <input
              type="password" autoComplete="new-password" id="password" aria-invalid={Boolean(errors.password)}
              name="password"
              data-testid="register-password"
              placeholder="密碼"
              className={`w-full rounded-md border bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none ${
                errors.password
                  ? 'border-[#ff8f8f] focus:border-[#ff8f8f]'
                  : 'border-zinc-700 focus:border-zinc-700'
              }`}
              value={formData.password}
              onChange={handleChange}
            />
            {errors.password && <p className="mt-1 text-xs text-[#ff9e9e]">{errors.password}</p>}
          </div>

          <div>
            <label className="mb-1 block text-sm" htmlFor="confirmPassword">再次輸入密碼</label>
            <input
              type="password" autoComplete="new-password" id="confirmPassword" aria-invalid={Boolean(errors.confirmPassword)}
              name="confirmPassword"
              data-testid="register-confirm-password"
              placeholder="再次輸入密碼"
              className={`w-full rounded-md border bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none ${
                errors.confirmPassword
                  ? 'border-[#ff8f8f] focus:border-[#ff8f8f]'
                  : 'border-zinc-700 focus:border-zinc-700'
              }`}
              value={formData.confirmPassword}
              onChange={handleChange}
            />
            {errors.confirmPassword && (
              <p className="mt-1 text-xs text-[#ff9e9e]">{errors.confirmPassword}</p>
            )}
          </div>

          <button
            type="submit"
            data-testid="register-submit"
            disabled={isSubmitting}
            className="steam-btn w-full rounded-md py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? '正在建立帳號...' : '建立帳號'}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-zinc-400">
          已經有帳號了？
          <Link href="/login" className="ml-1 text-zinc-400 transition hover:text-yellow-300">
            前往登入
          </Link>
        </p>
      </section>
    </main>
  );
}

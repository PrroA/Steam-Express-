import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import type { JwtUser, UpdateProfileBody } from '../../types/backend';
import type { Members } from '../prismaUserRepository';

type SendEmail = (input: { username: string; toEmail: string; resetUrl: string }) => Promise<{ emailSent: boolean }>;
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const validEmail = (email: string) => !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const validPassword = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && Buffer.byteLength(value) <= 72;
const validName = (name: string) => name.length > 0 && !/^demo_/i.test(name);

function handle(handler: (req: Request & { user?: JwtUser }, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(error => {
      if (error?.code === 'P2002') return res.status(400).json({ message: '帳號或 Email 已被使用。' });
      next(error);
    });
  };
}

export function registerPostgresAuth(app: Express, members: Members, base: string, sendEmail: SendEmail) {
  const { authenticate } = members;
  app.post('/register', handle(async (req, res) => {
    const username = text(req.body?.username);
    const email = text(req.body?.email);
    const password = req.body?.password;
    if (!validName(username) || !validPassword(password) || !validEmail(email)) {
      return res.status(400).json({ message: '請確認帳號、密碼和 Email 格式。' });
    }
    const user = await members.register(username, await bcrypt.hash(password, 10), email || undefined);
    res.status(201).json({ message: '註冊成功！', user: { id: user.id, username, email: user.email } });
  }));

  app.post('/login', handle(async (req, res) => {
    const user = await members.login(text(req.body?.username));
    const password = req.body?.password;
    if (!user || user.isDemo || !validPassword(password) || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: '帳號或密碼不正確。' });
    }
    res.json({ token: members.sign(user) });
  }));

  app.post('/demo-login', handle(async (_req, res) => {
    const user = await members.demo(await bcrypt.hash(randomBytes(24).toString('hex'), 10));
    res.json({ token: members.sign(user), user: { id: user.id, username: '體驗會員', role: user.role } });
  }));

  app.get('/profile', authenticate, handle(async (req, res) => {
    const user = await members.profile(req.user!.id);
    res.json({ ...user, username: user.isDemo ? '體驗會員' : user.username,
      email: user.email ?? '', defaultPaymentMethod: user.defaultPaymentMethod ?? 'credit-card' });
  }));

  app.put('/profile', authenticate, handle(async (req, res) => {
    const current = await members.profile(req.user!.id);
    const input = req.body ?? {};
    const data: UpdateProfileBody = {};
    if (!current.isDemo && input.username !== undefined && input.username !== current.username) {
      data.username = text(input.username);
      if (!validName(data.username)) return res.status(400).json({ message: '請使用其他帳號。' });
    }
    if (!current.isDemo && input.email !== undefined) {
      const email = text(input.email);
      if (!validEmail(email)) return res.status(400).json({ message: '請確認 Email 格式。' });
      if (email) data.email = email;
    }
    for (const field of ['defaultFullName', 'defaultPhone', 'defaultAddress'] as const) {
      if (typeof input[field] === 'string') data[field] = input[field].trim();
    }
    if (['credit-card', 'line-pay', 'wallet'].includes(input.defaultPaymentMethod)) {
      data.defaultPaymentMethod = input.defaultPaymentMethod;
    }
    const user = await members.update(current.id, data);
    res.json({ message: '個人資料更新成功', user: { ...user, username: user.isDemo ? '體驗會員' : user.username } });
  }));

  app.post('/forgot-password', handle(async (req, res) => {
    const account = text(req.body?.account || req.body?.email || req.body?.username);
    if (!account) return res.status(400).json({ message: '請輸入帳號或 Email。' });
    const resetToken = randomBytes(32).toString('hex');
    const user = await members.issueReset(account, resetToken);
    const resetUrl = base.replace(/\/$/, '') + '/ConfirmResetPassword?token=' + resetToken;
    if (user?.email) await sendEmail({ username: user.username, toEmail: user.email, resetUrl });
    const expose = process.env.NODE_ENV === 'test' ||
      (process.env.NODE_ENV === 'development' && process.env.EXPOSE_RESET_TOKEN === 'true');
    res.json({ message: '若帳號已設定 Email，請到信箱查看重設密碼連結。',
      ...(user && expose ? { resetToken, resetUrl } : {}) });
  }));

  app.post(['/reset-password', '/confirm-reset-password'], handle(async (req, res) => {
    const token = text(req.body?.token || req.body?.resetToken);
    const password = req.body?.newPassword;
    if (!validPassword(password)) return res.status(400).json({ message: '請確認新密碼。' });
    if (!/^[a-f0-9]{64}$/.test(token) || !(await members.consumeReset(token, await bcrypt.hash(password, 10)))) {
      return res.status(400).json({ message: '連結無效或已過期，請重新申請。' });
    }
    res.json({ message: '密碼更新成功！' });
  }));
}

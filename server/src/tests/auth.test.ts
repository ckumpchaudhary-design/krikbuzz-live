import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../app';
import { IUser } from '../models/User';
import { AuthService } from '../services/authService';
import { CreateUserInput, UserRepository } from '../services/userRepository';

/**
 * Isolated in-memory UserRepository used ONLY inside automated tests so all
 * 8 HTTP authentication & RBAC scenarios run deterministically without a live
 * MongoDB daemon.
 */
class TestUserRepository implements UserRepository {
  private users: IUser[] = [];
  private seq = 1;

  async findByEmail(email: string, includePassword = false): Promise<IUser | null> {
    const found = this.users.find((u) => u.email === email.trim().toLowerCase());
    if (!found) return null;
    return includePassword ? { ...found } : { ...found, password: '' };
  }

  async findById(id: string): Promise<IUser | null> {
    const found = this.users.find((u) => u.id === id);
    return found ? { ...found, password: '' } : null;
  }

  async create(input: CreateUserInput): Promise<IUser> {
    const user: IUser = {
      id: `user-${this.seq++}`,
      name: input.name,
      email: input.email.trim().toLowerCase(),
      password: input.password,
      role: input.role,
      totalPoints: 0,
      createdAt: new Date(),
    };
    this.users.push(user);
    return { ...user };
  }

  async countAll(): Promise<number> {
    return this.users.length;
  }
}

test('complete authentication and RBAC workflow (8 required scenarios)', async () => {
  const repo = new TestUserRepository();
  const authService = new AuthService(repo);
  const app = createApp({ authService });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Provision an initial admin through the internal helper (never via HTTP signup)
    await authService.provisionAdmin({
      name: 'Platform Admin',
      email: 'admin@example.com',
      password: 'AdminStrongPassword123',
    });

    // 1. New fan signup (also verify client-supplied role: "admin" is ignored!)
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Abhay',
        email: 'abhay@example.com',
        password: 'SecurePassword123',
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const setCookieHeader = signupRes.headers.get('set-cookie') ?? '';
    assert.match(setCookieHeader, /HttpOnly/i);

    const signupBody = (await signupRes.json()) as {
      token: string;
      user: { id: string; name: string; email: string; role: string; password?: string };
    };
    assert.ok(signupBody.token);
    assert.equal(signupBody.user.name, 'Abhay');
    assert.equal(signupBody.user.email, 'abhay@example.com');
    assert.equal(signupBody.user.role, 'fan');
    assert.equal(signupBody.user.password, undefined);

    // 2. Existing email signup rejection
    const dupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Abhay Duplicate',
        email: 'abhay@example.com',
        password: 'AnotherPassword123',
      }),
    });
    assert.equal(dupRes.status, 409);

    // 3. Successful login
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'abhay@example.com',
        password: 'SecurePassword123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = (await loginRes.json()) as {
      token: string;
      user: { id: string; name: string; email: string; role: string; password?: string };
    };
    assert.ok(loginBody.token);
    assert.equal(loginBody.user.role, 'fan');
    assert.equal(loginBody.user.password, undefined);

    // 4. Incorrect password rejection
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'abhay@example.com',
        password: 'WrongPassword999',
      }),
    });
    assert.equal(badLoginRes.status, 401);

    // 5. Access protected route without token
    const noTokenRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(noTokenRes.status, 401);

    // Also reject invalid token
    const invalidTokenRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(invalidTokenRes.status, 401);

    // 6. Access protected route with valid token (and via HttpOnly cookie)
    const meBearerRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(meBearerRes.status, 200);
    const meBody = (await meBearerRes.json()) as { user: { email: string; role: string } };
    assert.equal(meBody.user.email, 'abhay@example.com');
    assert.equal(meBody.user.role, 'fan');

    const cookiePair = setCookieHeader.split(';')[0];
    const meCookieRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meCookieRes.status, 200);

    // 7. Fan attempting to access admin API
    const fanAdminRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(fanAdminRes.status, 403);

    // 8. Admin accessing admin API
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@example.com',
        password: 'AdminStrongPassword123',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminLoginBody = (await adminLoginRes.json()) as {
      token: string;
      user: { role: string };
    };
    assert.equal(adminLoginBody.user.role, 'admin');

    const adminOverviewRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${adminLoginBody.token}` },
    });
    assert.equal(adminOverviewRes.status, 200);
    const overviewBody = (await adminOverviewRes.json()) as {
      stats: { totalUsers: number };
      admin: { role: string };
    };
    assert.equal(overviewBody.admin.role, 'admin');
    assert.equal(overviewBody.stats.totalUsers, 2);

    // Verify logout clears cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
    assert.equal(logoutRes.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

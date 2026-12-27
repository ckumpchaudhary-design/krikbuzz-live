import { connectDatabase, disconnectDatabase } from '../config/database';
import { env } from '../config/env';
import { authService } from '../services/authService';

/**
 * Secure Initial Admin Provisioning Script
 * ----------------------------------------
 * Reads ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD strictly from server/.env.
 * Public signup never allows creating admin accounts.
 *
 * Usage:
 *   npm --prefix server run seed:admin
 */
async function run(): Promise<void> {
  if (!env.adminEmail || !env.adminPassword) {
    console.error(
      '[seed-admin] Set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env before running this script.'
    );
    process.exit(1);
  }

  if (env.adminPassword.length < 12) {
    console.error('[seed-admin] ADMIN_PASSWORD must be at least 12 characters long.');
    process.exit(1);
  }

  const connected = await connectDatabase();
  if (!connected) {
    console.error('[seed-admin] Could not connect to MongoDB. Check MONGODB_URI.');
    process.exit(1);
  }

  try {
    const result = await authService.provisionAdmin({
      name: env.adminName,
      email: env.adminEmail,
      password: env.adminPassword,
    });

    if (result.created) {
      console.log(`[seed-admin] Admin account provisioned for ${result.user.email}`);
    } else {
      console.log(
        `[seed-admin] Account already exists for ${result.user.email} (role: ${result.user.role}). No changes made.`
      );
    }
  } finally {
    await disconnectDatabase();
  }
}

void run();

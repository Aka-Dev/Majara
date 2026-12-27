import { getDb, isEmailInvited, schema } from "@newsletter/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

function getAuthSecret(): string {
  return (
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET_KEY?.trim() ||
    "dev-insecure-fallback-change-me-in-production-32chars"
  );
}

function getBaseUrl(): string {
  return (
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
  );
}

function getOwnerEmail(): string | null {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return email || null;
}

let cachedAuth: ReturnType<typeof createAuthInstance> | undefined;

function createAuthInstance() {
  return betterAuth({
    secret: getAuthSecret(),
    baseURL: getBaseUrl(),
    session: {
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60, // 5 minutes
      },
    },
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    socialProviders: {
      github: {
        clientId: process.env.GITHUB_CLIENT_ID?.trim() || "",
        clientSecret: process.env.GITHUB_CLIENT_SECRET?.trim() || "",
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (newUser) => {
            const ownerEmail = getOwnerEmail();
            const candidateEmail = newUser.email.toLowerCase();
            if (ownerEmail && candidateEmail !== ownerEmail) {
              const invited = await isEmailInvited(candidateEmail);
              if (!invited) {
                throw new Error(
                  "Unauthorized: Majara is currently invite-only. Ask the owner to invite your email.",
                );
              }
            }
            return { data: newUser };
          },
        },
      },
    },
  });
}

export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = createAuthInstance();
  }
  return cachedAuth;
}

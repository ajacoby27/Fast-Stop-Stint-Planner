# Auth Foundation (Supabase email+password) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Sign up, log in, log out with Supabase (email + password), a session that persists via cookies, and a protected `/dashboard` placeholder. Welcome page gets Log in / Sign up links.

**Architecture:** `@supabase/ssr` with the Next.js App Router — a browser client, a server client (cookie-backed), and middleware that refreshes the session on each request. Auth uses **server actions**. Google sign-in is a later follow-up (email+password first).

**Design decisions (from brainstorming):** login = email+password now (Google later); the standalone `/planner` stays public (a "try it" mode); saving/teams come in later phases.

**Tech Stack:** Next.js 15, React 19, TypeScript, Tailwind v4, `@supabase/supabase-js` + `@supabase/ssr`. Env already set in `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).

---

## Context for the implementer

- `.env.local` already exists with the two `NEXT_PUBLIC_SUPABASE_*` vars (gitignored — never commit it or print its contents).
- Do NOT edit `src/calc/*` or the planner. This adds new files + edits the welcome page.
- After the final task: `npm run typecheck` and `npm run build` green. (There are no unit tests for auth; `npm test` should still pass unchanged at 96.)
- Windows+OneDrive: `EINVAL … .next` on build → `rm -rf .next` and retry.
- These `@supabase/ssr` patterns are the current canonical Next-15 setup. If an installed version's API differs and the build fails, adapt to that version's documented cookie API — the goal is a green build, not literal fidelity. Note any adaptation.

---

### Task 1: Install Supabase + create client/server/middleware plumbing

**Files:** `lib/supabase/client.ts`, `lib/supabase/server.ts`, `middleware.ts` (all new).

- [ ] **Step 1: Install**

Run: `npm install @supabase/supabase-js @supabase/ssr`
Expected: installs succeed.

- [ ] **Step 2: Create `lib/supabase/client.ts`** (browser client)

```ts
import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
```

- [ ] **Step 3: Create `lib/supabase/server.ts`** (server client, cookie-backed)

```ts
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // called from a Server Component — safe to ignore; middleware refreshes the session
          }
        },
      },
    },
  );
}
```

- [ ] **Step 4: Create `middleware.ts`** (project root — refreshes the session cookie each request)

```ts
import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Touch the session so it refreshes; do not gate routes here (pages redirect themselves).
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
```

- [ ] **Step 5: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 6: Commit**

```bash
git add lib/supabase/client.ts lib/supabase/server.ts middleware.ts package.json package-lock.json
git commit -m "feat(auth): supabase client/server/middleware plumbing"
```

---

### Task 2: Auth server actions

**Files:** `app/auth/actions.ts` (new).

- [ ] **Step 1: Create `app/auth/actions.ts`**

```ts
"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    redirect(`/login?error=${encodeURIComponent(error.message)}`);
  }
  redirect("/dashboard");
}

export async function signup(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    redirect(`/signup?error=${encodeURIComponent(error.message)}`);
  }
  // If email confirmation is ON, there is no session yet — tell the user to check email.
  if (!data.session) {
    redirect("/login?message=" + encodeURIComponent("Check your email to confirm your account, then log in."));
  }
  redirect("/dashboard");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck` → clean.

- [ ] **Step 3: Commit**

```bash
git add app/auth/actions.ts
git commit -m "feat(auth): login/signup/logout server actions"
```

---

### Task 3: Login & signup pages

**Files:** `app/login/page.tsx`, `app/signup/page.tsx` (new).

- [ ] **Step 1: Create `app/login/page.tsx`**

```tsx
import Link from "next/link";
import { login } from "@/app/auth/actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-2xl font-bold text-emerald-400">Log in</h1>
        {message && <p className="mb-4 rounded bg-emerald-950/50 px-3 py-2 text-sm text-emerald-300">{message}</p>}
        {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}
        <form action={login} className="space-y-3">
          <input name="email" type="email" required placeholder="Email" className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500" />
          <input name="password" type="password" required placeholder="Password" className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500" />
          <button type="submit" className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">Log in</button>
        </form>
        <p className="mt-4 text-sm text-neutral-400">
          No account? <Link href="/signup" className="text-emerald-400 hover:underline">Sign up</Link>
        </p>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Create `app/signup/page.tsx`**

```tsx
import Link from "next/link";
import { signup } from "@/app/auth/actions";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-2xl font-bold text-emerald-400">Create your account</h1>
        {error && <p className="mb-4 rounded bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</p>}
        <form action={signup} className="space-y-3">
          <input name="email" type="email" required placeholder="Email" className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500" />
          <input name="password" type="password" required minLength={6} placeholder="Password (min 6 chars)" className="w-full rounded bg-neutral-800 border border-neutral-700 px-3 py-2 text-neutral-100 focus:outline-none focus:border-emerald-500" />
          <button type="submit" className="w-full rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500">Sign up</button>
        </form>
        <p className="mt-4 text-sm text-neutral-400">
          Already have an account? <Link href="/login" className="text-emerald-400 hover:underline">Log in</Link>
        </p>
      </div>
    </main>
  );
}
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success.

- [ ] **Step 4: Commit**

```bash
git add app/login/page.tsx app/signup/page.tsx
git commit -m "feat(auth): login and signup pages"
```

---

### Task 4: Protected dashboard + welcome-page links

**Files:** `app/dashboard/page.tsx` (new), `app/page.tsx` (edit).

- [ ] **Step 1: Create `app/dashboard/page.tsx`** (protected placeholder — teams land here next phase)

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/auth/actions";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <main className="mx-auto max-w-3xl p-6 sm:p-8">
      <header className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-emerald-400">Dashboard</h1>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-neutral-400">{user.email}</span>
          <form action={logout}>
            <button className="rounded border border-neutral-700 px-3 py-1 text-neutral-300 hover:text-red-400">Log out</button>
          </form>
        </div>
      </header>
      <div className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-6">
        <p className="text-neutral-300">You&apos;re signed in. Teams and races are coming next.</p>
        <Link href="/planner" className="mt-4 inline-block text-emerald-400 hover:underline">
          Open the planner →
        </Link>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Update `app/page.tsx`** — replace the single "Open the planner" button block with Log in / Sign up plus a subtle planner link. Replace the `<Link href="/planner" …>Open the planner →</Link>` element and the line under it with:

```tsx
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/signup"
            className="inline-block rounded-lg bg-emerald-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-emerald-500"
          >
            Get started
          </Link>
          <Link
            href="/login"
            className="inline-block rounded-lg border border-neutral-700 px-6 py-3 font-semibold text-neutral-200 transition-colors hover:border-emerald-500"
          >
            Log in
          </Link>
        </div>
        <p className="mt-6 text-xs text-neutral-600">
          Or <Link href="/planner" className="text-neutral-400 hover:text-emerald-400">try the planner</Link> without an account.
        </p>
```

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → clean. `npm run build` → success. `npm test` → still 96 passing.

- [ ] **Step 4: Commit**

```bash
git add app/dashboard/page.tsx app/page.tsx
git commit -m "feat(auth): protected dashboard; welcome page auth links"
```

---

## Self-Review (plan author)

- **Coverage:** client/server/middleware (Task 1); actions (Task 2); login/signup UI (Task 3); protected dashboard + welcome links (Task 4). Email confirmation handled (signup without a session → "check email" message).
- **No secrets:** `.env.local` untouched and never printed/committed.
- **Scope:** email+password only (Google later); `/planner` stays public; no DB tables (teams phase).
- **Manual test (human):** sign up → (confirm email if enabled) → log in → land on /dashboard showing email → log out → back to welcome. The user may disable "Confirm email" in Supabase → Authentication for instant testing.

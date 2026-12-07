import { currentUserEmail } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export default async function DeniedPage() {
  const email = await currentUserEmail().catch(() => null);
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <div className="card space-y-4 text-center">
        <h1>Access refused</h1>
        <p className="text-sm text-slate-600">
          {email ? <>The account <b>{email}</b> is not on the admin list.</> : "You are not signed in."}
        </p>
        <form action="/auth/signout" method="post">
          <button className="btn-secondary w-full">Sign out and use another account</button>
        </form>
      </div>
    </main>
  );
}

import { redirect } from "next/navigation";
import { getAdmin, currentUserEmail } from "@/lib/server/auth";
import GoogleButton from "./GoogleButton";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const email = await currentUserEmail().catch(() => null);
  if (email) {
    const admin = await getAdmin();
    redirect(admin ? "/admin" : "/admin/denied");
  }
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <div className="card space-y-4 text-center">
        <h1>Admin sign in</h1>
        <p className="text-sm text-slate-600">Only approved admin Google accounts can enter.</p>
        {sp.error && <p className="text-sm text-red-600">Sign in failed. Please try again.</p>}
        <GoogleButton />
      </div>
    </main>
  );
}

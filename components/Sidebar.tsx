"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export default function Sidebar({
  items,
  adminEmail,
  eventName,
}: {
  items: { href: string; label: string }[];
  adminEmail: string;
  eventName: string;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  return (
    <>
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
        <span className="font-semibold">{eventName}</span>
        <button className="btn-secondary btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>
          Menu
        </button>
      </div>
      <aside
        className={`${open ? "block" : "hidden"} border-r border-slate-200 bg-white md:block md:min-h-screen md:w-56 md:shrink-0`}
      >
        <div className="hidden px-4 py-4 md:block">
          <div className="text-xs uppercase text-slate-500">Admin</div>
          <div className="font-semibold leading-tight">{eventName}</div>
        </div>
        <nav className="flex flex-col px-2 pb-2">
          {items.map((it) => (
            <Link
              key={it.href}
              href={it.href}
              onClick={() => setOpen(false)}
              className={`rounded-lg px-3 py-2 text-sm no-underline ${
                isActive(it.href) ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              {it.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
          <div className="truncate" title={adminEmail}>{adminEmail}</div>
          <form action="/auth/signout" method="post" className="mt-2">
            <button className="btn-secondary btn-sm w-full">Sign out</button>
          </form>
        </div>
      </aside>
    </>
  );
}

import { Logo } from "@/components/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { Privacy } from "@/components/views/Info";

export const metadata: Metadata = { title: "Privacy, Weezy", description: "What Weezy keeps, and what it never sends." };

/** A page of its own, so there is an address to give to app stores. */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" className="flex items-center gap-1.5 font-brand text-3xl text-red"><Logo size={46} />Weezy</Link>
      <div className="mt-8"><Privacy /></div>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Privacy } from "@/components/views/Info";

export const metadata: Metadata = { title: "Privacy, Weezy", description: "What Weezy keeps, and what it never sends." };

/** A page of its own, so there is an address to give to app stores. */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" className="font-brand text-3xl text-red">Weezy</Link>
      <div className="mt-8"><Privacy /></div>
    </main>
  );
}

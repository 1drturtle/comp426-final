import { Suspense } from "react";
import { Navbar } from "@/components/navbar";
import { BlackjackTable } from "@/components/blackjack/blackjack-table";

export default function TablePage({ params }: { params: Promise<{ tableId: string }> }) {
  return <><Navbar /><main className="mx-auto max-w-5xl px-6 py-10"><Suspense fallback={<p role="status">Loading your table…</p>}><TableContent params={params} /></Suspense></main></>;
}

async function TableContent({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = await params;
  return <BlackjackTable tableId={tableId} />;
}

import { Lobby } from "@/components/blackjack/lobby";
import { Navbar } from "@/components/navbar";

export default function Home() {
  return <><Navbar /><main className="mx-auto max-w-5xl space-y-8 px-6 py-10"><div><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Blackjack with Friends</h1><p className="mt-2 text-muted-foreground">A place to play together.</p></div><Lobby /></main></>;
}

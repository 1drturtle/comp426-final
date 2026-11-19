import type { Metadata } from "next";
import { Fira_Code, Montserrat } from "next/font/google";
import { TRPCProvider } from "@/lib/trpc/provider";
import "./globals.css";

const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"] });
const firaCode = Fira_Code({ variable: "--font-fira-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Blackjack with Friends",
  description: "Play blackjack with friends.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${montserrat.variable} ${firaCode.variable} h-full antialiased`}>
      <body className="min-h-full font-sans"><TRPCProvider>{children}</TRPCProvider></body>
    </html>
  );
}

import type { Metadata } from "next";
import { Alegreya, Geist, Geist_Mono, Metamorphous } from "next/font/google";
import { cookies } from "next/headers";
import { isTheme } from "@/components/themes";
import "./globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], preload: false });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], preload: false });

// For the dark fantasy theme, which everyone starts with.
const book = Alegreya({ variable: "--font-book", subsets: ["latin"] });
const carved = Metamorphous({ variable: "--font-carved", weight: "400", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Card collection", template: "%s · Card collection" },
  description: "Your cards, your friends' cards, and who has what.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = (await cookies()).get("theme")?.value;
  return (
    <html lang="en" data-theme={isTheme(theme) ? theme : "fantasy"} className={`${sans.variable} ${mono.variable} ${book.variable} ${carved.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}

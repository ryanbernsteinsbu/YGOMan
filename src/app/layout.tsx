import type { Metadata } from "next";
import { Alegreya, Geist, Geist_Mono, Metamorphous } from "next/font/google";
import { cookies } from "next/headers";
import { isTheme } from "@/components/themes";
import "./globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// Only loaded by the dark fantasy theme.
const book = Alegreya({ variable: "--font-book", subsets: ["latin"], preload: false });
const carved = Metamorphous({ variable: "--font-carved", weight: "400", subsets: ["latin"], preload: false });

export const metadata: Metadata = {
  title: { default: "Card collection", template: "%s · Card collection" },
  description: "Your cards, your friends' cards, and who has what.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = (await cookies()).get("theme")?.value;
  return (
    <html lang="en" data-theme={isTheme(theme) ? theme : undefined} className={`${sans.variable} ${mono.variable} ${book.variable} ${carved.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}

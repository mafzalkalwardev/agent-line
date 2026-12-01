import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Agent Line",
  description: "Local multi-agent calling desk for a Pakistani ecommerce brand.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

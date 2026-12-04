import type { Metadata } from "next";
import "./globals.css";
import "./empty-state.css";

export const metadata: Metadata = {
  title: "Workplace · Daily work monitoring",
  description: "Track work, hours, value and attendance across your team.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "Telos Careers",
  description: "Career navigation, resume intelligence, workforce mapping, and recruiting CRM.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

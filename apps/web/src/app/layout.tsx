import type { Metadata } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { ClerkProvider } from '@clerk/nextjs';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-jakarta',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains',
});

export const metadata: Metadata = {
  title: 'Zero Deposit — Deposit-Free Renting for India',
  description:
    'Replace 2–10 month cash security deposits with an NBFC-backed rental guarantee, state-wise e-stamping, and timestamped move-in checklists.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || '';
  const body = (
    <html
      lang="en"
      className={`scroll-smooth ${jakarta.variable} ${dmSans.variable} ${jetbrains.variable}`}
    >
      <body className="bg-background text-on-background font-body antialiased selection:bg-primary-soft selection:text-primary">
        {children}
      </body>
    </html>
  );

  if (publishableKey.startsWith('pk_')) {
    return (
      <ClerkProvider
        publishableKey={publishableKey}
        afterSignOutUrl="/"
        signInFallbackRedirectUrl="/"
        signUpFallbackRedirectUrl="/"
      >
        {body}
      </ClerkProvider>
    );
  }

  return body;
}

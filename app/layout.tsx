import { Geist, Geist_Mono } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import './globals.css'

const geistSans = Geist({ subsets: ['latin'], variable: '--font-sans' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono' })

export const metadata: Metadata = {
  title: 'BOLI AI — Think clearly, create confidently',
  description: 'A thoughtful AI workspace for exploring ideas, finding clarity, and creating your next draft.',
  applicationName: 'BOLI AI',
  generator: 'Next.js',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: '/icon.svg',
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#111310',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html className={`bg-background ${geistSans.variable} ${geistMono.variable}`} lang="en">
      <body className="font-sans antialiased">
        {children}
      </body>
    </html>
  )
}
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/** Versión publicada ahora mismo; la compara AppUpdateNotice con la de la pestaña abierta. */
export function GET() {
  return NextResponse.json(
    { version: process.env.NEXT_PUBLIC_APP_VERSION || '' },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}

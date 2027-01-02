import { NextRequest, NextResponse } from 'next/server'
import { CashSessionsService } from '@/lib/cash-sessions-service'
import {
  CAJA_WHATSAPP_PHONE,
  buildCashCloseDetailUrl,
  buildCashCloseWhatsAppMessage,
  buildWhatsAppDeepLink,
  sendWhatsAppViaCallMeBot,
} from '@/lib/cash-close-whatsapp'

/**
 * POST /api/caja/notify-close
 * Genera el informe de cierre y lo envía por WhatsApp a Efraín
 * (CallMeBot si hay key) o devuelve el enlace wa.me con el texto listo.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const sessionId = String(body?.sessionId || '')
    if (!sessionId) {
      return NextResponse.json({ error: 'Falta sessionId' }, { status: 400 })
    }

    const session = await CashSessionsService.getSessionById(sessionId)
    if (!session) {
      return NextResponse.json({ error: 'Sesión no encontrada' }, { status: 404 })
    }

    const { report } = await CashSessionsService.buildCloseReportMessage(session)
    const detailUrl = buildCashCloseDetailUrl(sessionId, new URL(request.url).origin)
    const message = buildCashCloseWhatsAppMessage({
      ...report,
      detailUrl,
    })
    const auto = await sendWhatsAppViaCallMeBot(CAJA_WHATSAPP_PHONE, message)

    return NextResponse.json({
      success: true,
      message,
      detailUrl,
      whatsappUrl: buildWhatsAppDeepLink(CAJA_WHATSAPP_PHONE, message),
      sent: auto.sent,
      sendError: auto.error ?? null,
    })
  } catch (error) {
    console.error('notify-close:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Error al notificar' },
      { status: 500 }
    )
  }
}

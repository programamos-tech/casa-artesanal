import { toast } from 'sonner'

const RESEND_HINT = 'usa «Enviar a Efraín» en el detalle del cierre.'

/** Abre la pestaña en el clic (gesto de usuario) para que el navegador no la bloquee tras el fetch. */
export function openCashCloseWhatsAppPreview(): Window | null {
  return window.open('about:blank', '_blank')
}

export function closeCashCloseWhatsAppPreview(previewWindow: Window | null) {
  try {
    previewWindow?.close()
  } catch {
    /* ignore */
  }
}

/** Abre el chat de Efraín con el informe listo. El envío lo confirma la persona en WhatsApp. */
export async function notifyCashCloseWhatsApp(
  sessionId: string,
  previewWindow: Window | null
): Promise<void> {
  try {
    const res = await fetch('/api/caja/notify-close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    })
    const data = await res.json().catch(() => ({}))

    if (res.ok && data.sent) {
      closeCashCloseWhatsAppPreview(previewWindow)
      toast.success('Informe enviado por WhatsApp a Efraín')
      return
    }

    const url = res.ok && typeof data.whatsappUrl === 'string' ? data.whatsappUrl : null
    if (!url) {
      closeCashCloseWhatsAppPreview(previewWindow)
      toast.message('Caja cerrada', {
        description: `No se pudo preparar el WhatsApp: ${RESEND_HINT}`,
      })
      return
    }

    const win = previewWindow && !previewWindow.closed ? previewWindow : window.open('', '_blank')
    if (!win) {
      toast.message('Caja cerrada', {
        description: `El navegador bloqueó WhatsApp: ${RESEND_HINT}`,
      })
      return
    }
    win.location.href = url
    toast.success('Caja cerrada', {
      description: `Falta pulsar Enviar en el chat de Efraín. Si no sale, ${RESEND_HINT}`,
    })
  } catch {
    closeCashCloseWhatsAppPreview(previewWindow)
    toast.message('Caja cerrada', {
      description: `No se pudo abrir WhatsApp: ${RESEND_HINT}`,
    })
  }
}

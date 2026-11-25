import type { Env } from './types';

/** Alerte par e-mail (Resend). Sans configuration, l'erreur reste visible dans les journaux du Worker. */
export async function sendAlert(env: Env, subject: string, lines: string[], fetchImpl: typeof fetch = fetch): Promise<boolean> {
  console.error(`[alerte] ${subject}\n${lines.join('\n')}`);
  if (!env.RESEND_API_KEY || !env.ALERT_TO || !env.ALERT_FROM) return false;
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.RESEND_API_KEY}` },
      body: JSON.stringify({
        from: env.ALERT_FROM,
        to: env.ALERT_TO.split(',').map((a) => a.trim()).filter(Boolean),
        subject: `[The Legacy Circle] ${subject}`,
        text: lines.join('\n'),
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.error('[alerte] envoi Resend impossible', err);
    return false;
  }
}

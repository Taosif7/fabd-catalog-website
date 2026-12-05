import { logEvent } from 'firebase/analytics'
import { getAppAnalytics } from './firebase'

export async function track(
  name: string,
  params?: Record<string, string | number | boolean>,
): Promise<void> {
  const analytics = await getAppAnalytics()
  if (!analytics) return
  logEvent(analytics, name, params)
}

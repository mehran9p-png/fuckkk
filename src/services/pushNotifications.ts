import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { WORKER_BASE_URL } from './dataClient';
import type { AlertRule } from '@/stores/alertsStore';

export async function registerDevicePush(alertRules: AlertRule[]): Promise<{ ok: boolean; token?: string; mode: 'fcm_native' | 'web_notif' | 'unsupported' }> {
  if (Capacitor.isNativePlatform()) {
    const perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return { ok: false, mode: 'fcm_native' };

    return new Promise((resolve) => {
      PushNotifications.addListener('registration', async (token) => {
        if (WORKER_BASE_URL) {
          try {
            await fetch(`${WORKER_BASE_URL}/api/push/register`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fcm_token: token.value, alert_rules: alertRules }),
            });
          } catch {
            // Token still valid locally even if Worker KV is disabled
          }
        }
        resolve({ ok: true, token: token.value, mode: 'fcm_native' });
      });
      PushNotifications.addListener('registrationError', () => resolve({ ok: false, mode: 'fcm_native' }));
      void PushNotifications.register();
    });
  }

  if (typeof Notification !== 'undefined') {
    const perm = await Notification.requestPermission();
    return { ok: perm === 'granted', mode: 'web_notif' };
  }
  return { ok: false, mode: 'unsupported' };
}

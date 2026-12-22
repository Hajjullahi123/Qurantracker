const webpush = require('web-push');
const prisma = require('../db');

// Initialize with VAPID keys
// Push needs a key pair made for this installation (npx web-push generate-vapid-keys) and set in the environment.
// There is deliberately no built-in key: without both values push is switched off and everything else works.
const BRAND = require('../config/brand');
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const PUSH_ENABLED = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);

if (PUSH_ENABLED) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || `mailto:${process.env.SUPPORT_EMAIL || 'admin@' + BRAND.PLATFORM_DOMAIN}`,
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
  );
} else {
  console.warn('[Push] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are not set: push notifications are off.');
}

/**
 * Send a push notification to a specific user
 */
const sendNotification = async (userId, schoolId, { title, body, icon, url }) => {
  if (!PUSH_ENABLED) return null;
  try {
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: parseInt(userId), schoolId: parseInt(schoolId) }
    });

    const payload = JSON.stringify({
      title,
      body,
      icon: icon || '/pwa-192.png',
      url: url || '/'
    });

    const results = await Promise.allSettled(
      subscriptions.map(sub => {
        const pushConfig = {
          endpoint: sub.endpoint,
          keys: {
            auth: sub.auth,
            p256dh: sub.p256dh
          }
        };
        return webpush.sendNotification(pushConfig, payload);
      })
    );

    // Clean up expired subscriptions
    for (let i = 0; i < results.length; i++) {
      if (results[i].status === 'rejected' && (results[i].reason.statusCode === 410 || results[i].reason.statusCode === 404)) {
        await prisma.pushSubscription.delete({
          where: { id: subscriptions[i].id }
        });
      }
    }

    return results;
  } catch (error) {
    console.error('Push notification error:', error);
    return null;
  }
};

/**
 * Send notification to all users of a specific role in a school
 */
const sendToRole = async (schoolId, role, notification) => {
    const users = await prisma.user.findMany({
        where: { schoolId: parseInt(schoolId), role },
        select: { id: true }
    });
    
    return Promise.all(users.map(u => sendNotification(u.id, schoolId, notification)));
};

module.exports = {
  sendNotification,
  sendToRole,
  VAPID_PUBLIC_KEY,
  PUSH_ENABLED
};

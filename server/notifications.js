import { pool } from './db.js';
import { sendBrandedEmail } from './email.js';

async function deliverSms(to, text) {
  if (!process.env.SMS_API_URL || !process.env.SMS_API_KEY) return false;
  const response = await fetch(process.env.SMS_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SMS_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: process.env.SMS_FROM, to, body: text })
  });
  if (!response.ok) throw new Error(`SMS provider returned ${response.status}`);
  return true;
}

async function deliverExpoPush(userId, { title, body, data }) {
  const [devices] = await pool.execute(
    'SELECT id, expo_push_token token FROM notification_devices WHERE user_id=? AND enabled=TRUE',
    [userId]
  );
  if (!devices.length) return 0;

  let delivered = 0;
  for (let offset = 0; offset < devices.length; offset += 100) {
    const batch = devices.slice(offset, offset + 100);
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(batch.map(device => ({
        to: device.token,
        title,
        body,
        data,
        sound: 'default',
        priority: 'high',
        channelId: 'makazi-go-updates'
      })))
    });
    if (!response.ok) throw new Error(`Expo push service returned ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload.data) || payload.data.length !== batch.length) {
      throw new Error('Expo push service returned an invalid ticket response');
    }

    for (let index = 0; index < payload.data.length; index += 1) {
      const ticket = payload.data[index];
      if (ticket.status === 'ok') {
        delivered += 1;
      } else if (ticket.details?.error === 'DeviceNotRegistered') {
        await pool.execute('UPDATE notification_devices SET enabled=FALSE WHERE id=?', [batch[index].id]);
      } else {
        throw new Error(`Expo push ticket failed: ${String(ticket.message || ticket.details?.error || 'unknown error').slice(0, 300)}`);
      }
    }
  }
  return delivered;
}

export async function notifyUser(userId, { type, title, body, data = {} }) {
  const [users] = await pool.execute('SELECT email, phone FROM users WHERE id=? AND status="active"', [userId]);
  if (!users[0]) throw new Error('Notification recipient not found');
  await pool.execute('INSERT INTO notifications (user_id, type, title, body, data) VALUES (?, ?, ?, ?, ?)', [userId, type, title, body, JSON.stringify(data)]);
  const [delivery] = await pool.execute('INSERT INTO notification_deliveries (user_id, type, status) VALUES (?, ?, "pending")', [userId, type]);
  const result = { pushSent: 0, emailSent: false, smsSent: false };
  const failures = [];
  for (const [name, deliver] of [
    ['push', () => deliverExpoPush(userId, { title, body, data: { ...data, type } })],
    ['email', () => users[0].email ? sendBrandedEmail({ to: users[0].email, subject: title, text: body }) : false],
    ['sms', () => users[0].phone ? deliverSms(users[0].phone, body) : false]
  ]) {
    try {
      const sent = await deliver();
      if (name === 'push') result.pushSent = sent;
      else result[`${name}Sent`] = sent;
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
    }
  }
  const sent = result.pushSent > 0 || result.emailSent || result.smsSent;
  const status = sent ? 'sent' : failures.length ? 'failed' : 'in_app';
  await pool.execute(
    'UPDATE notification_deliveries SET status=?, delivered_at=UTC_TIMESTAMP(), metadata=?, error_message=? WHERE id=?',
    [status, JSON.stringify(result), failures.length ? failures.join('; ').slice(0, 500) : null, delivery.insertId]
  );
}

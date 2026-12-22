const AfricasTalking = require('africastalking');
const prisma = require('../db');

/**
 * Text messages go out through the school's own Africa's Talking account.
 * Every function needs the schoolId: the school's own switch, keys and sender name are used, never another school's.
 * If a school has no keys of its own, the platform's keys in the server settings (SMS_USERNAME, SMS_API_KEY) are used.
 */

// Nigerian numbers become +234...; numbers already in international format keep their country code
function toSmsNumber(raw) {
  if (raw === null || raw === undefined) return null;
  let p = String(raw).replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (!/^\d+$/.test(p)) return null;
  if (p.startsWith('0') && p.length === 11) p = '234' + p.slice(1);
  else if (p.length === 10 && !p.startsWith('234')) p = '234' + p;
  if (p.startsWith('234') && p.length !== 13) return null;
  if (p.length < 11 || p.length > 15) return null;
  return `+${p}`;
}

// The statuses Africa's Talking reports for each number: "Success", "InvalidPhoneNumber", "InsufficientBalance", ...
function sendFailure(response) {
  const recipients = response && response.SMSMessageData && response.SMSMessageData.Recipients;
  if (!Array.isArray(recipients) || recipients.length === 0) return null;
  const bad = recipients.find(r => r && r.status && r.status !== 'Success' && r.statusCode !== 101);
  return bad ? bad.status : null;
}

/**
 * Send a basic SMS for one school
 */
const sendSMS = async (to, message, schoolId) => {
  if (!schoolId) return { success: false, error: 'No school given for this SMS' };

  const settings = await prisma.school.findUnique({
    where: { id: parseInt(schoolId) },
    select: { enableSMS: true, smsUsername: true, smsApiKey: true, smsSenderId: true }
  });

  if (!settings || !settings.enableSMS) {
    console.log('ℹ️ SMS notifications are disabled for this school.');
    return { success: false, error: 'SMS disabled' };
  }

  const username = settings.smsUsername || process.env.SMS_USERNAME;
  const apiKey = settings.smsApiKey || process.env.SMS_API_KEY;
  if (!username || !apiKey) {
    console.warn('⚠️ SMS not configured for this school.');
    return { success: false, error: 'SMS not configured' };
  }

  const number = toSmsNumber(to);
  if (!number) return { success: false, error: 'Invalid phone number' };

  try {
    const at = AfricasTalking({ apiKey, username });
    const response = await at.SMS.send({
      to: [number],
      message,
      from: settings.smsSenderId || undefined // Use Sender ID if configured
    });
    const failure = sendFailure(response);
    if (failure) {
      console.error('❌ SMS not delivered:', failure);
      return { success: false, error: failure };
    }
    return { success: true, response };
  } catch (error) {
    console.error('❌ SMS failed:', error.message);
    return { success: false, error: error.message };
  }
};

/**
 * Send Payment Confirmation SMS
 */
const sendPaymentSMS = async (paymentData) => {
  const { phone, studentName, amount, balance, schoolName, schoolId } = paymentData;
  if (!phone) return;

  const message = `Payment Received! \nStudent: ${studentName}\nAmount: ₦${Number(amount).toLocaleString()}\nBalance: ₦${Number(balance).toLocaleString()}\nThank you for choosing ${schoolName}.`;
  return sendSMS(phone, message, schoolId);
};

/**
 * Send Absence Alert SMS
 */
const sendAbsenceSMS = async (absenceData) => {
  const { phone, studentName, date, schoolName, customMessage, schoolId } = absenceData;
  if (!phone) return;

  const defaultMessage = `ABSENCE ALERT: ${studentName} was marked absent today (${date}). Please contact ${schoolName} for more info.`;
  const message = customMessage || defaultMessage;
  return sendSMS(phone, message, schoolId);
};

/**
 * Send Arrival Alert SMS
 */
const sendArrivalSMS = async (arrivalData) => {
  const { phone, studentName, time, schoolName, schoolId } = arrivalData;
  if (!phone) return;

  const message = `SAFE ARRIVAL: ${studentName} has arrived safely at school (${time}). - ${schoolName}`;
  return sendSMS(phone, message, schoolId);
};

/**
 * Send Welcome SMS
 */
const sendWelcomeSMS = async (welcomeData) => {
  const { phone, studentName, admissionNumber, loginUrl, schoolName, schoolId } = welcomeData;
  if (!phone) return;

  const message = `Welcome to ${schoolName}! \nStudent: ${studentName}\nAdm No: ${admissionNumber}\nLogin here: ${loginUrl}\nKeep your credentials safe.`;
  return sendSMS(phone, message, schoolId);
};

module.exports = {
  sendSMS,
  sendPaymentSMS,
  sendAbsenceSMS,
  sendArrivalSMS,
  sendWelcomeSMS,
  toSmsNumber
};

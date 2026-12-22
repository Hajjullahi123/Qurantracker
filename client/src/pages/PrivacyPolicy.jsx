import React from 'react';
import { BRAND } from '../brand';
import { Link } from 'react-router-dom';

const Section = ({ title, children }) => (
  <section className="mt-8">
    <h2 className="text-xl font-bold text-gray-900 mb-3">{title}</h2>
    <div className="space-y-3 text-gray-700 leading-relaxed">{children}</div>
  </section>
);

const PrivacyPolicy = () => (
  <div className="min-h-screen bg-gray-50">
    <div className="max-w-3xl mx-auto px-5 py-10">
      <Link to="/" className="text-sm text-primary font-semibold">&larr; Back to home</Link>
      <h1 className="text-left text-3xl font-black text-gray-900 mt-4">Privacy Policy</h1>
      <p className="text-sm text-gray-500 mt-1 max-w-none text-left">Hirzul Amani &middot; Effective 22 December 2026</p>

      <Section title="1. Who we are">
        <p className="max-w-none text-left text-gray-700">
          Hirzul Amani ("the portal", "we") is a Qur'an memorisation and recitation tracking service.
          Schools, madrasas and halaqat use the portal to manage classes, lesson and revision records,
          recitation recordings, and communication with parents.
        </p>
        <p className="max-w-none text-left text-gray-700">
          Each school decides what information it records about its students, parents and staff. In data
          protection terms the school is the controller of that information and we process it on the
          school's behalf to provide the service.
        </p>
      </Section>

      <Section title="2. Information the portal holds">
        <ul className="list-disc pl-6 space-y-1">
          <li>Account details: name, username, role, email address and phone number, and an encrypted password.</li>
          <li>Student records: name, admission number, class, date of birth, photo, guardian details and similar details a school keeps.</li>
          <li>Qur'an records: lessons, surah and ayah ranges, revision and assessment records, targets, homework, certificates and recitation recordings (audio).</li>
          <li>Subscription records for schools: licence status and, where a school pays online, payment confirmations. Online card payments are handled by our payment partner; we do not store card numbers.</li>
          <li>Staff records a school chooses to keep: names, roles and class assignments.</li>
          <li>Technical data: device type, app version and error logs, used to keep the service working.</li>
          <li>Notification settings, so the portal can send alerts to your device or phone.</li>
        </ul>
      </Section>

      <Section title="3. How we use it">
        <ul className="list-disc pl-6 space-y-1">
          <li>To let schools run their daily work, and to let parents and students see progress, homework and notices.</li>
          <li>To send messages the school asks for, such as progress digests and announcements, by in-app notification, WhatsApp, SMS or email.</li>
          <li>To secure accounts, prevent misuse and fix faults.</li>
        </ul>
        <p className="max-w-none text-left text-gray-700">We do not sell personal information and we do not show advertising inside the app.</p>
      </Section>

      <Section title="4. Who can see it">
        <p className="max-w-none text-left text-gray-700">
          Access is limited by role. A teacher sees the classes assigned to them, a parent sees only their
          own children, and a school's administrators see that school's records. One school cannot see
          another school's data.
        </p>
        <p className="max-w-none text-left text-gray-700">
          We share information only with service providers that help us run the portal, such as hosting,
          payment processing and message delivery, and when the law requires it.
        </p>
      </Section>

      <Section title="5. Children">
        <p className="max-w-none text-left text-gray-700">
          Student records are entered and managed by schools and are used for educational administration.
          Parents and guardians who have questions about a child's record should contact the school first.
        </p>
      </Section>

      <Section title="6. Keeping and deleting information">
        <p className="max-w-none text-left text-gray-700">
          We keep information for as long as the school uses the portal and as long as the school needs its
          records. A school may ask us to delete its data when it stops using the service. To ask for your
          own account or data to be removed, see <Link to="/delete-account" className="text-primary font-semibold underline">how to request deletion</Link>.
        </p>
      </Section>

      <Section title="7. Security">
        <p className="max-w-none text-left text-gray-700">
          Connections to the portal are encrypted, passwords are stored in encrypted form, and access is
          controlled by role. No system is completely secure, so please keep your password private and tell
          your school if you think someone else has used your account.
        </p>
      </Section>

      <Section title="8. Your rights">
        <p className="max-w-none text-left text-gray-700">
          You may ask to see, correct or delete personal information held about you, in line with the
          Nigeria Data Protection Act 2023 and other laws that apply. Start with your school; you can also
          write to us at the address below.
        </p>
      </Section>

      <Section title="9. Changes">
        <p className="max-w-none text-left text-gray-700">We will post changes to this policy on this page and update the date at the top.</p>
      </Section>

      <Section title="10. Contact">
        <p className="max-w-none text-left text-gray-700">
          {BRAND.supportEmail && (<>Email: <a className="text-primary font-semibold" href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a><br /></>)}
          {BRAND.supportPhone && (<>Phone: <a className="text-primary font-semibold" href={`tel:${BRAND.supportPhone.replace(/\s+/g, '')}`}>{BRAND.supportPhone}</a><br /></>)}
          {BRAND.supportAddress && (<>Address: {BRAND.supportAddress}<br /></>)}
          {!BRAND.supportEmail && !BRAND.supportPhone && !BRAND.supportAddress && 'Please contact the administrator of your school, or the platform owner through the sign-in page.'}
        </p>
      </Section>
    </div>
  </div>
);

export default PrivacyPolicy;

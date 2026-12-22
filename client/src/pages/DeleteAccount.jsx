import React from 'react';
import { BRAND } from '../brand';
import { Link } from 'react-router-dom';

const DeleteAccount = () => (
  <div className="min-h-screen bg-gray-50">
    <div className="max-w-2xl mx-auto px-5 py-10">
      <Link to="/" className="text-sm text-primary font-semibold">&larr; Back to home</Link>
      <h1 className="text-left text-3xl font-black text-gray-900 mt-4">Delete your account or data</h1>
      <p className="text-sm text-gray-500 mt-1 max-w-none text-left">Hirzul Amani</p>

      <div className="mt-8 space-y-6 text-gray-700 leading-relaxed">
        <p className="max-w-none text-left text-gray-700">
          Accounts in the portal are created by your school, so the school keeps the official record of its
          students, parents and staff. You can ask for your account, or your child's information, to be removed in
          either of these ways.
        </p>

        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <h2 className="font-bold text-gray-900 mb-2">Option 1. Ask your school</h2>
          <p className="max-w-none text-left text-gray-700">
            Tell the school administrator. Administrators can lock or remove an account from User Management and
            can remove student records they are allowed to delete.
          </p>
        </div>

        <div className="bg-white border border-gray-200 rounded-2xl p-5">
          <h2 className="font-bold text-gray-900 mb-2">Option 2. Write to us</h2>
          <p className="max-w-none text-left text-gray-700">
            {BRAND.supportEmail ? (<>Email <a className="text-primary font-semibold" href={`mailto:${BRAND.supportEmail}?subject=Account%20deletion%20request`}>{BRAND.supportEmail}</a></>) : 'Contact your school administrator or the platform owner'} with
            the subject "Account deletion request". Please include:
          </p>
          <ul className="list-disc pl-6 mt-2 space-y-1">
            <li>Your full name and your username.</li>
            <li>The name of your school.</li>
            <li>The phone number or email address on the account.</li>
          </ul>
          <p className="mt-2 max-w-none text-left text-gray-700">
            We will confirm the request with your school, because records such as results and fee payments may
            need to be kept by the school. We aim to reply within 14 days.
          </p>
        </div>

        <h2 className="font-bold text-gray-900">What is removed</h2>
        <p className="max-w-none text-left text-gray-700">
          Your login, profile details and photo are removed. Some records can stay with the school where the school
          needs them, for example past results and payment receipts. These are kept by the school, not by us for any
          other purpose.
        </p>
        <p className="max-w-none text-left text-gray-700">
          Read the full <Link to="/privacy" className="text-primary font-semibold underline">Privacy Policy</Link>.
        </p>
      </div>
    </div>
  </div>
);

export default DeleteAccount;

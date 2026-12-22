import React, { useState, useEffect } from 'react';
import { toast } from '../../utils/toast';
import { api, API_BASE_URL } from '../../api';

import DocumentUploader from '../../components/DocumentUploader';

const Settings = () => {
  const [activeTab, setActiveTab] = useState('branding');
  const [settings, setSettings] = useState({
    schoolName: '',
    schoolAddress: '',
    schoolPhone: '',
    schoolEmail: '',
    schoolMotto: '',
    primaryColor: '#1e40af',
    secondaryColor: '#3b82f6',
    accentColor: '#60a5fa',
    paystackPublicKey: '',
    paystackSecretKey: '',
    flutterwavePublicKey: '',
    flutterwaveSecretKey: '',
    enableOnlinePayment: false,
    bankName: '',
    accountName: '',
    accountNumber: '',
    enableOnlineAdmissionForm: false,
    showTopStudents: true,
    admissionFormPrice: 0,
    defaultInterviewDate: '',
    facebookUrl: '',
    instagramUrl: '',
    whatsappUrl: '',
    twitterUrl: '',
    youtubeUrl: '',
    linkedinUrl: '',
    academicCalendarUrl: '',
    eLibraryUrl: '',
    alumniNetworkUrl: '',
    brochureFileUrl: '',
    admissionGuideFileUrl: '',
    emailUser: '',
    emailPassword: '',
    emailHost: '',
    emailPort: 465,
    emailSecure: true,
    smsUsername: '',
    smsApiKey: '',
    smsSenderId: '',
    enableSMS: false,
    examMode: false,
    examModeType: 'none',
    assignment1Weight: 5,
    assignment2Weight: 5,
    test1Weight: 10,
    test2Weight: 10,
    examWeight: 70,
    gradingSystem: '[{"grade":"A","min":70,"max":100,"remark":"Excellent"},{"grade":"B","min":60,"max":69.9,"remark":"Very Good"},{"grade":"C","min":50,"max":59.9,"remark":"Good"},{"grade":"D","min":40,"max":49.9,"remark":"Pass"},{"grade":"E","min":30,"max":39.9,"remark":"Weak Pass"},{"grade":"F","min":0,"max":29.9,"remark":"Fail"}]',
    passThreshold: 40,
    whatsappBotEnabled: false,
    whatsappProvider: 'twilio',
    whatsappPhoneNumber: '',
    twilioAccountSid: '',
    twilioAuthToken: '',
    metaAccessToken: '',
    metaPhoneNumberId: '',
    metaBusinessAccountId: '',
    metaVerifyToken: '',
    geminiApiKey: '',
    groqApiKey: '',
    staffExpectedArrivalTime: '07:00',
    staffClockInDeadline: '10:00',
    enableStaffAttendanceReport: true,
    staffClockInMode: 'anywhere',
    authorizedIP: '',
    reportFontFamily: 'serif',
    reportColorScheme: '',
    showPositionOnReport: true,
    showFeesOnReport: true,
    showAttendanceOnReport: true,
    reportLayout: 'classic',
    certFontFamily: 'serif',
    certBorderType: 'ornate',
    certPrimaryColor: '',
    certSecondaryColor: '',
    testimFontFamily: 'sans-serif',
    testimBorderType: 'modern',
    testimPrimaryColor: '',
    testimSecondaryColor: '',
    enableAutoBackup: false,
    backupRetentionDays: 30,
    s3AccessKey: '',
    s3SecretKey: '',
    s3BucketName: '',
    s3Region: 'us-east-1',
    websiteTheme: 'classic',
    aboutUsText: '',
    testimonialsText: '',
    foundedYear: ''
  });
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [signatureFile, setSignatureFile] = useState(null);
  const [signaturePreview, setSignaturePreview] = useState(null);
  const [brochureFile, setBrochureFile] = useState(null);
  const [admissionGuideFile, setAdmissionGuideFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [licenseKey, setLicenseKey] = useState('');
  const [licenseStatus, setLicenseStatus] = useState(null);

  useEffect(() => {
    fetchSettings();
    fetchLicenseStatus();
  }, []);

  const fetchSettings = async () => {
    try {
      const response = await api.get('/api/settings');
      const data = await response.json();
      setSettings(prev => ({
        ...prev,
        ...data,
        schoolName: data.schoolName || data.name || '',
        schoolAddress: data.schoolAddress || data.address || '',
        schoolPhone: data.schoolPhone || data.phone || '',
        schoolEmail: data.schoolEmail || data.email || '',
        schoolMotto: data.schoolMotto || data.motto || '',
        defaultInterviewDate: data.defaultInterviewDate ? new Date(data.defaultInterviewDate).toISOString().slice(0, 16) : ''
      }));
      if (data.logoUrl) {
        setLogoPreview(data.logoUrl.startsWith('data:') || data.logoUrl.startsWith('http') ? data.logoUrl : `${API_BASE_URL}${data.logoUrl}`);
      }
      if (data.principalSignatureUrl) {
        setSignaturePreview(data.principalSignatureUrl.startsWith('data:') || data.principalSignatureUrl.startsWith('http') ? data.principalSignatureUrl : `${API_BASE_URL}${data.principalSignatureUrl}`);
      }
    } catch (error) {
      console.error('Error fetching settings:', error);
      toast.error('Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  const fetchLicenseStatus = async () => {
    try {
      const response = await api.get('/api/license/status');
      const data = await response.json();
      setLicenseStatus(data);
    } catch (error) {
      console.error('Error fetching license status:', error);
    }
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setSettings(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleLogoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) { // 5MB limit for original file
        toast.error('File size must be less than 5MB');
        return;
      }
      if (!file.type.startsWith('image/')) {
        toast.error('Please select a valid image file (PNG, JPG, etc.)');
        return;
      }
      setLogoFile(file);
      setLogoPreview(URL.createObjectURL(file));
    }
  };

  const handleSignatureChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) { // 5MB limit
        toast.error('File size must be less than 5MB');
        return;
      }
      if (!file.type.startsWith('image/')) {
        toast.error('Please select a valid image file (PNG, JPG, etc.)');
        return;
      }
      setSignatureFile(file);
      setSignaturePreview(URL.createObjectURL(file));
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      let updatedSettings = { ...settings };


      // 1. Upload logo if changed (file-based upload)
      if (logoFile) {
        toast.loading('Uploading logo...', { id: 'logo-upload' });
        const formData = new FormData();
        formData.append('logo', logoFile);

        const logoResponse = await api.postForm('/api/settings/upload-logo', formData);
        const logoData = await logoResponse.json();
        if (logoResponse.ok) {
          updatedSettings.logoUrl = logoData.logoUrl;
          toast.success('Logo uploaded!', { id: 'logo-upload' });
        } else {
          toast.error(`Logo upload failed: ${logoData.error || 'Unknown error'}`, { id: 'logo-upload' });
        }
      }

      // 1b. Upload Principal Signature if changed (file-based upload)
      if (signatureFile) {
        toast.loading('Uploading signature...', { id: 'sig-upload' });
        const formData = new FormData();
        formData.append('signature', signatureFile);

        const sigResponse = await api.postForm('/api/settings/upload-signature', formData);
        const sigData = await sigResponse.json();
        if (sigResponse.ok) {
          updatedSettings.principalSignatureUrl = sigData.principalSignatureUrl;
          toast.success('Signature uploaded!', { id: 'sig-upload' });
        } else {
          toast.error(`Signature upload failed: ${sigData.error || 'Unknown error'}`, { id: 'sig-upload' });
        }
      }

      // 2. Upload Brochure if changed
      if (brochureFile) {
        const formData = new FormData();
        formData.append('brochure', brochureFile);
        const response = await fetch(`${API_BASE_URL}/api/upload/brochure`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` },
          body: formData
        });
        const data = await response.json();
        if (response.ok) {
          updatedSettings.brochureFileUrl = data.fileUrl;
        }
      }

      // 3. Upload Admission Guide if changed
      if (admissionGuideFile) {
        const formData = new FormData();
        formData.append('admissionGuide', admissionGuideFile);
        const response = await fetch(`${API_BASE_URL}/api/upload/admission-guide`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` },
          body: formData
        });
        const data = await response.json();
        if (response.ok) {
          updatedSettings.admissionGuideFileUrl = data.fileUrl;
        }
      }

      // 4. Update settings
      console.log('Saving settings...');
      
      // STRIP MASSIVE BASE64 STRINGS before sending!
      // If we send these back, the payload easily exceeds the 10MB limit and causes a connection reset (Failed to fetch).
      delete updatedSettings.logoUrl;
      delete updatedSettings.principalSignatureUrl;
      delete updatedSettings.brochureFileUrl;
      delete updatedSettings.admissionGuideFileUrl;

      const response = await api.put('/api/settings', updatedSettings);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save settings');
      }

      toast.success('Settings saved successfully');

      // Reload to reflect changes
      setTimeout(() => {
        window.location.reload();
      }, 1000);
    } catch (error) {
      console.error('Error saving settings:', error);
      const errorMessage = error?.message || error || 'Unknown error occurred';
      toast.error(`Failed to save settings: ${errorMessage}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    try {
      const smtpConfig = {
        host: settings.emailHost,
        port: parseInt(settings.emailPort),
        user: settings.emailUser,
        pass: settings.emailPassword
      };

      if (!smtpConfig.host || !smtpConfig.user || !smtpConfig.pass) {
        toast.error('Please fill in Host, User, and Password to test');
        return;
      }

      toast.info('Testing SMTP connection...');
      const response = await api.post('/api/email/test-config', { smtpConfig });
      const data = await response.json();

      if (response.ok) {
        toast.success('SMTP Connection Successful!');
      } else {
        toast.error(data.error || 'SMTP Connection Failed');
      }
    } catch (error) {
      console.error('Test email error:', error);
      toast.error('Failed to test SMTP connection');
    }
  };

  const handleTestSMS = async () => {
    try {
      if (!settings.smsUsername || !settings.smsApiKey) {
        toast.error('Please fill in SMS Username and API Key to test');
        return;
      }

      const testPhone = prompt('Enter phone number to receive test SMS (international format, e.g., +234...):');
      if (!testPhone) return;

      toast.info('Sending test SMS...');
      const response = await api.post('/api/settings/test-sms', {
        smsUsername: settings.smsUsername,
        smsApiKey: settings.smsApiKey,
        smsSenderId: settings.smsSenderId,
        testPhone
      });

      const data = await response.json();
      if (response.ok) {
        toast.success('Test SMS sent successfully!');
      } else {
        toast.error(data.error || 'Failed to send test SMS');
      }
    } catch (error) {
      console.error('Test SMS error:', error);
      toast.error('Failed to test SMS connection');
    }
  };

  const handleTestWhatsApp = async () => {
    try {
      if (!settings.whatsappProvider || (settings.whatsappProvider === 'twilio' && (!settings.twilioAccountSid || !settings.twilioAuthToken)) || (settings.whatsappProvider === 'meta' && !settings.metaAccessToken)) {
        toast.error('Please fill in required WhatsApp credentials to test');
        return;
      }

      const testPhone = prompt('Enter recipient WhatsApp number (international format e.g. 234...):', settings.whatsappPhoneNumber || '');
      if (!testPhone) return;

      toast.info('Sending test WhatsApp message...');
      const response = await api.post('/api/settings/test-whatsapp', {
        whatsappProvider: settings.whatsappProvider,
        whatsappPhoneNumber: settings.whatsappPhoneNumber,
        twilioAccountSid: settings.twilioAccountSid,
        twilioAuthToken: settings.twilioAuthToken,
        metaAccessToken: settings.metaAccessToken,
        metaPhoneNumberId: settings.metaPhoneNumberId,
        testPhone
      });

      const data = await response.json();
      if (response.ok) {
        toast.success('Test WhatsApp sent successfully!');
      } else {
        toast.error(data.error || 'Failed to send test WhatsApp');
      }
    } catch (error) {
      console.error('Test WhatsApp error:', error);
      toast.error('Failed to test WhatsApp connection');
    }
  };

  const handleActivateLicense = async (e) => {
    e.preventDefault();
    if (!licenseKey.trim()) {
      toast.error('Please enter a license key');
      return;
    }

    try {
      const response = await api.post('/api/license/activate', { licenseKey });
      const data = await response.json();

      if (response.ok) {
        toast.success('License activated successfully!');
        setLicenseKey('');
        fetchLicenseStatus();
      } else {
        toast.error(data.error || 'License activation failed');
      }
    } catch (error) {
      console.error('Error activating license:', error);
      toast.error('Failed to activate license');
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Settings</h1>

      {!settings.isSetupComplete && (
        <div className="bg-primary/10 border border-primary/30 rounded-lg p-6 mb-8 animate-pulse text-center">
          <h2 className="text-xl font-bold text-primary mb-2">🚀 Welcome to [School Name] Setup!</h2>
          <p className="text-gray-700">
            Please fill in your <strong>School Name, Address, and Phone Number</strong> to complete your initial setup and unlock the full dashboard.
          </p>
        </div>
      )}

      {/* Tabs */}
      <div className="bg-white rounded-lg shadow mb-6">
        {/* Mobile Tab Selection Dropdown */}
        <div className="md:hidden p-4 border-b border-gray-100">
          <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest mb-1 block">Settings Area</label>
          <select 
            value={activeTab} 
            onChange={(e) => setActiveTab(e.target.value)}
            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-bold text-primary outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="branding">🏫 School Branding</option>
            <option value="socials">🔗 Social Media</option>
            <option value="payment">💳 Payment Integration</option>
            <option value="license">🔑 License Activation</option>
            <option value="email">📧 Email Config</option>
            <option value="sms">📱 SMS Config</option>
            <option value="whatsapp">💬 WhatsApp Bot</option>
            <option value="academics">📊 Academic Config</option>
            <option value="ai">🤖 AI Configuration</option>
            <option value="backups">☁️ Automated Backups</option>
          </select>
        </div>

        <div className="hidden md:block border-b border-gray-200 overflow-x-auto">
          <nav className="flex -mb-px min-w-max">
            <button
              onClick={() => setActiveTab('branding')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'branding'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              School Branding
            </button>
            <button
              onClick={() => setActiveTab('socials')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'socials'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              Social Media
            </button>
            <button
              onClick={() => setActiveTab('payment')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'payment'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              Payment Integration
            </button>
            <button
              onClick={() => setActiveTab('license')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'license'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              License Activation
            </button>

            <button
              onClick={() => setActiveTab('email')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'email'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              Email Config
            </button>
            <button
              onClick={() => setActiveTab('sms')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'sms'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              SMS Config
            </button>
            <button
              onClick={() => setActiveTab('whatsapp')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'whatsapp'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              WhatsApp Bot
            </button>
            <button
              onClick={() => setActiveTab('academics')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'academics'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              Academic Config
            </button>
            <button
              onClick={() => setActiveTab('ai')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'ai'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              AI Configuration
            </button>
            <button
              onClick={() => setActiveTab('backups')}
              className={`px-6 py-4 border-b-2 font-black text-[10px] uppercase tracking-widest whitespace-nowrap transition-all ${activeTab === 'backups'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              Automated Backups
            </button>
          </nav>
        </div>

        {/* Tab Content */}
        <div className="p-6">
          {/* Branding Tab */}
          {activeTab === 'branding' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  School Logo
                </label>
                <div className="flex items-center space-x-4">
                  {logoPreview && (
                    <img src={logoPreview} alt="Logo Preview" className="h-20 w-20 object-contain border rounded" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoChange}
                    className="text-sm w-full"
                  />
                </div>
                <p className="text-xs text-gray-500 mt-1">PNG, JPG up to 2MB (Recommended: 500x500px)</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Principal's Signature
                </label>
                <div className="flex items-center space-x-4">
                  {signaturePreview && (
                    <img src={signaturePreview} alt="Signature Preview" className="h-16 w-32 object-contain border rounded bg-gray-50 dark:bg-gray-100" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleSignatureChange}
                    className="text-sm w-full"
                  />
                </div>
                <p className="text-xs text-gray-500 mt-1">PNG with transparent background (Recommended: 300x100px)</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    School Name *
                  </label>
                  <input
                    type="text"
                    name="schoolName"
                    value={settings.schoolName}
                    onChange={handleInputChange}
                    required
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    School Motto
                  </label>
                  <input
                    type="text"
                    name="schoolMotto"
                    value={settings.schoolMotto}
                    onChange={handleInputChange}
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    School Address
                  </label>
                  <input
                    type="text"
                    name="schoolAddress"
                    value={settings.schoolAddress}
                    onChange={handleInputChange}
                    required
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    School Phone
                  </label>
                  <input
                    type="text"
                    name="schoolPhone"
                    value={settings.schoolPhone}
                    onChange={handleInputChange}
                    required
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    School Email
                  </label>
                  <input
                    type="email"
                    name="schoolEmail"
                    value={settings.schoolEmail || ''}
                    onChange={handleInputChange}
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Opening Hours
                  </label>
                  <input
                    type="text"
                    name="openingHours"
                    value={settings.openingHours || ''}
                    onChange={handleInputChange}
                    placeholder="Mon - Fri: 8:00 AM - 4:00 PM"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Year Founded
                  </label>
                  <input
                    type="number"
                    name="foundedYear"
                    value={settings.foundedYear || ''}
                    onChange={handleInputChange}
                    placeholder="e.g. 2005"
                    min="1800"
                    max={new Date().getFullYear()}
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                  <p className="text-xs text-gray-400 mt-1">Displays as &quot;Est. YYYY&quot; on your public website.</p>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Landing Page Welcome Title
                  </label>
                  <input
                    type="text"
                    name="welcomeTitle"
                    value={settings.welcomeTitle || ''}
                    onChange={handleInputChange}
                    placeholder="e.g. Building a Brighter Future Together"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Landing Page Welcome Message
                  </label>
                  <textarea
                    name="welcomeMessage"
                    value={settings.welcomeMessage || ''}
                    onChange={handleInputChange}
                    rows="3"
                    placeholder="Enter a brief welcome message for the landing page hero section..."
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  ></textarea>
                </div>
              </div>

              {/* Data Backup & Export Section — hidden for now */}
              {false && (
                <div className="bg-white rounded-xl p-6 border border-gray-100 shadow-sm space-y-6">
                  <div className="flex items-center gap-4 border-b border-gray-50 pb-4">
                    <div className="p-3 bg-indigo-100 text-indigo-600 rounded-lg">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-7-4h.01M11 16h.01" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-gray-900">Data Backup & Export</h3>
                      <p className="text-sm text-gray-500">Securely download your school's data and digital assets</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                      <h4 className="font-bold text-gray-800">Database Export</h4>
                      <p className="text-xs text-gray-500">
                        Download a complete snapshot of records in JSON format.
                      </p>
                      <button
                        type="button"
                        onClick={() => window.open(`${API_BASE_URL}/api/backup/export?token=${localStorage.getItem('token')}`, '_blank')}
                        className="w-full py-2 bg-indigo-600 text-white rounded-lg font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-2"
                      >
                        Download Data Backup
                      </button>
                    </div>

                    <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                      <h4 className="font-bold text-gray-800">Assets Export</h4>
                      <p className="text-xs text-gray-500">
                        Download all uploaded files in a compressed ZIP archive.
                      </p>
                      <button
                        type="button"
                        onClick={() => window.open(`${API_BASE_URL}/api/backup/export-assets?token=${localStorage.getItem('token')}`, '_blank')}
                        className="w-full py-2 bg-emerald-600 text-white rounded-lg font-bold hover:bg-emerald-700 transition-all flex items-center justify-center gap-2"
                      >
                        Download Assets (ZIP)
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Intermediate Save Button */}
              <div className="flex justify-end py-4 border-y border-gray-100 mb-8 bg-gray-50/50 px-4 rounded-xl">
                <div className="flex items-center gap-4 mr-auto">
                  <div className="p-2 bg-amber-100 text-amber-700 rounded-lg">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">You can save your basic branding here before configuring footer links</p>
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-8 py-2.5 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 disabled:bg-gray-400 transition-all shadow-lg flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                  </svg>
                  {saving ? 'Saving...' : 'Save Branding Now'}
                </button>
              </div>

              {/* Footer Links & Documents */}
              <div className="pt-4">
                <div className="mb-6 p-5 bg-red-50 rounded-2xl border border-red-100">
                  <h3 className="text-xl font-black text-gray-900 mb-2 uppercase tracking-tighter">Footer Links & Documents (Optional)</h3>
                  <p className="text-sm font-bold text-red-600 leading-relaxed">
                    IMPORTANT: This section is entirely optional. You can provide these links now or come back to them later. 
                    Footer links are displayed at the bottom of your school's landing page to provide quick access to resources 
                    like the Academic Calendar, E-Library, and Alumni Network. If you don't have these URLs ready yet, feel free to skip them.
                  </p>
                </div>
                
                <p className="text-sm text-gray-600 mb-6 font-medium">Manage the links and digital documents that appear on your landing page footer:</p>

                <div className="space-y-4">
                  {/* Academic Calendar */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Academic Calendar URL
                    </label>
                    <input
                      type="url"
                      name="academicCalendarUrl"
                      value={settings.academicCalendarUrl || ''}
                      onChange={handleInputChange}
                      placeholder="https://example.com/calendar or external link"
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    />
                    <p className="text-xs text-gray-500 mt-1">Link to your school's academic calendar</p>
                  </div>

                  {/* E-Library */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      E-Library URL
                    </label>
                    <input
                      type="url"
                      name="eLibraryUrl"
                      value={settings.eLibraryUrl || ''}
                      onChange={handleInputChange}
                      placeholder="https://example.com/library or external link"
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    />
                    <p className="text-xs text-gray-500 mt-1">Link to digital library or resources</p>
                  </div>

                  {/* Alumni Network */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Alumni Network URL
                    </label>
                    <input
                      type="url"
                      name="alumniNetworkUrl"
                      value={settings.alumniNetworkUrl || ''}
                      onChange={handleInputChange}
                      placeholder="https://example.com/alumni or external link"
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    />
                    <p className="text-xs text-gray-500 mt-1">Link to alumni portal or network</p>
                  </div>

                  <div className="space-y-4">
                    {/* Brochure */}
                    <div className="flex gap-4 items-center flex-wrap">
                      <div className="flex-1 min-w-[200px]">
                        <label className="block text-sm font-medium text-gray-700 mb-2">School Brochure (Link)</label>
                        <input
                          type="url"
                          name="brochureFileUrl"
                          value={settings.brochureFileUrl || ''}
                          onChange={handleInputChange}
                          className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="flex-1 min-w-[200px]">
                        <label className="block text-sm font-medium text-gray-700 mb-2">Upload Brochure (PDF)</label>
                        <input
                          type="file"
                          accept="application/pdf"
                          onChange={(e) => setBrochureFile(e.target.files[0])}
                          className="w-full text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {/* Admission Guide */}
                    <div className="flex gap-4 items-center flex-wrap">
                      <div className="flex-1 min-w-[200px]">
                        <label className="block text-sm font-medium text-gray-700 mb-2">Admission Guide (Link)</label>
                        <input
                          type="url"
                          name="admissionGuideFileUrl"
                          value={settings.admissionGuideFileUrl || ''}
                          onChange={handleInputChange}
                          className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="flex-1 min-w-[200px]">
                        <label className="block text-sm font-medium text-gray-700 mb-2">Upload Guide (PDF)</label>
                        <input
                          type="file"
                          accept="application/pdf"
                          onChange={(e) => setAdmissionGuideFile(e.target.files[0])}
                          className="w-full text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mb-8 border-t border-gray-100 pt-8">
                <h3 className="text-lg font-medium text-gray-900 mb-2">Top Students on the Public Website</h3>
                <p className="text-sm text-gray-500 mb-4">
                  The public website shows the best student in each class, with name, photo and average, once the class results are published.
                  Switch this off if your school or parents prefer that pupils are not shown publicly. Results stay private to parents and students either way.
                </p>
                <label htmlFor="showTopStudents" className="flex items-start gap-3 p-4 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer">
                  <input
                    id="showTopStudents"
                    type="checkbox"
                    name="showTopStudents"
                    checked={settings.showTopStudents !== false}
                    onChange={handleInputChange}
                    className="mt-1 h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-gray-900">Show top students on the public website</span>
                    <span className="block text-xs text-gray-500 mt-0.5">
                      {settings.showTopStudents !== false
                        ? 'On: names, photos and averages of class toppers are visible to every visitor.'
                        : 'Off: no student names or photos are shown on the public website. Save to apply.'}
                    </span>
                  </span>
                </label>
              </div>

              <div className="mb-8 border-t border-gray-100 pt-8">
                <h3 className="text-lg font-medium text-gray-900 mb-4">Website Theme</h3>
                <p className="text-sm text-gray-500 mb-6">Select a visual theme for your public school portal.</p>
                
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {/* Classic Theme */}
                  <label className={`relative flex flex-col p-4 cursor-pointer rounded-2xl border-2 transition-all ${settings.websiteTheme === 'classic' ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <input type="radio" name="websiteTheme" value="classic" checked={settings.websiteTheme === 'classic'} onChange={handleInputChange} className="sr-only" />
                    <div className="h-24 bg-white border border-gray-200 rounded-xl mb-4 overflow-hidden shadow-sm flex flex-col">
                      <div className="h-6 border-b border-gray-100 flex items-center px-2"><div className="w-4 h-4 rounded-full bg-indigo-500"></div></div>
                      <div className="flex-1 bg-gray-50 p-2 flex gap-2"><div className="w-1/3 bg-gray-200 rounded"></div><div className="w-2/3 bg-white border border-gray-100 rounded"></div></div>
                    </div>
                    <span className="font-bold text-gray-900">Classic Default</span>
                    <span className="text-xs text-gray-500 mt-1">Clean, balanced, and professional.</span>
                  </label>

                  {/* Modern Theme */}
                  <label className={`relative flex flex-col p-4 cursor-pointer rounded-2xl border-2 transition-all ${settings.websiteTheme === 'modern' || !settings.websiteTheme ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <input type="radio" name="websiteTheme" value="modern" checked={settings.websiteTheme === 'modern' || !settings.websiteTheme} onChange={handleInputChange} className="sr-only" />
                    <div className="h-24 bg-white border border-gray-200 rounded-xl mb-4 overflow-hidden shadow-sm flex flex-col relative">
                      <div className="absolute top-0 right-0 w-16 h-16 bg-blue-500 rounded-full blur-xl opacity-20 transform translate-x-4 -translate-y-4"></div>
                      <div className="h-8 flex items-center justify-center px-2 z-10"><div className="w-2/3 h-2 bg-gray-200 rounded-full"></div></div>
                      <div className="flex-1 px-4 flex flex-col items-center justify-center z-10"><div className="w-full h-8 bg-blue-500 rounded-xl opacity-80"></div></div>
                    </div>
                    <span className="font-bold text-gray-900">Modern Glassmorphism</span>
                    <span className="text-xs text-gray-500 mt-1">Sleek, transparent, and vibrant.</span>
                  </label>

                  {/* Elite Theme */}
                  <label className={`relative flex flex-col p-4 cursor-pointer rounded-2xl border-2 transition-all ${settings.websiteTheme === 'elite' ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <input type="radio" name="websiteTheme" value="elite" checked={settings.websiteTheme === 'elite'} onChange={handleInputChange} className="sr-only" />
                    <div className="h-24 bg-[#0a0a0a] border border-gray-800 rounded-xl mb-4 overflow-hidden shadow-sm flex flex-col">
                      <div className="h-6 border-b border-white/10 flex items-center justify-center"><div className="w-8 h-1 bg-[#d4af37]"></div></div>
                      <div className="flex-1 p-3 flex flex-col items-center justify-center gap-2"><div className="w-3/4 h-3 bg-white/20 rounded"></div><div className="w-1/2 h-2 bg-white/10 rounded"></div></div>
                    </div>
                    <span className="font-bold text-gray-900">Elite Premium</span>
                    <span className="text-xs text-gray-500 mt-1">Dark, rich vibe with serif typography.</span>
                  </label>

                  {/* Playful Theme */}
                  <label className={`relative flex flex-col p-4 cursor-pointer rounded-2xl border-2 transition-all ${settings.websiteTheme === 'playful' ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <input type="radio" name="websiteTheme" value="playful" checked={settings.websiteTheme === 'playful'} onChange={handleInputChange} className="sr-only" />
                    <div className="h-24 bg-white border border-gray-200 rounded-[2rem] mb-4 overflow-hidden shadow-sm flex flex-col relative">
                      <div className="absolute -top-2 -left-2 w-10 h-10 bg-yellow-300 rounded-full"></div>
                      <div className="absolute -bottom-2 -right-2 w-12 h-12 bg-pink-400 rounded-full"></div>
                      <div className="flex-1 flex items-center justify-center z-10"><div className="w-20 h-8 bg-teal-400 rounded-full shadow-lg"></div></div>
                    </div>
                    <span className="font-bold text-gray-900">Vibrant Playful</span>
                    <span className="text-xs text-gray-500 mt-1">Rounded corners, perfect for early years.</span>
                  </label>

                  {/* Academic Theme */}
                  <label className={`relative flex flex-col p-4 cursor-pointer rounded-2xl border-2 transition-all ${settings.websiteTheme === 'academic' ? 'border-primary bg-primary/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <input type="radio" name="websiteTheme" value="academic" checked={settings.websiteTheme === 'academic'} onChange={handleInputChange} className="sr-only" />
                    <div className="h-24 bg-stone-50 border border-stone-300 rounded-xl mb-4 overflow-hidden shadow-sm flex flex-col">
                      <div className="h-4 bg-[#0f172a]"></div>
                      <div className="h-8 bg-white border-b border-stone-200 flex items-center px-2 gap-2"><div className="w-4 h-4 border border-blue-900 flex items-center justify-center"><div className="w-1 h-1 bg-blue-900"></div></div><div className="w-12 h-2 bg-stone-200"></div></div>
                      <div className="flex-1 p-2 flex gap-2"><div className="w-1/2 h-full bg-white border border-stone-200"></div><div className="w-1/2 h-full bg-stone-100 border border-stone-200"></div></div>
                    </div>
                    <span className="font-bold text-gray-900">Traditional Academic</span>
                    <span className="text-xs text-gray-500 mt-1">Structured, formal, and data-focused.</span>
                  </label>
                </div>
              </div>

              <div>
                <h3 className="text-lg font-medium text-gray-900 mb-4">Theme Colors</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {['primaryColor', 'secondaryColor', 'accentColor'].map(color => (
                    <div key={color}>
                      <label className="block text-sm font-medium text-gray-700 mb-2 capitalize">{color.replace('Color', ' Color')}</label>
                      <input
                        type="color"
                        name={color}
                        value={settings[color]}
                        onChange={handleInputChange}
                        className="h-10 w-full"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end pt-6 border-t">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-8 py-3 bg-primary text-white rounded-xl font-bold hover:brightness-90 disabled:bg-gray-400 transition-all shadow-lg"
                >
                  {saving ? 'Saving...' : 'Save Branding Changes'}
                </button>
              </div>
            </form>
          )}

          {/* Socials Tab */}
          {activeTab === 'socials' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-white rounded-xl p-8 border border-gray-100 shadow-sm space-y-8">
                <div>
                  <h3 className="text-xl font-bold text-gray-900 mb-2">Social Media Presence</h3>
                  <p className="text-sm text-gray-500 mb-6">These links will be displayed in your school's public landing page.</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-3">Facebook URL</label>
                      <input type="url" name="facebookUrl" value={settings.facebookUrl || ''} onChange={handleInputChange}
                        placeholder="https://facebook.com/yourschool" className="w-full border border-gray-300 rounded-xl px-4 py-3" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-3">Instagram URL</label>
                      <input type="url" name="instagramUrl" value={settings.instagramUrl || ''} onChange={handleInputChange}
                        placeholder="https://instagram.com/yourschool" className="w-full border border-gray-300 rounded-xl px-4 py-3" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-3">Twitter / X URL</label>
                      <input type="url" name="twitterUrl" value={settings.twitterUrl || ''} onChange={handleInputChange}
                        placeholder="https://x.com/yourschool" className="w-full border border-gray-300 rounded-xl px-4 py-3" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-3">YouTube URL</label>
                      <input type="url" name="youtubeUrl" value={settings.youtubeUrl || ''} onChange={handleInputChange}
                        placeholder="https://youtube.com/@yourschool" className="w-full border border-gray-300 rounded-xl px-4 py-3" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-3">LinkedIn URL</label>
                      <input type="url" name="linkedinUrl" value={settings.linkedinUrl || ''} onChange={handleInputChange}
                        placeholder="https://linkedin.com/school/yourschool" className="w-full border border-gray-300 rounded-xl px-4 py-3" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-3">WhatsApp Number</label>
                      <input type="text" name="whatsappUrl" value={settings.whatsappUrl || ''} onChange={handleInputChange}
                        placeholder="2348012345678" className="w-full border border-gray-300 rounded-xl px-4 py-3" />
                      <p className="text-xs text-gray-400 mt-1 italic">Digits only, no spaces or + sign.</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-6">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-8 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700"
                >
                  {saving ? 'Saving...' : 'Save Social Links'}
                </button>
              </div>
            </form>
          )}

          {/* Payment Tab */}
          {activeTab === 'payment' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="flex items-center mb-4">
                <input
                  type="checkbox"
                  name="enableOnlinePayment"
                  checked={settings.enableOnlinePayment}
                  onChange={handleInputChange}
                  className="h-4 w-4 text-primary"
                />
                <label className="ml-2 text-sm font-medium text-gray-700">
                  Enable Online Payment
                </label>
              </div>

              <div className="space-y-4">
                <h3 className="text-lg font-medium text-gray-900">Paystack Integration</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Public Key
                    </label>
                    <input
                      type="text"
                      name="paystackPublicKey"
                      value={settings.paystackPublicKey}
                      onChange={handleInputChange}
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Secret Key
                    </label>
                    <input
                      type="password"
                      name="paystackSecretKey"
                      autoComplete="new-password"
                      value={settings.paystackSecretKey}
                      onChange={handleInputChange}
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-lg font-medium text-gray-900">Flutterwave Integration</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Public Key
                    </label>
                    <input
                      type="text"
                      name="flutterwavePublicKey"
                      value={settings.flutterwavePublicKey}
                      onChange={handleInputChange}
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Secret Key
                    </label>
                    <input
                      type="password"
                      name="flutterwaveSecretKey"
                      autoComplete="new-password"
                      value={settings.flutterwaveSecretKey}
                      onChange={handleInputChange}
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                </div>
              </div>
              <div className="space-y-4 pt-6 border-t border-gray-200 mt-6">
                <h3 className="text-lg font-medium text-gray-900">Bank Transfer Details (Offline Payments)</h3>
                <p className="text-sm text-gray-500">Provide the school's bank account details for applicants who choose to pay offline.</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Bank Name
                    </label>
                    <input
                      type="text"
                      name="bankName"
                      value={settings.bankName || ''}
                      onChange={handleInputChange}
                      placeholder="e.g. Guarantee Trust Bank"
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Account Name
                    </label>
                    <input
                      type="text"
                      name="accountName"
                      value={settings.accountName || ''}
                      onChange={handleInputChange}
                      placeholder="e.g. Hirzul Amani Academy"
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Account Number
                    </label>
                    <input
                      type="text"
                      name="accountNumber"
                      value={settings.accountNumber || ''}
                      onChange={handleInputChange}
                      placeholder="e.g. 0123456789"
                      className="w-full border border-gray-300 rounded-md px-3 py-2"
                    />
                  </div>
                </div>
              </div>



              <div className="flex justify-end mt-6">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-primary text-white rounded-md hover:brightness-90 disabled:bg-gray-400"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}

          {/* License Tab */}
          {activeTab === 'license' && (
            <div className="space-y-6">
              {licenseStatus && (
                <div className={`p-4 rounded-lg ${licenseStatus.isActivated ? 'bg-green-50 border border-green-200' : 'bg-yellow-50 border border-yellow-200'}`}>
                  <h3 className="font-medium text-lg mb-2">
                    {licenseStatus.isActivated ? '✅ License Active' : '⚠️ License Not Activated'}
                  </h3>
                  {licenseStatus.isActivated && (
                    <div className="text-sm text-gray-700 space-y-1">
                      <p><strong>Activated:</strong> {licenseStatus.activatedAt ? new Date(licenseStatus.activatedAt).toLocaleDateString() : 'N/A'}</p>
                      <p><strong>Expires:</strong> {licenseStatus.expiresAt ? new Date(licenseStatus.expiresAt).toLocaleDateString() : 'Never (Lifetime)'}</p>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleActivateLicense} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    License Key
                  </label>
                  <input
                    type="text"
                    value={licenseKey}
                    onChange={(e) => setLicenseKey(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <button
                  type="submit"
                  className="px-6 py-2 bg-primary text-white rounded-md hover:brightness-90"
                >
                  Activate License
                </button>
              </form>
            </div>
          )}


          {/* Email Settings Tab */}
          {activeTab === 'email' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-blue-50 border-l-4 border-blue-400 p-4 mb-6">
                <div className="flex">
                  <div className="flex-shrink-0">
                    <svg className="h-5 w-5 text-blue-400" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                    </svg>
                  </div>
                  <div className="ml-3">
                    <p className="text-sm text-blue-700">
                      Configure your school's SMTP settings to enable automated notifications for payments, absences, and results.
                      <strong> Tip:</strong> For Gmail, use host <code>smtp.gmail.com</code> and an <strong>App Password</strong>.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    SMTP Host
                  </label>
                  <input
                    type="text"
                    name="emailHost"
                    value={settings.emailHost || ''}
                    onChange={handleInputChange}
                    placeholder="e.g., smtp.gmail.com"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    SMTP Port
                  </label>
                  <input
                    type="number"
                    name="emailPort"
                    value={settings.emailPort || ''}
                    onChange={handleInputChange}
                    placeholder="e.g., 465 or 587"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div className="flex items-center mt-8">
                  <input
                    type="checkbox"
                    name="emailSecure"
                    checked={settings.emailSecure}
                    onChange={handleInputChange}
                    className="h-4 w-4 text-primary rounded"
                  />
                  <label className="ml-2 text-sm font-medium text-gray-700">
                    Use SSL/TLS (Secure)
                  </label>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    SMTP Username / Email
                  </label>
                  <input
                    type="text"
                    name="emailUser"
                    value={settings.emailUser || ''}
                    onChange={handleInputChange}
                    placeholder="your-email@school.com"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    SMTP Password / App Password
                  </label>
                  <input
                    type="password"
                    name="emailPassword"
                    autoComplete="new-password"
                    value={settings.emailPassword || ''}
                    onChange={handleInputChange}
                    placeholder="••••••••••••••••"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex justify-between items-center pt-4 border-t">
                <button
                  type="button"
                  onClick={handleTestEmail}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200"
                >
                  Test Connection
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-primary text-white rounded-md hover:brightness-90 disabled:bg-gray-400"
                >
                  {saving ? 'Saving...' : 'Save Email Settings'}
                </button>
              </div>
            </form>
          )}

          {/* SMS Settings Tab */}
          {activeTab === 'sms' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-orange-50 border-l-4 border-orange-400 p-4 mb-6">
                <div className="flex">
                  <div className="flex-shrink-0">
                    <svg className="h-5 w-5 text-orange-400" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                    </svg>
                  </div>
                  <div className="ml-3">
                    <p className="text-sm text-orange-700">
                      Configure your <strong>Africa's Talking</strong> credentials to enable SMS notifications.
                      Ensure you use international phone number formats (e.g., +234...) for all users.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center mb-6 p-4 bg-gray-50 rounded-lg border">
                <input
                  type="checkbox"
                  name="enableSMS"
                  checked={settings.enableSMS}
                  onChange={handleInputChange}
                  className="h-5 w-5 text-primary rounded"
                />
                <div className="ml-3">
                  <label className="text-sm font-bold text-gray-900">Enable SMS Notifications</label>
                  <p className="text-xs text-gray-500">Master switch to turn all SMS alerts on/off</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Africa's Talking Username
                  </label>
                  <input
                    type="text"
                    name="smsUsername"
                    value={settings.smsUsername || ''}
                    onChange={handleInputChange}
                    placeholder="e.g., sandbox or your_username"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    API Key
                  </label>
                  <input
                    type="password"
                    name="smsApiKey"
                    autoComplete="new-password"
                    value={settings.smsApiKey || ''}
                    onChange={handleInputChange}
                    placeholder="Your AT API Key"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Sender ID (Optional)
                  </label>
                  <input
                    type="text"
                    name="smsSenderId"
                    value={settings.smsSenderId || ''}
                    onChange={handleInputChange}
                    placeholder="Short code or alphanumeric ID"
                    className="w-full border border-gray-300 rounded-md px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex justify-between items-center pt-4 border-t">
                <button
                  type="button"
                  onClick={handleTestSMS}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200"
                >
                  Send Test SMS
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-primary text-white rounded-md hover:brightness-90 disabled:bg-gray-400"
                >
                  {saving ? 'Saving...' : 'Save SMS Settings'}
                </button>
              </div>
            </form>
          )}

          {/* WhatsApp Tab */}
          {activeTab === 'whatsapp' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-green-50 border border-green-200 rounded-lg p-4 mb-6">
                <h3 className="text-green-800 font-semibold flex items-center">
                  <span className="mr-2">🤖</span> WhatsApp AI Parent Assistant
                </h3>
                <p className="text-sm text-green-700 mt-1">
                  Enable this to allow parents to query student information (fees, attendance, etc.) via natural language on WhatsApp. 
                  <strong> Note: This requires a valid Gemini API Key in the AI Configuration tab.</strong>
                </p>
              </div>

              <div className="flex items-center justify-between p-4 bg-gray-50 rounded-lg border border-gray-200">
                <div>
                  <h4 className="font-medium text-gray-900">Enable WhatsApp Bot</h4>
                  <p className="text-sm text-gray-500">Allow the AI to respond to incoming WhatsApp messages</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    name="whatsappBotEnabled"
                    checked={settings.whatsappBotEnabled}
                    onChange={handleInputChange}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    WhatsApp Service Provider
                  </label>
                  <select
                    name="whatsappProvider"
                    value={settings.whatsappProvider || 'twilio'}
                    onChange={handleInputChange}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 bg-white"
                  >
                    <option value="twilio">Twilio (Traditional/Stable)</option>
                    <option value="meta">Meta Cloud API (Official/Direct/Cheaper)</option>
                  </select>
                </div>

                {settings.whatsappProvider === 'twilio' ? (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        WhatsApp Phone Number (Twilio)
                      </label>
                      <input
                        type="text"
                        name="whatsappPhoneNumber"
                        value={settings.whatsappPhoneNumber || ''}
                        onChange={handleInputChange}
                        placeholder="e.g. +14155238886"
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                      <p className="text-xs text-gray-500 mt-1">Your Twilio WhatsApp-enabled number</p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Twilio Account SID
                      </label>
                      <input
                        type="text"
                        name="twilioAccountSid"
                        value={settings.twilioAccountSid || ''}
                        onChange={handleInputChange}
                        placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Twilio Auth Token
                      </label>
                      <input
                        type="password"
                        name="twilioAuthToken"
                        value={settings.twilioAuthToken || ''}
                        onChange={handleInputChange}
                        placeholder="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Meta Access Token (Permanent)
                      </label>
                      <input
                        type="password"
                        name="metaAccessToken"
                        value={settings.metaAccessToken || ''}
                        onChange={handleInputChange}
                        placeholder="EAAB..."
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                      <p className="text-xs text-gray-500 mt-1">Found in Meta App Settings under "API Setup"</p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Phone Number ID
                      </label>
                      <input
                        type="text"
                        name="metaPhoneNumberId"
                        value={settings.metaPhoneNumberId || ''}
                        onChange={handleInputChange}
                        placeholder="1029384756..."
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        WhatsApp Business Account ID
                      </label>
                      <input
                        type="text"
                        name="metaBusinessAccountId"
                        value={settings.metaBusinessAccountId || ''}
                        onChange={handleInputChange}
                        placeholder="1122334455..."
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Webhook Verify Token
                      </label>
                      <input
                        type="text"
                        name="metaVerifyToken"
                        value={settings.metaVerifyToken || ''}
                        onChange={handleInputChange}
                        placeholder="Any random string"
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                      <p className="text-xs text-gray-500 mt-1">Set this same value in the Meta Developer portal</p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Public Phone Number
                      </label>
                      <input
                        type="text"
                        name="whatsappPhoneNumber"
                        value={settings.whatsappPhoneNumber || ''}
                        onChange={handleInputChange}
                        placeholder="23480..."
                        className="w-full border border-gray-300 rounded-md px-3 py-2"
                      />
                      <p className="text-xs text-gray-500 mt-1">International format without + prefix</p>
                    </div>
                  </>
                )}
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-lg p-5 text-sm text-blue-800 space-y-3">
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                  </svg>
                  <p className="font-bold">Webhook Configuration Checklist:</p>
                </div>
                <div className="ml-7 space-y-2">
                  <p>1. Set your <strong>Webhook URL</strong> to:</p>
                  <code className="bg-white/70 px-3 py-1.5 rounded-lg block border border-blue-100 select-all font-mono">
                    {`${window.location.protocol}//${window.location.host}/api/whatsapp/webhook`}
                  </code>
                  {settings.whatsappProvider === 'meta' && (
                    <p>2. Ensure <strong>Webhooks &gt; Messages</strong> is subscribed in Meta App Dashboard.</p>
                  )}
                  <p>{settings.whatsappProvider === 'twilio' ? '2.' : '3.'} Ensure <strong>HTTP POST</strong> is selected as the method.</p>
                </div>
              </div>

              <div className="flex justify-between items-center pt-4 border-t">
                <button
                  type="button"
                  onClick={handleTestWhatsApp}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200"
                >
                  Send Test WhatsApp
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-primary hover:bg-primary-dark text-white px-6 py-2 rounded-md font-medium disabled:opacity-50 flex items-center"
                >
                  {saving ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Saving...
                    </>
                  ) : 'Save WhatsApp Configuration'}
                </button>
              </div>
            </form>
          )}

          {/* AI Configuration Tab */}
          {activeTab === 'ai' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-6">
                <div className="flex items-start">
                  <div className="flex-shrink-0 bg-indigo-100 p-3 rounded-lg text-indigo-600">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                  </div>
                  <div className="ml-4">
                    <h3 className="text-lg font-bold text-indigo-900">AI Integration (Dual Provider)</h3>
                    <p className="text-sm text-indigo-700 mt-1">
                      Configure one or both AI providers. If both are set, the system uses Gemini as primary and automatically falls back to Groq when quota is exceeded.
                    </p>
                    <ul className="text-sm text-indigo-700 mt-2 list-disc list-inside space-y-1 font-medium">
                      <li>AI Lesson Planner & Note Curator</li>
                      <li>CBT Question Generator (MCQs)</li>
                      <li>Parent Assistant WhatsApp Bot</li>
                      <li>Educational Resource Suggester</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Gemini API Key */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <label className="block text-sm font-bold text-gray-700 mb-2 uppercase tracking-tight">
                  Google Gemini API Key
                </label>
                <input
                  type="password"
                  name="geminiApiKey"
                  value={settings.geminiApiKey}
                  onChange={handleInputChange}
                  placeholder="Paste your Gemini API Key here"
                  className="w-full border border-gray-300 rounded-lg px-4 py-3 font-mono text-sm focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                />
                <div className="mt-4 flex items-start gap-2 text-xs text-gray-500">
                  <svg className="w-4 h-4 text-amber-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p>
                    Get your API key from <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-bold">Google AI Studio</a>.
                    Uses <strong>gemini-2.0-flash</strong> model.
                  </p>
                </div>
              </div>

              {/* Groq API Key */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-2">
                  <label className="block text-sm font-bold text-gray-700 uppercase tracking-tight">
                    Groq API Key
                  </label>
                  <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold">Fallback</span>
                </div>
                <input
                  type="password"
                  name="groqApiKey"
                  value={settings.groqApiKey}
                  onChange={handleInputChange}
                  placeholder="Paste your Groq API Key here"
                  className="w-full border border-gray-300 rounded-lg px-4 py-3 font-mono text-sm focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                />
                <div className="mt-4 flex items-start gap-2 text-xs text-gray-500">
                  <svg className="w-4 h-4 text-green-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p>
                    Get your free API key from <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-bold">Groq Console</a>.
                    Uses <strong>llama-3.3-70b-versatile</strong> model. Free tier: ~14,400 requests/day.
                  </p>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t">
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-xl font-bold disabled:opacity-50 flex items-center shadow-lg shadow-indigo-100 transition-all active:scale-95"
                >
                  {saving ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Saving Config...
                    </>
                  ) : (
                    <>
                      <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      Apply AI Configuration
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* Automated Backups Tab */}
          {activeTab === 'backups' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="bg-gradient-to-br from-indigo-50 to-indigo-100/50 p-6 rounded-2xl border border-indigo-100 shadow-sm mb-6">
                <div className="flex items-start">
                  <div className="flex-shrink-0 bg-white p-3 rounded-xl text-indigo-600 shadow-sm">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" />
                    </svg>
                  </div>
                  <div className="ml-4">
                    <h3 className="text-lg font-black text-indigo-900 uppercase tracking-tighter">Automated Cloud Backups</h3>
                    <p className="text-sm text-indigo-700/80 mt-1 font-medium">
                      Ensure your school's data is never lost. Configure nightly backups to your private S3 cloud storage.
                    </p>
                    <div className="mt-4 flex items-center gap-4">
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input 
                          type="checkbox" 
                          name="enableAutoBackup"
                          checked={settings.enableAutoBackup}
                          onChange={handleInputChange}
                          className="sr-only peer" 
                        />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                        <span className="ml-3 text-sm font-black text-indigo-900 uppercase tracking-tight">Enable Nightly Sync (02:00 AM)</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-widest border-b pb-2">AWS S3 Configuration</h4>
                  
                  <div>
                    <label className="block text-xs font-black text-gray-500 uppercase mb-2">S3 Access Key</label>
                    <input
                      type="text"
                      name="s3AccessKey"
                      value={settings.s3AccessKey || ''}
                      onChange={handleInputChange}
                      placeholder="AKIA..."
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-mono focus:ring-2 focus:ring-primary/20 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-black text-gray-500 uppercase mb-2">S3 Secret Key</label>
                    <input
                      type="password"
                      name="s3SecretKey"
                      value={settings.s3SecretKey || ''}
                      onChange={handleInputChange}
                      placeholder="••••••••••••"
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-mono focus:ring-2 focus:ring-primary/20 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase text-gray-400 tracking-widest border-b pb-2">Storage Details</h4>

                  <div>
                    <label className="block text-xs font-black text-gray-500 uppercase mb-2">Bucket Name</label>
                    <input
                      type="text"
                      name="s3BucketName"
                      value={settings.s3BucketName || ''}
                      onChange={handleInputChange}
                      placeholder="my-school-backups"
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-primary/20 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-black text-gray-500 uppercase mb-2">Region</label>
                    <input
                      type="text"
                      name="s3Region"
                      value={settings.s3Region || 'us-east-1'}
                      onChange={handleInputChange}
                      className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-primary/20 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-amber-50 p-6 rounded-2xl border border-amber-100 flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-black text-amber-900 uppercase tracking-tight">Manual Cloud Sync</h4>
                  <p className="text-xs text-amber-700 font-medium">Trigger an immediate system-wide backup to your S3 bucket.</p>
                  {settings.lastBackupDate && (
                    <p className="text-[10px] font-bold text-amber-600 mt-2 uppercase tracking-widest">
                      Last Sync: {new Date(settings.lastBackupDate).toLocaleString()} • Status: <span className="text-amber-800">{settings.lastBackupStatus}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      toast.info('Triggering manual backup...');
                      const res = await api.post('/api/backup/trigger');
                      if (res.ok) toast.success('Backup triggered! Check status in 5 minutes.');
                      else throw new Error('Failed');
                    } catch (e) {
                      toast.error('Backup trigger failed');
                    }
                  }}
                  className="px-6 py-3 bg-amber-600 text-white rounded-xl font-black text-xs uppercase tracking-widest hover:bg-amber-700 transition-all shadow-lg shadow-amber-200"
                >
                  Cloud Sync Now
                </button>
              </div>

              <div className="flex justify-end pt-6 border-t">
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-xl font-bold disabled:opacity-50 flex items-center shadow-lg shadow-indigo-100 transition-all active:scale-95"
                >
                  {saving ? 'Saving...' : 'Save Backup Settings'}
                </button>
              </div>
            </form>
          )}




          {/* System Settings Tab */}

        </div>
      </div>
    </div>
  );
};

export default Settings;

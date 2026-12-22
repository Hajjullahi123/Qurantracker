const crypto = require('crypto');
const prisma = require('../db');
const BRAND = require('../config/brand');
const { ACTIVE_STUDENT_WHERE } = require('./studentCounts');

// The signing secret has no default on purpose: a default in the code would let anyone who can read the code mint keys.
// Set LICENSE_SECRET (a long random value, different from every other product's) before issuing or checking keys.
const LICENSE_SECRET = process.env.LICENSE_SECRET;
if (!LICENSE_SECRET || LICENSE_SECRET.length < 32) {
  console.error('FATAL: LICENSE_SECRET is not set or is shorter than 32 characters. Licence keys cannot be issued or checked.');
}
const requireSecret = () => {
  if (!LICENSE_SECRET || LICENSE_SECRET.length < 32) throw new Error('LICENSE_SECRET is not configured');
  return LICENSE_SECRET;
};

class LicenseManager {
  /**
   * Generate a signed license key (token)
   * The key encodes the school details and limits, signed with a hash
   */
  static generateLicenseKey(data) {
    // Ensure data object exists
    data = data || {};

    const payload = {
      product: 'hirzul-amani',
      schoolId: data.schoolId || null,
      schoolName: data.schoolName || 'Unknown School',
      packageType: data.packageType || 'basic', // basic, standard, premium
      maxStudents: data.maxStudents || 500,
      features: LicenseManager.getPackageFeatures(data.packageType || 'basic', data.customFeatures || []),
      expiresAt: data.expiresAt || null, // null = lifetime
      generatedAt: new Date().toISOString(),
      nonce: crypto.randomBytes(4).toString('hex') // Randomness
    };

    // Create signature
    const payloadString = JSON.stringify(payload);
    const signature = crypto
      .createHmac('sha256', requireSecret())
      .update(payloadString)
      .digest('hex')
      .substring(0, 16)
      .toUpperCase(); // Take first 16 chars for the visible key suffix

    // Encode payload to Base64 to make it transportable
    const encodedPayload = Buffer.from(payloadString).toString('base64');

    // Format: [Base64Payload].[Signature]
    return `${BRAND.LICENSE_PREFIX}-${encodedPayload}.${signature}`;
  }

  /**
   * Validate a license key
   */
  static async validateLicenseKey(key) {
    try {
      if (!key || !key.includes('.')) {
        return { valid: false, error: 'Invalid license key format' };
      }

      const prefix = `${BRAND.LICENSE_PREFIX}-`;
      key = String(key).trim();
      if (!key.startsWith(prefix)) {
        return { valid: false, error: 'This key is not a Hirzul Amani licence key' };
      }
      const [encodedPayload, signature] = key.slice(prefix.length).split('.');

      // 1. Decode payload
      let payloadString;
      try {
        payloadString = Buffer.from(encodedPayload, 'base64').toString();
      } catch (e) {
        return { valid: false, error: 'Invalid license encoding' };
      }

      const payload = JSON.parse(payloadString);
      if (payload.product !== 'hirzul-amani') {
        return { valid: false, error: 'This key is not a Hirzul Amani licence key' };
      }

      // 2. Verify signature
      const expectedSignature = crypto
        .createHmac('sha256', requireSecret())
        .update(payloadString)
        .digest('hex')
        .substring(0, 16)
        .toUpperCase();

      const a = Buffer.from(String(signature || '')), b = Buffer.from(expectedSignature);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { valid: false, error: 'Invalid license signature' };
      }

      // 3. Check expiry
      if (payload.expiresAt && new Date(payload.expiresAt) < new Date()) {
        const daysExpired = Math.floor((new Date() - new Date(payload.expiresAt)) / (1000 * 60 * 60 * 24));
        return {
          valid: false,
          error: `License expired ${daysExpired} day(s) ago`,
          expired: true,
          payload
        };
      }

      // Calculate days remaining
      const daysRemaining = payload.expiresAt
        ? Math.floor((new Date(payload.expiresAt) - new Date()) / (1000 * 60 * 60 * 24))
        : -1; // -1 means lifetime

      return {
        valid: true,
        license: payload,
        daysRemaining
      };
    } catch (error) {
      console.error('Validation error:', error);
      return { valid: false, error: 'License validation failed' };
    }
  }

  /**
   * Check activation status from DB for a specific school
   */
  static async checkActivationStatus(schoolId) {
    try {
      if (!schoolId) return { isActivated: false, activated: false };

      const school = await prisma.school.findUnique({
        where: { id: schoolId },
        include: {
          _count: {
            select: { students: { where: ACTIVE_STUDENT_WHERE } }
          }
        }
      });

      if (!school || !school.isActivated) {
        return { isActivated: false, activated: false };
      }

      // Activation is decided by the school record itself (isActivated, expiresAt, subscriptionActive),
      // which is what the subscription check and the billing renewals update. A school activated by the
      // platform owner or renewed online has no signed key, or an old one, and is still fully licensed.
      // The key is read only for extra detail and never changes the activation state.
      let license = null;
      let daysFromKey = null;
      if (school.licenseKey) {
        const validation = await LicenseManager.validateLicenseKey(school.licenseKey);
        if (validation.valid) {
          license = validation.license;
          daysFromKey = validation.daysRemaining;
        }
      }

      const currentStudents = school._count.students;
      const limitFromKey = license && typeof license.maxStudents === 'number';
      const maxStudents = limitFromKey ? license.maxStudents : school.maxStudents;
      const remainingSlots = (maxStudents == null || maxStudents === -1)
        ? -1
        : Math.max(0, maxStudents - currentStudents);

      let daysRemaining = -1; // -1 means no expiry date
      if (school.expiresAt) {
        daysRemaining = Math.floor((new Date(school.expiresAt) - new Date()) / (1000 * 60 * 60 * 24));
      } else if (daysFromKey !== null) {
        daysRemaining = daysFromKey;
      }

      return {
        isActivated: true,
        activated: true, // Keep for backwards compatibility
        license,
        school,
        currentStudents,
        maxStudents,
        limitSource: limitFromKey ? 'key' : 'school',
        remainingSlots,
        daysRemaining,
        packageType: school.packageType,
        activatedAt: school.lastBillingDate || school.createdAt, // Use last billing date as activation date
        expiresAt: school.expiresAt
      };
    } catch (error) {
      console.error('Status check error:', error);
      return { isActivated: false, activated: false, error: 'System error' };
    }
  }

  /**
   * Activate a license for a school
   */
  static async activateLicense(schoolId, licenseKey) {
    try {
      // Validate the license key
      const validation = await this.validateLicenseKey(licenseKey);

      if (!validation.valid) {
        return {
          success: false,
          message: validation.error
        };
      }

      const { license } = validation;

      // Verify school ID matches (if provided in license)
      if (license.schoolId && license.schoolId !== schoolId) {
        return {
          success: false,
          message: 'This license key is not valid for this school'
        };
      }

      // Update school with license information
      await prisma.school.update({
        where: { id: schoolId },
        data: {
          licenseKey,
          isActivated: true,
          packageType: license.packageType,
          maxStudents: license.maxStudents,
          expiresAt: license.expiresAt ? new Date(license.expiresAt) : null,
          subscriptionActive: true,
          lastBillingDate: new Date()
        }
      });

      return {
        success: true,
        message: 'License activated successfully',
        packageType: license.packageType,
        maxStudents: license.maxStudents,
        expiresAt: license.expiresAt,
        daysRemaining: validation.daysRemaining
      };
    } catch (error) {
      console.error('License activation error:', error);
      return {
        success: false,
        message: 'Failed to activate license'
      };
    }
  }

  /**
   * Check if a license has access to a specific feature
   */
  static hasFeature(licenseData, feature) {
    if (!licenseData || !licenseData.features) return false;

    // 'all' grants access to everything
    if (licenseData.features.includes('all')) return true;

    return licenseData.features.includes(feature);
  }

  /**
   * Get features included in a package
   */
  static getPackageFeatures(packageType, customFeatures = []) {
    const features = [...customFeatures];

    switch (packageType) {
      case 'basic':
        features.push(
          'students',
          'teachers',
          'results',
          'attendance',
          'classes',
          'subjects',
          'reports'
        );
        break;

      case 'standard':
        features.push(
          'all', // Access to all current features
          'fee_management',
          'online_exams',
          'cbt',
          'messaging',
          'alumni',
          'analytics'
        );
        break;

      case 'premium':
        features.push('all'); // Everything
        break;
    }

    return [...new Set(features)]; // Remove duplicates
  }

  /**
   * Check if school can add more students
   */
  static async canAddStudent(schoolId) {
    const status = await this.checkActivationStatus(schoolId);

    if (!status.activated) return false;

    // Unlimited for -1
    if (status.maxStudents === -1) return true;

    return status.remainingSlots > 0;
  }
}

module.exports = {
  generateLicenseKey: LicenseManager.generateLicenseKey,
  validateLicense: LicenseManager.validateLicenseKey,
  checkActivationStatus: LicenseManager.checkActivationStatus,
  activateLicense: LicenseManager.activateLicense,
  hasFeature: LicenseManager.hasFeature,
  canAddStudent: LicenseManager.canAddStudent
};

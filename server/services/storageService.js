const cloudinary = require('cloudinary').v2;
const fs = require('fs');
const path = require('path');
const https = require('https');
const { Readable } = require('stream');

const isCloudinaryConfigured = process.env.CLOUDINARY_CLOUD_NAME && 
                               process.env.CLOUDINARY_API_KEY && 
                               process.env.CLOUDINARY_API_SECRET;

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
  console.log('[Storage] Cloudinary integration enabled.');
}

const uploadFromBuffer = (buffer, options = {}) => {
  return new Promise((resolve, reject) => {
    // Timeout to prevent hanging connections
    const timeoutId = setTimeout(() => {
      reject(new Error('Cloudinary upload timed out after 30 seconds'));
    }, 30000);

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'school_management',
        resource_type: 'auto',
        timeout: 30000,
        ...options
      },
      (error, result) => {
        clearTimeout(timeoutId);
        if (result && result.secure_url) {
          resolve(result.secure_url);
        } else {
          reject(error || new Error('Unknown Cloudinary upload error'));
        }
      }
    );

    // Handle stream errors
    uploadStream.on('error', (err) => {
      clearTimeout(timeoutId);
      reject(err);
    });

    Readable.from(buffer).pipe(uploadStream);
  });
};

/**
 * Central upload function with AUTO-SHRINK optimization
 */
const uploadFile = async (file, folder = 'general') => {
  let finalBuffer = file.buffer;

  // 1. AUTO-OPTIMIZE: Frontend already shrinks student/teacher photos to save RAM and DB space.
  // We do NOT use sharp() here because processing raw HEIC files causes C++ segmentation faults (Failed to fetch).

  if (!isCloudinaryConfigured) {
    // Fallback: Convert to optimized Base64
    const base64 = finalBuffer.toString('base64');
    return `data:image/jpeg;base64,${base64}`;
  }

  try {
    const options = { 
        folder: `school_management/${folder}`,
        resource_type: 'auto'
    };
    
    return await uploadFromBuffer(finalBuffer, options);
  } catch (error) {
    console.error('[Storage] Cloudinary upload failed, falling back to Base64:', error.message);
    const base64 = finalBuffer.toString('base64');
    return `data:image/jpeg;base64,${base64}`;
  }
};

// Audio goes to Cloudinary when it is configured; null tells the caller to keep the bytes itself.
const uploadAudio = async (buffer, folder = 'quran-audio') => {
  if (!isCloudinaryConfigured) return null;
  return uploadFromBuffer(buffer, { folder: `school_management/${folder}`, resource_type: 'video' });
};

// ---- private recordings --------------------------------------------------------
// Recitations of students are stored as Cloudinary "authenticated" assets: a link without the server's signature does not play.
// The database keeps a reference ("private:<public id>.<format>") and the app streams the audio to people who are allowed to hear it.
// QURAN_AUDIO_PUBLIC=1 switches back to public links (only for an account that cannot use authenticated delivery).
const PRIVATE_PREFIX = 'private:';
const PRIVATE_ID = /^school_management\/quran-(submissions|feedback)\/[A-Za-z0-9_-]{6,80}(\.[a-z0-9]{2,5})?$/;
const isPrivateRef = v => typeof v === 'string' && v.startsWith(PRIVATE_PREFIX);

const uploadPrivateAudio = async (buffer, folder = 'quran-audio') => {
  if (!isCloudinaryConfigured) return null;
  if (process.env.QURAN_AUDIO_PUBLIC === '1') return uploadAudio(buffer, folder);
  const result = await new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => reject(new Error('Cloudinary upload timed out after 30 seconds')), 30000);
    const up = cloudinary.uploader.upload_stream(
      { folder: `school_management/${folder}`, resource_type: 'video', type: 'authenticated', timeout: 30000 },
      (error, r) => { clearTimeout(timeoutId); if (r && r.public_id) resolve(r); else reject(error || new Error('Unknown Cloudinary upload error')); }
    );
    up.on('error', err => { clearTimeout(timeoutId); reject(err); });
    Readable.from(buffer).pipe(up);
  });
  return PRIVATE_PREFIX + result.public_id + (result.format ? `.${result.format}` : '');
};

const splitRef = ref => {
  const body = String(ref).slice(PRIVATE_PREFIX.length);
  if (!PRIVATE_ID.test(body)) return null;
  const ext = /\.([a-z0-9]{2,5})$/.exec(body);
  return { id: ext ? body.slice(0, -ext[0].length) : body, format: ext ? ext[1] : undefined };
};

// Opens a short-lived signed download of a private recording: { stream, contentType, length }. The signed link never leaves the server.
const openAudio = ref => new Promise((resolve, reject) => {
  if (!isCloudinaryConfigured) return reject(new Error('Storage is not configured'));
  const parts = isPrivateRef(ref) ? splitRef(ref) : null;
  if (!parts) return reject(new Error('Not a private recording'));
  const url = cloudinary.url(parts.id, { resource_type: 'video', type: 'authenticated', sign_url: true, secure: true, format: parts.format });
  const req = https.get(url, { timeout: 15000 }, res => {
    if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Storage answered ${res.statusCode}`)); }
    resolve({ stream: res, contentType: res.headers['content-type'] || '', length: parseInt(res.headers['content-length'], 10) || null });
  });
  req.on('timeout', () => req.destroy(new Error('Storage timed out')));
  req.on('error', reject);
});

// Removes a private recording from storage (best effort; the caller does not wait for a failure).
const deleteAudio = async ref => {
  if (!isCloudinaryConfigured || !isPrivateRef(ref)) return false;
  const parts = splitRef(ref);
  if (!parts) return false;
  try { await cloudinary.uploader.destroy(parts.id, { resource_type: 'video', type: 'authenticated', invalidate: true }); return true; } catch (e) { return false; }
};

module.exports = {
  uploadFile,
  uploadAudio,
  uploadPrivateAudio,
  openAudio,
  deleteAudio,
  isPrivateRef,
  isCloudinaryConfigured
};

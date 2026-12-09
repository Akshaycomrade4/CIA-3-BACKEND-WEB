import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { firebaseInitError, storage } from '../config/firebase';

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_DOCUMENT_TYPES = [...ALLOWED_IMAGE_TYPES, 'application/pdf'];

function ensureStorage() {
  if (!storage) {
    throw new Error(firebaseInitError || 'Firebase Storage is not configured.');
  }
  return storage;
}

function sanitizeFileName(name) {
  return String(name || 'file')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(-80);
}

export function validateFile(
  file,
  { allowedTypes = ALLOWED_DOCUMENT_TYPES, maxSizeBytes = MAX_FILE_SIZE_BYTES } = {}
) {
  if (!file) {
    throw new Error('No file selected.');
  }
  if (allowedTypes && !allowedTypes.includes(file.type)) {
    throw new Error(
      `Unsupported file type (${file.type || 'unknown'}). Allowed types: ${allowedTypes.join(', ')}.`
    );
  }
  if (file.size > maxSizeBytes) {
    const limitMb = (maxSizeBytes / (1024 * 1024)).toFixed(1);
    throw new Error(`File exceeds maximum allowed size of ${limitMb} MB.`);
  }
  return true;
}

export function buildUserStoragePath(uid, resourceType, fileName) {
  if (!uid) {
    throw new Error('Authenticated user ID is required to upload files.');
  }
  const safeResource = String(resourceType || 'documents').replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanName = sanitizeFileName(fileName);
  return `users/${uid}/${safeResource}/${Date.now()}_${cleanName}`;
}

export function uploadFileWithProgress(
  storagePath,
  file,
  {
    onProgress,
    customMetadata = {},
    allowedTypes = ALLOWED_DOCUMENT_TYPES,
    maxSizeBytes = MAX_FILE_SIZE_BYTES,
  } = {}
) {
  const firebaseStorage = ensureStorage();
  validateFile(file, { allowedTypes, maxSizeBytes });

  const storageRef = ref(firebaseStorage, storagePath);
  const uploadTask = uploadBytesResumable(storageRef, file, {
    contentType: file.type,
    customMetadata,
  });

  return new Promise((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const percent = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress(percent);
        }
      },
      (error) => {
        reject(new Error(error?.message || 'File upload failed.'));
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve({
            storagePath,
            downloadUrl,
            fileName: file.name,
            contentType: file.type,
            sizeBytes: file.size,
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function uploadUserFile(uid, resourceType, file, options = {}) {
  const storagePath = buildUserStoragePath(uid, resourceType, file?.name);
  return uploadFileWithProgress(storagePath, file, {
    ...options,
    customMetadata: { ownerUid: uid, resourceType, ...(options.customMetadata || {}) },
  });
}

export async function uploadUserImage(uid, resourceType, file, options = {}) {
  return uploadUserFile(uid, resourceType, file, {
    ...options,
    allowedTypes: ALLOWED_IMAGE_TYPES,
  });
}

export async function getFileDownloadUrl(storagePath) {
  const firebaseStorage = ensureStorage();
  return getDownloadURL(ref(firebaseStorage, storagePath));
}

export async function deleteStoredFile(storagePath, currentUid) {
  const firebaseStorage = ensureStorage();
  if (!currentUid || !String(storagePath || '').startsWith(`users/${currentUid}/`)) {
    throw new Error('Unauthorized: you can only delete files within your own storage folder.');
  }
  await deleteObject(ref(firebaseStorage, storagePath));
  return true;
}

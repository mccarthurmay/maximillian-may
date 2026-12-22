// Shared lightbox helpers (portfolio grid, map page, 3D canvas)
import { getPhotoURL } from './photo-data.js';

let lightboxToken = 0;

/**
 * Show a photo in the lightbox. If the small image the visitor clicked is already
 * loaded, it appears instantly and the sharp 2560px copy swaps in when it arrives.
 */
export function setLightboxImage(lightboxImage, photo, previewImg = null) {
    const token = ++lightboxToken;
    const fullURL = getPhotoURL(photo, 'large');
    const preview = previewImg && previewImg.complete && previewImg.naturalWidth ? previewImg.currentSrc : '';

    lightboxImage.alt = (photo.subjects || []).join(', ');
    lightboxImage.onload = () => lightboxImage.classList.add('loaded');

    if (preview && !preview.startsWith('data:')) {
        lightboxImage.src = preview;
        const sharp = new Image();
        sharp.onload = () => { if (token === lightboxToken) lightboxImage.src = fullURL; };
        sharp.src = fullURL;
    } else {
        lightboxImage.classList.remove('loaded');
        lightboxImage.src = fullURL;
    }
}

/** Fill the info panel (location, date, camera settings) next to the lightbox image. */
export function populateLightboxInfo(photo) {
    const panel = document.getElementById('lightbox-info');
    if (!panel) return;

    const cam = photo.camera || {};

    function setRow(id, value) {
        const row = document.getElementById(id);
        const val = document.getElementById(id + '-val');
        if (row && val) {
            if (value) {
                val.textContent = value;
                row.style.display = '';
            } else {
                row.style.display = 'none';
            }
        }
    }

    setRow('info-location', photo.location_name || '');
    setRow('info-date', formatDate(photo.createdAt));
    setRow('info-camera', cam.camera || '');
    setRow('info-lens', cam.lens || '');
    setRow('info-focal', cam.focal_length ? cam.focal_length + ' mm' : '');
    setRow('info-aperture', cam.aperture ? 'f/' + cam.aperture : '');
    setRow('info-shutter', cam.shutter_speed || '');
    setRow('info-iso', cam.iso ? 'ISO ' + cam.iso : '');

    // Show panel only if at least one field has data
    const hasData = ['info-location', 'info-date', 'info-camera', 'info-focal',
                     'info-aperture', 'info-shutter', 'info-iso']
        .some(id => document.getElementById(id)?.style.display !== 'none');

    panel.classList.toggle('hidden', !hasData);
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

export function initLightbox() {
    const lightboxClose = document.getElementById('lightbox-close');
    const lightboxBackdrop = document.getElementById('lightbox-backdrop');

    if (lightboxClose) {
        lightboxClose.addEventListener('click', closeLightbox);
    }

    if (lightboxBackdrop) {
        lightboxBackdrop.addEventListener('click', closeLightbox);
    }

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            closeLightbox();
        }
    });
}

export function openLightbox(imageUrl, altText = '') {
    const lightbox = document.getElementById('photo-lightbox');
    const lightboxImage = document.getElementById('lightbox-image');

    if (lightbox && lightboxImage) {
        lightboxImage.src = imageUrl;
        lightboxImage.alt = altText;

        lightbox.classList.remove('hidden');
        lightbox.classList.add('visible');
    }
}

export function closeLightbox() {
    lightboxToken++;  // a sharp image still loading must not reappear
    const lightbox = document.getElementById('photo-lightbox');
    const lightboxImage = document.getElementById('lightbox-image');

    if (lightbox) {
        lightbox.classList.remove('visible');
        lightbox.classList.add('hidden');

        // Clear the image to prevent showing stale image on next open
        if (lightboxImage) {
            lightboxImage.classList.remove('loaded');
            lightboxImage.src = '';
        }

        document.getElementById('lightbox-info')?.classList.add('hidden');
    }
}

import { getPhotoURL, getPhotoSrcset } from './photo-data.js';
import { populateLightboxInfo, setLightboxImage } from './photo-lightbox.js';

// ============================================================================
// LAZY LOAD
// ============================================================================

let observer = null;

function setupLazyLoadObserver() {
    const portfolioView = document.getElementById('portfolio-view');

    if (observer) observer.disconnect();

    observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const img = entry.target;
            if (img.dataset.src) {
                if (img.dataset.srcset) {
                    img.srcset = img.dataset.srcset;
                    delete img.dataset.srcset;
                }
                img.src = img.dataset.src;
                delete img.dataset.src;
            }
            observer.unobserve(img);
        });
    }, {
        root: portfolioView,
        rootMargin: '1200px 0px',   // start loading well before photos scroll into view
        threshold: 0
    });

    document.querySelectorAll('img[data-src]').forEach(img => observer.observe(img));
}

// ============================================================================
// GRID ITEM
// ============================================================================

function createGridItem(photo, eagerLoad) {
    const item = document.createElement('div');
    item.className = 'portfolio-photo';

    const img = document.createElement('img');
    img.alt = (photo.subjects || []).join(', ') || photo.location_name || '';

    // Reserve the right height before the image arrives (no layout jumps)
    // (explicit CSS aspect-ratio, so the 1px placeholder gif doesn't render square)
    if (photo.hasDimensions) {
        img.style.aspectRatio = `${photo.width} / ${photo.height}`;
    }
    // One column on phones, three columns (max ~520px each) on desktop
    img.sizes = '(max-width: 768px) 100vw, min(33vw, 520px)';
    img.decoding = 'async';

    const src = getPhotoURL(photo, 'grid');
    const srcset = getPhotoSrcset(photo);

    if (eagerLoad) {
        img.srcset = srcset;
        img.src = src;
        item.classList.add('loaded');
    } else {
        img.dataset.srcset = srcset;
        img.dataset.src = src;
        img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    }

    img.addEventListener('load', () => {
        if (!img.src.startsWith('data:')) item.classList.add('loaded');
    });
    img.addEventListener('error', () => {
        item.remove();
    });

    item.addEventListener('click', () => openLightbox(photo, img));
    item.appendChild(img);
    return item;
}

// ============================================================================
// LIGHTBOX (inline, portfolio-specific)
// ============================================================================

function openLightbox(photo, gridImg) {
    const lightbox = document.getElementById('photo-lightbox');
    const lightboxImage = document.getElementById('lightbox-image');
    if (!lightbox || !lightboxImage) return;

    setLightboxImage(lightboxImage, photo, gridImg);

    populateLightboxInfo(photo);

    lightbox.classList.remove('hidden');
    lightbox.classList.add('visible');
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Render the masonry grid for a given photo array.
 * Clears existing grid content, sorts by color, and re-builds columns.
 */
export function renderGrid(photos) {
    const gridContainer = document.getElementById('portfolio-grid');
    if (!gridContainer) return;

    gridContainer.innerHTML = '';

    if (!photos || photos.length === 0) {
        gridContainer.innerHTML = '<p style="padding:40px;opacity:.5">No photos match the current filters.</p>';
        return;
    }

    const sorted = [...photos].sort((a, b) => {
        const da = a.createdAt ? new Date(a.createdAt) : new Date(0);
        const db = b.createdAt ? new Date(b.createdAt) : new Date(0);
        return db - da;
    });
    const columns = 3;
    const cols = [];

    for (let i = 0; i < columns; i++) {
        const col = document.createElement('div');
        col.className = 'portfolio-column';
        gridContainer.appendChild(col);
        cols.push(col);
    }

    const heights = new Array(columns).fill(0);

    sorted.forEach((photo, index) => {
        let shortest = 0;
        for (let i = 1; i < columns; i++) {
            if (heights[i] < heights[shortest]) shortest = i;
        }

        const item = createGridItem(photo, index < 9);
        cols[shortest].appendChild(item);
        heights[shortest] += 1 / (photo.aspectRatio || 1);
    });

    setupLazyLoadObserver();
}

// Keep named export for legacy callers
export function initPortfolioView(photos) {
    renderGrid(photos);
}

export function clearPortfolioView() {
    const gridContainer = document.getElementById('portfolio-grid');
    if (gridContainer) gridContainer.innerHTML = '';
}

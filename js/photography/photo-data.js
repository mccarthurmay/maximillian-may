// ============================================================================
// PHOTO DATA
// Photos and tags.json are published to Cloudflare Pages by tools/label_photos.py
// (the "Publish" button). Each photo has three WebP copies:
//   <PHOTO_HOST>/<path>-640.webp, -1280.webp, -2560.webp   (long edge in px)
// ============================================================================

// The Cloudflare Pages project the labeler publishes to (its "cloudflare_project" setting).
export const PHOTO_HOST = 'https://maximillian-may-photos.pages.dev';

const SIZES = [640, 1280, 2560];

// Named sizes used around the site
const SIZE_NAMES = {
    thumbnail: 640,  // map popups, 3D canvas when zoomed out
    medium: 640,
    grid: 1280,      // default grid src (srcset picks the best one)
    large: 2560,     // lightbox
    original: 2560,
};

let tagsPromise = null;

function fetchTags() {
    if (!tagsPromise) {
        tagsPromise = fetch(`${PHOTO_HOST}/tags.json`, { cache: 'no-cache' }).then(r => {
            if (!r.ok) throw new Error(`Couldn't load photo list (${r.status})`);
            return r.json();
        });
        tagsPromise.catch(() => { tagsPromise = null; });  // allow a retry later
    }
    return tagsPromise;
}

/**
 * Load published photos. gallery: 'featured' | 'all' | null (every published photo).
 * Width/height come from tags.json, so nothing is downloaded just to measure photos.
 */
export async function loadPhotoDatabase(gallery = null) {
    const data = await fetchTags();

    let photos = (data.photos || []).map(p => ({
        id: p.id,
        path: p.path,
        galleries: p.galleries || [],
        subjects: p.subjects || [],
        allTags: p.subjects || [],
        location: p.location || null,           // {lat, lon} or null
        location_name: p.place || '',           // e.g. "Tornio, Lapland, Finland"
        country: p.country || '',
        createdAt: p.taken || '',
        camera: p.camera || {},
        width: p.width,
        height: p.height,
        aspectRatio: p.width && p.height ? p.width / p.height : 1,
        hasDimensions: Boolean(p.width && p.height),

        // Used by the (disabled) 3D canvas view
        colorPalette: [{ r: 128, g: 128, b: 128, weight: 1.0 }],
        position2D: null,
        spherePosition: null,
    }));

    if (gallery) {
        photos = photos.filter(p => p.galleries.includes(gallery));
    }
    return photos;
}

function sizePx(size) {
    return typeof size === 'number' ? size : (SIZE_NAMES[size] || SIZE_NAMES.grid);
}

/** URL of one web copy of a photo. size: a name above, or 640 / 1280 / 2560. */
export function getPhotoURL(photo, size = 'grid') {
    return `${PHOTO_HOST}/${photo.path}-${sizePx(size)}.webp`;
}

/** Responsive srcset with each copy's real width, so the browser downloads only what it needs. */
export function getPhotoSrcset(photo) {
    const longest = Math.max(photo.width || 0, photo.height || 0);
    const seen = new Set();
    return SIZES.map(s => {
        const scale = longest ? Math.min(1, s / longest) : 1;
        const w = Math.round((photo.width || s) * scale);
        if (seen.has(w)) return null;  // small originals: copies can share a size
        seen.add(w);
        return `${getPhotoURL(photo, s)} ${w}w`;
    }).filter(Boolean).join(', ');
}

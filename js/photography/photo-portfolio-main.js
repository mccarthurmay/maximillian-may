import { loadPhotoDatabase } from './photo-data.js';
import { renderGrid } from './photo-portfolio.js';
import { initLightbox } from './photo-lightbox.js';

let allPhotos = [];       // all loaded photos for current view
let filteredPhotos = [];  // after filters applied
let currentView = null;   // 'featured' | 'all'  (the two galleries)

let lastScrollTop = 0;
let scrollTimeout;

// ============================================================================
// FILTERS
// ============================================================================

const filterState = { year: '', location: '', subject: '' };

// Maps filter key → { pillId, dropdownId, labelDefault }
const FILTER_CONFIG = [
    { key: 'year',     pillId: 'pill-year',     dropdownId: 'dropdown-year',     label: 'Year'    },
    { key: 'location', pillId: 'pill-location',  dropdownId: 'dropdown-location', label: 'Country' },
    { key: 'subject',  pillId: 'pill-subject',   dropdownId: 'dropdown-subject',  label: 'Subject' },
];


function getYear(photo) {
    if (!photo.createdAt) return null;
    const d = new Date(photo.createdAt);
    return isNaN(d.getFullYear()) ? null : d.getFullYear();
}

function getCountry(photo) {
    if (photo.country) return photo.country;
    if (!photo.location_name) return null;
    const parts = photo.location_name.split(',');
    return parts[parts.length - 1].trim() || null;
}

function populateFilters(photos) {
    const yearCounts = {}, locationCounts = {}, subjectCounts = {};

    photos.forEach(photo => {
        const y = getYear(photo);
        if (y) yearCounts[y] = (yearCounts[y] || 0) + 1;
        const country = getCountry(photo);
        if (country) locationCounts[country] = (locationCounts[country] || 0) + 1;
        (photo.subjects || []).forEach(s => {
            if (s) subjectCounts[s] = (subjectCounts[s] || 0) + 1;
        });
    });

    buildDropdown('year',     Object.keys(yearCounts).sort((a,b) => b - a), yearCounts);
    buildDropdown('location', Object.keys(locationCounts).sort(),            locationCounts);
    buildDropdown('subject',  Object.keys(subjectCounts).sort(),             subjectCounts);
}

function buildDropdown(key, values, counts) {
    const cfg = FILTER_CONFIG.find(c => c.key === key);
    const el = document.getElementById(cfg.dropdownId);
    if (!el) return;
    el.innerHTML = '';
    values.forEach(v => {
        const item = document.createElement('div');
        item.className = 'filter-dropdown-item' + (filterState[key] === v ? ' selected' : '');
        item.dataset.value = v;
        const label = document.createElement('span');
        label.className = 'item-label';
        label.textContent = displayValue(key, v);
        const count = document.createElement('span');
        count.className = 'item-count';
        count.textContent = counts[v];
        item.append(label, count);
        item.addEventListener('click', () => selectFilter(key, v, cfg));
        el.appendChild(item);
    });
}

// Subjects are stored lowercase ("wildlife"); show them capitalized
function displayValue(key, v) {
    return key === 'subject' ? v.charAt(0).toUpperCase() + v.slice(1) : String(v);
}

function selectFilter(key, value, cfg) {
    // Toggle off if already selected
    filterState[key] = filterState[key] === value ? '' : value;
    closeAllDropdowns();
    applyFilters();
    updatePillState(cfg);
    updateResetVisibility();
}

function updatePillState(cfg) {
    const pill = document.getElementById(cfg.pillId);
    if (!pill) return;
    const val = filterState[cfg.key];
    pill.classList.toggle('active', !!val);

    const labelEl = pill.querySelector('.pill-label');
    const countEl = pill.querySelector('.pill-count');

    if (val) {
        // Truncate long values
        const shown = displayValue(cfg.key, val);
        const display = shown.length > 16 ? shown.slice(0, 14) + '…' : shown;
        labelEl.textContent = display;
        const matchCount = filteredPhotos.length;
        if (!countEl) {
            const badge = document.createElement('span');
            badge.className = 'pill-count';
            badge.textContent = matchCount;
            pill.appendChild(badge);
        } else {
            countEl.textContent = matchCount;
        }
    } else {
        labelEl.textContent = cfg.label;
        if (countEl) countEl.remove();
    }

    // Refresh dropdown item selected states
    const dropdown = document.getElementById(cfg.dropdownId);
    if (dropdown) {
        dropdown.querySelectorAll('.filter-dropdown-item').forEach(item => {
            item.classList.toggle('selected', item.dataset.value === String(filterState[cfg.key]));
        });
    }
}

function updateResetVisibility() {
    const resetPill = document.getElementById('pill-reset');
    if (!resetPill) return;
    const hasAny = Object.values(filterState).some(Boolean);
    resetPill.style.display = hasAny ? '' : 'none';
}

function applyFilters() {
    filteredPhotos = allPhotos.filter(photo => {
        if (filterState.year     && String(getYear(photo)) !== filterState.year) return false;
        if (filterState.location && getCountry(photo) !== filterState.location) return false;
        if (filterState.subject  && !(photo.subjects || []).includes(filterState.subject)) return false;
        return true;
    });
    renderGrid(filteredPhotos);
}

function closeAllDropdowns() {
    document.querySelectorAll('.filter-dropdown').forEach(d => d.classList.remove('open'));
}

function positionDropdown(pillEl, dropdownEl) {
    const pillRect = pillEl.getBoundingClientRect();
    const dropW = dropdownEl.offsetWidth || 200;
    // Center dropdown above the pill
    let left = pillRect.left + pillRect.width / 2 - dropW / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - dropW - 8));
    dropdownEl.style.left = left + 'px';
}

function initFilters() {
    FILTER_CONFIG.forEach(cfg => {
        const pill = document.getElementById(cfg.pillId);
        const dropdown = document.getElementById(cfg.dropdownId);
        if (!pill || !dropdown) return;

        pill.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = dropdown.classList.contains('open');
            closeAllDropdowns();
            if (!isOpen) {
                dropdown.classList.add('open');
                positionDropdown(pill, dropdown);
            }
        });
    });

    document.getElementById('pill-reset')?.addEventListener('click', () => {
        filterState.year = '';
        filterState.location = '';
        filterState.subject = '';
        FILTER_CONFIG.forEach(cfg => updatePillState(cfg));
        updateResetVisibility();
        closeAllDropdowns();
        applyFilters();
    });

    // Close dropdowns when clicking outside
    document.addEventListener('click', () => closeAllDropdowns());
}

// ============================================================================
// VIEW SWITCHING (Featured / All Work)
// Featured is the first thing visitors see; All Work lives at photography.html#all
// ============================================================================

function getViewFromHash() {
    return window.location.hash === '#all' ? 'all' : 'featured';
}

function updateNavActiveState(view) {
    document.querySelectorAll('.nav-link[data-view]').forEach(a => {
        a.classList.toggle('active', a.dataset.view === view);
    });
}

async function switchView(view) {
    if (view === currentView && allPhotos.length > 0) return;
    currentView = view;
    updateNavActiveState(view);

    // Clear grid
    const grid = document.getElementById('portfolio-grid');
    if (grid) grid.innerHTML = '';

    try {
        allPhotos = await loadPhotoDatabase(view);
    } catch (error) {
        console.error(error);
        allPhotos = [];
    }

    if (allPhotos.length === 0) {
        if (grid) grid.innerHTML = '<p style="padding:40px;opacity:.5">No photos to show yet.</p>';
        return;
    }

    populateFilters(allPhotos);
    filteredPhotos = [...allPhotos];
    renderGrid(filteredPhotos);
}

// ============================================================================
// LIGHTBOX INFO PANEL
// ============================================================================

// populateLightboxInfo lives in photo-lightbox.js (shared with the map page)
export { populateLightboxInfo } from './photo-lightbox.js';

// ============================================================================
// INERTIA SCROLL
// ============================================================================

function initInertiaScroll() {
    const view = document.getElementById('portfolio-view');
    if (!view) return;

    // Feel of the trailing scroll — the two knobs to tune:
    const EASE = 0.05;        // share of the remaining distance covered per frame. Lower = longer, floatier slide (was 0.07)
    const WHEEL_GAIN = 1.4;   // how far each wheel notch throws the page. Higher = more carry (was 1)
    let target = 0;
    let current = 0;

    // Intercept wheel — accumulate target, prevent native scroll
    view.addEventListener('wheel', (e) => {
        e.preventDefault();
        target += e.deltaY * WHEEL_GAIN;
        // Clamp to scrollable range
        const max = view.scrollHeight - view.clientHeight;
        target = Math.max(0, Math.min(target, max));
    }, { passive: false });

    // Slowest the glide moves before stopping (px per 60 Hz frame). Without a floor, the end of the
    // glide crawls below a pixel per frame and the page visibly steps 1px at a time, which looks like lag.
    const MIN_SPEED = 1;
    let last = performance.now();

    function tick(now) {
        // Time-based, so the glide feels the same at 60/120/144 Hz and a slow frame doesn't hitch
        const frames = Math.max(0, Math.min((now - last) / (1000 / 60), 6));
        last = now;
        if (current !== target) {
            const remaining = target - current;
            let step = remaining * (1 - Math.pow(1 - EASE, frames));
            const floor = MIN_SPEED * frames;
            if (Math.abs(step) < floor) step = Math.sign(remaining) * Math.min(Math.abs(remaining), floor);
            current += step;

            // Snap when close enough to avoid infinite micro-updates
            if (Math.abs(target - current) < 0.2) current = target;

            view.scrollTop = current;
        } else if (Math.abs(view.scrollTop - current) > 1) {
            // Settled, and the page was moved another way (scrollbar drag, keyboard):
            // follow it, so the next wheel turn glides from there instead of snapping back
            target = current = view.scrollTop;
        }
        // While settled nothing is written, so idle frames cost (almost) nothing
        requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
}

// ============================================================================
// NAVIGATION HIDE ON SCROLL
// ============================================================================

function initNavigation() {
    const mainNav = document.getElementById('main-nav');
    const portfolioView = document.getElementById('portfolio-view');

    if (portfolioView) {
        portfolioView.addEventListener('scroll', () => {
            const scrollTop = portfolioView.scrollTop;
            clearTimeout(scrollTimeout);

            if (scrollTop > lastScrollTop && scrollTop > 100) {
                mainNav.classList.add('hidden');
            } else {
                mainNav.classList.remove('hidden');
            }

            lastScrollTop = scrollTop;

            scrollTimeout = setTimeout(() => {
                mainNav.classList.remove('hidden');
            }, 5000);
        }, { passive: true });
    }
}

// ============================================================================
// INIT
// ============================================================================

async function init() {
    try {
        initLightbox();
        initFilters();
        initNavigation();
        initInertiaScroll();

        const view = getViewFromHash();
        await switchView(view);

        // Handle back/forward navigation
        window.addEventListener('hashchange', () => {
            switchView(getViewFromHash());
        });

        // Handle nav link clicks
        document.querySelectorAll('.nav-link[data-view]').forEach(a => {
            a.addEventListener('click', (e) => {
                e.preventDefault();
                const view = a.dataset.view;
                if (view === 'all') window.location.hash = 'all';
                else history.replaceState(null, '', window.location.pathname);
                switchView(view);
            });
        });

    } catch (error) {
        console.error('Error initializing portfolio:', error);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

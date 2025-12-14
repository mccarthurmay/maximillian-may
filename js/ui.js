// ===================================
// UI (Loading screens, menus, controls, Spotify)
// ===================================

import { setCycleSpeedMultiplier } from './lighting.js';
import { DeviceCapabilities } from './device-detection.js';
import { accessibilitySettings } from './config.js';

// Input state
export const keys = {
    w: false,
    a: false,
    s: false,
    d: false,
    space: false,
    shift: false
};

// Intro screen state
export let introActive = true;
export let introAnimating = false;

export function setIntroActive(value) {
    introActive = value;
}

export function setIntroAnimating(value) {
    introAnimating = value;
}

// Spotify player toggle
export function setupSpotifyPlayer() {
    window.toggleSpotify = function(event) {
        event.stopPropagation();
        event.preventDefault();

        const player = document.getElementById('spotify-player');
        const toggle = document.getElementById('spotify-toggle');

        if (player.classList.contains('minimized')) {
            player.classList.remove('minimized');
            toggle.textContent = '−';
        } else {
            player.classList.add('minimized');
            toggle.textContent = '+';
        }
    };
}

// Cycle speed slider control
export function setupTimeControls() {
    const speedSlider = document.getElementById('cycle-speed-slider');
    const speedLabel = document.getElementById('cycle-speed-label');

    if (!speedSlider || !speedLabel) {
        console.warn('Cycle speed controls not found');
        return;
    }

    // Convert slider value to cycle speed multiplier
    // Slider range: -10 to 20
    // Speed range: 0.1x to 100x
    // Mapping: exponential scale for better control
    function sliderToSpeed(value) {
        if (value <= 0) {
            // -10 to 0 maps to 0.1x to 1x (linear)
            return 0.1 + (value + 10) * 0.09; // 0.1 + (0 to 10) * 0.09 = 0.1 to 1.0
        } else {
            // 1 to 20 maps to 1x to 100x (exponential)
            return Math.pow(10, value / 10); // 10^(0 to 2) = 1 to 100
        }
    }

    // Format speed for display
    function formatSpeed(speed) {
        if (speed < 1) {
            return speed.toFixed(1) + 'x';
        } else if (speed < 10) {
            return speed.toFixed(1) + 'x';
        } else {
            return Math.round(speed) + 'x';
        }
    }

    // Update cycle speed when slider changes
    speedSlider.addEventListener('input', (e) => {
        const sliderValue = parseFloat(e.target.value);
        const speed = sliderToSpeed(sliderValue);

        setCycleSpeedMultiplier(speed);
        speedLabel.textContent = formatSpeed(speed);
    });

    // Set initial state (1x speed, slider at 0)
    speedLabel.textContent = '1x';
    setCycleSpeedMultiplier(1.0);
}

// Escape menu handlers
export function setupEscapeMenu(performanceManager, profiler) {
    document.getElementById('quality-cycle-btn').addEventListener('click', () => {
        performanceManager.cycleQuality();
    });

    // Profiler toggle
    document.getElementById('profiler-toggle-btn').addEventListener('click', () => {
        profiler.toggle();
        updateProfilerButtonText(profiler);
    });

    // Initialize profiler button text
    updateProfilerButtonText(profiler);

    // Auto-jump toggle
    const autoJumpBtn = document.getElementById('autojump-toggle-btn');
    const autoJumpText = document.getElementById('autojump-status-text');

    // Load saved setting from localStorage
    const savedAutoJump = localStorage.getItem('autoJumpEnabled');
    if (savedAutoJump !== null) {
        accessibilitySettings.autoJumpEnabled = savedAutoJump === 'true';
    }

    // Update button text based on current state
    function updateAutoJumpButtonText() {
        if (accessibilitySettings.autoJumpEnabled) {
            autoJumpText.textContent = 'On';
            autoJumpBtn.style.background = 'rgba(139, 195, 74, 0.8)';
        } else {
            autoJumpText.textContent = 'Off';
            autoJumpBtn.style.background = '';
        }
    }

    updateAutoJumpButtonText();

    // Toggle handler
    autoJumpBtn.addEventListener('click', () => {
        accessibilitySettings.autoJumpEnabled = !accessibilitySettings.autoJumpEnabled;
        localStorage.setItem('autoJumpEnabled', accessibilitySettings.autoJumpEnabled.toString());
        updateAutoJumpButtonText();
        console.log(`Auto-jump ${accessibilitySettings.autoJumpEnabled ? 'enabled' : 'disabled'}`);
    });

    // Close menu when clicking overlay
    document.getElementById('menu-overlay').addEventListener('click', () => {
        document.getElementById('escape-menu').classList.remove('visible');
        document.getElementById('menu-overlay').classList.remove('visible');
    });
}

function updateProfilerButtonText(profiler) {
    const statusText = document.getElementById('profiler-status-text');
    const button = document.getElementById('profiler-toggle-btn');

    if (profiler.enabled) {
        statusText.textContent = 'On';
        button.style.background = 'rgba(139, 195, 74, 0.8)';
    } else {
        statusText.textContent = 'Off';
        button.style.background = '';
    }
}

// Loading progress update
export function updateLoadingProgress(xhr) {
    const loadingBar = document.getElementById('loading-bar');
    const loadingText = document.getElementById('loading-text');

    if (xhr.lengthComputable) {
        const percentComplete = (xhr.loaded / xhr.total) * 100;
        loadingBar.style.width = percentComplete + '%';
        loadingText.textContent = `Loading... ${Math.round(percentComplete)}%`;
        console.log(`Loading: ${Math.round(percentComplete)}% (${xhr.loaded}/${xhr.total} bytes)`);
    } else {
        // If not computable, show a loading animation instead
        const mb = (xhr.loaded / 1024 / 1024).toFixed(2);
        loadingText.textContent = `Loading... ${mb} MB`;
        console.log(`Loading: ${mb} MB (total size unknown)`);
        // Animate bar in indeterminate mode
        loadingBar.style.width = '50%';
    }
}

// Show loading error
export function showLoadingError(error) {
    console.error('Error loading world model:', error);
    const loadingText = document.getElementById('loading-text');
    loadingText.textContent = 'Error loading world. Please refresh.';
    loadingText.style.color = '#ff5555';
}

// Hide loading screen and show intro
export function showIntroScreen() {
    const loadingScreen = document.getElementById('loading-screen');
    const introScreen = document.getElementById('intro-screen');

    // Show intro screen immediately, then fade out loading screen
    introScreen.classList.add('visible');
    loadingScreen.classList.add('fade-out');
    setTimeout(() => {
        loadingScreen.style.display = 'none';
    }, 1000);

    // Add touch handler for mobile
    if (DeviceCapabilities.isMobile) {
        introScreen.addEventListener('touchstart', (e) => {
            if (introActive && !introAnimating) {
                hideIntroScreen();
            }
        }, { once: true, passive: true });
    }
}

// Hide intro screen
export function hideIntroScreen() {
    // Check if intro animation manager exists
    if (window.introAnimationManager) {
        // Start intro animation instead of going straight to gameplay
        introAnimating = true;

        // Start the animation
        window.introAnimationManager.start();
    } else {
        // No intro animation - go straight to gameplay
        introActive = false;

        // Make stationary ship visible since intro animation won't run
        import('./world.js').then(module => {
            if (module.stationaryShipMesh) {
                module.stationaryShipMesh.visible = true;
                console.log('Stationary ship wreckage visible (no intro animation)');
            }
        });
    }

    // Fade out intro screen
    document.getElementById('intro-screen').classList.add('fade-out');
    setTimeout(() => {
        document.getElementById('intro-screen').style.display = 'none';
    }, 1000);
}

// Complete intro animation and transition to gameplay
export function completeIntroAnimation() {
    introActive = false;
    introAnimating = false;

    // Hide intro screen if it's still visible
    const introScreen = document.getElementById('intro-screen');
    if (introScreen && introScreen.style.display !== 'none') {
        introScreen.classList.add('fade-out');
        setTimeout(() => {
            introScreen.style.display = 'none';
        }, 1000);
    }

    console.log('Gameplay started');
}

// Update coordinates display
export function updateCoordinatesDisplay(position) {
    document.getElementById('coordinates').textContent =
        `Position: (${position.x.toFixed(2)}, ${position.y.toFixed(2)}, ${position.z.toFixed(2)})`;
}

// ===================================
// DEVICE DETECTION
// ===================================
// Multi-layered device capability detection for mobile/touch support

export const DeviceCapabilities = {
    // Properties (will be initialized in init())
    hasTouch: false,
    isMobileScreen: false,
    isTabletScreen: false,
    isMobileUA: false,
    isMobile: false,
    isDesktop: false,
    isLowPerformance: false,
    isPortrait: false,
    isLandscape: false,

    // Initialize all detection values
    init() {
        try {
            // Primary detection: Touch capability
            this.hasTouch = ('ontouchstart' in window) ||
                          (navigator.maxTouchPoints > 0) ||
                          (navigator.msMaxTouchPoints > 0);

            // Screen size detection (secondary)
            this.isMobileScreen = window.innerWidth <= 768;
            this.isTabletScreen = window.innerWidth > 768 && window.innerWidth <= 1024;

            // User agent detection (tertiary, less reliable but helpful as backup)
            this.isMobileUA = /iPhone|iPad|iPod|Android|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

            // Orientation
            this.isPortrait = window.innerHeight > window.innerWidth;
            this.isLandscape = window.innerWidth >= window.innerHeight;

            // Mobile if has touch AND (small screen OR mobile UA)
            // This catches phones and small tablets but not desktop touchscreens
            this.isMobile = this.hasTouch && (this.isMobileScreen || this.isMobileUA);
            this.isDesktop = !this.isMobile;

            // Low performance: mobile devices with older Android or other indicators
            this.isLowPerformance = this.isMobile && /Android|webOS|BlackBerry/i.test(navigator.userAgent);

            // Add orientation change listener with error handling
            window.addEventListener('orientationchange', () => {
                try {
                    this.isPortrait = window.innerHeight > window.innerWidth;
                    this.isLandscape = !this.isPortrait;

                    // Dispatch custom event for other modules to listen to
                    window.dispatchEvent(new CustomEvent('deviceorientationchanged', {
                        detail: {
                            isPortrait: this.isPortrait,
                            isLandscape: this.isLandscape
                        }
                    }));
                } catch (error) {
                    console.error('Orientation change handler error:', error);
                }
            });

            // Also listen to resize (for testing and some edge cases)
            window.addEventListener('resize', () => {
                try {
                    const wasPortrait = this.isPortrait;
                    this.isPortrait = window.innerHeight > window.innerWidth;
                    this.isLandscape = !this.isPortrait;

                    // Only dispatch if orientation actually changed
                    if (wasPortrait !== this.isPortrait) {
                        window.dispatchEvent(new CustomEvent('deviceorientationchanged', {
                            detail: {
                                isPortrait: this.isPortrait,
                                isLandscape: this.isLandscape
                            }
                        }));
                    }
                } catch (error) {
                    console.error('Resize handler error:', error);
                }
            });
        } catch (error) {
            console.error('Device detection initialization error:', error);
            // Set safe defaults
            this.isMobile = false;
            this.isDesktop = true;
            this.isLowPerformance = false;
        }

        const detectionInfo = {
            hasTouch: this.hasTouch,
            isMobileScreen: this.isMobileScreen,
            isMobileUA: this.isMobileUA,
            isMobile: this.isMobile,
            isDesktop: this.isDesktop,
            isLowPerformance: this.isLowPerformance,
            isPortrait: this.isPortrait,
            isLandscape: this.isLandscape,
            screenWidth: window.innerWidth,
            screenHeight: window.innerHeight,
            userAgent: navigator.userAgent
        };

        console.log('Device Detection:', detectionInfo);

        // On mobile, also create a visible debug element to help troubleshoot
        if (this.isMobile) {
            const debugDiv = document.createElement('div');
            debugDiv.id = 'mobile-debug-info';
            debugDiv.style.cssText = 'position:fixed;top:10px;left:10px;background:rgba(0,0,0,0.8);color:#0f0;padding:10px;font-size:10px;z-index:9999;max-width:300px;pointer-events:none;';
            debugDiv.innerHTML = `
                <strong>Mobile Mode Enabled</strong><br>
                Touch: ${this.hasTouch}<br>
                Screen: ${window.innerWidth}x${window.innerHeight}<br>
                UA: ${this.isMobileUA ? 'Mobile' : 'Desktop'}
            `;
            document.body.appendChild(debugDiv);

            // Remove debug info after 5 seconds
            setTimeout(() => {
                debugDiv.style.opacity = '0';
                debugDiv.style.transition = 'opacity 1s';
                setTimeout(() => debugDiv.remove(), 1000);
            }, 5000);
        }

        return this;
    },

    // Debug helper to force mobile mode (for testing on desktop)
    forceMobileMode() {
        this.isMobile = true;
        this.isDesktop = false;
        this.hasTouch = true;
        this.isMobileScreen = true;
        console.warn('Mobile mode forced - reloading page...');
        localStorage.setItem('forceMobileMode', 'true');
        location.reload();
    },

    // Check if mobile mode was forced
    checkForcedMode() {
        if (localStorage.getItem('forceMobileMode') === 'true') {
            this.isMobile = true;
            this.isDesktop = false;
            this.hasTouch = true;
            this.isMobileScreen = true;
            console.warn('Mobile mode is FORCED (for testing)');
        }
    },

    // Clear forced mode
    clearForcedMode() {
        localStorage.removeItem('forceMobileMode');
        console.log('Forced mobile mode cleared - reload to apply');
    }
};

// Make forceMobileMode globally accessible for debugging
window.forceMobileMode = () => DeviceCapabilities.forceMobileMode();
window.clearForcedMobileMode = () => DeviceCapabilities.clearForcedMode();

// ===================================
// TOUCH BUTTONS
// ===================================
// Virtual buttons for jump, sprint, and bird's eye view toggle

import { physics } from '../physics.js';
import { animationState, jumpAction } from '../character.js';
import { introActive } from '../ui.js';

export class TouchButtons {
    constructor() {
        // Button elements
        this.jumpBtn = document.getElementById('virtual-jump-btn');
        this.sprintBtn = document.getElementById('virtual-sprint-btn');
        this.birdeyeBtn = document.getElementById('virtual-birdeye-btn');

        // Button states
        this.jumpPressed = false;
        this.sprintToggled = false;
        this.birdeyeActive = false;

        this.setupEventListeners();
    }

    setupEventListeners() {
        // Jump button
        if (this.jumpBtn) {
            // Touch events
            this.jumpBtn.addEventListener('touchstart', (e) => {
                e.preventDefault();
                this.onJumpStart();
            }, { passive: false });

            this.jumpBtn.addEventListener('touchend', (e) => {
                e.preventDefault();
                this.onJumpEnd();
            });

            this.jumpBtn.addEventListener('touchcancel', (e) => {
                this.onJumpEnd();
            });

            // Mouse events for testing
            this.jumpBtn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                this.onJumpStart();
            });

            this.jumpBtn.addEventListener('mouseup', (e) => {
                this.onJumpEnd();
            });
        }

        // Sprint toggle button
        if (this.sprintBtn) {
            // Touch events
            this.sprintBtn.addEventListener('touchstart', (e) => {
                e.preventDefault();
                this.toggleSprint();
            }, { passive: false });

            // Mouse events for testing
            this.sprintBtn.addEventListener('click', (e) => {
                e.preventDefault();
                this.toggleSprint();
            });
        }

        // Bird's eye view toggle button
        if (this.birdeyeBtn) {
            // Touch events
            this.birdeyeBtn.addEventListener('touchstart', (e) => {
                e.preventDefault();
                this.toggleBirdEye();
            }, { passive: false });

            // Mouse events for testing
            this.birdeyeBtn.addEventListener('click', (e) => {
                e.preventDefault();
                this.toggleBirdEye();
            });
        }
    }

    onJumpStart() {
        // Guard against null button element
        if (!this.jumpBtn) return;

        // Only allow jump if grounded and not already charging (same logic as desktop Space key)
        if (!introActive && physics.isGrounded && !physics.jumpCharging) {
            this.jumpPressed = true;

            // Directly manipulate physics state (same as desktop keyboard handler)
            physics.jumpCharging = true;
            physics.jumpChargeTime = 0;
            animationState.isJumping = true;

            // Play jump animation if available
            if (jumpAction) {
                jumpAction.reset();
                jumpAction.play();
            }

            this.jumpBtn.classList.add('active');

            // Haptic feedback (if supported)
            this.triggerHaptic('medium');

            console.log('Jump started (mobile)');
        }
    }

    onJumpEnd() {
        // Guard against null button element
        if (!this.jumpBtn) return;

        this.jumpPressed = false;
        this.jumpBtn.classList.remove('active');
    }

    toggleSprint() {
        // Guard against null button element
        if (!this.sprintBtn) return;

        this.sprintToggled = !this.sprintToggled;

        if (this.sprintToggled) {
            this.sprintBtn.classList.add('toggled');
        } else {
            this.sprintBtn.classList.remove('toggled');
        }

        // Haptic feedback
        this.triggerHaptic('light');

        console.log(`Sprint ${this.sprintToggled ? 'enabled' : 'disabled'}`);
    }

    toggleBirdEye() {
        // Guard against null button element
        if (!this.birdeyeBtn) return;

        this.birdeyeActive = !this.birdeyeActive;

        if (this.birdeyeActive) {
            this.birdeyeBtn.classList.add('active');
        } else {
            this.birdeyeBtn.classList.remove('active');
        }

        // Haptic feedback
        this.triggerHaptic('heavy');

        // Dispatch custom event for controls to handle
        window.dispatchEvent(new CustomEvent('mobileBirdEyeToggle', {
            detail: { active: this.birdeyeActive }
        }));

        console.log(`Bird's eye view ${this.birdeyeActive ? 'activated' : 'deactivated'}`);
    }

    // Update bird's eye button state (called from controls when toggled by other means)
    setBirdEyeState(active) {
        // Guard against null button element
        if (!this.birdeyeBtn) return;

        this.birdeyeActive = active;
        if (active) {
            this.birdeyeBtn.classList.add('active');
        } else {
            this.birdeyeBtn.classList.remove('active');
        }
    }

    triggerHaptic(pattern = 'light') {
        if (!navigator.vibrate) return;

        const patterns = {
            light: 10,
            medium: 20,
            heavy: [20, 10, 20]
        };

        navigator.vibrate(patterns[pattern] || 10);
    }

    // Get button states (called each frame)
    getInput() {
        return {
            jump: this.jumpPressed,
            sprint: this.sprintToggled
        };
    }

    // Check if jump button is pressed
    isJumpPressed() {
        return this.jumpPressed;
    }

    // Check if sprint is toggled on
    isSprintActive() {
        return this.sprintToggled;
    }

    // Reset all button states (useful for disabling controls)
    reset() {
        // Guard against null button element
        if (!this.jumpBtn) return;

        this.jumpPressed = false;
        this.jumpBtn.classList.remove('active');
    }
}

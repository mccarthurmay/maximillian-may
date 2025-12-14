// ===================================
// MOBILE CONTROLS
// ===================================
// Main mobile control coordinator that combines joystick, buttons, and camera

import { VirtualJoystick } from './virtual-joystick.js';
import { TouchButtons } from './touch-buttons.js';

export class MobileControls {
    constructor() {
        // Initialize virtual controls
        const joystickContainer = document.querySelector('.virtual-joystick');
        this.joystick = new VirtualJoystick(joystickContainer);
        this.touchButtons = new TouchButtons();

        // Mobile interaction button
        this.mobileInteractionBtn = document.getElementById('mobile-interaction-btn');
        this.setupInteractionButton();

        console.log('Mobile controls initialized');
    }

    setupInteractionButton() {
        if (!this.mobileInteractionBtn) return;

        // Touch event
        this.mobileInteractionBtn.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this.onInteract();
        }, { passive: false });

        // Mouse event for testing
        this.mobileInteractionBtn.addEventListener('click', (e) => {
            e.preventDefault();
            this.onInteract();
        });
    }

    onInteract() {
        // Dispatch custom event that radial menu will listen for
        window.dispatchEvent(new CustomEvent('mobileInteract'));

        // Haptic feedback
        if (navigator.vibrate) {
            navigator.vibrate([20, 10, 20]);
        }

        console.log('Mobile interaction triggered');
    }

    // Get unified movement input (compatible with desktop control interface)
    getMovementInput() {
        const joystickInput = this.joystick.getInput();
        const buttonInput = this.touchButtons.getInput();

        return {
            // Forward/backward from joystick
            forward: this.joystick.isMovingForward(),
            backward: this.joystick.isMovingBackward(),

            // Turning from joystick
            turnLeft: this.joystick.isTurningLeft(),
            turnRight: this.joystick.isTurningRight(),

            // Turn amount (for smooth turning)
            turnAmount: joystickInput.turn,

            // Forward amount (for variable speed)
            forwardAmount: joystickInput.forward,

            // Jump from button
            jump: buttonInput.jump,

            // Sprint from toggle button
            sprint: buttonInput.sprint,

            // Additional mobile-specific data
            joystickActive: joystickInput.active
        };
    }

    // Show mobile interaction button when near signs
    showInteractionButton() {
        if (this.mobileInteractionBtn) {
            this.mobileInteractionBtn.classList.add('visible');
        }
    }

    // Hide mobile interaction button
    hideInteractionButton() {
        if (this.mobileInteractionBtn) {
            this.mobileInteractionBtn.classList.remove('visible');
        }
    }

    // Update bird's eye button state
    setBirdEyeState(active) {
        this.touchButtons.setBirdEyeState(active);
    }

    // Reset all controls (useful when opening menus, etc.)
    reset() {
        this.touchButtons.reset();
    }

    // Update method (called each frame if needed)
    update(deltaTime) {
        // Currently no per-frame updates needed
        // Could add here if we need momentum, smoothing, etc.
    }
}

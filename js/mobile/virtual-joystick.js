// ===================================
// VIRTUAL JOYSTICK
// ===================================
// Touch-based joystick for character movement and turning

export class VirtualJoystick {
    constructor(containerElement) {
        this.container = containerElement;
        this.base = containerElement?.querySelector('.joystick-base');
        this.stick = containerElement?.querySelector('.joystick-stick');

        // Validate elements exist
        if (!this.base || !this.stick) {
            console.error('VirtualJoystick: Required elements not found');
            this.enabled = false;
            return;
        }

        this.enabled = true;

        // Joystick state
        this.active = false;
        this.centerX = 0;
        this.centerY = 0;
        this.currentX = 0;
        this.currentY = 0;

        // Cached center position (performance optimization)
        this.cachedCenterX = 0;
        this.cachedCenterY = 0;

        // Output values (normalized -1 to 1)
        this.forward = 0;  // Positive = forward, Negative = backward
        this.turn = 0;     // Positive = right, Negative = left

        // Configuration
        this.maxDistance = 50; // Maximum stick displacement in pixels
        this.deadZone = 0.15;  // Dead zone threshold (0-1)

        // Touch tracking
        this.touchId = null;

        // Store bound functions for cleanup (memory leak fix)
        this.boundMouseMove = this.onMouseMove.bind(this);
        this.boundMouseUp = this.onMouseUp.bind(this);

        // Cache bounding rect position
        this.updateCachedPosition();

        // Update cached position on resize
        window.addEventListener('resize', () => this.updateCachedPosition());

        this.setupEventListeners();
    }

    updateCachedPosition() {
        if (!this.enabled || !this.base) return;

        const rect = this.base.getBoundingClientRect();
        this.cachedCenterX = rect.left + rect.width / 2;
        this.cachedCenterY = rect.top + rect.height / 2;
    }

    setupEventListeners() {
        if (!this.enabled) return;

        // Touch events
        this.container.addEventListener('touchstart', this.onTouchStart.bind(this), { passive: false });
        this.container.addEventListener('touchmove', this.onTouchMove.bind(this), { passive: false });
        this.container.addEventListener('touchend', this.onTouchEnd.bind(this));
        this.container.addEventListener('touchcancel', this.onTouchEnd.bind(this));

        // Mouse events for testing on desktop (use bound functions for cleanup)
        this.container.addEventListener('mousedown', this.onMouseDown.bind(this));
        document.addEventListener('mousemove', this.boundMouseMove);
        document.addEventListener('mouseup', this.boundMouseUp);
    }

    // Cleanup method to remove event listeners (memory leak fix)
    destroy() {
        if (!this.enabled) return;

        document.removeEventListener('mousemove', this.boundMouseMove);
        document.removeEventListener('mouseup', this.boundMouseUp);
    }

    onTouchStart(event) {
        event.preventDefault();

        // Only handle first touch
        if (this.touchId !== null) return;

        const touch = event.touches[0];
        this.touchId = touch.identifier;

        this.startJoystick(touch.clientX, touch.clientY);
    }

    onTouchMove(event) {
        event.preventDefault();

        // Find the touch we're tracking
        for (let i = 0; i < event.touches.length; i++) {
            if (event.touches[i].identifier === this.touchId) {
                this.moveJoystick(event.touches[i].clientX, event.touches[i].clientY);
                break;
            }
        }
    }

    onTouchEnd(event) {
        // Check if our tracked touch ended
        let touchEnded = true;
        for (let i = 0; i < event.touches.length; i++) {
            if (event.touches[i].identifier === this.touchId) {
                touchEnded = false;
                break;
            }
        }

        if (touchEnded) {
            this.endJoystick();
            this.touchId = null;
        }
    }

    onMouseDown(event) {
        if (this.active) return;
        this.startJoystick(event.clientX, event.clientY);
    }

    onMouseMove(event) {
        if (!this.active) return;
        this.moveJoystick(event.clientX, event.clientY);
    }

    onMouseUp(event) {
        this.endJoystick();
    }

    startJoystick(x, y) {
        if (!this.enabled || !this.stick) return;

        this.active = true;
        this.stick.classList.add('active');

        // Use cached values instead of recalculating (performance optimization)
        this.centerX = this.cachedCenterX;
        this.centerY = this.cachedCenterY;

        this.moveJoystick(x, y);
    }

    moveJoystick(x, y) {
        if (!this.enabled || !this.active || !this.stick) return;

        // Calculate offset from center
        let deltaX = x - this.centerX;
        let deltaY = y - this.centerY;

        // Calculate distance from center
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

        // Limit to max distance
        if (distance > this.maxDistance) {
            const angle = Math.atan2(deltaY, deltaX);
            deltaX = Math.cos(angle) * this.maxDistance;
            deltaY = Math.sin(angle) * this.maxDistance;
        }

        // Update stick position
        this.stick.style.transform = `translate(calc(-50% + ${deltaX}px), calc(-50% + ${deltaY}px))`;

        // Calculate normalized values (-1 to 1)
        const normalizedDistance = Math.min(distance / this.maxDistance, 1);

        // Apply dead zone
        if (normalizedDistance < this.deadZone) {
            this.forward = 0;
            this.turn = 0;
        } else {
            // Normalize values accounting for dead zone
            const adjustedDistance = (normalizedDistance - this.deadZone) / (1 - this.deadZone);

            // Y-axis controls forward/backward (inverted because down = forward)
            this.forward = -(deltaY / this.maxDistance) * adjustedDistance;

            // X-axis controls turning
            this.turn = (deltaX / this.maxDistance) * adjustedDistance;
        }

        this.currentX = deltaX;
        this.currentY = deltaY;
    }

    endJoystick() {
        if (!this.enabled || !this.stick) return;

        this.active = false;
        this.stick.classList.remove('active');

        // Reset stick position with smooth transition
        this.stick.style.transform = 'translate(-50%, -50%)';

        // Reset values
        this.forward = 0;
        this.turn = 0;
        this.currentX = 0;
        this.currentY = 0;
    }

    // Get movement input (called each frame)
    getInput() {
        return {
            forward: this.forward,
            turn: this.turn,
            active: this.active
        };
    }

    // Check if joystick is being used for forward movement
    isMovingForward() {
        return this.forward > 0.2;
    }

    // Check if joystick is being used for backward movement
    isMovingBackward() {
        return this.forward < -0.2;
    }

    // Check if joystick is turning left
    isTurningLeft() {
        return this.turn < -0.3;
    }

    // Check if joystick is turning right
    isTurningRight() {
        return this.turn > 0.3;
    }
}

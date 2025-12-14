// ===================================
// CONTROLS (Input handling, camera, movement)
// ===================================

import * as THREE from 'three';
import { camera, characterGroup, planetGroup } from './scene.js';
import { keys, hideIntroScreen, introActive, introAnimating, completeIntroAnimation } from './ui.js';
import { physics, checkForwardCollision } from './physics.js';
import { animationState, rotateCharacter, jumpAction, setCharacterRotation, getCharacterRotation } from './character.js';
import { signLabels } from './world.js';
import { openRadialMenu, closeRadialMenu, navigateMenu, executeSelectedItem, isRadialMenuOpen, updateProximityCheck } from './radial-menu.js';
import { DeviceCapabilities } from './device-detection.js';
import { MobileControls } from './mobile/mobile-controls.js';
import {
    CAMERA_HEIGHT,
    CAMERA_DISTANCE_IDLE,
    CAMERA_DISTANCE_WALKING,
    CAMERA_DISTANCE_SPRINTING,
    CAMERA_SWAY_INTENSITY,
    CAMERA_SWAY_SPEED,
    SWAY_SIDE_AMOUNT,
    SWAY_BOB_AMOUNT,
    SWAY_ROCK_AMOUNT,
    MAX_MOVE_SPEED,
    MOVE_ACCELERATION,
    MOVE_DECELERATION,
    TURN_SPEED,
    SPAWN_HEIGHT,
    BIRD_EYE_DISTANCE_DEFAULT,
    BIRD_EYE_TILT,
    accessibilitySettings,
    AUTO_JUMP_COOLDOWN,
    BIRD_EYE_MIN_ZOOM,
    BIRD_EYE_MAX_ZOOM,
    SPRINT_MULTIPLIER,
    SPRINT_ACCELERATION_MULTIPLIER
} from './config.js';

// Camera state
export let currentCameraDistance = CAMERA_DISTANCE_IDLE;
export let cameraShakeOffset = new THREE.Vector3(0, 0, 0);

// Movement state
export let currentMoveSpeed = 0.0;
export let isSprinting = false;

// Bird's eye view state
export let detachedCamera = false;
export let birdEyeDistance = BIRD_EYE_DISTANCE_DEFAULT;
export let birdEyeTilt = BIRD_EYE_TILT;
export let birdEyeRotation = new THREE.Quaternion();
export let isDragging = false;

// Saved state for returning from bird's eye view
let savedPlanetRotation = new THREE.Quaternion();
let savedCharacterRotation = 0;
let savedCharacterPosition = new THREE.Vector3();

// Mobile controls instance
let mobileControls = null;
let isMobileDevice = false; // Cached flag to avoid checking DeviceCapabilities every frame

// Setup all input handlers
export function setupControls(performanceManager) {
    // Cache mobile device status once at setup (performance optimization)
    isMobileDevice = DeviceCapabilities.isMobile;

    // Initialize mobile controls if on mobile device
    if (isMobileDevice) {
        mobileControls = new MobileControls();
        console.log('Mobile controls initialized in setupControls');

        // Listen for mobile bird's eye toggle event
        window.addEventListener('mobileBirdEyeToggle', (e) => {
            toggleBirdEyeView();
        });

        // Listen for mobile interact event
        window.addEventListener('mobileInteract', () => {
            if (!introActive) {
                openRadialMenu();
            }
        });
    }
    // Mouse controls for bird's eye camera
    document.addEventListener('mousedown', (e) => {
        const escapeMenu = document.getElementById('escape-menu');
        const isMenuOpen = escapeMenu.classList.contains('visible');
        const clickedOnMenu = escapeMenu.contains(e.target);

        if (e.button === 0 && detachedCamera && !introActive && !(isMenuOpen && clickedOnMenu)) {
            e.preventDefault();
            isDragging = true;
        }
    });

    document.addEventListener('mouseup', (e) => {
        if (e.button === 0 && detachedCamera) {
            isDragging = false;
        }
    });

    document.addEventListener('mousemove', (e) => {
        if (isDragging && detachedCamera && !introActive) {
            const rotateSpeed = 0.005;

            // Create rotation quaternions
            const deltaYaw = new THREE.Quaternion();
            deltaYaw.setFromAxisAngle(new THREE.Vector3(0, 1, 0), e.movementX * rotateSpeed);

            const deltaPitch = new THREE.Quaternion();
            deltaPitch.setFromAxisAngle(new THREE.Vector3(1, 0, 0), e.movementY * rotateSpeed);

            // Apply rotations to bird's eye rotation
            birdEyeRotation.multiplyQuaternions(deltaYaw, birdEyeRotation);
            birdEyeRotation.multiplyQuaternions(deltaPitch, birdEyeRotation);
        }
    });

    // Scroll wheel for zoom
    document.addEventListener('wheel', (e) => {
        if (!introActive) {
            e.preventDefault();
            if (detachedCamera) {
                // Bird's eye view - zoom distance
                const zoomSpeed = 0.02;
                birdEyeDistance += e.deltaY * zoomSpeed;
                birdEyeDistance = Math.max(BIRD_EYE_MIN_ZOOM, Math.min(BIRD_EYE_MAX_ZOOM, birdEyeDistance));
            } else {
                // Normal player view - adjust FOV
                const fovSpeed = 0.05;
                camera.fov += e.deltaY * fovSpeed;
                camera.fov = Math.max(40, Math.min(100, camera.fov));
                camera.updateProjectionMatrix();
            }
        }
    }, { passive: false });

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();

        if (e.key === 'Enter' && introActive && !introAnimating) {
            hideIntroScreen();
            return;
        }

        // ESC to skip intro animation
        if (e.key === 'Escape' && introAnimating) {
            if (window.introAnimationManager) {
                window.introAnimationManager.skip();
                completeIntroAnimation();
            }
            return;
        }

        // ESC to close radial menu if open
        if (e.key === 'Escape' && isRadialMenuOpen()) {
            closeRadialMenu();
            return;
        }

        // Toggle escape menu (only during gameplay, not during intro animation)
        if (e.key === 'Escape' && !introActive && !introAnimating) {
            const menu = document.getElementById('escape-menu');
            const overlay = document.getElementById('menu-overlay');

            if (menu.classList.contains('visible')) {
                menu.classList.remove('visible');
                overlay.classList.remove('visible');
            } else {
                menu.classList.add('visible');
                overlay.classList.add('visible');
                performanceManager.updateMenuUI();
            }
            return;
        }

        // Toggle bird's eye view with 'F' key
        if (key === 'f' && !introActive) {
            toggleBirdEyeView();
        }

        // Open radial menu with 'E' key
        if (key === 'e' && !introActive && !isRadialMenuOpen()) {
            openRadialMenu();
            return;
        }

        // Navigate radial menu with arrow keys
        if (isRadialMenuOpen() && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
            navigateMenu('prev');
            return;
        }
        if (isRadialMenuOpen() && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
            navigateMenu('next');
            return;
        }

        // Execute selected menu item with Enter
        if (isRadialMenuOpen() && e.key === 'Enter') {
            executeSelectedItem();
            return;
        }

        // Reset to spawn with 'X' key
        if (key === 'x' && !introActive) {
            resetToSpawn();
        }

        // Old individual key handlers (kept as fallback, but radial menu is preferred)
        // Teleport to spawn with 'H' key if near sign1 or signhome
        if (key === 'h' && !introActive && !isRadialMenuOpen()) {
            // Find sign1 or signhome in signLabels
            const homeSign = signLabels.find(sign =>
                sign.mesh.name.toLowerCase() === 'signhome' ||
                sign.mesh.name.toLowerCase() === 'sign1'
            );
            if (homeSign) {
                // Get current world position of the sign
                const signWorldPos = new THREE.Vector3();
                homeSign.mesh.getWorldPosition(signWorldPos);

                // Calculate distance from camera to sign
                const distance = camera.position.distanceTo(signWorldPos);

                // Check if within proximity (using normal proximity radius)
                if (distance < 3.0) {
                    resetToSpawn();
                    console.log('Teleported to spawn');
                }
            }
        }

        // Photography world teleport with 'P' key if near signphotography
        if (key === 'p' && !introActive) {
            const photoSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signphotography');
            if (photoSign) {
                const signWorldPos = new THREE.Vector3();
                photoSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    window.location.href = 'canvas.html';
                    console.log('Teleporting to photography world');
                }
            }
        }

        // Open photography portfolio with 'O' key if near signphotography
        if (key === 'o' && !introActive) {
            const photoSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signphotography');
            if (photoSign) {
                const signWorldPos = new THREE.Vector3();
                photoSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    window.open('photography.html', '_blank');
                    console.log('Opening photography portfolio');
                }
            }
        }

        // Videography world teleport with 'V' key if near signvideography
        if (key === 'v' && !introActive) {
            const videoSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signvideography');
            if (videoSign) {
                const signWorldPos = new THREE.Vector3();
                videoSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    console.log('Videography world not yet implemented');
                    // window.location.href = 'videography-world.html'; // When implemented
                }
            }
        }

        // Open Instagram with 'I' key if near signlinks
        if (key === 'i' && !introActive) {
            const linksSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signlinks');
            if (linksSign) {
                const signWorldPos = new THREE.Vector3();
                linksSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    window.open('https://www.instagram.com/max_mayy/', '_blank');
                    console.log('Opening Instagram');
                }
            }
        }

        // Open LinkedIn with 'L' key if near signlinks
        if (key === 'l' && !introActive) {
            const linksSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signlinks');
            if (linksSign) {
                const signWorldPos = new THREE.Vector3();
                linksSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    window.open('https://www.linkedin.com/in/maximillian-may-734823268/', '_blank');
                    console.log('Opening LinkedIn');
                }
            }
        }

        // Open GitHub with 'G' key if near signlinks
        if (key === 'g' && !introActive) {
            const linksSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signlinks');
            if (linksSign) {
                const signWorldPos = new THREE.Vector3();
                linksSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    window.open('https://github.com/mccarthurmay', '_blank');
                    console.log('Opening GitHub');
                }
            }
        }

        // Open CV with 'C' key if near signlinks
        if (key === 'c' && !introActive) {
            const linksSign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signlinks');
            if (linksSign) {
                const signWorldPos = new THREE.Vector3();
                linksSign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    console.log('CV not yet available');
                    // window.open('path/to/cv.pdf', '_blank'); // When CV is added
                }
            }
        }

        // Open rugby photos with 'R' key if near signrugby
        if (key === 'r' && !introActive) {
            const rugbySign = signLabels.find(sign => sign.mesh.name.toLowerCase() === 'signrugby');
            if (rugbySign) {
                const signWorldPos = new THREE.Vector3();
                rugbySign.mesh.getWorldPosition(signWorldPos);
                const distance = camera.position.distanceTo(signWorldPos);
                if (distance < 3.0) {
                    window.open('rugby.html', '_blank');
                    console.log('Opening rugby photos');
                }
            }
        }

        if (key in keys && !introActive) {
            keys[key] = true;
        }
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
            keys.shift = true;
        }

        if (e.code === 'Space' && !introActive && physics.isGrounded && !physics.jumpCharging) {
            // Start jump charge-up
            physics.jumpCharging = true;
            physics.jumpChargeTime = 0;
            animationState.isJumping = true;

            // Play jump animation if available
            if (jumpAction) {
                jumpAction.reset();
                jumpAction.play();
            }
        }

        // Quality controls
        if (key === 'q') {
            performanceManager.isAuto = !performanceManager.isAuto;
            console.log(`Auto quality: ${performanceManager.isAuto ? 'ON' : 'OFF'}`);
            performanceManager.updateUI();
            localStorage.setItem('autoQuality', performanceManager.isAuto);
        }
    });

    window.addEventListener('keyup', (e) => {
        const key = e.key.toLowerCase();
        if (key in keys) keys[key] = false;
        if (e.code === 'Space') keys.space = false;
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
            keys.shift = false;
        }
    });
}

// Toggle bird's eye view
function toggleBirdEyeView() {
    if (!detachedCamera) {
        // Enter bird's eye view
        detachedCamera = true;

        // Save current state
        savedPlanetRotation.copy(planetGroup.quaternion);
        savedCharacterRotation = getCharacterRotation();
        savedCharacterPosition.copy(characterGroup.position);

        // Start bird's eye rotation from current planet rotation
        birdEyeRotation.copy(planetGroup.quaternion);

        // Hide character
        characterGroup.visible = false;

        // Update mobile button state if on mobile
        if (mobileControls) {
            mobileControls.setBirdEyeState(true);
        }

        document.getElementById('camera-mode-text').textContent = 'Bird\'s Eye View - Left Click & Drag to Rotate, F: Return to Player';
        console.log('Bird\'s eye view activated - state saved');
    } else {
        // Return to player view
        detachedCamera = false;
        isDragging = false;

        // Restore saved state
        planetGroup.quaternion.copy(savedPlanetRotation);
        setCharacterRotation(savedCharacterRotation);
        characterGroup.position.copy(savedCharacterPosition);

        // Show character again
        characterGroup.visible = true;

        // Update mobile button state if on mobile
        if (mobileControls) {
            mobileControls.setBirdEyeState(false);
        }

        document.getElementById('camera-mode-text').textContent = 'Walk around the planet!';
        console.log('Returned to player-locked camera - state restored');
    }
}

// Reset to spawn
function resetToSpawn() {
    const resetY = window.initialSpawnY || SPAWN_HEIGHT;
    characterGroup.position.set(0, resetY, 0);
    setCharacterRotation(Math.PI);
    physics.velocity.set(0, 0, 0);
    physics.isGrounded = false;

    // Reset planet rotation
    if (window.initialSpawnRotation) {
        planetGroup.quaternion.copy(window.initialSpawnRotation);
    } else {
        planetGroup.quaternion.set(0, 0, 0, 1);
    }

    console.log('Character reset to spawn position');
}

// Handle movement input
export function handleMovement(deltaTime) {
    if (introActive) return;

    // Get input from mobile or desktop controls
    let movementInput;
    if (mobileControls) {
        movementInput = mobileControls.getMovementInput();
    } else {
        // Desktop keyboard input
        movementInput = {
            forward: keys.w,
            backward: keys.s,
            turnLeft: keys.a,
            turnRight: keys.d,
            turnAmount: (keys.a ? -1 : 0) + (keys.d ? 1 : 0),
            forwardAmount: (keys.w ? 1 : 0) + (keys.s ? -1 : 0),
            jump: keys.space,
            sprint: keys.shift
        };
    }

    const isTurning = movementInput.turnLeft || movementInput.turnRight;
    isSprinting = movementInput.sprint;

    // Handle turning
    if (movementInput.turnLeft) {
        const turnSpeed = movementInput.turnAmount ?
            TURN_SPEED * Math.abs(movementInput.turnAmount) : TURN_SPEED;
        rotateCharacter(turnSpeed * deltaTime);
    }
    if (movementInput.turnRight) {
        const turnSpeed = movementInput.turnAmount ?
            TURN_SPEED * Math.abs(movementInput.turnAmount) : TURN_SPEED;
        rotateCharacter(-turnSpeed * deltaTime);
    }

    // Handle walking animation
    if (movementInput.forward || movementInput.backward || isTurning) {
        animationState.isWalking = true;
    } else {
        animationState.isWalking = false;
    }

    // Apply sprint multipliers
    const maxSpeed = isSprinting ? MAX_MOVE_SPEED * SPRINT_MULTIPLIER : MAX_MOVE_SPEED;
    const acceleration = isSprinting ? MOVE_ACCELERATION * SPRINT_ACCELERATION_MULTIPLIER : MOVE_ACCELERATION;

    // Handle movement speed
    if (movementInput.forward || movementInput.backward) {
        currentMoveSpeed = Math.min(currentMoveSpeed + acceleration * deltaTime, maxSpeed);
    } else {
        currentMoveSpeed = Math.max(currentMoveSpeed - MOVE_DECELERATION * deltaTime, 0);
    }

    // Apply movement
    if (currentMoveSpeed > 0 && (movementInput.forward || movementInput.backward) && !detachedCamera) {
        const direction = movementInput.forward ? -1 : 1;

        const forwardWorld = new THREE.Vector3(
            Math.sin(getCharacterRotation()),
            0,
            Math.cos(getCharacterRotation())
        );

        const rotationAxis = new THREE.Vector3().crossVectors(
            new THREE.Vector3(0, 1, 0),
            forwardWorld
        ).normalize();

        const rotation = new THREE.Quaternion();
        rotation.setFromAxisAngle(rotationAxis, direction * currentMoveSpeed * deltaTime);

        // Check for collision and auto-jump if possible
        const collisionInfo = checkForwardCollision(getCharacterRotation(), direction);

        // Auto-jump logic for accessibility (only on forward movement)
        if (collisionInfo.hasCollision && collisionInfo.isJumpable && direction === -1) {
            const now = performance.now();
            const timeSinceLastJump = now - accessibilitySettings.lastAutoJumpTime;

            // Trigger auto-jump if:
            // 1. Feature is enabled
            // 2. Player is grounded (can't jump in mid-air)
            // 3. Not already jumping
            // 4. Cooldown expired (prevent spam)
            if (accessibilitySettings.autoJumpEnabled &&
                physics.isGrounded &&
                !physics.jumpCharging &&
                !animationState.isJumping &&
                timeSinceLastJump > AUTO_JUMP_COOLDOWN) {

                // Trigger jump (same as manual jump)
                physics.jumpCharging = true;
                physics.jumpChargeTime = 0;
                animationState.isJumping = true;

                if (jumpAction) {
                    jumpAction.reset();
                    jumpAction.play();
                }

                accessibilitySettings.lastAutoJumpTime = now;

                console.log(`Auto-jump triggered (obstacle height: ${collisionInfo.stepHeight.toFixed(3)})`);
            }
        }

        // Allow movement if no collision OR auto-jump was triggered (isJumpable)
        if (!collisionInfo.hasCollision || collisionInfo.isJumpable) {
            planetGroup.quaternion.multiplyQuaternions(rotation, planetGroup.quaternion);
        }
    }
}

// Update camera position
export function updateCamera(time) {
    if (detachedCamera) {
        // Bird's eye view
        planetGroup.quaternion.copy(birdEyeRotation);

        const cameraHeight = birdEyeDistance * Math.cos(birdEyeTilt);
        const cameraHorizontalOffset = birdEyeDistance * Math.sin(birdEyeTilt);

        camera.position.set(0, cameraHeight, cameraHorizontalOffset);
        camera.lookAt(0, 0, 0);
    } else {
        // Normal player-locked camera
        let targetCameraDistance = CAMERA_DISTANCE_IDLE;
        if (keys.w || keys.s) {
            targetCameraDistance = isSprinting ? CAMERA_DISTANCE_SPRINTING : CAMERA_DISTANCE_WALKING;
        }
        const lerpFactor = 0.025;
        currentCameraDistance = currentCameraDistance + (targetCameraDistance - currentCameraDistance) * lerpFactor;

        // Update camera sway
        if (animationState.isWalking && currentMoveSpeed > 0) {
            const maxSpeedForSway = isSprinting ? MAX_MOVE_SPEED * SPRINT_MULTIPLIER : MAX_MOVE_SPEED;
            const swayIntensity = (currentMoveSpeed / maxSpeedForSway) * CAMERA_SWAY_INTENSITY;
            const swaySpeed = isSprinting ? CAMERA_SWAY_SPEED * 1.5 : CAMERA_SWAY_SPEED;
            const waddlePhase = time * swaySpeed;

            cameraShakeOffset.x = Math.sin(waddlePhase) * swayIntensity * SWAY_SIDE_AMOUNT;
            cameraShakeOffset.y = (1 - Math.cos(waddlePhase * 2)) * swayIntensity * SWAY_BOB_AMOUNT;
            cameraShakeOffset.z = Math.sin(waddlePhase * 0.5) * swayIntensity * SWAY_ROCK_AMOUNT;
        } else {
            cameraShakeOffset.multiplyScalar(0.85);
        }

        // Update camera position
        const cameraOffsetLocal = new THREE.Vector3(0, CAMERA_HEIGHT, -currentCameraDistance);
        const cameraOffsetWorld = cameraOffsetLocal.clone();
        cameraOffsetWorld.applyAxisAngle(new THREE.Vector3(0, 1, 0), getCharacterRotation());

        camera.position.copy(characterGroup.position).add(cameraOffsetWorld).add(cameraShakeOffset);

        const lookAtOffset = new THREE.Vector3(0, 0.075, 1);
        lookAtOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), getCharacterRotation());
        const lookAtPoint = characterGroup.position.clone().add(lookAtOffset);
        camera.lookAt(lookAtPoint);
    }
}

import type { InputAction } from './types';

interface InputHandlers {
  onAction: (action: InputAction) => void;
  onPauseToggle: () => void;
  onConfirm: () => void;
}

/**
 * Handles desktop keyboard + mobile touch swipes with clean scroll prevention
 * (especially important inside WeChat / mobile Safari browsers).
 */
export class InputController {
  private readonly target: HTMLElement;
  private readonly handlers: InputHandlers;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchActive = false;
  private swipeConsumed = false;
  private enabled = false;

  private readonly swipeThreshold = 26;

  constructor(target: HTMLElement, handlers: InputHandlers) {
    this.target = target;
    this.handlers = handlers;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    this.target.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    this.target.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    this.target.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    this.target.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
  }

  public setPlayingEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      this.handlers.onPauseToggle();
      return;
    }

    if (!this.enabled) {
      if (code === 'Enter' || code === 'Space') {
        // Don't hijack file picker or focused buttons twice
        if (document.activeElement?.tagName !== 'BUTTON') {
          e.preventDefault();
          this.handlers.onConfirm();
        }
      }
      return;
    }

    if (code === 'ArrowLeft' || code === 'KeyA') {
      e.preventDefault();
      this.handlers.onAction('left');
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      e.preventDefault();
      this.handlers.onAction('right');
    } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
      e.preventDefault();
      this.handlers.onAction('jump');
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      e.preventDefault();
      this.handlers.onAction('roll');
    }
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (!this.enabled || e.touches.length === 0) return;
    e.preventDefault();
    const touch = e.touches[0];
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    this.touchActive = true;
    this.swipeConsumed = false;
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (!this.enabled || !this.touchActive || this.swipeConsumed || e.touches.length === 0) {
      return;
    }
    e.preventDefault();

    const touch = e.touches[0];
    const dx = touch.clientX - this.touchStartX;
    const dy = touch.clientY - this.touchStartY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) < this.swipeThreshold) return;

    this.swipeConsumed = true;
    if (absX > absY) {
      this.handlers.onAction(dx > 0 ? 'right' : 'left');
    } else {
      this.handlers.onAction(dy < 0 ? 'jump' : 'roll');
    }
  };

  private handleTouchEnd = (): void => {
    this.touchActive = false;
    this.swipeConsumed = false;
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.target.removeEventListener('touchstart', this.handleTouchStart);
    this.target.removeEventListener('touchmove', this.handleTouchMove);
    this.target.removeEventListener('touchend', this.handleTouchEnd);
    this.target.removeEventListener('touchcancel', this.handleTouchEnd);
  }
}

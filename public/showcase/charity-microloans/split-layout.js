/**
 * Charity Microloans — Split Layout Module
 * Interactive split-pane with draggable divider, orientation toggling,
 * ratio snapping, and layout state persistence.
 */

export class CharityMicroloansSplitPane {
  /**
   * @param {HTMLElement} container The split-container element
   * @param {HTMLElement} paneLeft The left / top pane element
   * @param {HTMLElement} paneRight The bottom / right pane element
   * @param {HTMLElement} gutter The gutter / splitter element
   * @param {HTMLElement} grabber The draggable grabber element
   */
  constructor(container, paneLeft, paneRight, gutter, grabber) {
    this.container = container;
    this.paneLeft = paneLeft;
    this.paneRight = paneRight;
    this.gutter = gutter;
    this.grabber = grabber;

    this.orientation = 'horizontal'; // 'horizontal' | 'vertical'
    this.ratio = 50; // percent for left/top pane (0-100)
    this.isDragging = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragStartLeft = 0;
    this.dragStartRight = 0;

    this.minRatio = 20; // minimum panel percentage
    this.maxRatio = 80; // maximum panel percentage
  }

  /**
   * Initialize the split-pane: set up drag events, apply saved state,
   * and ensure correct initial sizing.
   */
  init() {
    // Apply saved layout state from localStorage if available
    this.applySavedState();

    // Set initial sizes based on ratio
    this.setRatio(this.ratio, { skipTransition: true });

    // Attach drag events
    this._setupDragEvents();
  }

  /**
   * Initialize drag events on the grabber handle.
   * @param {HTMLElement} handle The grabber handle element
   */
  initDrag(handle) {
    if (!handle) {
      console.warn('No grabber handle provided for initDrag');
      return;
    }
    handle.addEventListener('mousedown', this._onMouseDown.bind(this));
    handle.addEventListener('touchstart', this._onTouchStart.bind(this));
  }

  /**
   * Set the split ratio for the left/top pane.
   * @param {number} percentage Percentage (0-100) for the left/top pane
   * @param {object} [options] Optional options
   * @param {boolean} [options.skipTransition=false] Skip smooth transition
   */
  setRatio(percentage, { skipTransition = false } = %) {
    const p = Math.max(this.minRatio, Math.min(this.maxRatio, Math.round(percentage)));
    this.ratio = p;

    if (this.orientation === 'horizontal') {
      const leftPct = `${p}%`;
      const rightPct = `${100 - p}%`;
      if (!skipTransition) {
        this.paneLeft.style.flexBasis = leftPct;
        this.paneLeft.style.transition = 'flex-basis 0.2s ease';
        this.paneRight.style.flexBasis = rightPct;
        this.paneRight.style.transition = 'flex-basis 0.2s ease';
      } else {
        this.paneLeft.style.flexBasis = leftPct;
        this.paneRight.style.flexBasis = rightPct;
      }
      // Update percent displays
      const leftPercentEl = this.paneLeft.querySelector('.pane-percent');
      const rightPercentEl = this.paneRight.querySelector('.pane-percent');
      if (leftPercentEl) leftPercentEl.textContent = `${p}%`;
      if (rightPercentEl) rightPercentEl.textContent = `${100 - p}%`;
    } else {
      // vertical orientation: top / bottom
      const topPct = `${p}%`;
      const bottomPct = `${100 - p}%`;
      if (!skipTransition) {
        this.paneLeft.style.flexBasis = topPct;
        this.paneLeft.style.transition = 'flex-basis 0.2s ease';
        this.paneRight.style.flexBasis = bottomPct;
        this.paneRight.style.transition = 'flex-basis 0.2s ease';
      } else {
        this.paneLeft.style.flexBasis = topPct;
        this.paneRight.style.flexBasis = bottomPct;
      }
      const leftPercentEl = this.paneLeft.querySelector('.pane-percent');
      const rightPercentEl = this.paneRight.querySelector('.pane-percent');
      if (leftPercentEl) leftPercentEl.textContent = `${p}%`;
      if (rightPercentEl) rightPercentEl.textContent = `${100 - p}%`;
    }
  }

  /**
   * Toggle between horizontal and vertical orientation.
   */
  toggleOrientation() {
    this.orientation = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';

    // Add/remove orientation class on container for CSS styling
    if (this.orientation === 'vertical') {
      this.container.classList.add('orientation-vertical');
      // Swap pane roles: left becomes top, right becomes bottom
      // We need to interchange their flexBasis logic
      const tempClass = this.paneLeft.className;
      this.paneLeft.className = this.paneRight.className;
      this.paneRight.className = tempClass;
    } else {
      this.container.classList.remove('orientation-vertical');
    }

    // Reset ratio to 50/50 on orientation change
    this.setRatio(50, { skipTransition: true });
  }

  /**
   * Save the current layout state to localStorage.
   * Stores: orientation, ratio, and which pane is which.
   * @returns {object} The layout state object
   */
  saveLayoutState() {
    const state = {
      orientation: this.orientation,
      ratio: this.ratio,
    };
    try {
      localStorage.setItem('charity-microloans-split-layout', JSON.stringify(state));
    } catch (e) {
      console.error('Failed to save split layout state:', e);
    }
    return state;
  }

  /**
   * Apply a previously saved layout state from localStorage.
   * @returns {object|null} The parsed state or null
   */
  applySavedState() {
    try {
      const saved = localStorage.getItem('charity-microloans-split-layout');
      if (saved) {
        const state = JSON.parse(saved);
        if (state.orientation && ['horizontal', 'vertical'].includes(state.orientation)) {
          this.orientation = state.orientation;
        }
        if (typeof state.ratio === 'number') {
          this.ratio = state.ratio;
        }
      }
    } catch (e) {
      console.error('Failed to apply saved split layout state:', e);
    }
    return null;
  }

  /* ---- Private drag event handlers ---- */

  _onMouseDown(event) {
    event.preventDefault();
    this.isDragging = true;

    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.dragStartLeft = parseFloat(
      window.getComputedStyle(this.paneLeft).flexBasis || this.paneLeft.style.flexBasis || '50%'
    );
    this.dragStartRight = parseFloat(
      window.getComputedStyle(this.paneRight).flexBasis || this.paneRight.style.flexBasis || '50%'
    );

    // Add dragging class for CSS styling
    if (this.grabber) this.grabber.classList.add('dragging');
    if (this.container) this.container.classList.add('dragging');

    // Capture mouse move/up events on the document
    document.addEventListener('mousemove', this._onMouseMove.bind(this));
    document.addEventListener('mouseup', this._onMouseUp.bind(this));
    document.addEventListener('touchmove', this._onTouchMove.bind(this), { passive: false });
    document.addEventListener('touchend', this._onTouchEnd.bind(this));
  }

  _onMouseMove(event) {
    if (!this.isDragging) return;
    const delta = this.orientation === 'horizontal' ? event.clientX - this.dragStartX : event.clientY - this.dragStartY;
    const newRatio = this.ratio + (this.orientation === 'horizontal' ? delta : -delta) / Math.max( this.container.clientWidth, this.container.clientHeight ) * 100;

    this.setRatio(Math.max(this.minRatio, Math.min(this.maxRatio, Math.round(newRatio))), { skipTransition: true });
  }

  _onMouseUp(event) {
    if (!this.isDragging) return;
    this.isDragging = false;

    // Remove dragging class
    if (this.grabber) this.grabber.classList.remove('dragging');
    if (this.container) this.container.classList.remove('dragging');

    // Clean up event listeners
    document.removeEventListener('mousemove', this._onMouseMove.bind(this));
    document.removeEventListener('mouseup', this._onMouseUp.bind(this));
    document.removeEventListener('touchmove', this._onTouchMove.bind(this));
    document.removeEventListener('touchend', this._onTouchEnd.bind(this));
  }

  _onTouchStart(event) {
    if (event.touches.length > 0) {
      this._onMouseDown(event.touches[0]);
    }
  }

  _onTouchMove(event) {
    if (!this.isDragging) return;
    event.preventDefault();
    const touch = event.touches[0];
    this._onMouseMove(touch);
  }

  _onTouchEnd(event) {
    if (this.isDragging) {
      this._onMouseUp(event);
    }
  }
}
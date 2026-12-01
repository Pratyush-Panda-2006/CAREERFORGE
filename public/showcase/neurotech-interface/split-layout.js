/**
 * Neurotech Interface — Split Pane Module
 * Interactive split-view container with draggable divider, orientation toggling,
 * ratio snapping, and layout state persistence.
 */

export class NeurotechInterfaceSplitPane {
  /**
   * Initialize a split-pane instance.
   * @param {object} options - Configuration options.
   * @param {HTMLElement} options.container - The root split-container element.
   * @param {number} [options.initialRatio=50] - Initial split ratio percentage (0-100).
   * @param {number} [options.snapTolerance=10] - Snap tolerance percentage.
   * @param {boolean} [options.defaultOrientation='horizontal'] - Default orientation.
   */
  constructor(options = {}) {
    const {
      container,
      initialRatio = 50,
      snapTolerance = 10,
      defaultOrientation = 'horizontal',
    } = options;

    if (!container) {
      throw new Error('NeurotechInterfaceSplitPane: container element is required.');
    }

    this._container = container;
    this._snapTolerance = snapTolerance;
    this._layoutState = {
      ratio: initialRatio,
      orientation: defaultOrientation,
      collapsed: false,
    };

    // DOM elements
    this._area = this._container.querySelector('#splitArea');
    this._gutter = this._container.querySelector('#splitGutter');
    this._paneLeft = this._container.querySelector('#pane-left');
    this._paneRight = this._container.querySelector('#pane-right');
    this._orientationToggle = this._container.querySelector('#orientationToggle');
    this._resetRatioBtn = this._container.querySelector('#resetRatioBtn');
    this._collapseBtn = this._container.querySelector('#collapseBtn');

    if (!this._area || !this._gutter || !this._paneLeft || !this._paneRight) {
      console.warn('NeurotechInterfaceSplitPane: missing required DOM elements. Check split-layout.html structure.');
    }

    // State
    this._isDragging = false;
    this._startX = 0;
    this._startRatio = 0;
    this._orientation = defaultOrientation; // 'horizontal' | 'vertical'

    // Bind methods
    this._onGutterMousedown = this._onGutterMousedown.bind(this);
    this._onGutterMousemove = this._onGutterMousemove.bind(this);
    this._onGutterMouseup = this._onGutterMouseup.bind(this);
    this._onOrientationToggle = this._onOrientationToggle.bind(this);
    this._onResetRatio = this._onResetRatio.bind(this);
    this._onCollapseToggle = this._onCollapseToggle.bind(this);

    // Initialize
    this._applyRatio(initialRatio);
    this._applyOrientation(defaultOrientation);

    // Event listeners
    this._initEventListeners();
  }

  /**
   * Initialize drag event listeners on the splitter gutter.
   * @param {HTMLElement} [handle] - Optional specific gutter handle to bind to.
   * initDrag(handle)
   */
  initDrag(handle) {
    const gutter = handle || this._gutter;
    if (!gutter) {
      console.warn('NeurotechInterfaceSplitPane: no gutter element found for initDrag.');
      return;
    }
    gutter.addEventListener('mousedown', this._onGutterMousedown);
    gutter.addEventListener('touchstart', this._onGutterMousedown, { passive: false });
  }

  /**
   * Set the split ratio as a percentage (0-100).
   * Ratio snaps to nearest multiple of snapTolerance.
   * @param {number} percentage - Split ratio percentage (0-100).
   * setRatio(percentage)
   */
  setRatio(percentage) {
    let ratio = Math.max(0, Math.min(100, percentage));
    // Snap to tolerance
    const snapStep = this._snapTolerance;
    ratio = Math.round(ratio / snapStep) * snapStep;
    ratio = Math.max(0, Math.min(100, ratio));
    this._applyRatio(ratio);
    this._updateRatioDisplay();
    this._saveLayoutState();
  }

  /**
   * Toggle between horizontal and vertical orientation.
   * toggleOrientation()
   */
  toggleOrientation() {
    const nextOrientation = this._orientation === 'horizontal' ? 'vertical' : 'horizontal';
    this._applyOrientation(nextOrientation);
    this._orientation = nextOrientation;
    this._saveLayoutState();
    this._updateOrientationToggleLabel();
  }

  /**
   * Save the current layout state (ratio, orientation, collapsed).
   * saveLayoutState()
   * @returns {object} - The current layout state.
   */
  saveLayoutState() {
    const state = {
      ratio: this._layoutState.ratio,
      orientation: this._orientation,
      collapsed: this._paneLeft.classList.contains('collapsed'),
    };
    this._layoutState = { ...state };
    // Persist to localStorage for the page context
    try {
      const key = 'neurotech-split-layout-state';
      const serialized = JSON.stringify(state);
      localStorage.setItem(key, serialized);
    } catch (e) {
      // localStorage may be full/private; non-fatal
      console.debug('NeurotechInterfaceSplitPane: could not save to localStorage', e);
    }
    return state;
  }

  /**
   * Retrieve the last saved layout state from localStorage.
   * @returns {object|null} - The saved state, or null if none found.
   * @deprecated Use saveLayoutState() manually or subscribe to state changes.
   */
  static loadLastLayoutState() {
    try {
      const serialized = localStorage.getItem('neurotech-split-layout-state');
      if (serialized) {
        return JSON.parse(serialized);
      }
    } catch (e) {
      console.debug('NeurotechInterfaceSplitPane: could not load last layout state', e);
    }
    return null;
  }

  /* --- Private methods --- */

  _initEventListeners() {
    // Gutter drag (mouse + touch)
    if (this._gutter) {
      this._gutter.addEventListener('mousedown', this._onGutterMousedown);
      this._gutter.addEventListener('touchstart', this._onGutterMousedown, { passive: false });
    }

    // Orientation toggle
    if (this._orientationToggle) {
      this._orientationToggle.addEventListener('click', this._onOrientationToggle);
    }

    // Reset ratio
    if (this._resetRatioBtn) {
      this._resetRatioBtn.addEventListener('click', this._onResetRatio);
    }

    // Collapse/expand
    if (this._collapseBtn) {
      this._collapseBtn.addEventListener('click', this._onCollapseToggle);
    }

    // Handle window resize to recalculate
    window.addEventListener('resize', () => this._onResize());
  }

  _onGutterMousedown(event) {
    // Prevent text selection while dragging
    event.preventDefault();

    this._isDragging = true;
    this._startX = event.clientX;
    this._startRatio = this._layoutState.ratio;

    // Add dragging class for styling
    if (this._gutter) {
      this._gutter.classList.add('dragging');
      this._gutter.setCapture ? this._gutter.setCapture() : true;
    }

    // Add document listeners
    document.addEventListener('mousemove', this._onGutterMousemove);
    document.addEventListener('mouseup', this._onGutterMouseup);
    document.addEventListener('touchmove', this._onGutterMousemove, { passive: false });
    document.addEventListener('touchend', this._onGutterMouseup);
  }

  _onGutterMousemove(event) {
    if (!this._isDragging) return;

    const clientX = event.touches ? event.touches[0].clientX : event.clientX;
    const delta = clientX - this._startX;
    const gutterWidth = this._gutter ? this._gutter.offsetWidth : 6;
    const containerRect = this._area ? this._area.getBoundingClientRect() : null;

    if (!containerRect) return;

    // Calculate new ratio based on mouse movement
    const maxDelta = containerRect.width / 2; // roughly half the container
    let newRatio = this._startRatio + (delta / containerRect.width) * 100;

    // Clip to valid range
    newRatio = Math.max(0, Math.min(100, newRatio));

    // Apply snapping
    const snapStep = this._snapTolerance;
    newRatio = Math.round(newRatio / snapStep) * snapStep;
    newRatio = Math.max(0, Math.min(100, newRatio));

    this._applyRatio(newRatio);
    this._updateRatioDisplay();
  }

  _onGutterMouseup() {
    if (!this._isDragging) return;

    this._isDragging = false;

    // Remove dragging class
    if (this._gutter) {
      this._gutter.classList.remove('dragging');
      this._gutter.releaseCapture ? this._gutter.releaseCapture() : true;
    }

    // Remove document listeners
    document.removeEventListener('mousemove', this._onGutterMousemove);
    document.removeEventListener('mouseup', this._onGutterMouseup);
    document.removeEventListener('touchmove', this._onGutterMousemove, { passive: false });
    document.removeEventListener('touchend', this._onGutterMouseup);
  }

  _onOrientationToggle() {
    this.toggleOrientation();
  }

  _onResetRatio() {
    this.setRatio(50);
    this._updateRatioDisplay();
  }

  _onCollapseToggle() {
    this._paneLeft.classList.toggle('collapsed');
    this._paneRight.classList.toggle('collapsed');
    this._collapseBtn.classList.toggle('collapsed');
    this._saveLayoutState();
  }

  _applyRatio(percentage) {
    if (!this._paneLeft || !this._paneRight) return;

    const isVertical = this._orientation === 'vertical';
    const leftWidth = `${percentage}%`;
    const rightWidth = `${100 - percentage}%`;

    if (isVertical) {
      this._paneLeft.style.height = 'auto';
      this._paneLeft.style.width = leftWidth;
      this._paneRight.style.height = 'auto';
      this._paneRight.style.width = rightWidth;
    } else {
      this._paneLeft.style.width = leftWidth;
      this._paneRight.style.width = rightWidth;
    }

    this._layoutState.ratio = percentage;
  }

  _applyOrientation(orientation) {
    this._orientation = orientation;

    const isVertical = orientation === 'vertical';

    // Update gutter class
    if (this._gutter) {
      this._gutter.classList.toggle('vertical', isVertical);
      this._gutter.classList.toggle('horizontal', !isVertical);
      this._gutter.setAttribute('aria-orientation', isVertical ? 'vertical' : 'horizontal');
    }

    // Update toolbar label
    this._updateOrientationToggleLabel();

    // Re-apply ratios with correct orientation
    if (this._area) {
      if (isVertical) {
        this._area.style.flexDirection = 'row';
        this._paneLeft.style.width = `${this._layoutState.ratio}%`;
        this._paneRight.style.width = `${100 - this._layoutState.ratio}%`;
        this._paneLeft.style.height = 'auto';
        this._paneRight.style.height = 'auto';
      } else {
        this._area.style.flexDirection = 'column';
        this._paneLeft.style.width = 'auto';
        this._paneRight.style.width = 'auto';
        this._paneLeft.style.height = `${this._layoutState.ratio}%`;
        this._paneRight.style.height = `${100 - this._layoutState.ratio}%`;
      }
    }
  }

  _updateRatioDisplay() {
    const ratioElements = this._container.querySelectorAll('.split-ratio');
    ratioElements.forEach(el => {
      const ratio = this._layoutState.ratio;
      el.textContent = `${ratio}%`;
      el.setAttribute('data-ratio', ratio);
    });
  }

  _updateOrientationToggleLabel() {
    if (!this._orientationToggle) return;
    const isVertical = this._orientation === 'vertical';
    const icon = isVertical
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="4" x2="4" y2="20"/><line x1="10" y1="4" x2="10" y2="20"/><line x1="16" y1="4" x2="16" y2="20"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="4" x2="20" y2="20"/><line x1="4" y1="20" x2="20" y2="4"/></svg>';
    this._orientationToggle.innerHTML = `${icon} ${isVertical ? 'Vertical' : 'Horizontal'}`;
  }

  _onResize() {
    // Re-apply the current layout on resize
    this._applyRatio(this._layoutState.ratio);
    this._applyOrientation(this._orientation);
    this._updateRatioDisplay();
  }
}
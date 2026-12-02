export const SHOWCASE_GUIDELINES = [
  'Isolate all PR changes inside public/showcase/<your-template-name>/ (core src/, configs, and .github/ edits are blocked by the gatekeeper).',
  'Reference your claimed issue in the PR description using Closes #<issue-number>.',
  'Include clean HTML, CSS, ES module JavaScript, and unit tests (.test.mjs) with responsive layout support.',
];

export const PROJECTS_CATALOG = [
  {
    id: 'ecommerce-store',
    title: 'showcase/ecommerce-store',
    category: 'e-commerce',
    categoryLabel: 'E-COMMERCE',
    description:
      'Standalone glassmorphic tech gear e-commerce storefront with interactive cart drawer, product filtering, and dynamic totals.',
    skills: ['HTML5', 'CSS3', 'JavaScript ES6'],
    previewUrl: '../ecommerce-store/index.html',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    guidelines:
      'Maintain accessible ARIA labels on quantity controls and verify cart state persistence across reloads.',
    issues: [
      {
        id: '#101',
        title: 'Add Cart Item Quantity Adjustment Controls',
        description:
          'Implement increment/decrement buttons and zero-item removal confirmation inside the interactive cart drawer.',
        difficulty: 'Beginner',
        beginnerFriendly: true,
        skills: ['DOM Events', 'Accessibility', 'CSS Flexbox'],
        estimatedTime: '2-3 hrs',
        guidelines: 'Ensure keyboard +/- support and screen-reader live updates on total price.',
      },
      {
        id: '#102',
        title: 'Implement Product Quick View Modal Dialog',
        description:
          'Build a keyboard-accessible modal showing specs, variants, and add-to-cart action without leaving the catalog grid.',
        difficulty: 'Intermediate',
        beginnerFriendly: false,
        skills: ['Dialog Focus Trap', 'JavaScript ES6', 'Responsive Grid'],
        estimatedTime: '4-5 hrs',
        guidelines: 'Support Escape to close and restore focus to the triggering product card.',
      },
    ],
  },
  {
    id: 'agency-studio',
    title: 'showcase/agency-studio',
    category: 'agency',
    categoryLabel: 'AGENCY & PORTFOLIO',
    description:
      'Creative design agency showcase with interactive portfolio grid, smooth navigation, and dark glassmorphic layout.',
    skills: ['HTML5', 'CSS Variables', 'Vanilla JS'],
    previewUrl: '../agency-studio/index.html',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    guidelines:
      'Use semantic landmarks and preserve responsive spacing across mobile and tablet breakpoints.',
    issues: [
      {
        id: '#202',
        title: 'Implement Contact Form Field Validation',
        description:
          'Add real-time inline validation for name, email, and project brief fields with clear error states.',
        difficulty: 'Beginner',
        beginnerFriendly: true,
        skills: ['Form Validation', 'HTML5', 'CSS States'],
        estimatedTime: '1-2 hrs',
        guidelines: 'Avoid browser alert popups; render accessible inline feedback messages.',
      },
      {
        id: '#201',
        title: 'Add Interactive Client Testimonials Carousel',
        description:
          'Create a swipe-friendly testimonials slider with pause-on-hover and prev/next controls.',
        difficulty: 'Intermediate',
        beginnerFriendly: false,
        skills: ['Touch Events', 'ARIA Live', 'Transitions'],
        estimatedTime: '3-4 hrs',
        guidelines: 'Respect prefers-reduced-motion media query.',
      },
    ],
  },
  {
    id: 'docs-portal',
    title: 'showcase/docs-portal',
    category: 'docs',
    categoryLabel: 'DOCUMENTATION',
    description:
      'Developer API documentation portal featuring sidebar navigation, endpoint specs, and syntax-highlighted snippets.',
    skills: ['HTML5', 'Monospace CSS', 'JavaScript ES6'],
    previewUrl: '../docs-portal/index.html',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    guidelines:
      'Ensure code blocks remain horizontally scrollable on narrow mobile screens without overflowing the viewport.',
    issues: [
      {
        id: '#601',
        title: 'Add One-Click Copy Button to Code Blocks',
        description:
          'Attach a copy-to-clipboard action with visual confirmation badge on every API code snippet.',
        difficulty: 'Beginner',
        beginnerFriendly: true,
        skills: ['Clipboard API', 'JavaScript', 'UI Feedback'],
        estimatedTime: '1-2 hrs',
        guidelines: 'Provide a fallback message when navigator.clipboard is unavailable.',
      },
      {
        id: '#602',
        title: 'Live In-Page Search Filter for API Methods',
        description:
          'Filter sidebar endpoints and highlight matching method names in real time as the developer types.',
        difficulty: 'Intermediate',
        beginnerFriendly: false,
        skills: ['Search Filtering', 'Debouncing', 'DOM Manipulation'],
        estimatedTime: '3-4 hrs',
        guidelines: 'Handle empty search results gracefully with a clear reset action.',
      },
    ],
  },
  {
    id: 'saas-launchpad',
    title: 'showcase/saas-launchpad',
    category: 'saas',
    categoryLabel: 'SAAS LANDING',
    description:
      'SaaS observability landing experience featuring pricing tiers, metric highlights, and interactive calculators.',
    skills: ['HTML5', 'CSS Grid', 'JavaScript ES6'],
    previewUrl: '../saas-launchpad/index.html',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    guidelines:
      'Write unit tests for pricing/calculation helpers in a companion .test.mjs file.',
    issues: [
      {
        id: '#401',
        title: 'Add Monthly / Annual Pricing Toggle Switcher',
        description:
          'Toggle all tier prices dynamically with a 20% annual discount badge and smooth number update.',
        difficulty: 'Beginner',
        beginnerFriendly: true,
        skills: ['State Toggle', 'HTML5', 'CSS Transitions'],
        estimatedTime: '2 hrs',
        guidelines: 'Use aria-pressed on the billing toggle button.',
      },
      {
        id: '#402',
        title: 'Interactive ROI Cost Calculator Widget',
        description:
          'Let prospective teams adjust seat count and event volume sliders to estimate monthly savings.',
        difficulty: 'Intermediate',
        beginnerFriendly: false,
        skills: ['Range Sliders', 'Pure Math Logic', 'Unit Testing'],
        estimatedTime: '4 hrs',
        guidelines: 'Extract calculation logic into a testable pure function.',
      },
    ],
  },
  {
    id: 'festival-hub',
    title: 'showcase/festival-hub',
    category: 'event',
    categoryLabel: 'EVENT & FESTIVAL',
    description:
      'Electronic music & tech festival hub with live stage schedules, countdown timers, and ticket pass selectors.',
    skills: ['HTML5', 'Cyberpunk CSS', 'JavaScript ES6'],
    previewUrl: '../festival-hub/index.html',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    guidelines:
      'Keep animations GPU-composited (transform/opacity) and ensure contrast meets WCAG AA.',
    issues: [
      {
        id: '#301',
        title: 'Add Dynamic Stage Filter Tabs for Lineup',
        description:
          'Filter performing artists by Main Stage, Synth Lab, and Midnight Arena tabs.',
        difficulty: 'Beginner',
        beginnerFriendly: true,
        skills: ['Tabs Pattern', 'CSS Grid', 'Vanilla JS'],
        estimatedTime: '2 hrs',
        guidelines: 'Implement ARIA tablist/tab roles with arrow-key support.',
      },
      {
        id: '#302',
        title: 'Ticket Pass Selection Checkout Drawer',
        description:
          'Multi-tier ticket selector with promo code validation, fee breakdown, and dynamic order summary.',
        difficulty: 'Advanced',
        beginnerFriendly: false,
        skills: ['State Machine', 'Order Calculation', 'Unit Testing'],
        estimatedTime: '6+ hrs',
        guidelines: 'Validate promo codes and prevent negative quantities in unit tests.',
      },
    ],
  },
  {
    id: 'developer-portfolio',
    title: 'showcase/developer-portfolio',
    category: 'portfolio',
    categoryLabel: 'PORTFOLIO',
    description:
      'Terminal-inspired systems developer portfolio featuring interactive CLI headers and open-source project cards.',
    skills: ['HTML5', 'Terminal CSS', 'JavaScript ES6'],
    previewUrl: '../developer-portfolio/index.html',
    repoUrl: 'https://github.com/Pratyush-Panda-2006/CAREERFORGE',
    guidelines:
      'Preserve monospace terminal aesthetics and support keyboard shortcuts cleanly.',
    issues: [
      {
        id: '#501',
        title: 'Add CLI Command Line Typing Simulator',
        description:
          'Create an interactive terminal prompt supporting help, skills, projects, and clear commands.',
        difficulty: 'Beginner',
        beginnerFriendly: true,
        skills: ['Keyboard Input', 'Terminal UI', 'JavaScript'],
        estimatedTime: '2-3 hrs',
        guidelines: 'Escape any user-typed text before rendering command history.',
      },
      {
        id: '#503',
        title: 'Add Distributed Architecture Graph Visualizer',
        description:
          'Interactive SVG/Canvas topology inspector displaying service nodes, latency edges, and fault simulation.',
        difficulty: 'Advanced',
        beginnerFriendly: false,
        skills: ['Canvas/SVG', 'Graph Traversal', 'Unit Testing'],
        estimatedTime: '6+ hrs',
        guidelines: 'Include deterministic graph traversal tests in .test.mjs.',
      },
    ],
  },
];

/**
 * Filters projects and their nested issues by search query, difficulty, category, and beginner-only flag.
 * Returns only projects that match (and have at least one matching issue).
 */
export function filterProjectsAndIssues(
  projects = PROJECTS_CATALOG,
  { query = '', difficulty = 'all', category = 'all', beginnerOnly = false } = {}
) {
  const normalizedQuery = String(query || '').trim().toLowerCase();
  const normalizedDiff = String(difficulty || 'all').toLowerCase();
  const normalizedCat = String(category || 'all').toLowerCase();

  return projects
    .filter((project) => {
      if (normalizedCat !== 'all' && project.category.toLowerCase() !== normalizedCat) {
        return false;
      }
      return true;
    })
    .map((project) => {
      const projectMatchesQuery =
        !normalizedQuery ||
        project.title.toLowerCase().includes(normalizedQuery) ||
        project.description.toLowerCase().includes(normalizedQuery) ||
        project.categoryLabel.toLowerCase().includes(normalizedQuery) ||
        project.skills.some((s) => s.toLowerCase().includes(normalizedQuery));

      const filteredIssues = project.issues.filter((issue) => {
        if (beginnerOnly && !issue.beginnerFriendly && issue.difficulty !== 'Beginner') {
          return false;
        }
        if (normalizedDiff !== 'all' && issue.difficulty.toLowerCase() !== normalizedDiff) {
          return false;
        }
        if (!normalizedQuery) return true;
        if (projectMatchesQuery) return true;

        return (
          issue.id.toLowerCase().includes(normalizedQuery) ||
          issue.title.toLowerCase().includes(normalizedQuery) ||
          issue.description.toLowerCase().includes(normalizedQuery) ||
          issue.skills.some((s) => s.toLowerCase().includes(normalizedQuery))
        );
      });

      return {
        ...project,
        issues: filteredIssues,
      };
    })
    .filter((project) => project.issues.length > 0);
}

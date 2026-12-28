# ⚡ CAREERFORGE — Open Source Platform & Isolated Showcase Architecture

[![Vite](https://img.shields.io/badge/Vite-8.2-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-4.0-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![CodeQL Security](https://img.shields.io/badge/CodeQL-Active-10B981?style=for-the-badge&logo=githubactions&logoColor=white)](.github/workflows/codeql.yml)
[![PR Gatekeeper](https://img.shields.io/badge/PR_Gatekeeper-Enforced-F59E0B?style=for-the-badge&logo=githubactions&logoColor=white)](.github/workflows/pr-gatekeeper.yml)
[![Nexus Spring of Code](https://img.shields.io/badge/Nexus_Spring_of_Code-2026_Official_Participant-6366F1?style=for-the-badge&logo=open-source-initiative&logoColor=white)](https://github.com/Pratyush-Panda-2006/CAREERFORGE)

> **CAREERFORGE** is a next-generation open-source contribution portal and standalone website showcase platform. Designed around a **Single-Repository Isolated Architecture**, it allows open-source contributors to build, preview, and refine standalone web templates under `public/showcase/` without risk of breaking core platform code.

---

## 🌸 Nexus Spring of Code (NSoC '26) — Official Participation

> 🌟 **Official Confirmation:** CAREERFORGE is officially participating in the **Nexus Spring of Code (NSoC 2026)**! We warmly welcome all student developers, open-source contributors, and mentors participating in this edition of Nexus Spring of Code.

### 🏷️ Mandatory Labels and Points

All issues and pull requests in this repository follow the official **Nexus Spring of Code** scoring structure:

| Label | Points | Used for |
| :--- | :--- | :--- |
| `nsoc26` | **Mandatory tag** | Every NSoC issue and PR |
| `level1` | **3 points** | Documentation, typo fixes and other small work |
| `level2` | **5 points** | UI and frontend work: layouts, components, styling and page-level changes |
| `level3` | **10 points** | Core logic, database changes and complex features |

> [!TIP]
> - Our automated GitHub Actions workflows attach the **`nsoc26`** and difficulty labels (`level1`, `level2`, `level3`) to issues and pull requests.
> - Issues and linked PRs carry difficulty tags (`level1`, `level2`, or `level3`) reflecting the points awarded upon merging (defaulting to `level2` if no issue is linked).
> - Contributor rankings and merged metrics are automatically updated every 12 hours (every 12 hours at 00:00 and 12:00 UTC) on the live platform [Leaderboard](https://careerforge.live/leaderboard).

---

## 🌟 Key Features & Highlights

- 🏢 **Single-Repository Showcase Architecture**: 40 isolated static website project templates hosted in `public/showcase/` with multi-file support (HTML, CSS, JS, tests, and assets) and live preview capabilities.
- ⚡ **Zero-Database 12h Leaderboard**: Automated 12-hour synchronization via GitHub Actions (`scripts/generate-leaderboard.mjs`) aggregating all merged contributor PRs and publishing to `public/leaderboard.json`.
- 🔒 **Automated PR Gatekeeper**: Scope enforcement (`.github/workflows/pr-gatekeeper.yml`) enforcing `public/showcase/` isolation and auto-closing PRs that modify core `src/` files.
- 🛡️ **CodeQL Vulnerability Scanning**: Continuous static application security testing (SAST) for JavaScript & TypeScript.
- 🎨 **Modern Glassmorphic UI**: Responsive dark-mode design system built with Tailwind CSS v4 and Lucide icons.

---

## 📁 Repository Directory Structure

```text
carrers-frontend/
├── .github/
│   └── workflows/
│       ├── auto-merge-queue.yml     # Scheduled PR Scope, Label & Merge Queue
│       ├── claim-expiry-cron.yml    # 3-Day Claim Expiration & Auto-Unassign Cron
│       ├── codeql.yml               # CodeQL SAST Security Scanner
│       ├── dependency-review.yml    # PR Dependency Vulnerability & License Scanner
│       ├── issue-manager.yml        # First-Time Welcome & /claim Bot
│       ├── leaderboard-sync.yml     # 12h Automated Leaderboard Sync (12pm & 12am UTC)
│       ├── osv-scanner.yml          # Google OSV Open-Source Vulnerability Audit
│       ├── pr-auto-labeler.yml      # Workflow-Run Auto-Labeler & Instant Merge
│       ├── pr-gatekeeper.yml        # Scope Gatekeeper & Auto-Close Action
│       └── semgrep.yml              # Semgrep Client-Side SAST Security Scanner
├── public/
│   ├── leaderboard.json             # Flat-JSON 12h Leaderboard Data
│   └── showcase/                    # 40 Standalone Website Templates (isolated HTML/CSS/JS/test files per app)
│       ├── ecommerce-store/
│       ├── agency-studio/
│       ├── festival-hub/
│       ├── saas-launchpad/
│       ├── developer-portfolio/
│       ├── docs-portal/
│       ├── culinary-bistro/
│       ├── real-estate-luxe/
│       ├── fintech-vault/
│       ├── gaming-esports-hub/
│       ├── health-vitality/
│       ├── travel-odyssey/
│       ├── edtech-academy/
│       ├── podcast-audio-stream/
│       ├── nonprofit-impact/
│       ├── automotive-hypercar/
│       ├── ai-voice-studio/
│       ├── cybersecurity-sentinel/
│       ├── luxury-realms/
│       └── crypto-exchange-pro/
├── scripts/
│   └── generate-leaderboard.mjs    # Leaderboard Sync, Issue Generators & PR Queue Scripts
├── src/
│   ├── components/                 # Core Platform Layout & Navigation
│   ├── pages/                      # Projects, Leaderboard & Certificates
│   └── App.tsx
├── CONTRIBUTING.md                  # Contribution Rules & Guidelines
├── CODE_OF_CONDUCT.md              # Community Standards & Conduct Policy
└── SECURITY.md                      # Security Policy & Vulnerability Disclosure
```

---

## 🚀 40 Standalone Showcase Projects

Each showcase template represents an autonomous web application. Contributors add **isolated HTML, CSS, JavaScript, and optional `node:test` unit test files** inside their chosen directory without editing shared files:

| Project Slug | Domain / Category | Live Local Preview Path |
|---|---|---|
| `showcase/ecommerce-store` | E-Commerce & Tech Gear | `/showcase/ecommerce-store/index.html` |
| `showcase/agency-studio` | Design Agency & Studio | `/showcase/agency-studio/index.html` |
| `showcase/festival-hub` | Cyber Music Festival | `/showcase/festival-hub/index.html` |
| `showcase/saas-launchpad` | Observability SaaS | `/showcase/saas-launchpad/index.html` |
| `showcase/developer-portfolio` | Terminal Developer Portfolio | `/showcase/developer-portfolio/index.html` |
| `showcase/docs-portal` | API Documentation Portal | `/showcase/docs-portal/index.html` |
| `showcase/culinary-bistro` | French Fine Dining Bistro | `/showcase/culinary-bistro/index.html` |
| `showcase/real-estate-luxe` | Luxury Estate Showcase | `/showcase/real-estate-luxe/index.html` |
| `showcase/fintech-vault` | Decentralized Banking Vault | `/showcase/fintech-vault/index.html` |
| `showcase/gaming-esports-hub` | Pro Esports Arena | `/showcase/gaming-esports-hub/index.html` |
| `showcase/health-vitality` | AI Biomarker Longevity | `/showcase/health-vitality/index.html` |
| `showcase/travel-odyssey` | Curated Expedition Travel | `/showcase/travel-odyssey/index.html` |
| `showcase/edtech-academy` | AI & Systems Academy | `/showcase/edtech-academy/index.html` |
| `showcase/podcast-audio-stream` | Deep Tech Podcast Network | `/showcase/podcast-audio-stream/index.html` |
| `showcase/nonprofit-impact` | Climate Reforestation | `/showcase/nonprofit-impact/index.html` |
| `showcase/automotive-hypercar` | Electric Hypercar Portal | `/showcase/automotive-hypercar/index.html` |
| `showcase/ai-voice-studio` | Voice Cloning Studio | `/showcase/ai-voice-studio/index.html` |
| `showcase/cybersecurity-sentinel` | Zero-Trust SIEM Shield | `/showcase/cybersecurity-sentinel/index.html` |
| `showcase/luxury-realms` | Jet & Island Concierge | `/showcase/luxury-realms/index.html` |
| `showcase/crypto-exchange-pro` | Perpetual DEX Trading | `/showcase/crypto-exchange-pro/index.html` |
| `showcase/aerospace-orbiter` | Mission Control & Orbital Mechanics | `/showcase/aerospace-orbiter/index.html` |
| `showcase/quantum-forge` | Quantum Circuit & Qubit State Simulator | `/showcase/quantum-forge/index.html` |
| `showcase/biotech-genomics` | CRISPR-Cas9 & DNA Sequence Workbench | `/showcase/biotech-genomics/index.html` |
| `showcase/smart-iot-nexus` | Industrial IoT Sensor Grid & Telemetry | `/showcase/smart-iot-nexus/index.html` |
| `showcase/defi-yield-matrix` | DeFi Liquidity & APY Compounding Matrix | `/showcase/defi-yield-matrix/index.html` |
| `showcase/virtual-museum-3d` | Curated Antiquities & 3D Artifact Gallery | `/showcase/virtual-museum-3d/index.html` |
| `showcase/renewable-microgrid` | Clean Energy Microgrid Load Balancer | `/showcase/renewable-microgrid/index.html` |
| `showcase/vr-metaverse-hub` | WebXR Spatial Computing Lounge | `/showcase/vr-metaverse-hub/index.html` |
| `showcase/supply-chain-logistics` | Global Intermodal Freight & Port Transit | `/showcase/supply-chain-logistics/index.html` |
| `showcase/robotics-automata` | Robotic Arm Inverse Kinematics Simulator | `/showcase/robotics-automata/index.html` |
| `showcase/neurotech-interface` | Neural EEG Waveform Monitor & Focus BCI | `/showcase/neurotech-interface/index.html` |
| `showcase/weather-radar-atlas` | Severe Doppler Radar & Barometric Stream | `/showcase/weather-radar-atlas/index.html` |
| `showcase/streaming-cinema-hub` | Indie Cinema & 4K Watch Party Lounge | `/showcase/streaming-cinema-hub/index.html` |
| `showcase/fitness-crossfit-pro` | Functional HIIT & Calorie Expenditure WOD | `/showcase/fitness-crossfit-pro/index.html` |
| `showcase/charity-microloans` | Global Peer-to-Peer Microfinance Network | `/showcase/charity-microloans/index.html` |
| `showcase/drone-delivery-skyway` | Urban Autonomous Drone Air Corridor | `/showcase/drone-delivery-skyway/index.html` |
| `showcase/music-daw-studio` | 16-Step Drum Sequencer & Polyphonic Synth | `/showcase/music-daw-studio/index.html` |
| `showcase/pet-adoption-haven` | Animal Rescue & Foster Matching Network | `/showcase/pet-adoption-haven/index.html` |
| `showcase/legal-smart-contracts` | Smart Legal Contract Clause & Escrow Machine | `/showcase/legal-smart-contracts/index.html` |
| `showcase/agritech-precision-farming` | Precision Agriculture & Drone Crop Telemetry | `/showcase/agritech-precision-farming/index.html` |

---

## 💻 Local Development Setup

### Prerequisites & Tooling
- **Node.js**: v18.0.0 or higher (v20 LTS recommended)
- **npm**: v9.0.0 or higher (bundled with Node.js)

### Installation & Execution

1. **Clone the repository**:
   ```bash
   git clone https://github.com/Pratyush-Panda-2006/CAREERFORGE.git
   cd CAREERFORGE
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Start the local development server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` to view the core React platform.  
   Open `http://localhost:5173/showcase/<project-slug>/index.html` to view any static showcase template or isolated feature module.

4. **Run linter checks**:
   ```bash
   npm run lint
   ```

5. **Verify & preview production build**:
   ```bash
   npm run build
   npm run preview
   ```

6. **Run manual Leaderboard Sync**:
   ```bash
   npm run sync-leaderboard
   npm run label-open-prs
   ```

---

## 🛡️ Security, Governance & Community

- 📖 **[CONTRIBUTING.md](CONTRIBUTING.md)**: Step-by-step rules for contributing isolated modules under `public/showcase/`.
- 📜 **[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)**: Community standards, expectations, and harassment-free commitment.
- 🔒 **[SECURITY.md](SECURITY.md)**: Vulnerability disclosure policy and automated SAST/OSV security guardrails.

---

## 📄 License

Distributed under the **MIT License**. Contributions are welcomed under the same license.

---

Built with ❤️ by the **CAREERFORGE** & **NSoC** open-source community.


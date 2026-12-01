import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import Projects from './pages/Projects';
import Dashboard from './pages/Dashboard';
import Leaderboard from './pages/Leaderboard';
import Certificates from './pages/Certificates';
import VerifyCertificate from './pages/VerifyCertificate';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';

function NotFoundFallback() {
  return (
    <div className="px-4 sm:px-6 md:px-12 py-16 max-w-2xl mx-auto text-center">
      <div className="liquid-glass rounded-3xl p-8 sm:p-12 border border-white/10">
        <div className="text-xs font-mono text-amber-400 uppercase tracking-wider mb-2">
          // ROUTE NOT FOUND
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-white mb-3">Page Not Found</h1>
        <p className="text-sm text-gray-400 mb-6 font-light">
          The page you requested does not exist. Jump back into the CareerForge contributor journey below.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="bg-amber-400 hover:bg-amber-300 text-black px-5 py-2.5 rounded-full text-xs font-semibold"
          >
            Go Home
          </Link>
          <Link
            to="/projects"
            className="liquid-glass text-white px-5 py-2.5 rounded-full text-xs font-medium border border-white/15"
          >
            Projects &amp; Bounties
          </Link>
          <Link
            to="/dashboard"
            className="liquid-glass text-white px-5 py-2.5 rounded-full text-xs font-medium border border-white/15"
          >
            Contributor Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/bounties" element={<Navigate to="/projects" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/certificates" element={<Certificates />} />
          <Route path="/verify" element={<VerifyCertificate />} />
          <Route path="/verify/:id" element={<VerifyCertificate />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="*" element={<NotFoundFallback />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

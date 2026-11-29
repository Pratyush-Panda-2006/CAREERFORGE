import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import ProjectDirectory from './pages/ProjectDirectory';
import {
  CertificateVerification,
  CertificatesPage,
  Dashboard,
  JourneyNotFound,
  LeaderboardPage,
  ProjectDetail,
} from './pages/Journey';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/projects" element={<ProjectDirectory />} />
          <Route path="/projects/:slug" element={<ProjectDetail />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/certificates" element={<CertificatesPage />} />
          <Route path="/certificates/:certificateId" element={<CertificateVerification />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="*" element={<JourneyNotFound />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

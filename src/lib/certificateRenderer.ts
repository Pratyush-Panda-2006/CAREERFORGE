import type { Certificate } from '../types/contributor';

export function downloadCertificateImage(cert: Certificate): void {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background Gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 1200, 800);
  bgGrad.addColorStop(0, '#04070D');
  bgGrad.addColorStop(0.5, '#0A0F1D');
  bgGrad.addColorStop(1, '#05070E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1200, 800);

  // Decorative Outer Golden Border
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 4;
  ctx.strokeRect(30, 30, 1140, 740);

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.3)';
  ctx.lineWidth = 1;
  ctx.strokeRect(40, 40, 1120, 720);

  // Corner Accent Brackets
  const cornerSize = 40;
  ctx.strokeStyle = '#FBBF24';
  ctx.lineWidth = 3;
  // Top-Left
  ctx.beginPath();
  ctx.moveTo(30, 30 + cornerSize);
  ctx.lineTo(30, 30);
  ctx.lineTo(30 + cornerSize, 30);
  ctx.stroke();
  // Top-Right
  ctx.beginPath();
  ctx.moveTo(1170 - cornerSize, 30);
  ctx.lineTo(1170, 30);
  ctx.lineTo(1170, 30 + cornerSize);
  ctx.stroke();
  // Bottom-Left
  ctx.beginPath();
  ctx.moveTo(30, 770 - cornerSize);
  ctx.lineTo(30, 770);
  ctx.lineTo(30 + cornerSize, 770);
  ctx.stroke();
  // Bottom-Right
  ctx.beginPath();
  ctx.moveTo(1170 - cornerSize, 770);
  ctx.lineTo(1170, 770);
  ctx.lineTo(1170, 770 - cornerSize);
  ctx.stroke();

  // Header Subtitle
  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('// CAREERFORGE OPEN SOURCE ECOSYSTEM //', 600, 110);

  // Certificate Heading
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 36px sans-serif';
  ctx.fillText('CERTIFICATE OF ACHIEVEMENT', 600, 165);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 16px sans-serif';
  ctx.fillText('This credential is demonstrably awarded to', 600, 220);

  // Contributor Name
  ctx.fillStyle = '#FBBF24';
  ctx.font = '700 52px serif';
  ctx.fillText(cert.contributorName, 600, 290, 1000);

  // Divider Line
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(350, 320);
  ctx.lineTo(850, 320);
  ctx.stroke();

  // Achievement Title
  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 24px sans-serif';
  ctx.fillText(cert.title, 600, 370);

  // Description Paragraph (Wrapped)
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '300 16px sans-serif';
  ctx.fillText(
    `For successfully resolving verified open-source showcase challenges, accumulating ${cert.totalPoints} points`,
    600,
    420
  );
  ctx.fillText(
    `and demonstrating production-grade engineering excellence with ${cert.approvedContributionsCount} approved pull requests.`,
    600,
    450
  );

  // Metadata Card Box
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(150, 500, 900, 130, 16);
  } else {
    ctx.rect(150, 500, 900, 130);
  }
  ctx.fill();
  ctx.stroke();

  // Metadata items
  ctx.textAlign = 'left';
  // Column 1
  ctx.fillStyle = '#64748B';
  ctx.font = '12px monospace';
  ctx.fillText('VERIFICATION ID', 190, 540);
  ctx.fillStyle = '#FBBF24';
  ctx.font = '700 18px monospace';
  ctx.fillText(cert.verificationId, 190, 575);

  // Column 2
  ctx.fillStyle = '#64748B';
  ctx.font = '12px monospace';
  ctx.fillText('ISSUE DATE', 480, 540);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 16px sans-serif';
  ctx.fillText(cert.issueDate, 480, 575);

  // Column 3
  ctx.fillStyle = '#64748B';
  ctx.font = '12px monospace';
  ctx.fillText('STATUS', 750, 540);
  ctx.fillStyle = '#34D399';
  ctx.font = '700 16px monospace';
  ctx.fillText('AUTHENTIC & VERIFIED', 750, 575);

  // Hash
  ctx.fillStyle = '#64748B';
  ctx.font = '11px monospace';
  ctx.fillText(`CRYPTOGRAPHIC SIGNATURE: ${cert.hash}`, 190, 610);

  // Signatures / Authority
  const verifyOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://careerforge.dev';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 14px sans-serif';
  ctx.fillText('CareerForge Governance & Engineering Board', 600, 715);
  ctx.fillStyle = '#64748B';
  ctx.font = '12px monospace';
  ctx.fillText(`Verify at: ${verifyOrigin}/verify/${cert.verificationId}`, 600, 735);

  // Trigger browser download
  const link = document.createElement('a');
  link.download = `careerforge-certificate-${cert.verificationId}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

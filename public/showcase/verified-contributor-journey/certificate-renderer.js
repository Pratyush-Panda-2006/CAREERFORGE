/**
 * Renders a CareerForge Certificate of Achievement onto a 1200x800 Canvas
 * and triggers a PNG download in the browser.
 */
export function buildVerifyShareUrl(cert) {
  if (typeof globalThis.window !== 'undefined' && globalThis.window.location) {
    const { origin, pathname } = globalThis.window.location;
    if (origin && origin !== 'null') {
      return `${origin}${pathname}?view=verify&id=${encodeURIComponent(cert.verificationId)}#verify/${encodeURIComponent(cert.verificationId)}`;
    }
  }
  return `https://careerforge.dev/showcase/verified-contributor-journey/index.html?view=verify&id=${encodeURIComponent(cert.verificationId)}#verify/${encodeURIComponent(cert.verificationId)}`;
}

export function downloadCertificateImage(cert) {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 1200, 800);
  bgGrad.addColorStop(0, '#04070D');
  bgGrad.addColorStop(0.5, '#0A1020');
  bgGrad.addColorStop(1, '#04070E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1200, 800);

  // Subtle ambient radial glow
  const glow = ctx.createRadialGradient(600, 260, 40, 600, 260, 520);
  glow.addColorStop(0, 'rgba(6, 182, 212, 0.14)');
  glow.addColorStop(0.6, 'rgba(245, 158, 11, 0.06)');
  glow.addColorStop(1, 'rgba(4, 7, 13, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 800);

  // Outer golden border
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 4;
  ctx.strokeRect(30, 30, 1140, 740);

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(42, 42, 1116, 716);

  // Corner accent brackets
  const cornerSize = 38;
  ctx.strokeStyle = '#FBBF24';
  ctx.lineWidth = 3;
  const corners = [
    [30, 30 + cornerSize, 30, 30, 30 + cornerSize, 30],
    [1170 - cornerSize, 30, 1170, 30, 1170, 30 + cornerSize],
    [30, 770 - cornerSize, 30, 770, 30 + cornerSize, 770],
    [1170 - cornerSize, 770, 1170, 770, 1170, 770 - cornerSize],
  ];
  for (const [x1, y1, x2, y2, x3, y3] of corners) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.stroke();
  }

  // Header
  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('// CAREERFORGE VERIFIED CONTRIBUTOR ECOSYSTEM //', 600, 108);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 36px sans-serif';
  ctx.fillText('CERTIFICATE OF ACHIEVEMENT', 600, 162);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 16px sans-serif';
  ctx.fillText('This credential is demonstrably awarded to', 600, 214);

  // Contributor Name
  ctx.fillStyle = '#FBBF24';
  ctx.font = '700 50px Georgia, serif';
  ctx.fillText(cert.contributorName, 600, 282, 980);

  // Divider
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(340, 314);
  ctx.lineTo(860, 314);
  ctx.stroke();

  // Achievement Title
  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 24px sans-serif';
  ctx.fillText(`${cert.title} (${cert.tier} Tier)`, 600, 366);

  // Description
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 16px sans-serif';
  ctx.fillText(
    `For resolving verified open-source issues, earning ${cert.totalPoints} verified points`,
    600,
    416
  );
  ctx.fillText(
    `and maintaining production-grade engineering quality across ${cert.approvedContributionsCount} approved pull requests.`,
    600,
    444
  );

  // Metadata Box
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(140, 494, 920, 134, 16);
  } else {
    ctx.rect(140, 494, 920, 134);
  }
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px monospace';
  ctx.fillText('VERIFICATION ID', 180, 534);
  ctx.fillStyle = '#FBBF24';
  ctx.font = '700 19px monospace';
  ctx.fillText(cert.verificationId, 180, 566);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px monospace';
  ctx.fillText('ISSUE DATE', 485, 534);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 17px sans-serif';
  ctx.fillText(cert.issueDate, 485, 566);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px monospace';
  ctx.fillText('STATUS', 750, 534);
  ctx.fillStyle = '#34D399';
  ctx.font = '700 16px monospace';
  ctx.fillText('AUTHENTIC & VERIFIED', 750, 566);

  ctx.fillStyle = '#64748B';
  ctx.font = '11px monospace';
  ctx.fillText(`CRYPTOGRAPHIC SIGNATURE: ${cert.hash}`, 180, 606);

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 14px sans-serif';
  ctx.fillText('CareerForge Governance & Engineering Review Board', 600, 702);

  ctx.fillStyle = '#64748B';
  ctx.font = '12px monospace';
  ctx.fillText(`Verify ID: ${cert.verificationId} • ${cert.contributorHandle}`, 600, 728);

  const link = document.createElement('a');
  link.download = `careerforge-certificate-${cert.verificationId}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  return true;
}

export interface PrintablePlayerCard {
  name: string;
  uuid: string;
  id: string;
  cardId?: string;
  rank: string;
  joined: string;
  playtime: string;
  discordLinked: boolean;
  supporter: boolean;
  stats: {
    kills: number;
    deaths: number;
    kd: number;
    blocks: number;
    mobs: number;
    balance: number;
    lastSeen: string;
  } | null;
  warps: Array<{ name: string; visits: number }>;
  social: Array<{ platform: string; url: string }>;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

async function loadSameOriginAvatarBitmap(
  avatarUrl: string,
  authHeaders?: Record<string, string>
): Promise<ImageBitmap | HTMLImageElement | null> {
  try {
    const res = await fetch(avatarUrl, {
      headers: authHeaders,
      credentials: 'include',
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (typeof createImageBitmap === 'function') {
      return await createImageBitmap(blob);
    }
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objUrl;
      });
      return img;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

export async function downloadPlayerCardPng(
  card: PrintablePlayerCard,
  options?: {
    serverTitle?: string;
    avatarEndpoint?: string;
    authHeaders?: Record<string, string>;
  }
): Promise<void> {
  if (typeof document === 'undefined') return;
  if (document.fonts && typeof document.fonts.ready !== 'undefined') {
    await document.fonts.ready.catch(() => {});
  }

  const width = 1440;
  const height = 840;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const cardId = (card.cardId || card.id || 'TU-000000').trim();
  const serverTitle = (options?.serverTitle || 'TAMIL ULAGAM SMP').trim().toUpperCase();
  const avatarUrl =
    options?.avatarEndpoint || `/api/players/${encodeURIComponent(card.name || card.uuid)}/avatar`;
  const avatarImg = await loadSameOriginAvatarBitmap(avatarUrl, options?.authHeaders);

  // Background fill (Dark obsidian slate + subtle warm timber border accents)
  ctx.fillStyle = '#090E1A';
  ctx.fillRect(0, 0, width, height);

  // Outer Card Container
  drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 26);
  const bgGrad = ctx.createLinearGradient(28, 28, width - 28, height - 28);
  bgGrad.addColorStop(0, '#10182C');
  bgGrad.addColorStop(0.55, '#0D1424');
  bgGrad.addColorStop(1, '#1A110B');
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#FFC83C';
  ctx.stroke();

  // Header Banner (#24386E -> #341E10)
  ctx.save();
  drawRoundedRect(ctx, 30, 30, width - 60, 108, 24);
  ctx.clip();
  const headerGrad = ctx.createLinearGradient(30, 30, width - 30, 138);
  headerGrad.addColorStop(0, '#24386E');
  headerGrad.addColorStop(0.65, '#1A2952');
  headerGrad.addColorStop(1, '#341E10');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(30, 30, width - 60, 108);
  ctx.restore();

  // Gold horizontal hairline under header
  ctx.fillStyle = '#FFC83C';
  ctx.fillRect(30, 136, width - 60, 3);

  // Header Text
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 30px "Silkscreen", "JetBrains Mono", monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(serverTitle, 64, 84);

  // Header right subtitle: PLAYER ID CARD
  ctx.fillStyle = '#FFC83C';
  ctx.font = 'bold 20px "Silkscreen", "JetBrains Mono", monospace';
  const badgeText = 'OFFICIAL PLAYER ID CARD';
  const badgeWidth = ctx.measureText(badgeText).width;
  ctx.fillText(badgeText, width - 64 - badgeWidth, 84);

  // Left Panel: 3x3-Style In-Game Avatar Map Frame
  const frameX = 64;
  const frameY = 172;
  const frameSize = 318;
  drawRoundedRect(ctx, frameX, frameY, frameSize, frameSize, 18);
  ctx.fillStyle = '#341E10';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#684022';
  ctx.stroke();

  // Inner 3x3 cell grid border visual around avatar
  const pad = 16;
  const innerX = frameX + pad;
  const innerY = frameY + pad;
  const innerSize = frameSize - pad * 2;
  drawRoundedRect(ctx, innerX, innerY, innerSize, innerSize, 10);
  ctx.fillStyle = '#0F172A';
  ctx.fill();

  if (avatarImg) {
    ctx.save();
    drawRoundedRect(ctx, innerX, innerY, innerSize, innerSize, 10);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(avatarImg, innerX, innerY, innerSize, innerSize);
    ctx.restore();
    if ('close' in avatarImg && typeof avatarImg.close === 'function') {
      avatarImg.close();
    }
  } else {
    ctx.fillStyle = '#FFC83C';
    ctx.font = 'bold 110px "Silkscreen", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((card.name[0] || 'P').toUpperCase(), innerX + innerSize / 2, innerY + innerSize / 2);
    ctx.textAlign = 'left';
  }

  // Subtle 3x3 pixel grid lines over avatar edge (matching in-game 3x3 map card frame)
  ctx.strokeStyle = 'rgba(255, 200, 60, 0.22)';
  ctx.lineWidth = 2;
  for (let i = 1; i <= 2; i++) {
    const offset = Math.round((innerSize / 3) * i);
    ctx.beginPath();
    ctx.moveTo(innerX + offset, innerY);
    ctx.lineTo(innerX + offset, innerY + innerSize);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(innerX, innerY + offset);
    ctx.lineTo(innerX + innerSize, innerY + offset);
    ctx.stroke();
  }

  // Gold border on inner avatar box
  drawRoundedRect(ctx, innerX, innerY, innerSize, innerSize, 10);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#FFC83C';
  ctx.stroke();

  // Right Panel: Exact Key-Value Details (name :, rank :, joined :, playtime :, ID NO TU-xxxxxx)
  const infoX = 424;
  const infoW = width - infoX - 64;

  // ID NO Pill Block at top right of info block
  const idBoxW = 310;
  const idBoxH = 68;
  const idBoxX = width - 64 - idBoxW;
  const idBoxY = 172;
  drawRoundedRect(ctx, idBoxX, idBoxY, idBoxW, idBoxH, 12);
  ctx.fillStyle = '#341E10';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#FFC83C';
  ctx.stroke();

  ctx.fillStyle = '#FCD34D';
  ctx.font = 'bold 14px "Silkscreen", monospace';
  ctx.textBaseline = 'top';
  ctx.fillText('ID NO', idBoxX + 18, idBoxY + 11);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px "JetBrains Mono", monospace';
  ctx.fillText(truncateCanvasText(ctx, cardId, idBoxW - 36), idBoxX + 18, idBoxY + 32);

  // Key-value rows matching "name :", "rank :", "joined :", "playtime :"
  const kvRows: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: 'name :', value: card.name, accent: true },
    { label: 'rank :', value: card.rank || 'Member' },
    { label: 'joined :', value: card.joined || '—' },
    { label: 'playtime :', value: card.playtime || '—' },
  ];

  let rowY = 180;
  for (const row of kvRows) {
    const labelW = 190;
    const availW = row.label === 'name :' ? infoW - idBoxW - labelW - 24 : infoW - labelW;

    ctx.fillStyle = '#FFC83C';
    ctx.font = 'bold 21px "Silkscreen", "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(row.label, infoX, rowY + 20);

    ctx.fillStyle = row.accent ? '#FFFFFF' : '#E2E8F0';
    ctx.font = row.accent
      ? 'bold 34px "Silkscreen", "JetBrains Mono", monospace'
      : 'bold 24px "JetBrains Mono", monospace';
    ctx.fillText(truncateCanvasText(ctx, row.value, availW), infoX + labelW, rowY + 20);

    rowY += 62;
  }

  // Status Badges Row under playtime (Discord Linked / Supporter)
  let badgeCursorX = infoX;
  const badgeY = 442;
  const statusItems: Array<{ label: string; fill: string; stroke: string; text: string }> = [
    {
      label: card.discordLinked ? 'DISCORD LINKED' : 'DISCORD UNLINKED',
      fill: card.discordLinked ? '#1E2952' : '#161F33',
      stroke: card.discordLinked ? '#60A5FA' : '#475569',
      text: card.discordLinked ? '#DBEAFE' : '#94A3B8',
    },
    ...(card.supporter
      ? [
          {
            label: 'SMP SUPPORTER',
            fill: '#3B2512',
            stroke: '#FFC83C',
            text: '#FFC83C',
          },
        ]
      : []),
  ];

  for (const badge of statusItems) {
    ctx.font = 'bold 15px "Silkscreen", monospace';
    const tw = ctx.measureText(badge.label).width;
    const bw = tw + 34;
    drawRoundedRect(ctx, badgeCursorX, badgeY, bw, 42, 10);
    ctx.fillStyle = badge.fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = badge.stroke;
    ctx.stroke();
    ctx.fillStyle = badge.text;
    ctx.textBaseline = 'middle';
    ctx.fillText(badge.label, badgeCursorX + 17, badgeY + 21);
    badgeCursorX += bw + 14;
  }

  // Lower Section: Stats Grid (or Hidden by player)
  const lowerY = 518;
  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 14px "Silkscreen", monospace';
  ctx.textBaseline = 'top';
  ctx.fillText('SURVIVAL STATISTICS', 64, lowerY);

  if (card.stats) {
    const statCells = [
      { label: 'KILLS', val: card.stats.kills.toLocaleString() },
      { label: 'DEATHS', val: card.stats.deaths.toLocaleString() },
      { label: 'K/D', val: card.stats.kd.toFixed(2) },
      { label: 'BLOCKS', val: card.stats.blocks.toLocaleString() },
      { label: 'MOBS', val: card.stats.mobs.toLocaleString() },
      { label: 'BALANCE', val: card.stats.balance.toLocaleString() },
    ];
    const gap = 16;
    const totalW = width - 128;
    const cellW = Math.floor((totalW - gap * (statCells.length - 1)) / statCells.length);
    statCells.forEach((cell, idx) => {
      const cx = 64 + idx * (cellW + gap);
      const cy = lowerY + 28;
      drawRoundedRect(ctx, cx, cy, cellW, 102, 12);
      ctx.fillStyle = '#131C31';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#334155';
      ctx.stroke();

      ctx.fillStyle = '#FFC83C';
      ctx.font = 'bold 13px "Silkscreen", monospace';
      ctx.fillText(cell.label, cx + 16, cy + 18);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 26px "JetBrains Mono", monospace';
      ctx.fillText(truncateCanvasText(ctx, cell.val, cellW - 32), cx + 16, cy + 50);
    });
  } else {
    drawRoundedRect(ctx, 64, lowerY + 28, width - 128, 102, 12);
    ctx.fillStyle = '#131C31';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#334155';
    ctx.stroke();
    ctx.fillStyle = '#CBD5E1';
    ctx.font = 'bold 22px "Silkscreen", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText('STATS HIDDEN BY PLAYER', 96, lowerY + 79);
  }

  // Footer Row: Public Warps & Social Links + UUID
  const footerY = 678;
  drawRoundedRect(ctx, 64, footerY, width - 128, 96, 12);
  ctx.fillStyle = '#0D1526';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#24386E';
  ctx.stroke();

  const warpText =
    card.warps.length > 0
      ? card.warps
          .slice(0, 4)
          .map((w) => `/pw ${w.name} (${w.visits})`)
          .join('  ·  ')
      : 'No public warps';
  const socialText =
    card.social.length > 0
      ? card.social
          .slice(0, 4)
          .map((s) => s.platform)
          .join(' · ')
      : 'No social links';

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFC83C';
  ctx.font = 'bold 13px "Silkscreen", monospace';
  ctx.fillText('PUBLIC WARPS:', 88, footerY + 18);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.fillText(truncateCanvasText(ctx, warpText, width - 380), 255, footerY + 16);

  ctx.fillStyle = '#93C5FD';
  ctx.font = 'bold 13px "Silkscreen", monospace';
  ctx.fillText('SOCIAL / UUID:', 88, footerY + 56);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '15px "JetBrains Mono", monospace';
  ctx.fillText(
    truncateCanvasText(ctx, `${socialText}  ·  UUID: ${card.uuid}`, width - 380),
    255,
    footerY + 54
  );

  // Trigger PNG Download
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG export failed.'));
    }, 'image/png');
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFile = `${card.name}-${cardId}`.replace(/[^A-Za-z0-9_-]+/g, '_');
  a.href = url;
  a.download = `${safeFile}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SampleAssetSpec {
  filename: string;
  mimeType: string;
  content: string;
}

export function ensureSampleAsset(uploadsDir: string, spec: SampleAssetSpec): {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  sha256: string;
} {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const filePath = path.join(uploadsDir, spec.filename);
  const buf = Buffer.from(spec.content, 'utf8');
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, buf);
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return {
    filename: spec.filename,
    mimeType: spec.mimeType,
    sizeBytes: buf.byteLength,
    url: `/uploads/${spec.filename}`,
    sha256,
  };
}

export function buildReceiptSvg(opts: {
  vendor: string;
  invoiceNo: string;
  date: string;
  amount: string;
  items: Array<{ label: string; price: string }>;
  badge?: string;
}): string {
  const rows = opts.items
    .map(
      (item, idx) => `
    <text x="48" y="${250 + idx * 36}" font-family="Inter, sans-serif" font-size="14" fill="#3B3242">${item.label}</text>
    <text x="552" y="${250 + idx * 36}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="14" fill="#1D1622">${item.price}</text>
    <line x1="48" y1="${262 + idx * 36}" x2="552" y2="${262 + idx * 36}" stroke="#ECE8F0" stroke-width="1"/>`
    )
    .join('');

  const totalY = 278 + opts.items.length * 36;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="460" viewBox="0 0 600 460">
  <rect width="600" height="460" rx="12" fill="#FFFFFF" stroke="#DDD6E3" stroke-width="2"/>
  <rect x="0" y="0" width="600" height="84" rx="12" fill="#4A1D38"/>
  <rect x="0" y="64" width="600" height="20" fill="#4A1D38"/>
  <text x="48" y="42" font-family="Inter, sans-serif" font-size="22" font-weight="700" fill="#FFFFFF">${opts.vendor}</text>
  <text x="48" y="65" font-family="JetBrains Mono, monospace" font-size="12" fill="#E8D3DF">INVOICE #${opts.invoiceNo} · ISSUED ${opts.date}</text>
  ${opts.badge ? `<rect x="440" y="28" width="112" height="28" rx="14" fill="#FDE68A"/><text x="496" y="47" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" font-weight="700" fill="#78350F">${opts.badge}</text>` : ''}
  <text x="48" y="128" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="#756880">BILLED TO</text>
  <text x="48" y="150" font-family="Inter, sans-serif" font-size="15" font-weight="600" fill="#1D1622">ClearCheck Internal Operations</text>
  <text x="48" y="170" font-family="Inter, sans-serif" font-size="13" fill="#64586E">finance@clearcheck.internal · Net 30</text>
  <text x="48" y="216" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="#756880">DESCRIPTION</text>
  <text x="552" y="216" text-anchor="end" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="#756880">AMOUNT</text>
  <line x1="48" y1="226" x2="552" y2="226" stroke="#CFC6D8" stroke-width="1.5"/>
  ${rows}
  <text x="48" y="${totalY}" font-family="Inter, sans-serif" font-size="16" font-weight="700" fill="#1D1622">Total Due</text>
  <text x="552" y="${totalY}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="22" font-weight="700" fill="#4A1D38">${opts.amount}</text>
  <rect x="48" y="390" width="504" height="44" rx="8" fill="#F8F5FA" stroke="#E5DDE9"/>
  <text x="64" y="417" font-family="JetBrains Mono, monospace" font-size="11" fill="#6B5C77">Auto-verified PDF/Receipt preview · Ready for Finance &amp; Ops review</text>
</svg>`;
}

export function buildScreenshotSvg(opts: {
  title: string;
  subtitle: string;
  statusText: string;
  statusColor: string;
  rows: Array<{ label: string; value: string; ok?: boolean }>;
}): string {
  const rowMarkup = opts.rows
    .map(
      (r, idx) => `
    <rect x="44" y="${156 + idx * 46}" width="512" height="38" rx="6" fill="#FBF9FC" stroke="#ECE6F1"/>
    <text x="60" y="${180 + idx * 46}" font-family="Inter, sans-serif" font-size="13" fill="#463A50">${r.label}</text>
    <text x="540" y="${180 + idx * 46}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="12" font-weight="600" fill="${r.ok === false ? '#B42318' : '#067647'}">${r.value}</text>`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420" viewBox="0 0 600 420">
  <rect width="600" height="420" rx="12" fill="#F4F1F6" stroke="#D7CEDE" stroke-width="1.5"/>
  <rect x="16" y="16" width="568" height="388" rx="8" fill="#FFFFFF" stroke="#E4DCEB"/>
  <rect x="16" y="16" width="568" height="40" rx="8" fill="#F8F5FA"/>
  <circle cx="38" cy="36" r="5" fill="#F04438"/>
  <circle cx="56" cy="36" r="5" fill="#F79009"/>
  <circle cx="74" cy="36" r="5" fill="#12B76A"/>
  <text x="98" y="40" font-family="JetBrains Mono, monospace" font-size="11" fill="#6D5E79">console.internal / ${opts.title.toLowerCase().replace(/\s+/g, '-')}</text>
  <text x="44" y="96" font-family="Inter, sans-serif" font-size="20" font-weight="700" fill="#1D1622">${opts.title}</text>
  <text x="44" y="118" font-family="Inter, sans-serif" font-size="13" fill="#64586E">${opts.subtitle}</text>
  <rect x="412" y="78" width="144" height="30" rx="15" fill="${opts.statusColor}1A" stroke="${opts.statusColor}44"/>
  <text x="484" y="98" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="${opts.statusColor}">${opts.statusText}</text>
  ${rowMarkup}
  <text x="44" y="382" font-family="JetBrains Mono, monospace" font-size="11" fill="#887996">Captured screenshot evidence · Timestamp verified UTC</text>
</svg>`;
}

export function buildDocumentSvg(opts: {
  title: string;
  vendor: string;
  sections: Array<{ heading: string; note: string; flagged?: boolean }>;
}): string {
  const secMarkup = opts.sections
    .map(
      (s, i) => `
    <rect x="48" y="${150 + i * 74}" width="504" height="60" rx="8" fill="${s.flagged ? '#FEF3F2' : '#F8F7FA'}" stroke="${s.flagged ? '#FECDCA' : '#E7E1EC'}"/>
    <text x="68" y="${174 + i * 74}" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="${s.flagged ? '#B42318' : '#1D1622'}">${s.heading}</text>
    <text x="68" y="${195 + i * 74}" font-family="Inter, sans-serif" font-size="12" fill="${s.flagged ? '#912018' : '#5E5169'}">${s.note}</text>`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="440" viewBox="0 0 600 440">
  <rect width="600" height="440" rx="12" fill="#FFFFFF" stroke="#D7CEDE" stroke-width="2"/>
  <text x="48" y="54" font-family="Inter, sans-serif" font-size="11" font-weight="700" fill="#6D2853">VENDOR EVIDENCE PACK</text>
  <text x="48" y="84" font-family="Inter, sans-serif" font-size="22" font-weight="700" fill="#1D1622">${opts.title}</text>
  <text x="48" y="108" font-family="Inter, sans-serif" font-size="13" fill="#665872">Entity: ${opts.vendor}</text>
  <line x1="48" y1="126" x2="552" y2="126" stroke="#E4DCEB" stroke-width="1.5"/>
  ${secMarkup}
  <text x="48" y="408" font-family="JetBrains Mono, monospace" font-size="11" fill="#887996">Document snapshot preview · Full SHA-256 checksum recorded</text>
</svg>`;
}

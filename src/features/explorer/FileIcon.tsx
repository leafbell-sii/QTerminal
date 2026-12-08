import type { FileEntry } from '@/contracts/generated';

interface FileIconProps {
  entry: FileEntry;
  isExpanded?: boolean;
}

function FolderSvg({ open, accent }: { open: boolean; accent: string }) {
  if (open) {
    return (
      <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3.6l1.3 1.5H13.5a1 1 0 0 1 1 1v1H3.2L1.5 12.2V3.5Z"
          fill={accent}
          opacity="0.75"
        />
        <path
          d="M2.6 6.2h12l-1.5 6.3a1 1 0 0 1-.97.75H2.4a.8.8 0 0 1-.78-1l1-6.05Z"
          fill={accent}
        />
      </svg>
    );
  }
  return (
    <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3.6l1.3 1.5H13.5a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9Z"
        fill={accent}
      />
      <path d="M1.5 5.2h13v1H1.5v-1Z" fill="#000" opacity="0.14" />
    </svg>
  );
}

function BadgeFileSvg({
  accent,
  badge,
  textColor = '#0f172a',
}: {
  accent: string;
  badge?: string;
  textColor?: string;
}) {
  return (
    <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3 1.5h6.5L13 5v9.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"
        fill="var(--bg-elevated)"
        stroke={accent}
        strokeWidth="1.15"
      />
      <path d="M9.5 1.5V5H13" stroke={accent} strokeWidth="1.1" strokeLinejoin="round" />
      {badge ? (
        <>
          <rect x="3" y="8.2" width="10" height="5.4" rx="1.2" fill={accent} />
          <text
            x="8"
            y="12.2"
            textAnchor="middle"
            fontSize={badge.length >= 3 ? '4.4' : '5.2'}
            fontWeight="700"
            fontFamily="var(--font-mono)"
            fill={textColor}
          >
            {badge}
          </text>
        </>
      ) : (
        <>
          <path d="M4.6 8.2h6.8M4.6 10.6h6.8M4.6 13h4.4" stroke={accent} strokeWidth="1.1" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

function ImageFileSvg() {
  return (
    <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="1.8"
        y="2.4"
        width="12.4"
        height="11.2"
        rx="1.5"
        fill="var(--bg-elevated)"
        stroke="#2DD4BF"
        strokeWidth="1.2"
      />
      <circle cx="5.4" cy="5.8" r="1.2" fill="#FACC15" />
      <path d="M3 12l3.1-3.3 2.1 2 2.4-2.8L13 12H3Z" fill="#2DD4BF" />
    </svg>
  );
}

function ArchiveFileSvg() {
  return (
    <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="12"
        height="12"
        rx="1.6"
        fill="var(--bg-elevated)"
        stroke="#F87171"
        strokeWidth="1.2"
      />
      <path d="M7.2 3.2h1.6v1.4H7.2zm0 2.2h1.6v1.4H7.2zm0 2.2h1.6v1.4H7.2z" fill="#F87171" />
      <rect x="6.3" y="9.8" width="3.4" height="2.6" rx="0.6" fill="#F87171" />
    </svg>
  );
}

function TerminalFileSvg() {
  return (
    <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="1.8"
        y="2.4"
        width="12.4"
        height="11.2"
        rx="1.5"
        fill="var(--bg-elevated)"
        stroke="#4ADE80"
        strokeWidth="1.2"
      />
      <path d="M4.4 6.2 6.8 8.3 4.4 10.4" stroke="#4ADE80" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.2 10.6h3.4" stroke="#4ADE80" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function MediaFileSvg() {
  return (
    <svg className="qt-explorer-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="1.8"
        y="2.4"
        width="12.4"
        height="11.2"
        rx="1.5"
        fill="var(--bg-elevated)"
        stroke="#F472B6"
        strokeWidth="1.2"
      />
      <path d="M6.4 5.5 11 8l-4.6 2.5V5.5Z" fill="#F472B6" />
    </svg>
  );
}

export function FileIcon({ entry, isExpanded = false }: FileIconProps) {
  if (entry.kind === 'directory') {
    const lower = entry.name.toLowerCase();
    const accent =
      lower === '.git'
        ? '#F97316'
        : lower === 'src' || lower === 'crates'
          ? '#38BDF8'
          : lower === 'docs'
            ? '#34D399'
            : '#EAB308';
    return <FolderSvg open={isExpanded} accent={accent} />;
  }

  const ext = entry.extension.toLowerCase();

  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp'].includes(ext)) {
    return <ImageFileSvg />;
  }
  if (['zip', '7z', 'rar', 'tar', 'gz', 'xz', 'bz2'].includes(ext)) {
    return <ArchiveFileSvg />;
  }
  if (['exe', 'msi', 'bat', 'cmd', 'ps1', 'sh', 'bash'].includes(ext)) {
    return <TerminalFileSvg />;
  }
  if (['mp4', 'mkv', 'mov', 'avi', 'webm', 'mp3', 'wav', 'flac', 'ogg'].includes(ext)) {
    return <MediaFileSvg />;
  }
  if (ext === 'c') return <BadgeFileSvg accent="#4EC9B0" badge="C" />;
  if (ext === 'h' || ext === 'hpp' || ext === 'hh') {
    return <BadgeFileSvg accent="#A78BFA" badge="H" />;
  }
  if (['cpp', 'cc', 'cxx'].includes(ext)) return <BadgeFileSvg accent="#38BDF8" badge="C++" />;
  if (ext === 'rs') return <BadgeFileSvg accent="#FB923C" badge="RS" />;
  if (ext === 'ts' || ext === 'tsx') return <BadgeFileSvg accent="#3B82F6" badge="TS" textColor="#fff" />;
  if (ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') {
    return <BadgeFileSvg accent="#FACC15" badge="JS" />;
  }
  if (ext === 'py' || ext === 'pyw' || ext === 'ipynb') {
    return <BadgeFileSvg accent="#34D399" badge="PY" />;
  }
  if (ext === 'go') return <BadgeFileSvg accent="#22D3EE" badge="GO" />;
  if (ext === 'java' || ext === 'kt') return <BadgeFileSvg accent="#F59E0B" badge="JV" />;
  if (ext === 'cs') return <BadgeFileSvg accent="#A855F7" badge="C#" textColor="#fff" />;
  if (ext === 'html' || ext === 'htm') return <BadgeFileSvg accent="#FB7185" badge="HTM" />;
  if (['css', 'scss', 'less'].includes(ext)) return <BadgeFileSvg accent="#F472B6" badge="CSS" />;
  if (ext === 'md' || ext === 'mdx') return <BadgeFileSvg accent="#38BDF8" badge="MD" />;
  if (ext === 'txt' || ext === 'log' || ext === 'csv') {
    return <BadgeFileSvg accent="#67E8F9" badge={ext === 'log' ? 'LOG' : 'TXT'} />;
  }
  if (['json', 'toml', 'yaml', 'yml', 'xml', 'ini', 'env', 'conf', 'sql'].includes(ext)) {
    return <BadgeFileSvg accent="#C084FC" badge="{}" />;
  }
  if (ext === 'pdf') return <BadgeFileSvg accent="#F87171" badge="PDF" textColor="#fff" />;
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext)) {
    return <BadgeFileSvg accent="#60A5FA" badge="DOC" />;
  }

  return <BadgeFileSvg accent="var(--text-secondary)" />;
}

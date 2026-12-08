import type { FileColorRule, FileEntry } from '@/contracts/generated';
import type { MatchedFileColor } from './types';

export const DEFAULT_FILE_COLOR_RULES: readonly FileColorRule[] = [
  {
    id: 'dir',
    label: '폴더',
    entryKind: 'directory',
    extensions: [],
    color: '#60A5FA',
    bold: true,
    enabled: true,
  },
  {
    id: 'c_cpp',
    label: 'C / C++',
    entryKind: 'file',
    extensions: ['c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh'],
    color: '#4EC9B0',
    bold: false,
    enabled: true,
  },
  {
    id: 'rust',
    label: 'Rust',
    entryKind: 'file',
    extensions: ['rs'],
    color: '#FB923C',
    bold: false,
    enabled: true,
  },
  {
    id: 'ts_js',
    label: 'JS / TS',
    entryKind: 'file',
    extensions: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs'],
    color: '#FACC15',
    bold: false,
    enabled: true,
  },
  {
    id: 'python',
    label: 'Python',
    entryKind: 'file',
    extensions: ['py', 'pyw', 'ipynb'],
    color: '#34D399',
    bold: false,
    enabled: true,
  },
  {
    id: 'code_other',
    label: '기타 소스 코드',
    entryKind: 'file',
    extensions: ['go', 'java', 'cs', 'kt', 'swift', 'rb', 'php', 'lua', 'zig'],
    color: '#F59E0B',
    bold: false,
    enabled: true,
  },
  {
    id: 'web',
    label: '웹 (HTML/CSS)',
    entryKind: 'file',
    extensions: ['html', 'htm', 'css', 'scss', 'less', 'vue', 'svelte'],
    color: '#F472B6',
    bold: false,
    enabled: true,
  },
  {
    id: 'text',
    label: '텍스트 / 로그',
    entryKind: 'file',
    extensions: ['txt', 'log', 'csv'],
    color: '#67E8F9',
    bold: false,
    enabled: true,
  },
  {
    id: 'markdown',
    label: '마크다운',
    entryKind: 'file',
    extensions: ['md', 'mdx'],
    color: '#38BDF8',
    bold: false,
    enabled: true,
  },
  {
    id: 'doc',
    label: '문서 / 오피스',
    entryKind: 'file',
    extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'],
    color: '#93C5FD',
    bold: false,
    enabled: true,
  },
  {
    id: 'config',
    label: '설정 / 데이터',
    entryKind: 'file',
    extensions: ['json', 'toml', 'yaml', 'yml', 'xml', 'ini', 'env', 'conf', 'sql'],
    color: '#C084FC',
    bold: false,
    enabled: true,
  },
  {
    id: 'exec',
    label: '실행 / 스크립트',
    entryKind: 'file',
    extensions: ['exe', 'msi', 'bat', 'cmd', 'ps1', 'sh', 'bash'],
    color: '#4ADE80',
    bold: false,
    enabled: true,
  },
  {
    id: 'archive',
    label: '압축 파일',
    entryKind: 'file',
    extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'xz', 'bz2'],
    color: '#F87171',
    bold: false,
    enabled: true,
  },
  {
    id: 'media',
    label: '이미지 / 미디어',
    entryKind: 'file',
    extensions: [
      'png',
      'jpg',
      'jpeg',
      'gif',
      'webp',
      'svg',
      'ico',
      'bmp',
      'mp4',
      'mp3',
      'wav',
      'mkv',
      'mov',
    ],
    color: '#2DD4BF',
    bold: false,
    enabled: true,
  },
];

export function matchFileColor(
  entry: FileEntry,
  rules: readonly FileColorRule[] = DEFAULT_FILE_COLOR_RULES,
): MatchedFileColor | null {
  const extLower = entry.extension.toLowerCase();
  for (const rule of rules) {
    if (!rule.enabled || rule.entryKind !== entry.kind) {
      continue;
    }
    if (rule.entryKind === 'directory') {
      return { ruleId: rule.id, color: rule.color, bold: rule.bold };
    }
    if (
      rule.extensions.length === 0 ||
      rule.extensions.some((ext) => ext.toLowerCase() === extLower)
    ) {
      return { ruleId: rule.id, color: rule.color, bold: rule.bold };
    }
  }
  return null;
}

/**
 * Darkens bright pastel hex colors in light theme so file names keep readable contrast
 * on white surfaces while preserving their hue identity.
 */
export function adjustColorForTheme(hex: string, theme: 'dark' | 'light'): string {
  if (theme === 'dark') {
    return hex;
  }
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match || !match[1]) {
    return hex;
  }
  const value = Number.parseInt(match[1], 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luminance <= 0.55) {
    return hex;
  }
  const factor = 0.56;
  const dr = Math.round(r * factor);
  const dg = Math.round(g * factor);
  const db = Math.round(b * factor);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(dr)}${toHex(dg)}${toHex(db)}`;
}

import type { FileColorRule, FileEntry } from '@/contracts/generated';
import type { MatchedFileColor } from './types';

export const DEFAULT_FILE_COLOR_RULES: readonly FileColorRule[] = [
  {
    id: 'dir',
    label: '폴더',
    entryKind: 'directory',
    extensions: [],
    color: '#61AFEF',
    bold: true,
    enabled: true,
  },
  {
    id: 'exec',
    label: '실행/스크립트',
    entryKind: 'file',
    extensions: ['exe', 'msi', 'bat', 'cmd', 'ps1', 'sh'],
    color: '#98C379',
    bold: false,
    enabled: true,
  },
  {
    id: 'archive',
    label: '압축 파일',
    entryKind: 'file',
    extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'xz'],
    color: '#E06C75',
    bold: false,
    enabled: true,
  },
  {
    id: 'code',
    label: '소스 코드',
    entryKind: 'file',
    extensions: ['ts', 'tsx', 'js', 'jsx', 'rs', 'py', 'go', 'c', 'cpp', 'h', 'cs', 'java'],
    color: '#E5C07B',
    bold: false,
    enabled: true,
  },
  {
    id: 'config',
    label: '설정/데이터',
    entryKind: 'file',
    extensions: ['json', 'toml', 'yaml', 'yml', 'xml', 'ini', 'env'],
    color: '#C678DD',
    bold: false,
    enabled: true,
  },
  {
    id: 'media',
    label: '이미지/미디어',
    entryKind: 'file',
    extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'mp4', 'mp3', 'wav'],
    color: '#56B6C2',
    bold: false,
    enabled: true,
  },
  {
    id: 'doc',
    label: '문서',
    entryKind: 'file',
    extensions: ['md', 'txt', 'pdf', 'docx', 'xlsx'],
    color: '#ABB2BF',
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

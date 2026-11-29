import { basename, join } from 'node:path';
import type { FilterType } from '../types.js';

export type WorkbookStage = 'raw' | 'enhanced' | 'summary';

function safe(value: string): string {
  return value.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_');
}

export function workbookFileName(input: {
  accountId: string;
  accountAlias: string;
  start: string;
  end: string;
  filter: FilterType;
  stage: WorkbookStage;
  taskId?: string;
}): string {
  const suffix = input.taskId ? `__${safe(input.taskId)}` : '';
  return `${input.stage}__${safe(input.accountId)}__${safe(input.accountAlias)}__${input.start}_${input.end}__${safe(input.filter)}${suffix}.xlsx`;
}

export function workbookPath(root: string, input: Parameters<typeof workbookFileName>[0]): string {
  const folder = input.stage === 'summary' ? join(root, 'outputs', 'summary') : join(root, input.stage, safe(input.accountId));
  return join(folder, workbookFileName(input));
}

export function originalFileName(path: string): string {
  return basename(path);
}

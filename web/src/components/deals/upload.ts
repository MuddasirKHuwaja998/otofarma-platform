import { api } from '@/lib/api';

export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx';
export const MAX_MB = 10;

export async function uploadDocument(dealId: string, file: File, fields: Record<string, string | undefined>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v) form.append(k, v);
  form.append('file', file);
  return api(`/api/deals/${dealId}/documents`, { method: 'POST', form });
}

/** Opens the system file picker and resolves with the chosen file (or null). */
export function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export const documentUrl = (id: string, inline = false) => `/api/documents/${id}${inline ? '?inline=true' : ''}`;

import JSZip from 'jszip';
import { NETGUARD_ALL_FILES, type ProjectFile } from '../data/netguardProject';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadProjectZip(): Promise<void> {
  const zip = new JSZip();
  const root = zip.folder('netguard');
  if (!root) {
    throw new Error('Не удалось создать архив проекта.');
  }

  for (const file of NETGUARD_ALL_FILES) {
    root.file(file.path, file.content);
  }
  root.file('data/.gitkeep', '');

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(blob, 'netguard-project.zip');
}

export function downloadSingleFile(file: ProjectFile): void {
  const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
  const filename = file.path.split('/').pop() ?? file.path;
  triggerBlobDownload(blob, filename);
}

export function downloadTextFile(content: string, filename: string, mime = 'text/html;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  triggerBlobDownload(blob, filename);
}

/**
 * 浏览器侧文件保存（Excel 导出/模板下载共用）。
 * 后端下载接口返回二进制流，不走 { code, data } 拆包，所以单独处理。
 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** 从 Blob 里读出后端返回的中文错误（下载接口失败时 body 是 JSON 流） */
export async function readBlobError(blob: Blob): Promise<string> {
  try {
    const text = await blob.text();
    const parsed = JSON.parse(text) as { message?: string };
    return parsed.message ?? '';
  } catch {
    return '';
  }
}
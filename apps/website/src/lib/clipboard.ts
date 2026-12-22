/** Writes `text` to the clipboard: the Clipboard API, or a selected textarea where it is missing (http, no permission). False when
 *  neither works, whether the legacy command is missing, refuses or throws. */
export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = Object.assign(document.createElement('textarea'), {value: text, readOnly: true});
    // out of sight where the page stands, at a size iOS doesn't zoom in to
    area.setAttribute('style', 'position:fixed;top:0;opacity:0;font-size:16px');
    document.body.append(area);
    try {
      area.select();
      return typeof document.execCommand === 'function' && document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

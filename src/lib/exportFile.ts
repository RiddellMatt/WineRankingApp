import { isNativeApp } from './platform'

/**
 * Hands a text file to the person: the share sheet on the phone (Save to
 * Files, Mail, AirDrop), a download on the web.
 */
export async function exportTextFile(filename: string, text: string, mimeType: string): Promise<void> {
  if (isNativeApp()) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const written = await Filesystem.writeFile({
      path: filename,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    })
    await Share.share({ title: filename, files: [written.uri], dialogTitle: 'Export your cellar' })
    return
  }
  const blob = new Blob([text], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Folder visuals are intentionally derived from the folder's own name rather
 * than its depth. That keeps the Explorer and scoped Graph in agreement even
 * when a folder is reached through a different navigation path.
 */
export type FolderThemeId = 'source' | 'components' | 'assets' | 'generic'

export interface FolderTheme {
  id: FolderThemeId
  label: string
  color: string
  tint: string
  strip: string
}

const FOLDER_THEMES: Record<FolderThemeId, FolderTheme> = {
  source: {
    id: 'source',
    label: 'Source',
    color: '#C2410C',
    tint: '#FFF7ED',
    strip: '#FED7AA',
  },
  components: {
    id: 'components',
    label: 'Components',
    color: '#6D28D9',
    tint: '#F5F3FF',
    strip: '#DDD6FE',
  },
  assets: {
    id: 'assets',
    label: 'Assets',
    color: '#15803D',
    tint: '#F0FDF4',
    strip: '#BBF7D0',
  },
  // Preserve the established blue treatment for ordinary folders.
  generic: {
    id: 'generic',
    label: 'Folder',
    color: '#0055FF',
    tint: '#FFFFFF',
    strip: '#E8E4DC',
  },
}

function folderName(pathOrName?: string): string {
  const segments = (pathOrName ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
  return segments[segments.length - 1]?.trim().toLowerCase() ?? ''
}

/** Returns the semantic colour family for a folder name or path. */
export function getFolderTheme(pathOrName?: string): FolderTheme {
  const name = folderName(pathOrName)

  if (name === 'src' || name === 'source') return FOLDER_THEMES.source
  if (name === 'components' || name === 'component') return FOLDER_THEMES.components
  if (['assets', 'asset', 'public', 'static'].includes(name)) return FOLDER_THEMES.assets

  return FOLDER_THEMES.generic
}

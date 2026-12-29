import { bookmarkId } from '../features/file-center/paths';

const bookmarkedToolsKey = 'bookmarkedTools';

export function getBookmarkedToolPaths(): string[] {
  return [...new Set(
    localStorage
      .getItem(bookmarkedToolsKey)
      ?.split(',')
      ?.filter(Boolean).map(bookmarkId) ?? []
  )];
}

export function isBookmarked(toolPath: string): boolean {
  return getBookmarkedToolPaths().includes(bookmarkId(toolPath));
}

export function toggleBookmarked(toolPath: string) {
  toolPath = bookmarkId(toolPath);
  if (isBookmarked(toolPath)) {
    unbookmark(toolPath);
  } else {
    bookmark(toolPath);
  }
}

function bookmark(toolPath: string) {
  localStorage.setItem(
    bookmarkedToolsKey,
    [toolPath, ...getBookmarkedToolPaths()].join(',')
  );
}

function unbookmark(toolPath: string) {
  localStorage.setItem(
    bookmarkedToolsKey,
    getBookmarkedToolPaths()
      .filter((path) => path !== toolPath)
      .join(',')
  );
}

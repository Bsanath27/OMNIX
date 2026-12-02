export type NavView = 'home' | 'tools' | 'library' | 'settings' | 'studio' | 'video' | 'simulations' | 'model3d';
export type CapabilityType = 'all' | 'slides' | 'video' | 'quizzes' | 'diagrams' | 'simulations';

export function parseNavFromLocation(pathname: string, search: string = ''): { view: NavView; projectId?: string } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  if (params.get('view') === 'studio') return { view: 'studio' };
  if (clean === '/tools') return { view: 'tools' };
  if (clean === '/chapters' || clean === '/library') return { view: 'library' };
  if (clean === '/settings') return { view: 'settings' };
  if (clean === '/slides' || clean === '/studio') return { view: 'studio' };
  if (clean === '/video') return { view: 'video' };
  if (clean === '/3d' || clean === '/model3d') return { view: 'model3d' };
  if (clean === '/simulations') return { view: 'simulations' };
  const chapterMatch = clean.match(/^\/c\/([^/?#]+)/);
  if (chapterMatch) return { view: 'library', projectId: chapterMatch[1] };
  return { view: 'home' };
}

export function navViewToPath(view: NavView): string {
  switch (view) {
    case 'tools': return '/tools';
    case 'library': return '/library';
    case 'settings': return '/settings';
    case 'studio': return '/slides';
    case 'video': return '/video';
    case 'model3d': return '/3d';
    case 'simulations': return '/simulations';
    default: return '/';
  }
}

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export interface Route { path: string; parts: string[]; query: URLSearchParams }
const parse = (): Route => {
  const { pathname, search } = window.location;
  return { path: pathname, parts: pathname.split('/').filter(Boolean), query: new URLSearchParams(search) };
};
const RouteCtx = createContext<Route>(parse());

export function navigate(to: string, replace = false) {
  if (to === window.location.pathname + window.location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  window.dispatchEvent(new Event('popstate'));
}
export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return <RouteCtx.Provider value={route}>{children}</RouteCtx.Provider>;
}
export const useRoute = () => useContext(RouteCtx);
export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const route = useRoute();
  return (
    <a href={to} aria-current={route.path === to ? 'page' : undefined} {...rest}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); navigate(to); rest.onClick?.(e); }}>
      {children}
    </a>
  );
}

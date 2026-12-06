import { useEffect, useState } from 'react';
import { useRoute, navigate } from './Router';
import { Sidebar } from './Sidebar';
import { HomeList } from './HomeList';
import { AnytimePage, AreaPage, InboxPage, LogbookPage, ProjectPage, SomedayPage, TodayPage, useCreateHere } from './pages';
import { Toast } from './Toast';
import { useUi } from './uiState';
import { useStoreInstance } from '../store/useStore';
import { QuickEntry, useQuick } from './quick/QuickEntry';
import { MagicPlus } from './quick/MagicPlus';
import { TodayCalendar } from './today/TodayView';
import { UpcomingPage } from './upcoming/UpcomingView';
import { useCalendar } from './today/EventEditor';
import './app.css';

const wide = () => window.matchMedia('(min-width: 900px)').matches;
export function useWide() {
  const [w, setW] = useState(wide);
  useEffect(() => { const m = window.matchMedia('(min-width: 900px)'); const on = () => setW(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return w;
}
const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement; return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName); };

export function App() {
  const route = useRoute();
  const isWide = useWide();
  const ui = useUi();
  const store = useStoreInstance();
  const createHere = useCreateHere(route);
  const quick = useQuick();
  const cal = useCalendar();
  useEffect(() => {
    if (route.parts[0] !== 'add') return;
    const q = route.query;
    quick.openQuick({ title: q.get('title') ?? '', notes: q.get('notes') ?? '', url: q.get('url') ?? undefined, when: q.get('when') ?? undefined, closeAfter: q.get('close') === '1' });
  }, [route.path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (route.path === '/' && isWide) navigate('/today', true); }, [route.path, isWide]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.code === 'KeyN' && (e.altKey || (e.ctrlKey && e.shiftKey)) && !e.metaKey) { e.preventDefault(); quick.openQuick(); return; }
      if (typing(e) || quick.prefill) return;
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); createHere(); }
      else if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey && !e.altKey && ui.selected) { e.preventDefault(); cal.openTimeSheet(ui.selected); }
      else if (e.key === 'Escape') { ui.setOpenCard(null); ui.select(null); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); const l = e.shiftKey ? store.redo() : store.undo(); if (l) ui.showToast(`${e.shiftKey ? '다시 실행' : '되돌렸습니다'}: ${l}`); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [createHere, ui, store, quick, cal]);

  const [a, b] = route.parts;
  let page: React.ReactNode;
  switch (a) {
    case undefined: page = isWide ? null : <HomeList />; break;
    case 'inbox': case 'add': page = <InboxPage />; break;
    case 'today': page = <TodayPage timeline={<TodayCalendar />} />; break;
    case 'upcoming': page = <UpcomingPage />; break;
    case 'anytime': page = <AnytimePage />; break;
    case 'someday': page = <SomedayPage />; break;
    case 'logbook': page = <LogbookPage />; break;
    case 'project': page = <ProjectPage id={b!} key={b} />; break;
    case 'area': page = <AreaPage id={b!} key={b} />; break;
    default: page = <TodayPage timeline={<TodayCalendar />} />;
  }
  return (
    <div className="app">
      {isWide && <Sidebar />}
      <main className="main" onClick={(e) => { if (e.target === e.currentTarget) { ui.select(null); ui.setOpenCard(null); } }}>{page}</main>
      {!isWide && <MagicPlus />}
      <QuickEntry />
      <Toast />
    </div>
  );
}

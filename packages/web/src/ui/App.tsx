import { purgeBlankTodos } from '../store/actions';
import { useEffect, useState } from 'react';
import { useRoute, navigate } from './Router';
import { Sidebar } from './Sidebar';
import { HomeList } from './HomeList';
import { AnytimePage, AreaPage, InboxPage, LogbookPage, TrashPage, ProjectPage, SomedayPage, TodayPage, useCreateHere } from './pages';
import { Toast } from './Toast';
import { ErrorBoundary } from './ErrorBoundary';
import { useUi } from './uiState';
import { useReplica, useStoreInstance } from '../store/useStore';
import { homePath } from './finder/Finder';
import { useCtx } from './time';
import { QuickEntry, useQuick } from './quick/QuickEntry';
import { MagicPlus } from './quick/MagicPlus';
import { TodayCalendar } from './today/TodayView';
import { UpcomingPage } from './upcoming/UpcomingView';
import { WeekPage } from './week/WeekView';
import { useKeyboard } from './keyboard';
import { TagPage } from './TagPage';
import { SettingsPage } from './settings/Settings';
import { WhenSheet } from './mobile/WhenSheet';
import { SelectionBar } from './mobile/SelectionBar';
import { DropTray } from './mobile/DropTray';
import './mobile/mobile.css';
import './app.css';

const wide = () => window.matchMedia('(min-width: 900px)').matches;
export function useWide() {
  const [w, setW] = useState(wide);
  useEffect(() => { const m = window.matchMedia('(min-width: 900px)'); const on = () => setW(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return w;
}

export function App() {
  const route = useRoute();
  const isWide = useWide();
  const ui = useUi();
  const store = useStoreInstance();
  const createHere = useCreateHere(route);
  const quick = useQuick();
  useEffect(() => {
    if (route.parts[0] !== 'add') return;
    const q = route.query;
    quick.openQuick({ title: q.get('title') ?? '', notes: q.get('notes') ?? '', url: q.get('url') ?? undefined, linkTitle: q.get('linkTitle') ?? undefined, when: q.get('when') ?? undefined, closeAfter: q.get('close') === '1' });
  }, [route.path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (route.path === '/' && isWide) navigate('/today', true); }, [route.path, isWide]);
  // Blank to-dos left open when the app last closed.
  useEffect(() => { purgeBlankTodos(store); }, [store]);
  // A failed local save is retried by the store; say so once per failure streak.
  useEffect(() => {
    let failing = false;
    return store.subscribe(() => {
      if (store.saveError && !failing) ui.showToast('이 기기에 저장하지 못했습니다. 잠시 후 다시 시도합니다');
      failing = !!store.saveError;
    });
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  // Notification links: /todo/<id> opens that to-do's card in its home list.
  const replica = useReplica();
  const ctx = useCtx();
  useEffect(() => {
    if (route.parts[0] !== 'todo') return;
    const t = replica.state.todos.find((x) => x.id === route.parts[1]);
    // Deferred: on a cold start this runs before the router has started listening.
    setTimeout(() => {
      if (!t) { navigate('/today', true); return; }
      navigate(homePath(t, replica.state, ctx), true);
      ui.select(t.id); ui.setOpenCard(t.id);
    });
  }, [route.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const overlay = useKeyboard(route, createHere);

  const [a, b] = route.parts;
  let page: React.ReactNode;
  switch (a) {
    case undefined: page = isWide ? null : <HomeList />; break;
    case 'inbox': case 'add': page = <InboxPage />; break;
    case 'today': page = <TodayPage timeline={<ErrorBoundary label="오늘 일정" compact><TodayCalendar /></ErrorBoundary>} />; break;
    case 'upcoming': page = <UpcomingPage />; break;
    case 'week': page = <WeekPage />; break;
    case 'anytime': page = <AnytimePage />; break;
    case 'someday': page = <SomedayPage />; break;
    case 'logbook': page = <LogbookPage />; break;
    case 'trash': page = <TrashPage />; break;
    case 'project': page = <ProjectPage id={b!} key={b} />; break;
    case 'area': page = <AreaPage id={b!} key={b} />; break;
    case 'settings': page = <SettingsPage />; break;
    case 'tag': page = <TagPage id={b!} key={b} />; break;
    case 'todo': page = null; break;
    default: page = <TodayPage timeline={<ErrorBoundary label="오늘 일정" compact><TodayCalendar /></ErrorBoundary>} />;
  }
  return (
    <div className="app">
      {isWide && <Sidebar />}
      <main className="main" onClick={(e) => { if (e.target === e.currentTarget) { ui.select(null); ui.setOpenCard(null); } }}><ErrorBoundary key={route.path} label="이 화면">{page}</ErrorBoundary></main>
      {/* No ＋ on 설정: nothing to add there, and it covered the last rows. */}
      {!isWide && a !== 'settings' && !ui.selecting && !ui.openCard && !ui.whenSheet && <MagicPlus />}
      <SelectionBar />
      <DropTray />
      {ui.whenSheet && <WhenSheet ids={ui.whenSheet} onClose={() => ui.setWhenSheet(null)} />}
      <QuickEntry />
      {overlay}
      <Toast />
    </div>
  );
}
